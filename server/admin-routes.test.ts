import type { Database } from "better-sqlite3";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAccount } from "./accounts.js";
import { buildApp } from "./app.js";
import { recordAudit } from "./audit.js";
import { openDatabase } from "./db.js";
import { messageText, PASSWORD, signIn, stationSocket } from "./test-support.js";

const NEW_PASSWORD = "a-new-password-here";

describe("admin and closing routes", () => {
  let db: Database;
  let app: FastifyInstance;
  let frontDesk: string;
  let distribution: string;
  let admin: string;

  beforeEach(async () => {
    db = openDatabase(":memory:");
    await createAccount(db, { username: "front-desk", password: PASSWORD, role: "front_desk" });
    await createAccount(db, { username: "distribution", password: PASSWORD, role: "distribution" });
    await createAccount(db, { username: "pat", password: PASSWORD, role: "admin" });
    app = await buildApp({ db, cookieSecure: true });
    frontDesk = await signIn(app, "front-desk");
    distribution = await signIn(app, "distribution");
    admin = await signIn(app, "pat");
  });

  afterEach(async () => {
    await app.close();
    db.close();
  });

  function request(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    url: string,
    cookie: string,
    payload?: object,
  ) {
    return app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  }

  async function openShift(date: string): Promise<number> {
    const response = await request("POST", "/api/shifts", frontDesk, { date });
    expect(response.statusCode).toBe(201);
    return response.json().id;
  }

  async function addCard(shiftId: number, overrides: object = {}, cookie = frontDesk) {
    const response = await request("POST", `/api/shifts/${shiftId}/cards`, cookie, {
      clientId: crypto.randomUUID(),
      number: 1,
      familySize: 5,
      arrivalMethod: "East",
      intakeInitials: "AB",
      ...overrides,
    });
    expect(response.statusCode).toBe(201);
    return response.json();
  }

  describe("opening a shift", () => {
    it("tells connected stations that a shift opened", async () => {
      const socket = await stationSocket(app, distribution);
      const message = new Promise<string>((resolve) => {
        socket.once("message", (data) => resolve(messageText(data)));
      });

      const shiftId = await openShift("2026-11-07");

      expect(JSON.parse(await message)).toMatchObject({
        type: "shift",
        shift: { id: shiftId, status: "open" },
      });
      socket.terminate();
    });
  });

  describe("closing a shift", () => {
    it("lets distribution close a shift, which blocks further card entry", async () => {
      const shiftId = await openShift("2026-11-07");
      const response = await request("POST", `/api/shifts/${shiftId}/close`, distribution);
      expect(response.statusCode).toBe(200);
      expect(response.json().status).toBe("closed");

      const blocked = await request("POST", `/api/shifts/${shiftId}/cards`, frontDesk, {
        clientId: crypto.randomUUID(),
        number: 1,
        familySize: 5,
        arrivalMethod: "East",
      });
      expect(blocked.statusCode).toBe(409);
    });

    // A shift closes only when every card is resolved. See ADR 0040.
    it("refuses to close a shift with cards still waiting, naming them", async () => {
      const shiftId = await openShift("2026-11-07");
      await addCard(shiftId);
      await addCard(shiftId, { number: 2 });
      const response = await request("POST", `/api/shifts/${shiftId}/close`, distribution);
      expect(response.statusCode).toBe(409);
      expect(response.json().error).toBe(
        "Cards 1 and 2 are still waiting. Mark each distributed or left without food, then close the shift.",
      );
    });

    it("closes a shift once every card is distributed or left", async () => {
      const shiftId = await openShift("2026-11-07");
      const card = await addCard(shiftId);
      await request("PATCH", `/api/cards/${card.id}`, distribution, {
        revision: 1,
        status: "left",
      });
      const response = await request("POST", `/api/shifts/${shiftId}/close`, admin);
      expect(response.statusCode).toBe(200);
    });

    it("does not make a shift wait for a deleted card", async () => {
      const shiftId = await openShift("2026-11-07");
      const card = await addCard(shiftId);
      await request("DELETE", `/api/cards/${card.id}`, admin);
      const response = await request("POST", `/api/shifts/${shiftId}/close`, distribution);
      expect(response.statusCode).toBe(200);
    });

    it("refuses to reopen a shift while another is open, naming its day", async () => {
      const earlier = await openShift("2026-11-07");
      await request("POST", `/api/shifts/${earlier}/close`, admin);
      await openShift("2026-11-08");
      const response = await request("POST", `/api/admin/shifts/${earlier}/reopen`, admin);
      expect(response.statusCode).toBe(409);
      expect(response.json().error).toBe(
        "The shift of Sunday, November 8 is still open. Close it before reopening another.",
      );
    });

    it("lets an admin close a shift", async () => {
      const shiftId = await openShift("2026-11-07");
      const response = await request("POST", `/api/shifts/${shiftId}/close`, admin);
      expect(response.statusCode).toBe(200);
    });

    it("stops the front desk closing a shift", async () => {
      const shiftId = await openShift("2026-11-07");
      const response = await request("POST", `/api/shifts/${shiftId}/close`, frontDesk);
      expect(response.statusCode).toBe(403);
    });

    it("lets an admin reopen a closed shift", async () => {
      const shiftId = await openShift("2026-11-07");
      await request("POST", `/api/shifts/${shiftId}/close`, admin);
      const response = await request("POST", `/api/admin/shifts/${shiftId}/reopen`, admin);
      expect(response.statusCode).toBe(200);
      expect(response.json().status).toBe("open");
    });

    it("stops distribution reopening a shift", async () => {
      const shiftId = await openShift("2026-11-07");
      await request("POST", `/api/shifts/${shiftId}/close`, distribution);
      const response = await request("POST", `/api/admin/shifts/${shiftId}/reopen`, distribution);
      expect(response.statusCode).toBe(403);
    });

    it("returns 404 for an unknown shift", async () => {
      const response = await request("POST", "/api/shifts/999/close", admin);
      expect(response.statusCode).toBe(404);
    });

    it("tells connected stations that a shift closed", async () => {
      const shiftId = await openShift("2026-11-07");
      const socket = await stationSocket(app, frontDesk);
      const message = new Promise<string>((resolve) => {
        socket.once("message", (data) => resolve(messageText(data)));
      });

      await request("POST", `/api/shifts/${shiftId}/close`, distribution);

      expect(JSON.parse(await message)).toMatchObject({
        type: "shift",
        shift: { id: shiftId, status: "closed" },
      });
      socket.terminate();
    });
  });

  describe("reports", () => {
    it("is limited to admins", async () => {
      const url = "/api/admin/reports/totals?from=2026-11-01&to=2026-11-30";
      expect((await request("GET", url, distribution)).statusCode).toBe(403);
    });

    it.each(["totals", "shifts.csv", "cards.csv", "daily-recap.csv", "activity.csv"])(
      "rejects a range that ends before it starts, for %s",
      async (report) => {
        const url = `/api/admin/reports/${report}?from=2026-11-30&to=2026-11-01`;
        expect((await request("GET", url, admin)).statusCode).toBe(400);
      },
    );

    it("exports the daily recap as a CSV attachment", async () => {
      const shiftId = await openShift("2026-11-02");
      await addCard(shiftId, { tefapBags: 2 }, admin);
      db.prepare("UPDATE shift SET status = 'closed' WHERE id = ?").run(shiftId);
      const response = await request(
        "GET",
        "/api/admin/reports/daily-recap.csv?from=2026-11-01&to=2026-11-02",
        admin,
      );
      expect(response.statusCode).toBe(200);
      expect(response.headers["content-type"]).toContain("text/csv");
      expect(response.headers["content-disposition"]).toBe(
        'attachment; filename="daily-recap-2026-11-01-to-2026-11-02.csv"',
      );
      expect(response.body.split("\r\n").slice(2)).toEqual([
        "1,x,,,,,",
        "2,1,2,0,0,0,0",
        "Total,1,2,0,0.0,0,0",
        "",
      ]);
    });

    it("limits the daily recap to a year of days, so that a mistyped year is refused", async () => {
      const recap = (to: string) =>
        request("GET", `/api/admin/reports/daily-recap.csv?from=2028-01-01&to=${to}`, admin);
      expect((await recap("2028-12-31")).statusCode).toBe(200);
      expect((await recap("2029-01-01")).statusCode).toBe(400);
    });

    it("returns each shift in the range and combined totals", async () => {
      // Past shifts, each closed before the next opens (ADR 0040).
      const close = (id: number) =>
        db.prepare("UPDATE shift SET status = 'closed' WHERE id = ?").run(id);
      const first = await openShift("2026-11-07");
      await addCard(first, { tefapBags: 2 }, admin);
      close(first);
      const second = await openShift("2026-11-14");
      await addCard(second, { tefapBags: 1 }, admin);
      await addCard(second, { number: 2, tefapBags: 3 }, admin);
      close(second);
      const outside = await openShift("2026-12-01");
      await addCard(outside, { tefapBags: 9 }, admin);

      const response = await request(
        "GET",
        "/api/admin/reports/totals?from=2026-11-01&to=2026-11-30",
        admin,
      );
      expect(response.statusCode).toBe(200);
      const report = response.json();
      expect(report.shifts.map((s: { date: string }) => s.date)).toEqual([
        "2026-11-07",
        "2026-11-14",
      ]);
      expect(report.shifts[0].summary.families.total).toBe(1);
      expect(report.totals).toMatchObject({ families: { total: 3 }, tefapBags: 6 });
    });

    it("exports shift totals as a CSV attachment", async () => {
      const shiftId = await openShift("2026-11-07");
      await addCard(shiftId, { tefapBags: 2 }, admin);
      const response = await request(
        "GET",
        "/api/admin/reports/shifts.csv?from=2026-11-01&to=2026-11-30",
        admin,
      );
      expect(response.statusCode).toBe(200);
      expect(response.headers["content-type"]).toContain("text/csv");
      expect(response.headers["content-disposition"]).toContain("attachment");
      const [header, row] = response.body.split("\r\n");
      expect(header).toContain("date,status,families_total");
      expect(row).toContain("2026-11-07,open,1");
    });

    it("exports families who left without food in their own column", async () => {
      const shiftId = await openShift("2026-11-07");
      await addCard(shiftId);
      await addCard(shiftId, { number: 2 });
      db.prepare("UPDATE card SET status = 'left' WHERE number = 2").run();
      const response = await request(
        "GET",
        "/api/admin/reports/shifts.csv?from=2026-11-01&to=2026-11-30",
        admin,
      );
      const [header, row] = response.body.split("\r\n");
      expect(header).toContain(
        "families_total,families_cards,families_partners,families_left,weight_total",
      );
      expect(row).toMatch(/^2026-11-07,open,1,1,0,1,/);
    });

    // Last, so that a report read by column position keeps its columns. See ADR 0050.
    it("exports deleted cards in their own, last column, and not as families", async () => {
      const shiftId = await openShift("2026-11-07");
      await addCard(shiftId);
      const mistake = await addCard(shiftId, { number: 2 });
      await request("DELETE", `/api/cards/${mistake.id}`, admin);
      const response = await request(
        "GET",
        "/api/admin/reports/shifts.csv?from=2026-11-01&to=2026-11-30",
        admin,
      );
      const [header, row] = response.body.split("\r\n");
      expect(header).toMatch(/,distributed_without_weight,cards_deleted$/);
      expect(row).toMatch(/^2026-11-07,open,1,1,0,0,/);
      expect(row).toMatch(/,1$/);
    });

    it("keeps deleted cards in the cards CSV, marked as deleted", async () => {
      const shiftId = await openShift("2026-11-07");
      const mistake = await addCard(shiftId);
      await request("DELETE", `/api/cards/${mistake.id}`, admin);
      const response = await request(
        "GET",
        "/api/admin/reports/cards.csv?from=2026-11-01&to=2026-11-30",
        admin,
      );
      expect(response.body.split("\r\n")[1]).toContain(",deleted,");
    });

    it("exports cards as a CSV and guards free text against formulas", async () => {
      const shiftId = await openShift("2026-11-07");
      await addCard(shiftId, { other: "=HYPERLINK(1)" });
      const response = await request(
        "GET",
        "/api/admin/reports/cards.csv?from=2026-11-01&to=2026-11-30",
        admin,
      );
      expect(response.statusCode).toBe(200);
      expect(response.body.split("\r\n")[0]).toContain("date,card_number,family_size");
      expect(response.body).toContain("'=HYPERLINK(1)");
    });

    it("writes arrival methods out in full in the cards CSV", async () => {
      const shiftId = await openShift("2026-11-07");
      await addCard(shiftId, { arrivalMethod: "AC" });
      const response = await request(
        "GET",
        "/api/admin/reports/cards.csv?from=2026-11-01&to=2026-11-30",
        admin,
      );
      expect(response.body).toContain(",Around corner,");
      expect(response.body).not.toContain(",AC,");
    });

    // Extras are no longer recorded, so they have no columns. See ADR 0023.
    it("names carts and intake initials in the cards CSV", async () => {
      const shiftId = await openShift("2026-11-07");
      await addCard(shiftId, { intakeInitials: "jq" });
      const response = await request(
        "GET",
        "/api/admin/reports/cards.csv?from=2026-11-01&to=2026-11-30",
        admin,
      );
      const [header, row] = response.body.split("\r\n");
      expect(header).toMatch(/,cart_1,cart_2,cart_3,total_weight,other,intake_initials$/);
      expect(header).not.toContain("load_");
      expect(header).not.toContain("extras");
      expect(row).toMatch(/,JQ$/);
    });

    it("writes partner Families out by name in the cards CSV", async () => {
      const shiftId = await openShift("2026-11-07");
      const response = await request("POST", `/api/shifts/${shiftId}/cards`, distribution, {
        clientId: crypto.randomUUID(),
        number: 40,
        familySize: 2,
        arrivalMethod: "HH",
        loads: [12, null, null],
      });
      expect(response.statusCode).toBe(201);
      const csv = await request(
        "GET",
        "/api/admin/reports/cards.csv?from=2026-11-01&to=2026-11-30",
        admin,
      );
      expect(csv.body).toContain(",Helping Hands,");
    });

    it("limits CSV exports to admins", async () => {
      const url = "/api/admin/reports/cards.csv?from=2026-11-01&to=2026-11-30";
      expect((await request("GET", url, frontDesk)).statusCode).toBe(403);
    });
  });

  describe("accounts", () => {
    function signInAs(username: string, password: string) {
      return app.inject({ method: "POST", url: "/api/login", payload: { username, password } });
    }

    it("changes a role password, so the old one stops working", async () => {
      const response = await request("PUT", "/api/admin/accounts/front-desk/password", admin, {
        password: NEW_PASSWORD,
      });
      expect(response.statusCode).toBe(204);
      expect((await signInAs("front-desk", PASSWORD)).statusCode).toBe(401);
      expect((await signInAs("front-desk", NEW_PASSWORD)).statusCode).toBe(200);
    });

    it("ends existing sessions when a role password changes", async () => {
      await request("PUT", "/api/admin/accounts/front-desk/password", admin, {
        password: NEW_PASSWORD,
      });
      expect((await request("GET", "/api/me", frontDesk)).statusCode).toBe(401);
    });

    it("leaves other accounts signed in when a role password changes", async () => {
      await request("PUT", "/api/admin/accounts/front-desk/password", admin, {
        password: NEW_PASSWORD,
      });
      expect((await request("GET", "/api/me", distribution)).statusCode).toBe(200);
    });

    it("stops sending live updates to a station whose password changed", async () => {
      const shiftId = await openShift("2026-11-07");
      const socket = await stationSocket(app, frontDesk);
      const messages: string[] = [];
      socket.on("message", (data) => messages.push(messageText(data)));
      const closed = new Promise<void>((resolve) => socket.once("close", () => resolve()));

      await request("PUT", "/api/admin/accounts/front-desk/password", admin, {
        password: NEW_PASSWORD,
      });
      await request("POST", `/api/shifts/${shiftId}/close`, admin);
      await closed;

      expect(messages).toEqual([]);
    });

    it("disconnects a station straight away when its password changes", async () => {
      const socket = await stationSocket(app, frontDesk);
      const closed = new Promise<number>((resolve) => socket.once("close", resolve));

      await request("PUT", "/api/admin/accounts/front-desk/password", admin, {
        password: NEW_PASSWORD,
      });

      expect(await closed).toBe(4401);
    });

    it("rejects a short password", async () => {
      const response = await request("PUT", "/api/admin/accounts/front-desk/password", admin, {
        password: "short",
      });
      expect(response.statusCode).toBe(400);
    });

    it("returns 404 when changing the password of an unknown account", async () => {
      const response = await request("PUT", "/api/admin/accounts/nobody/password", admin, {
        password: NEW_PASSWORD,
      });
      expect(response.statusCode).toBe(404);
    });

    it("stops a station changing passwords", async () => {
      const response = await request("PUT", "/api/admin/accounts/pat/password", distribution, {
        password: NEW_PASSWORD,
      });
      expect(response.statusCode).toBe(403);
    });

    it.each(["front_desk", "distribution", "display", "admin"])(
      "adds an account with the %s role",
      async (role) => {
        const response = await request("POST", "/api/admin/accounts", admin, {
          username: "sam",
          password: NEW_PASSWORD,
          role,
        });
        expect(response.statusCode).toBe(201);
        expect(response.json()).toEqual({ username: "sam", role });
        const created = await signInAs("sam", NEW_PASSWORD);
        expect(created.json()).toEqual({ username: "sam", role });
      },
    );

    it("needs a role, and refuses one that does not exist", async () => {
      const body = { username: "sam", password: NEW_PASSWORD };
      expect((await request("POST", "/api/admin/accounts", admin, body)).statusCode).toBe(400);
      const unknown = await request("POST", "/api/admin/accounts", admin, {
        ...body,
        role: "owner",
      });
      expect(unknown.statusCode).toBe(400);
    });

    it("allows a second login for the same station role", async () => {
      const response = await request("POST", "/api/admin/accounts", admin, {
        username: "front-desk-2",
        password: NEW_PASSWORD,
        role: "front_desk",
      });
      expect(response.statusCode).toBe(201);
    });

    it("records who added which account, without the password", async () => {
      await request("POST", "/api/admin/accounts", admin, {
        username: "wall",
        password: NEW_PASSWORD,
        role: "display",
      });
      const [entry] = (await request("GET", "/api/admin/audit", admin)).json<
        { actor: string; action: string; detail: string }[]
      >();
      expect(entry).toMatchObject({ actor: "pat", action: "account.create" });
      expect(entry?.detail).toContain("display");
      expect(JSON.stringify(entry)).not.toContain(NEW_PASSWORD);
    });

    it("stops a station adding accounts", async () => {
      const response = await request("POST", "/api/admin/accounts", frontDesk, {
        username: "sam",
        password: NEW_PASSWORD,
        role: "admin",
      });
      expect(response.statusCode).toBe(403);
    });

    it("rejects a duplicate account", async () => {
      const response = await request("POST", "/api/admin/accounts", admin, {
        username: "PAT",
        password: NEW_PASSWORD,
        role: "admin",
      });
      expect(response.statusCode).toBe(409);
    });

    it("lists each account with whether it is turned off and has ever acted", async () => {
      await request("POST", `/api/shifts`, frontDesk, { date: "2026-11-07" });
      const response = await request("GET", "/api/admin/accounts", admin);
      expect(response.json()).toEqual([
        {
          username: "distribution",
          role: "distribution",
          disabled: false,
          used: false,
          connected: 0,
        },
        { username: "front-desk", role: "front_desk", disabled: false, used: true, connected: 0 },
        { username: "pat", role: "admin", disabled: false, used: false, connected: 0 },
      ]);
    });

    describe("devices connected now", () => {
      async function connected(username: string): Promise<number | undefined> {
        const accounts = (await request("GET", "/api/admin/accounts", admin)).json<
          { username: string; connected: number }[]
        >();
        return accounts.find((account) => account.username === username)?.connected;
      }

      it("counts each device signed in to a shared account", async () => {
        const first = await stationSocket(app, frontDesk);
        const second = await stationSocket(app, await signIn(app, "front-desk"));
        expect(await connected("front-desk")).toBe(2);
        expect(await connected("distribution")).toBe(0);
        first.terminate();
        second.terminate();
      });

      it("counts two tabs on one device once", async () => {
        const tabs = [await stationSocket(app, frontDesk), await stationSocket(app, frontDesk)];
        expect(await connected("front-desk")).toBe(1);
        for (const tab of tabs) tab.terminate();
      });

      it("counts the wall display", async () => {
        await createAccount(db, { username: "wall", password: PASSWORD, role: "display" });
        const socket = await stationSocket(app, await signIn(app, "wall"));
        expect(await connected("wall")).toBe(1);
        socket.terminate();
      });

      it("stops counting a device whose connection closes", async () => {
        const socket = await stationSocket(app, frontDesk);
        expect(await connected("front-desk")).toBe(1);
        socket.terminate();
        await expect.poll(() => connected("front-desk")).toBe(0);
      });

      it("stops counting a device signed out by a changed password", async () => {
        const socket = await stationSocket(app, frontDesk);
        expect(await connected("front-desk")).toBe(1);
        await request("PUT", "/api/admin/accounts/front-desk/password", admin, {
          password: NEW_PASSWORD,
        });
        expect(await connected("front-desk")).toBe(0);
        socket.terminate();
      });
    });

    it("removes another admin and ends their sessions", async () => {
      await createAccount(db, { username: "sam", password: PASSWORD, role: "admin" });
      const sam = await signIn(app, "sam");
      const response = await request("DELETE", "/api/admin/accounts/sam", admin);
      expect(response.statusCode).toBe(204);
      expect((await request("GET", "/api/me", sam)).statusCode).toBe(401);
    });

    it("stops an admin removing their own account", async () => {
      const response = await request("DELETE", "/api/admin/accounts/pat", admin);
      expect(response.statusCode).toBe(409);
    });

    it("removes a station login that has never acted", async () => {
      const response = await request("DELETE", "/api/admin/accounts/distribution", admin);
      expect(response.statusCode).toBe(204);
      expect((await request("GET", "/api/me", distribution)).statusCode).toBe(401);
    });

    it("keeps an account that has acted, so its name in the activity log stays its own", async () => {
      await openShift("2026-11-07");
      const response = await request("DELETE", "/api/admin/accounts/front-desk", admin);
      expect(response.statusCode).toBe(409);
      expect(response.json().error).toMatch(/turn it off instead/i);
      expect((await request("GET", "/api/me", frontDesk)).statusCode).toBe(200);
    });

    it("returns 404 when removing an unknown account", async () => {
      expect((await request("DELETE", "/api/admin/accounts/nobody", admin)).statusCode).toBe(404);
    });

    describe("turning an account off", () => {
      function turn(username: string, disabled: boolean, cookie = admin) {
        return request("PUT", `/api/admin/accounts/${username}/disabled`, cookie, { disabled });
      }

      it("signs out every device at once and refuses a new sign-in", async () => {
        const socket = await stationSocket(app, frontDesk);
        const closed = new Promise<number>((resolve) => socket.once("close", resolve));

        expect((await turn("front-desk", true)).statusCode).toBe(204);

        expect((await request("GET", "/api/me", frontDesk)).statusCode).toBe(401);
        expect(await closed).toBe(4401);
        const again = await signInAs("front-desk", PASSWORD);
        expect(again.statusCode).toBe(403);
      });

      it("leaves other accounts signed in", async () => {
        await turn("front-desk", true);
        expect((await request("GET", "/api/me", distribution)).statusCode).toBe(200);
      });

      it("turns the account back on with its password unchanged", async () => {
        await turn("front-desk", true);
        expect((await turn("front-desk", false)).statusCode).toBe(204);
        expect((await signInAs("front-desk", PASSWORD)).statusCode).toBe(200);
      });

      it("lets a password change while the account is off, then turns on with the new one", async () => {
        await turn("front-desk", true);
        await request("PUT", "/api/admin/accounts/front-desk/password", admin, {
          password: NEW_PASSWORD,
        });
        await turn("front-desk", false);
        expect((await signInAs("front-desk", PASSWORD)).statusCode).toBe(401);
        expect((await signInAs("front-desk", NEW_PASSWORD)).statusCode).toBe(200);
      });

      it("stops an admin turning off their own account", async () => {
        expect((await turn("pat", true)).statusCode).toBe(409);
        expect((await request("GET", "/api/me", admin)).statusCode).toBe(200);
      });

      it("turns off another admin", async () => {
        await createAccount(db, { username: "sam", password: PASSWORD, role: "admin" });
        const sam = await signIn(app, "sam");
        expect((await turn("sam", true)).statusCode).toBe(204);
        expect((await request("GET", "/api/me", sam)).statusCode).toBe(401);
      });

      it("returns 404 for an unknown account", async () => {
        expect((await turn("nobody", true)).statusCode).toBe(404);
      });

      it("needs a yes or no", async () => {
        const response = await request("PUT", "/api/admin/accounts/front-desk/disabled", admin, {});
        expect(response.statusCode).toBe(400);
      });

      it("stops a station turning accounts off", async () => {
        expect((await turn("pat", true, distribution)).statusCode).toBe(403);
      });

      it("shows in the account list, and is recorded in the activity log", async () => {
        await turn("front-desk", true);
        const accounts = (await request("GET", "/api/admin/accounts", admin)).json<
          { username: string; disabled: boolean }[]
        >();
        expect(accounts.find((a) => a.username === "front-desk")?.disabled).toBe(true);

        await turn("front-desk", false);
        const entries = (await request("GET", "/api/admin/audit", admin)).json<
          { actor: string; action: string; detail: string }[]
        >();
        expect(entries.slice(0, 2).map((e) => [e.actor, e.action])).toEqual([
          ["pat", "account.enable"],
          ["pat", "account.disable"],
        ]);
        expect(entries[0]?.detail).toContain("front-desk");
      });
    });
  });

  describe("audit log", () => {
    async function auditEntries() {
      const response = await request("GET", "/api/admin/audit", admin);
      expect(response.statusCode).toBe(200);
      return response.json<{ actor: string; action: string; detail: string }[]>();
    }

    it("is limited to admins", async () => {
      expect((await request("GET", "/api/admin/audit", distribution)).statusCode).toBe(403);
    });

    it("records which station made each card change, newest first", async () => {
      const shiftId = await openShift("2026-11-07");
      const card = await addCard(shiftId);
      await request("PATCH", `/api/cards/${card.id}`, distribution, {
        revision: 1,
        familySize: 2,
      });

      const entries = await auditEntries();
      expect(entries.map((e) => [e.actor, e.action]).slice(0, 3)).toEqual([
        ["distribution", "card.update"],
        ["front-desk", "card.create"],
        ["front-desk", "shift.open"],
      ]);
      expect(entries[0]?.detail).toContain("familySize");
    });

    it("records batches and shift closing", async () => {
      const shiftId = await openShift("2026-11-07");
      await request("POST", `/api/shifts/${shiftId}/returned-batches`, distribution, {
        clientId: crypto.randomUUID(),
        weight: 3,
      });
      await request("POST", `/api/shifts/${shiftId}/close`, distribution);
      const actions = (await auditEntries()).map((e) => e.action);
      expect(actions).toEqual(expect.arrayContaining(["returned.create", "shift.close"]));
    });

    it("records a password change without the password", async () => {
      await request("PUT", "/api/admin/accounts/front-desk/password", admin, {
        password: NEW_PASSWORD,
      });
      const [entry] = await auditEntries();
      expect(entry?.action).toBe("account.password");
      expect(entry?.actor).toBe("pat");
      expect(JSON.stringify(entry)).not.toContain(NEW_PASSWORD);
    });

    it("does not record a rejected change", async () => {
      await request("POST", "/api/shifts/999/close", admin);
      expect(await auditEntries()).toEqual([]);
    });

    describe("downloaded", () => {
      function record(at: string, action = "card.update", detail: object = {}) {
        recordAudit(db, { at: Date.parse(at), actor: "front-desk", action, detail });
      }

      async function download(from: string, to = from) {
        const local = await buildApp({
          db,
          cookieSecure: true,
          autoCloseTimeZone: "America/Phoenix",
        });
        try {
          const response = await local.inject({
            url: `/api/admin/reports/activity.csv?from=${from}&to=${to}`,
            headers: { cookie: admin },
          });
          expect(response.statusCode).toBe(200);
          expect(response.headers["content-disposition"]).toBe(
            `attachment; filename="activity-${from}-to-${to}.csv"`,
          );
          return response.body.trimEnd().split("\r\n");
        } finally {
          await local.close();
        }
      }

      it("holds every change of the day, oldest first", async () => {
        record("2026-12-28T15:57:11Z", "card.update", { number: 27, status: "confirmed" });
        for (let i = 0; i < 250; i += 1) record("2026-12-28T16:00:00Z");

        const lines = await download("2026-12-28");

        expect(lines).toHaveLength(252);
        expect(lines.slice(0, 2)).toEqual([
          "date,time,username,action,details",
          '2026-12-28,08:57:11,front-desk,card.update,"{""number"":27,""status"":""confirmed""}"',
        ]);
      });

      it("starts and ends each day at midnight where the food bank is", async () => {
        record("2026-12-28T06:59:59Z", "before");
        record("2026-12-28T07:00:00Z", "first");
        record("2026-12-30T06:59:59Z", "last");
        record("2026-12-30T07:00:00Z", "after");

        const lines = await download("2026-12-28", "2026-12-29");

        expect(lines.slice(1)).toEqual([
          "2026-12-28,00:00:00,front-desk,first,{}",
          "2026-12-29,23:59:59,front-desk,last,{}",
        ]);
      });
    });
  });
});
