import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import Sqlite from "better-sqlite3";
import type { Database } from "better-sqlite3";
import { MIGRATIONS, openDatabase } from "./db.js";

describe("openDatabase", () => {
  const dirs: string[] = [];

  function tempPath(): string {
    const dir = mkdtempSync(join(tmpdir(), "mc-fd-dist-"));
    dirs.push(dir);
    return join(dir, "test.db");
  }

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // A card with a value in every column, none of them the default.
  const CARD = {
    id: 3,
    shift_id: 1,
    client_id: "a",
    number: 7,
    family_size: 6,
    arrival_method: "Bus",
    senior_box: 1,
    cheese: 1,
    other: "Needs help to the car",
    tefap_bags: 3,
    tefap_override: 1,
    status: "distributed",
    load_1: 12.5,
    load_2: 8,
    load_3: 4,
    revision: 5,
    extras_added: 1,
    extras_note: "Deli",
    intake_initials: "AB",
    called_order: 2,
  };

  // The card table's columns, indexes, foreign keys and CHECK constraints, without the login that
  // the last upgrade adds. That upgrade renumbers the foreign keys, so their ids are left out.
  function cardSchema(db: Database) {
    const { sql } = db.prepare("SELECT sql FROM sqlite_master WHERE name = 'card'").get() as {
      sql: string;
    };
    const indexes = db.pragma("index_list(card)") as { name: string }[];
    return {
      columns: (db.pragma("table_info(card)") as { name: string }[]).filter(
        (column) => column.name !== "entered_by",
      ),
      indexes: indexes.map((index) => ({
        ...index,
        columns: db.pragma(`index_info(${index.name})`),
      })),
      foreignKeys: (db.pragma("foreign_key_list(card)") as { id: number; from: string }[])
        .filter((key) => key.from !== "entered_by")
        .map(({ id: _id, ...key }) => key),
      checks: sql.replace(/\s+/g, " ").match(/CHECK \((?:[^()]|\([^()]*\))*\)/g),
    };
  }

  it("uses WAL mode for a database file", () => {
    const db = openDatabase(tempPath());
    expect(db.pragma("journal_mode", { simple: true })).toBe("wal");
    db.close();
  });

  it("enforces foreign keys", () => {
    const db = openDatabase(":memory:");
    expect(db.pragma("foreign_keys", { simple: true })).toBe(1);
    db.close();
  });

  it("keeps existing data when the database is reopened", () => {
    const path = tempPath();
    const first = openDatabase(path);
    first
      .prepare("INSERT INTO account (username, password_hash, role) VALUES (?, ?, ?)")
      .run("front-desk", "hash", "front_desk");
    first.close();

    const second = openDatabase(path);
    const row = second.prepare("SELECT username FROM account").get() as { username: string };
    second.close();

    expect(row.username).toBe("front-desk");
  });

  // An earlier release must not run on a schema it does not know, as after a rollback.
  it("refuses a database made by a newer version of the app", () => {
    const path = tempPath();
    const newer = new Sqlite(path);
    newer.pragma(`user_version = ${MIGRATIONS.length + 1}`);
    newer.close();

    expect(() => openDatabase(path)).toThrow("newer version");
  });

  describe("when a database from before 'left without food' is upgraded", () => {
    function databaseAtVersion4(): string {
      const path = tempPath();
      const old = new Sqlite(path);
      MIGRATIONS.slice(0, 4).forEach((sql) => old.exec(sql as string));
      old.pragma("user_version = 4");
      old.prepare("INSERT INTO shift (date) VALUES ('2026-11-07')").run();
      old
        .prepare(
          `INSERT INTO card (shift_id, client_id, number, family_size, arrival_method, tefap_bags, status)
           VALUES (1, 'a', 1, 5, 'East', 2, 'called')`,
        )
        .run();
      old.close();
      return path;
    }

    it("keeps existing cards", () => {
      const db = openDatabase(databaseAtVersion4());
      const card = db.prepare("SELECT number, family_size, status FROM card").get();
      db.close();
      expect(card).toEqual({ number: 1, family_size: 5, status: "called" });
    });

    it("accepts the new status, and still rejects unknown ones", () => {
      const db = openDatabase(databaseAtVersion4());
      expect(() => db.prepare("UPDATE card SET status = 'left'").run()).not.toThrow();
      expect(() => db.prepare("UPDATE card SET status = 'lost'").run()).toThrow(
        "CHECK constraint failed",
      );
      db.close();
    });

    it("still allows each card number only once per shift", () => {
      const db = openDatabase(databaseAtVersion4());
      expect(() =>
        db
          .prepare(
            `INSERT INTO card (shift_id, client_id, number, family_size, arrival_method, tefap_bags)
             VALUES (1, 'b', 1, 2, 'Walk', 1)`,
          )
          .run(),
      ).toThrow("UNIQUE constraint failed");
      db.close();
    });
  });

  describe("when a database from before the display role is upgraded", () => {
    function databaseBeforeDisplayRole(): string {
      const path = tempPath();
      const old = new Sqlite(path);
      old.pragma("foreign_keys = ON");
      const before = MIGRATIONS.slice(0, 7);
      before.forEach((migration) =>
        typeof migration === "string" ? old.exec(migration) : migration(old),
      );
      old.pragma(`user_version = ${before.length}`);
      old
        .prepare("INSERT INTO account (username, password_hash, role) VALUES (?, ?, ?)")
        .run("front-desk", "hash", "front_desk");
      old
        .prepare("INSERT INTO session (token_hash, account_id, expires_at) VALUES (?, ?, ?)")
        .run("token", 1, 9_999_999_999_999);
      old.close();
      return path;
    }

    it("keeps accounts and the sessions of stations that are signed in", () => {
      const db = openDatabase(databaseBeforeDisplayRole());
      const account = db.prepare("SELECT id, username, role FROM account").get();
      const session = db.prepare("SELECT token_hash, account_id FROM session").get();
      db.close();
      expect(account).toEqual({ id: 1, username: "front-desk", role: "front_desk" });
      expect(session).toEqual({ token_hash: "token", account_id: 1 });
    });

    it("accepts a display account, and still rejects unknown roles", () => {
      const db = openDatabase(databaseBeforeDisplayRole());
      const insert = db.prepare(
        "INSERT INTO account (username, password_hash, role) VALUES (?, 'h', ?)",
      );
      expect(() => insert.run("wall", "display")).not.toThrow();
      expect(() => insert.run("other", "kiosk")).toThrow("CHECK constraint failed");
      db.close();
    });

    it("still ends a session when its account is removed", () => {
      const db = openDatabase(databaseBeforeDisplayRole());
      db.prepare("DELETE FROM account WHERE id = 1").run();
      const sessions = db.prepare("SELECT COUNT(*) AS n FROM session").get();
      db.close();
      expect(sessions).toEqual({ n: 0 });
    });
  });

  describe("when a database from before accounts could be turned off is upgraded", () => {
    function databaseBeforeDisabled(): string {
      const path = tempPath();
      const old = new Sqlite(path);
      old.pragma("foreign_keys = ON");
      const before = MIGRATIONS.slice(0, 9);
      before.forEach((migration) =>
        typeof migration === "string" ? old.exec(migration) : migration(old),
      );
      old.pragma(`user_version = ${before.length}`);
      old
        .prepare("INSERT INTO account (username, password_hash, role) VALUES (?, ?, ?)")
        .run("front-desk", "hash", "front_desk");
      old
        .prepare("INSERT INTO session (token_hash, account_id, expires_at) VALUES (?, ?, ?)")
        .run("token", 1, 9_999_999_999_999);
      old.close();
      return path;
    }

    it("keeps every account turned on, and keeps its signed-in sessions", () => {
      const db = openDatabase(databaseBeforeDisabled());
      const account = db.prepare("SELECT username, disabled FROM account").get();
      const session = db.prepare("SELECT token_hash FROM session").get();
      db.close();
      expect(account).toEqual({ username: "front-desk", disabled: 0 });
      expect(session).toEqual({ token_hash: "token" });
    });
  });

  describe("when a database from before cards kept their login is upgraded", () => {
    it("keeps its cards, with no login", () => {
      const path = tempPath();
      const old = new Sqlite(path);
      const before = MIGRATIONS.slice(0, 11);
      before.forEach((migration) =>
        typeof migration === "string" ? old.exec(migration) : migration(old),
      );
      old.pragma(`user_version = ${before.length}`);
      old.prepare("INSERT INTO shift (date) VALUES ('2026-12-30')").run();
      old
        .prepare(
          `INSERT INTO card (shift_id, client_id, number, family_size, arrival_method, tefap_bags)
           VALUES (1, 'a', 7, 5, 'East', 2)`,
        )
        .run();
      old.close();

      const db = openDatabase(path);
      const card = db.prepare("SELECT number, entered_by FROM card").get();
      db.close();
      expect(card).toEqual({ number: 7, entered_by: null });
    });
  });

  describe("when a database from before call order was kept is upgraded", () => {
    function databaseBeforeCallOrder(): string {
      const path = tempPath();
      const old = new Sqlite(path);
      const before = MIGRATIONS.slice(0, 6);
      before.forEach((migration) =>
        typeof migration === "string" ? old.exec(migration) : migration(old),
      );
      old.pragma(`user_version = ${before.length}`);
      old.prepare("INSERT INTO shift (date) VALUES ('2026-11-07')").run();
      old
        .prepare(
          `INSERT INTO card (shift_id, client_id, number, family_size, arrival_method, tefap_bags, status)
           VALUES (1, 'a', 7, 5, 'East', 2, 'called')`,
        )
        .run();
      old.close();
      return path;
    }

    it("keeps a family that was already called, with no place in the order", () => {
      const db = openDatabase(databaseBeforeCallOrder());
      const card = db.prepare("SELECT number, status, called_order FROM card").get();
      db.close();
      expect(card).toEqual({ number: 7, status: "called", called_order: null });
    });
  });

  describe("when a database from before partner Families became cards is upgraded", () => {
    function databaseAtVersion5(withPartnerBatch: boolean): string {
      const path = tempPath();
      const old = new Sqlite(path);
      MIGRATIONS.slice(0, 5).forEach((sql) => old.exec(sql as string));
      old.pragma("user_version = 5");
      old.prepare("INSERT INTO shift (date) VALUES ('2026-11-07')").run();
      old
        .prepare(
          `INSERT INTO card (shift_id, client_id, number, family_size, arrival_method, tefap_bags,
             status, load_1)
           VALUES (1, 'a', 1, 5, 'East', 2, 'distributed', 20)`,
        )
        .run();
      if (withPartnerBatch) {
        old
          .prepare(
            `INSERT INTO partner_batch (shift_id, client_id, partner, family_count, weight)
             VALUES (1, 'p', 'Door Dash', 4, 40)`,
          )
          .run();
      }
      old.close();
      return path;
    }

    it("refuses to upgrade while partner batches exist, and changes nothing", () => {
      const path = databaseAtVersion5(true);
      expect(() => openDatabase(path)).toThrow(/partner batch/i);
      const db = new Sqlite(path);
      expect(db.pragma("user_version", { simple: true })).toBe(5);
      expect(db.prepare("SELECT COUNT(*) AS n FROM partner_batch").get()).toEqual({ n: 1 });
      db.close();
    });

    it("keeps existing cards, with no extras and no initials", () => {
      const db = openDatabase(databaseAtVersion5(false));
      const card = db
        .prepare(
          "SELECT number, status, load_1, extras_added, extras_note, intake_initials FROM card",
        )
        .get();
      expect(card).toEqual({
        number: 1,
        status: "distributed",
        load_1: 20,
        extras_added: 0,
        extras_note: "",
        intake_initials: null,
      });
      db.close();
    });

    it("removes the partner batch table", () => {
      const db = openDatabase(databaseAtVersion5(false));
      const table = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'partner_batch'")
        .get();
      expect(table).toBeUndefined();
      db.close();
    });

    it("accepts Door Dash and Helping Hands cards, and still rejects unknown methods", () => {
      const db = openDatabase(databaseAtVersion5(false));
      const insert = db.prepare(
        `INSERT INTO card (shift_id, client_id, number, family_size, arrival_method, tefap_bags)
         VALUES (1, ?, ?, 3, ?, 1)`,
      );
      expect(() => insert.run("dd", 2, "DD")).not.toThrow();
      expect(() => insert.run("hh", 3, "HH")).not.toThrow();
      expect(() => insert.run("xx", 4, "Taxi")).toThrow("CHECK constraint failed");
      db.close();
    });
  });

  describe("when a database from before Other as a location or transport is upgraded", () => {
    function databaseAtVersion8(): string {
      const path = tempPath();
      const old = new Sqlite(path);
      old.pragma("foreign_keys = ON");
      MIGRATIONS.slice(0, 8).forEach((migration) =>
        typeof migration === "string" ? old.exec(migration) : migration(old),
      );
      old.pragma("user_version = 8");
      old.prepare("INSERT INTO shift (date) VALUES ('2026-11-07')").run();
      const columns = Object.keys(CARD);
      old
        .prepare(
          `INSERT INTO card (${columns.join(", ")}) VALUES (${columns.map((c) => `@${c}`).join(", ")})`,
        )
        .run(CARD);
      old.close();
      return path;
    }

    it("keeps every card, with every value", () => {
      const db = openDatabase(databaseAtVersion8());
      const cards = db.prepare("SELECT * FROM card").all();
      db.close();
      expect(cards).toEqual([{ ...CARD, entered_by: null }]);
    });

    it("changes nothing in the card table but the allowed locations or transport", () => {
      const path = databaseAtVersion8();
      const old = new Sqlite(path);
      const before = cardSchema(old);
      old.close();

      const db = openDatabase(path);
      const after = cardSchema(db);
      db.close();
      expect(after).toEqual({
        ...before,
        // The later upgrade to keep deleted cards changes the status check as well.
        checks: before.checks?.map((check) =>
          check.replace("'HH')", "'HH', 'Other')").replace("'left')", "'left', 'deleted')"),
        ),
      });
    });

    it("accepts an Other card, and still rejects unknown methods", () => {
      const db = openDatabase(databaseAtVersion8());
      const insert = db.prepare(
        `INSERT INTO card (shift_id, client_id, number, family_size, arrival_method, tefap_bags)
         VALUES (1, ?, ?, 3, ?, 1)`,
      );
      expect(() => insert.run("o", 8, "Other")).not.toThrow();
      expect(() => insert.run("x", 9, "Taxi")).toThrow("CHECK constraint failed");
      db.close();
    });
  });

  describe("when a database from before deleted cards were kept is upgraded", () => {
    function databaseAtVersion10(): string {
      const path = tempPath();
      const old = new Sqlite(path);
      old.pragma("foreign_keys = ON");
      MIGRATIONS.slice(0, 10).forEach((migration) =>
        typeof migration === "string" ? old.exec(migration) : migration(old),
      );
      old.pragma("user_version = 10");
      old.prepare("INSERT INTO shift (date) VALUES ('2026-11-07')").run();
      const columns = Object.keys(CARD);
      old
        .prepare(
          `INSERT INTO card (${columns.join(", ")}) VALUES (${columns.map((c) => `@${c}`).join(", ")})`,
        )
        .run(CARD);
      old.close();
      return path;
    }

    it("keeps every card, with every value", () => {
      const db = openDatabase(databaseAtVersion10());
      const cards = db.prepare("SELECT * FROM card").all();
      db.close();
      expect(cards).toEqual([{ ...CARD, entered_by: null }]);
    });

    it("changes nothing in the card table but the allowed statuses", () => {
      const path = databaseAtVersion10();
      const old = new Sqlite(path);
      const before = cardSchema(old);
      old.close();

      const db = openDatabase(path);
      const after = cardSchema(db);
      db.close();
      expect(after).toEqual({
        ...before,
        checks: before.checks?.map((check) => check.replace("'left')", "'left', 'deleted')")),
      });
    });

    it("accepts the deleted status, and still rejects unknown ones", () => {
      const db = openDatabase(databaseAtVersion10());
      expect(() => db.prepare("UPDATE card SET status = 'deleted'").run()).not.toThrow();
      expect(() => db.prepare("UPDATE card SET status = 'lost'").run()).toThrow(
        "CHECK constraint failed",
      );
      db.close();
    });
  });
});
