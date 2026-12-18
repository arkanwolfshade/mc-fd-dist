import argon2 from "argon2";
import type { Database } from "better-sqlite3";
import { beforeEach, describe, expect, it } from "vitest";
import { createAccount, listAccounts, setAccountDisabled, verifyPassword } from "./accounts.js";
import { openDatabase } from "./db.js";

const PASSWORD = "correct-horse-battery";

describe("accounts", () => {
  let db: Database;

  beforeEach(() => {
    db = openDatabase(":memory:");
  });

  it("stores an Argon2id hash, not the password", async () => {
    await createAccount(db, { username: "front-desk", password: PASSWORD, role: "front_desk" });
    const row = db.prepare("SELECT password_hash FROM account").get() as { password_hash: string };
    expect(row.password_hash).toMatch(/^\$argon2id\$/);
    expect(row.password_hash).not.toContain(PASSWORD);
  });

  it("rejects a password shorter than ten characters", async () => {
    await expect(
      createAccount(db, { username: "front-desk", password: "too-short", role: "front_desk" }),
    ).rejects.toThrow(/at least 10 characters/);
  });

  it("rejects a duplicate username regardless of case", async () => {
    await createAccount(db, { username: "Admin", password: PASSWORD, role: "admin" });
    await expect(
      createAccount(db, { username: "admin", password: PASSWORD, role: "admin" }),
    ).rejects.toThrow(/already exists/);
  });

  it("rejects an unknown role", async () => {
    await expect(
      createAccount(db, { username: "x", password: PASSWORD, role: "owner" as never }),
    ).rejects.toThrow(/role/);
  });

  it("returns the account for the correct password", async () => {
    await createAccount(db, { username: "front-desk", password: PASSWORD, role: "front_desk" });
    const account = await verifyPassword(db, "front-desk", PASSWORD);
    expect(account).toMatchObject({ username: "front-desk", role: "front_desk" });
  });

  it("returns null for a wrong password", async () => {
    await createAccount(db, { username: "front-desk", password: PASSWORD, role: "front_desk" });
    expect(await verifyPassword(db, "front-desk", "wrong-password-here")).toBeNull();
  });

  it("returns null for an unknown username", async () => {
    expect(await verifyPassword(db, "nobody", PASSWORD)).toBeNull();
  });

  it("returns null when the password is changed while it is being checked", async () => {
    await createAccount(db, { username: "front-desk", password: PASSWORD, role: "front_desk" });
    const newHash = await argon2.hash("a-different-password");

    // The old hash is read at once and verified in the background, so this change lands
    // while the check is still running.
    const check = verifyPassword(db, "front-desk", PASSWORD);
    db.prepare("UPDATE account SET password_hash = ? WHERE username = ?").run(
      newHash,
      "front-desk",
    );

    expect(await check).toBeNull();
  });

  it("returns null when the account is deleted while it is being checked", async () => {
    await createAccount(db, { username: "front-desk", password: PASSWORD, role: "front_desk" });

    const check = verifyPassword(db, "front-desk", PASSWORD);
    db.prepare("DELETE FROM account WHERE username = ?").run("front-desk");

    expect(await check).toBeNull();
  });

  describe("turning an account off", () => {
    async function idOf(username: string): Promise<number> {
      const row = db.prepare("SELECT id FROM account WHERE username = ?").get(username) as {
        id: number;
      };
      return row.id;
    }

    it("reports whether the correct password belongs to an account that is turned off", async () => {
      await createAccount(db, { username: "front-desk", password: PASSWORD, role: "front_desk" });
      expect(await verifyPassword(db, "front-desk", PASSWORD)).toMatchObject({ disabled: false });

      setAccountDisabled(db, await idOf("front-desk"), true);
      expect(await verifyPassword(db, "front-desk", PASSWORD)).toMatchObject({ disabled: true });

      setAccountDisabled(db, await idOf("front-desk"), false);
      expect(await verifyPassword(db, "front-desk", PASSWORD)).toMatchObject({ disabled: false });
    });

    it("reports an account turned off while its password was being checked", async () => {
      await createAccount(db, { username: "front-desk", password: PASSWORD, role: "front_desk" });

      const check = verifyPassword(db, "front-desk", PASSWORD);
      setAccountDisabled(db, await idOf("front-desk"), true);

      expect(await check).toMatchObject({ disabled: true });
    });

    it("lists each account with whether it is off and whether it has ever acted", async () => {
      await createAccount(db, { username: "Zed", password: PASSWORD, role: "admin" });
      await createAccount(db, { username: "front-desk", password: PASSWORD, role: "front_desk" });
      await createAccount(db, { username: "wall", password: PASSWORD, role: "display" });
      setAccountDisabled(db, await idOf("front-desk"), true);
      // The activity log names the account in whatever case it was typed.
      db.prepare(
        "INSERT INTO audit_log (at, actor, action, detail) VALUES (1, 'FRONT-DESK', 'card.create', '{}')",
      ).run();

      expect(listAccounts(db)).toEqual([
        { username: "wall", role: "display", disabled: false, used: false },
        { username: "Zed", role: "admin", disabled: false, used: false },
        // Accounts that are turned off come last.
        { username: "front-desk", role: "front_desk", disabled: true, used: true },
      ]);
    });
  });
});
