import type { Database } from "better-sqlite3";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAccount } from "./accounts.js";
import { buildApp } from "./app.js";
import { openDatabase } from "./db.js";
import { messageText, PASSWORD, signIn, stationSocket } from "./test-support.js";

const DATE = "2026-11-07";
// A Family of 8: two TEFAP bags and two carts.
const DETAILS = {
  number: 1,
  familySize: 8,
  arrivalMethod: "East",
  seniorBox: true,
  cheese: false,
  other: "",
  intakeInitials: "AB",
};

// A Door Dash Family, entered by Distribution at the end of a shift. See ADR 0023.
const PARTNER_DETAILS = {
  number: 50,
  familySize: 8,
  arrivalMethod: "DD",
  seniorBox: false,
  cheese: false,
  loads: [10, 8, null],
};

describe("shift and card routes", () => {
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
    // During the shift's own day: Distribution may do more once it is over.
    app = await buildApp({ db, cookieSecure: true, now: () => Date.parse(`${DATE}T18:00:00Z`) });
    frontDesk = await signIn(app, "front-desk");
    distribution = await signIn(app, "distribution");
    admin = await signIn(app, "pat");
  });

  afterEach(async () => {
    await app.close();
    db.close();
  });

  function request(
    method: "GET" | "POST" | "PATCH" | "DELETE",
    url: string,
    cookie: string,
    payload?: object,
  ) {
    return app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });
  }

  async function openShift(): Promise<number> {
    const response = await request("POST", "/api/shifts", frontDesk, { date: DATE });
    expect(response.statusCode).toBe(201);
    return response.json().id;
  }

  async function addCard(shiftId: number, overrides: object = {}, cookie = frontDesk) {
    const response = await request("POST", `/api/shifts/${shiftId}/cards`, cookie, {
      clientId: crypto.randomUUID(),
      ...DETAILS,
      ...overrides,
    });
    expect(response.statusCode).toBe(201);
    return response.json();
  }

  function patchCard(id: number, cookie: string, payload: object) {
    return request("PATCH", `/api/cards/${id}`, cookie, payload);
  }

  // Each family is numbered as it is called, so the queue is in the order families were called,
  // not the order of their ticket numbers. See ADR 0032.
  describe("call order", () => {
    interface Moved {
      id: number;
      revision: number;
      calledOrder: number | null;
    }

    async function move(card: Moved, cookie: string, status: string): Promise<Moved> {
      const response = await patchCard(card.id, cookie, { revision: card.revision, status });
      expect(response.statusCode).toBe(200);
      return response.json();
    }

    it("numbers families in the order they are called, not by their card numbers", async () => {
      const shiftId = await openShift();
      const one = await addCard(shiftId, { number: 1 });
      const two = await addCard(shiftId, { number: 2 });
      const three = await addCard(shiftId, { number: 3 });
      expect(three.calledOrder).toBeNull();

      const calledThree = await move(three, frontDesk, "called");
      const calledOne = await move(one, frontDesk, "called");
      const calledTwo = await move(two, frontDesk, "called");

      expect([calledThree, calledOne, calledTwo].map((card) => card.calledOrder)).toEqual([
        1, 2, 3,
      ]);
    });

    it("keeps a family's place when the call is confirmed, and when that is undone", async () => {
      const shiftId = await openShift();
      const first = await addCard(shiftId, { number: 1 });
      const second = await addCard(shiftId, { number: 2 });
      const calledFirst = await move(first, frontDesk, "called");
      await move(second, frontDesk, "called");

      const confirmed = await move(calledFirst, distribution, "confirmed");
      const backToCalled = await move(confirmed, distribution, "called");

      expect(confirmed.calledOrder).toBe(1);
      expect(backToCalled.calledOrder).toBe(1);
    });

    it("forgets the place when the call is undone, and a second call goes to the back", async () => {
      const shiftId = await openShift();
      const first = await addCard(shiftId, { number: 1 });
      const second = await addCard(shiftId, { number: 2 });
      const calledFirst = await move(first, frontDesk, "called");
      await move(second, frontDesk, "called");

      const undone = await move(calledFirst, frontDesk, "entered");
      const calledAgain = await move(undone, frontDesk, "called");

      expect(undone.calledOrder).toBeNull();
      expect(calledAgain.calledOrder).toBe(3);
    });

    it("forgets the place when a family leaves without food, and when they come back", async () => {
      const shiftId = await openShift();
      const card = await addCard(shiftId);
      const called = await move(card, frontDesk, "called");

      const left = await move(called, distribution, "left");
      const returned = await move(left, distribution, "entered");

      expect(left.calledOrder).toBeNull();
      expect(returned.calledOrder).toBeNull();
    });

    it("counts again from one in each shift", async () => {
      const today = await openShift();
      const first = await move(await addCard(today), frontDesk, "called");
      // Only one shift is open at a time (ADR 0040).
      db.prepare("UPDATE shift SET status = 'closed' WHERE id = ?").run(today);
      const other = await request("POST", "/api/shifts", frontDesk, { date: "2026-11-08" });
      const elsewhere = await addCard(other.json().id);
      const second = await move(elsewhere, frontDesk, "called");

      expect([first.calledOrder, second.calledOrder]).toEqual([1, 1]);
    });

    it("leaves other changes to a called card alone", async () => {
      const shiftId = await openShift();
      const called = await move(await addCard(shiftId), frontDesk, "called");

      const edited = await patchCard(called.id, distribution, {
        revision: called.revision,
        familySize: 3,
      });

      expect(edited.json().calledOrder).toBe(1);
    });
  });

  describe("shifts", () => {
    it("requires a session to open a shift", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/shifts",
        payload: { date: DATE },
      });
      expect(response.statusCode).toBe(401);
    });

    it("allows only one shift per date", async () => {
      await openShift();
      const response = await request("POST", "/api/shifts", distribution, { date: DATE });
      expect(response.statusCode).toBe(409);
    });

    // One shift open at a time. See ADR 0040.
    it("refuses to open a shift while another is still open, naming its day", async () => {
      await openShift();
      const response = await request("POST", "/api/shifts", frontDesk, { date: "2026-11-08" });
      expect(response.statusCode).toBe(409);
      expect(response.json().error).toBe(
        "The shift of Saturday, November 7 is still open. Close it before opening another.",
      );
    });

    it("opens the next shift once the earlier one is closed", async () => {
      const shiftId = await openShift();
      db.prepare("UPDATE shift SET status = 'closed' WHERE id = ?").run(shiftId);
      const response = await request("POST", "/api/shifts", frontDesk, { date: "2026-11-08" });
      expect(response.statusCode).toBe(201);
    });

    it("answers an earlier shift still open when the date asked for has none", async () => {
      const shiftId = await openShift();
      const response = await request("GET", "/api/shifts?date=2026-11-08", distribution);
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ id: shiftId, date: DATE, status: "open" });
    });

    // An admin reopens it for a correction, whether or not today already has a shift. See #201.
    it("answers an earlier shift that is open before a closed one on the date asked for", async () => {
      const earlier = await openShift();
      const setStatus = db.prepare("UPDATE shift SET status = ? WHERE id = ?");
      setStatus.run("closed", earlier);
      const opened = await request("POST", "/api/shifts", frontDesk, { date: "2026-11-08" });
      const today = opened.json().id;
      const shown = async () =>
        (await request("GET", "/api/shifts?date=2026-11-08", distribution)).json().id;

      expect(await shown()).toBe(today);
      setStatus.run("closed", today);
      expect(await shown()).toBe(today);
      setStatus.run("open", earlier);
      expect(await shown()).toBe(earlier);
      setStatus.run("closed", earlier);
      expect(await shown()).toBe(today);
    });

    it("does not answer an earlier shift once it is closed", async () => {
      const shiftId = await openShift();
      db.prepare("UPDATE shift SET status = 'closed' WHERE id = ?").run(shiftId);
      const response = await request("GET", "/api/shifts?date=2026-11-08", distribution);
      expect(response.statusCode).toBe(404);
    });

    it("rejects an invalid date", async () => {
      const response = await request("POST", "/api/shifts", frontDesk, { date: "next tuesday" });
      expect(response.statusCode).toBe(400);
    });

    it("returns the shift and its cards for a date", async () => {
      const shiftId = await openShift();
      await addCard(shiftId);
      const response = await request("GET", `/api/shifts?date=${DATE}`, distribution);
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        id: shiftId,
        date: DATE,
        status: "open",
        cards: [{ number: 1, familySize: 8 }],
      });
    });

    it("returns 404 when a date has no shift", async () => {
      const response = await request("GET", `/api/shifts?date=${DATE}`, frontDesk);
      expect(response.statusCode).toBe(404);
    });
  });

  describe("entering a card", () => {
    it("creates a card at the entered status with TEFAP bags calculated", async () => {
      const card = await addCard(await openShift());
      expect(card).toMatchObject({
        number: 1,
        familySize: 8,
        arrivalMethod: "East",
        seniorBox: true,
        cheese: false,
        status: "entered",
        tefapBags: 2,
        tefapOverride: false,
        revision: 1,
      });
    });

    it("keeps a TEFAP override when an admin gives one", async () => {
      const card = await addCard(await openShift(), { tefapBags: 0 }, admin);
      expect(card).toMatchObject({ tefapBags: 0, tefapOverride: true });
    });

    it("refuses a TEFAP override from the front desk", async () => {
      const shiftId = await openShift();
      const response = await request("POST", `/api/shifts/${shiftId}/cards`, frontDesk, {
        clientId: crypto.randomUUID(),
        ...DETAILS,
        tefapBags: 0,
      });
      expect(response.statusCode).toBe(403);
      expect(response.json().error).toBe("Only an admin can set the TEFAP bags");
    });

    it("rejects a duplicate card number within a shift", async () => {
      const shiftId = await openShift();
      await addCard(shiftId);
      const response = await request("POST", `/api/shifts/${shiftId}/cards`, frontDesk, {
        clientId: crypto.randomUUID(),
        ...DETAILS,
      });
      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({
        error: "That card number is already in use",
        reason: "number-taken",
      });
    });

    // The server gives out the numbers, so several front desks never pick the same one. See
    // ADR 0049.
    describe("a card sent without a number", () => {
      it("gets 1 as the first card of a shift", async () => {
        const card = await addCard(await openShift(), { number: undefined });
        expect(card.number).toBe(1);
      });

      it("gets one above the highest number in the shift", async () => {
        const shiftId = await openShift();
        await addCard(shiftId, { number: 7 });
        const card = await addCard(shiftId, { number: undefined });
        expect(card.number).toBe(8);
      });

      it("counts partner cards, which draw from the same stack", async () => {
        const shiftId = await openShift();
        await addCard(shiftId, { number: 3 });
        const response = await request("POST", `/api/shifts/${shiftId}/cards`, distribution, {
          clientId: crypto.randomUUID(),
          ...PARTNER_DETAILS,
          number: undefined,
        });
        expect(response.statusCode).toBe(201);
        expect(response.json().number).toBe(4);
      });

      it("gives requests sent at the same moment different numbers", async () => {
        const shiftId = await openShift();
        const responses = await Promise.all(
          Array.from({ length: 5 }, () =>
            request("POST", `/api/shifts/${shiftId}/cards`, frontDesk, {
              clientId: crypto.randomUUID(),
              ...DETAILS,
              number: undefined,
            }),
          ),
        );
        expect(responses.map((response) => response.statusCode)).toEqual([201, 201, 201, 201, 201]);
        expect(responses.map((response) => response.json().number).sort((a, b) => a - b)).toEqual([
          1, 2, 3, 4, 5,
        ]);
      });

      it("keeps the first number when the request is retried", async () => {
        const shiftId = await openShift();
        const payload = { clientId: crypto.randomUUID(), ...DETAILS, number: undefined };
        const first = await request("POST", `/api/shifts/${shiftId}/cards`, frontDesk, payload);
        await addCard(shiftId, { number: undefined });
        const retry = await request("POST", `/api/shifts/${shiftId}/cards`, frontDesk, payload);

        expect(retry.statusCode).toBe(200);
        expect(retry.json().number).toBe(first.json().number);
      });

      it("goes above a number a desk typed while it was offline", async () => {
        const shiftId = await openShift();
        await addCard(shiftId, { number: 40 });
        expect((await addCard(shiftId, { number: undefined })).number).toBe(41);
      });
    });

    it("rejects a card number above the cap when a card is edited", async () => {
      const card = await addCard(await openShift());
      const response = await patchCard(card.id, admin, { revision: 1, number: 10000 });
      expect(response.statusCode).toBe(400);
    });

    it("allows the same card number on a different shift", async () => {
      const first = await openShift();
      await addCard(first);
      db.prepare("UPDATE shift SET status = 'closed' WHERE id = ?").run(first);
      const other = await request("POST", "/api/shifts", frontDesk, { date: "2026-11-14" });
      const card = await addCard(other.json().id);
      expect(card.number).toBe(1);
    });

    it("treats a repeated clientId as a safe retry", async () => {
      const shiftId = await openShift();
      const payload = { clientId: crypto.randomUUID(), ...DETAILS };
      const first = await request("POST", `/api/shifts/${shiftId}/cards`, frontDesk, payload);
      const retry = await request("POST", `/api/shifts/${shiftId}/cards`, frontDesk, payload);
      expect(retry.statusCode).toBe(200);
      expect(retry.json().id).toBe(first.json().id);
      expect(db.prepare("SELECT COUNT(*) AS n FROM card").get()).toEqual({ n: 1 });
    });

    it("refuses cheese without a senior box", async () => {
      const shiftId = await openShift();
      const response = await request("POST", `/api/shifts/${shiftId}/cards`, frontDesk, {
        clientId: crypto.randomUUID(),
        ...DETAILS,
        seniorBox: false,
        cheese: true,
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().error).toBe("Cheese comes only with a senior box");
    });

    it("refuses a correction that leaves cheese without a senior box", async () => {
      const card = await addCard(await openShift(), { seniorBox: true, cheese: true });
      const response = await patchCard(card.id, distribution, { revision: 1, seniorBox: false });
      expect(response.statusCode).toBe(400);
      expect(response.json().error).toBe("Cheese comes only with a senior box");
    });

    it("saves Other as the location or transport with its description", async () => {
      const card = await addCard(await openShift(), {
        arrivalMethod: "Other",
        other: "Dropped off by a neighbor",
      });
      expect(card).toMatchObject({ arrivalMethod: "Other", other: "Dropped off by a neighbor" });
    });

    it("refuses Other as the location or transport with nothing in the Other box", async () => {
      const shiftId = await openShift();
      const response = await request("POST", `/api/shifts/${shiftId}/cards`, frontDesk, {
        clientId: crypto.randomUUID(),
        ...DETAILS,
        arrivalMethod: "Other",
        other: "  ",
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().error).toBe(
        "Describe the Family's location or transport in Note for distribution",
      );
      expect(db.prepare("SELECT COUNT(*) AS n FROM card").get()).toEqual({ n: 0 });
    });

    it("refuses a change to Other while the Other box is empty", async () => {
      const card = await addCard(await openShift());
      const response = await patchCard(card.id, distribution, {
        revision: 1,
        arrivalMethod: "Other",
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().error).toBe(
        "Describe the Family's location or transport in Note for distribution",
      );
    });

    it("refuses clearing the Other box of a card with Other as its location", async () => {
      const card = await addCard(await openShift(), { arrivalMethod: "Other", other: "Taxi" });
      const response = await patchCard(card.id, distribution, { revision: 1, other: "" });
      expect(response.statusCode).toBe(400);
      expect(response.json().error).toBe(
        "Describe the Family's location or transport in Note for distribution",
      );
    });

    it("lets a card change to Other along with its description", async () => {
      const card = await addCard(await openShift());
      const response = await patchCard(card.id, distribution, {
        revision: 1,
        arrivalMethod: "Other",
        other: "Taxi",
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ arrivalMethod: "Other", other: "Taxi" });
    });

    it("stops distribution from entering a card", async () => {
      const shiftId = await openShift();
      const response = await request("POST", `/api/shifts/${shiftId}/cards`, distribution, {
        clientId: crypto.randomUUID(),
        ...DETAILS,
      });
      expect(response.statusCode).toBe(403);
    });

    it.each([
      ["a family of zero", { familySize: 0 }],
      ["a card number of zero", { number: 0 }],
      ["a card number above the cap", { number: 10000 }],
      ["an unknown arrival method", { arrivalMethod: "Helicopter" }],
      ["a partner Family without initials", { arrivalMethod: "DD", intakeInitials: undefined }],
      ["a Door Dash Family with a Senior Box", { arrivalMethod: "DD", seniorBox: true }],
    ])("rejects %s", async (_name, overrides) => {
      const shiftId = await openShift();
      const response = await request("POST", `/api/shifts/${shiftId}/cards`, frontDesk, {
        clientId: crypto.randomUUID(),
        ...DETAILS,
        ...overrides,
      });
      expect(response.statusCode).toBe(400);
    });

    it("rejects a card on a closed shift", async () => {
      const shiftId = await openShift();
      db.prepare("UPDATE shift SET status = 'closed' WHERE id = ?").run(shiftId);
      const response = await request("POST", `/api/shifts/${shiftId}/cards`, frontDesk, {
        clientId: crypto.randomUUID(),
        ...DETAILS,
      });
      expect(response.statusCode).toBe(409);
    });

    it("says which login entered each card, with that login's own color, whoever changes it later", async () => {
      await createAccount(db, { username: "desk-2", password: PASSWORD, role: "front_desk" });
      const second = await signIn(app, "desk-2");
      const shiftId = await openShift();
      const one = await addCard(shiftId);
      const two = await addCard(shiftId, { number: 2 }, second);
      expect(one.enteredBy).toEqual({ login: "front-desk", color: 0 });
      // The admin's account is older, so it has the color between them.
      expect(two.enteredBy).toEqual({ login: "desk-2", color: 2 });

      const called = await patchCard(one.id, second, { revision: 1, status: "called" });
      expect(called.json().enteredBy).toEqual(one.enteredBy);
      const { cards } = (await request("GET", `/api/shifts?date=${DATE}`, second)).json();
      expect(cards.map((card: { enteredBy: unknown }) => card.enteredBy)).toEqual([
        one.enteredBy,
        two.enteredBy,
      ]);
    });

    it("starts the colors again after the last one", async () => {
      for (const number of [2, 3, 4, 5, 6]) {
        // One at a time, because the color follows the order the accounts were made in.
        // oxlint-disable-next-line no-await-in-loop
        await createAccount(db, {
          username: `desk-${number}`,
          password: PASSWORD,
          role: "front_desk",
        });
      }
      const card = await addCard(await openShift(), {}, await signIn(app, "desk-6"));
      expect(card.enteredBy).toEqual({ login: "desk-6", color: 0 });
    });

    it("stores the intake operator's initials in capitals", async () => {
      const card = await addCard(await openShift(), { intakeInitials: "jq" });
      expect(card.intakeInitials).toBe("JQ");
    });

    it.each([
      ["no initials", { intakeInitials: undefined }],
      ["one letter", { intakeInitials: "A" }],
      ["five letters", { intakeInitials: "ABCDE" }],
      ["a digit", { intakeInitials: "A1" }],
    ])("rejects a card with %s", async (_name, overrides) => {
      const shiftId = await openShift();
      const response = await request("POST", `/api/shifts/${shiftId}/cards`, frontDesk, {
        clientId: crypto.randomUUID(),
        ...DETAILS,
        ...overrides,
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().error).toBe("The intake operator's initials must be 2 to 4 letters");
    });

    it("starts a walk-in card at the entered status whatever status is sent", async () => {
      const card = await addCard(await openShift(), { status: "distributed" });
      expect(card.status).toBe("entered");
    });

    // Extras are a reminder on Distribution's queue card, not a record. See ADR 0023.
    it("keeps no extras on a card", async () => {
      const card = await addCard(await openShift());
      expect(card).not.toHaveProperty("extrasAdded");
      expect(card).not.toHaveProperty("extrasNote");
    });

    // A write queued on a device still running an older version may carry them.
    it("accepts and drops extras sent by an older version", async () => {
      const card = await addCard(await openShift(), { extrasAdded: true, extrasNote: "Deli" });
      expect(card).not.toHaveProperty("extrasAdded");
      expect(card).not.toHaveProperty("extrasNote");
    });
  });

  describe("entering a Door Dash or Helping Hands Family", () => {
    function addPartnerCard(shiftId: number, cookie: string, overrides: object = {}) {
      return request("POST", `/api/shifts/${shiftId}/cards`, cookie, {
        clientId: crypto.randomUUID(),
        ...PARTNER_DETAILS,
        ...overrides,
      });
    }

    it("lets distribution enter one, already distributed, with its cart weights", async () => {
      const response = await addPartnerCard(await openShift(), distribution);
      expect(response.statusCode).toBe(201);
      expect(response.json()).toMatchObject({
        number: 50,
        arrivalMethod: "DD",
        status: "distributed",
        tefapBags: 2,
        loads: [10, 8, null],
        totalWeight: 18,
        intakeInitials: null,
      });
    });

    it("refuses TEFAP bags set by hand from distribution, but not from an admin", async () => {
      const shiftId = await openShift();
      const refused = await addPartnerCard(shiftId, distribution, { tefapBags: 0 });
      expect(refused.statusCode).toBe(403);
      expect(refused.json().error).toBe("Only an admin can set the TEFAP bags");
      const allowed = await addPartnerCard(shiftId, admin, { tefapBags: 0 });
      expect(allowed.statusCode).toBe(201);
      expect(allowed.json()).toMatchObject({ tefapBags: 0, tefapOverride: true });
    });

    it("lets an admin enter one too", async () => {
      const response = await addPartnerCard(await openShift(), admin, { arrivalMethod: "HH" });
      expect(response.statusCode).toBe(201);
    });

    it("draws its number from the same card stack as walk-in Families", async () => {
      const shiftId = await openShift();
      await addCard(shiftId, { number: 50 });
      const response = await addPartnerCard(shiftId, distribution);
      expect(response.statusCode).toBe(409);
    });

    it("refuses a weight for a cart the Family does not get", async () => {
      const response = await addPartnerCard(await openShift(), distribution, {
        familySize: 3,
        loads: [5, 5, null],
      });
      expect(response.statusCode).toBe(400);
    });

    it("refuses one with a cart not weighed", async () => {
      const response = await addPartnerCard(await openShift(), distribution, {
        loads: [10, null, null],
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().error).toBe("Weigh cart 2, then add the partner Family");
    });

    it("queues one the front desk enters, until distribution weighs and serves it", async () => {
      const card = await addCard(await openShift(), {
        arrivalMethod: "HH",
        seniorBox: false,
        familySize: 3,
      });
      expect(card).toMatchObject({ status: "entered", arrivalMethod: "HH", intakeInitials: "AB" });
      await patchCard(card.id, frontDesk, { revision: 1, status: "called" });
      await patchCard(card.id, distribution, { revision: 2, status: "confirmed" });
      const early = await patchCard(card.id, distribution, { revision: 3, status: "distributed" });
      expect(early.json().error).toBe("Weigh cart 1, then mark the Family distributed");
      const served = await patchCard(card.id, distribution, {
        revision: 3,
        status: "distributed",
        loads: [12, null, null],
      });
      expect(served.statusCode).toBe(200);
      expect(served.json()).toMatchObject({ status: "distributed", totalWeight: 12 });
    });

    it("refuses intake initials from distribution, which has none to give", async () => {
      const response = await addPartnerCard(await openShift(), distribution, {
        intakeInitials: "AB",
      });
      expect(response.statusCode).toBe(400);
    });

    it("refuses a Senior Box for a Door Dash Family, but not for Helping Hands", async () => {
      const shiftId = await openShift();
      const doorDash = await addPartnerCard(shiftId, distribution, { seniorBox: true });
      expect(doorDash.statusCode).toBe(400);
      expect(doorDash.json().error).toBe("Door Dash Families don't get a Senior Box");
      const helpingHands = await addPartnerCard(shiftId, distribution, {
        arrivalMethod: "HH",
        seniorBox: true,
        cheese: true,
      });
      expect(helpingHands.statusCode).toBe(201);
    });

    it("refuses a correction that gives a Door Dash Family a Senior Box", async () => {
      const shiftId = await openShift();
      const doorDash = (await addPartnerCard(shiftId, distribution)).json();
      const boxed = await patchCard(doorDash.id, distribution, { revision: 1, seniorBox: true });
      expect(boxed.statusCode).toBe(400);
      expect(boxed.json().error).toBe("Door Dash Families don't get a Senior Box");

      const helpingHands = (
        await addPartnerCard(shiftId, distribution, {
          number: 51,
          arrivalMethod: "HH",
          seniorBox: true,
        })
      ).json();
      const switched = await patchCard(helpingHands.id, distribution, {
        revision: 1,
        arrivalMethod: "DD",
      });
      expect(switched.statusCode).toBe(400);
      expect(switched.json().error).toBe("Door Dash Families don't get a Senior Box");
    });
  });

  describe("updating a card", () => {
    it("lets distribution correct details and increases the revision", async () => {
      const card = await addCard(await openShift());
      const response = await patchCard(card.id, distribution, { revision: 1, familySize: 9 });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ familySize: 9, tefapBags: 3, revision: 2 });
    });

    it("does not recalculate TEFAP bags over an override", async () => {
      const card = await addCard(await openShift(), { tefapBags: 0 }, admin);
      const response = await patchCard(card.id, distribution, { revision: 1, familySize: 9 });
      expect(response.json()).toMatchObject({ tefapBags: 0, tefapOverride: true });
    });

    it("returns to the size rule when an admin clears a TEFAP override", async () => {
      const card = await addCard(await openShift(), { tefapBags: 0 }, admin);
      const response = await patchCard(card.id, admin, {
        revision: 1,
        familySize: 9,
        tefapBags: null,
      });
      expect(response.json()).toMatchObject({ tefapBags: 3, tefapOverride: false });
    });

    it.each([0, null])("refuses TEFAP bags of %s from either station", async (tefapBags) => {
      const card = await addCard(await openShift());
      for (const station of [frontDesk, distribution]) {
        const response = await patchCard(card.id, station, { revision: 1, tefapBags });
        expect(response.statusCode).toBe(403);
        expect(response.json().error).toBe("Only an admin can set the TEFAP bags");
      }
    });

    it("lets the front desk and an admin correct the card number, but not distribution", async () => {
      const card = await addCard(await openShift());
      const refused = await patchCard(card.id, distribution, { revision: 1, number: 7 });
      expect(refused.statusCode).toBe(403);
      expect(refused.json().error).toBe("Only the front desk can change the card number");
      const byFrontDesk = await patchCard(card.id, frontDesk, { revision: 1, number: 7 });
      expect(byFrontDesk.json()).toMatchObject({ number: 7, revision: 2 });
      const byAdmin = await patchCard(card.id, admin, { revision: 2, number: 8 });
      expect(byAdmin.json()).toMatchObject({ number: 8, revision: 3 });
    });

    it("rejects a stale write and returns the current card", async () => {
      const card = await addCard(await openShift());
      await patchCard(card.id, distribution, { revision: 1, familySize: 2 });
      const stale = await patchCard(card.id, frontDesk, { revision: 1, familySize: 3 });
      expect(stale.statusCode).toBe(409);
      expect(stale.json().card).toMatchObject({ familySize: 2, revision: 2 });
    });

    describe("a change sent again because its reply was lost", () => {
      const confirm = { revision: 2, status: "confirmed", writeId: "w1" };

      async function calledCard() {
        const card = await addCard(await openShift());
        await patchCard(card.id, frontDesk, { revision: 1, status: "called" });
        return card;
      }
      const entries = () =>
        db.prepare("SELECT detail FROM audit_log WHERE action = 'card.update'").all() as {
          detail: string;
        }[];

      it("is answered with the saved card, and is not logged twice", async () => {
        const card = await calledCard();
        const first = await patchCard(card.id, distribution, confirm);
        const again = await patchCard(card.id, distribution, confirm);
        expect(again.statusCode).toBe(200);
        expect(again.json()).toEqual(first.json());
        expect(entries()).toHaveLength(2);
        expect(entries()[1]?.detail).not.toContain("w1");
      });

      it("is answered even if the shift closed in the meantime", async () => {
        const card = await calledCard();
        const left = { revision: 2, status: "left", writeId: "w1" };
        await patchCard(card.id, distribution, left);
        const closed = await request("POST", `/api/shifts/${card.shiftId}/close`, distribution);
        expect(closed.statusCode).toBe(200);
        expect((await patchCard(card.id, distribution, left)).statusCode).toBe(200);
      });

      // Both may be about to pack for this Family, so the second must be told.
      it("is not confused with the same change from another station", async () => {
        const card = await calledCard();
        await patchCard(card.id, distribution, confirm);
        const other = await patchCard(card.id, distribution, { ...confirm, writeId: "w2" });
        expect(other.statusCode).toBe(409);
      });

      it("is refused once the card has changed again", async () => {
        const card = await calledCard();
        await patchCard(card.id, distribution, confirm);
        await patchCard(card.id, distribution, { revision: 3, familySize: 2 });
        expect((await patchCard(card.id, distribution, confirm)).statusCode).toBe(409);
      });

      it("is refused once an admin has deleted the card", async () => {
        const card = await calledCard();
        await patchCard(card.id, distribution, confirm);
        await request("DELETE", `/api/cards/${card.id}`, admin);
        expect((await patchCard(card.id, distribution, confirm)).statusCode).toBe(409);
      });
    });

    it("logs only the changes it makes, not fields it does not accept", async () => {
      const card = await addCard(await openShift());
      const response = await patchCard(card.id, distribution, {
        revision: 1,
        familySize: 2,
        calledOrder: 9,
      });
      expect(response.statusCode).toBe(200);
      const { detail } = db
        .prepare("SELECT detail FROM audit_log WHERE action = 'card.update'")
        .get() as { detail: string };
      expect(JSON.parse(detail).changes).toEqual({ familySize: 2 });
    });

    it("requires a revision", async () => {
      const card = await addCard(await openShift());
      const response = await patchCard(card.id, distribution, { familySize: 2 });
      expect(response.statusCode).toBe(400);
    });

    it("moves a card through the full path", async () => {
      const card = await addCard(await openShift());
      const called = await patchCard(card.id, frontDesk, { revision: 1, status: "called" });
      const confirmed = await patchCard(card.id, distribution, {
        revision: 2,
        status: "confirmed",
      });
      const done = await patchCard(card.id, distribution, {
        revision: 3,
        status: "distributed",
        loads: [9, 8, null],
      });
      expect(called.json().status).toBe("called");
      expect(confirmed.json().status).toBe("confirmed");
      expect(done.json().status).toBe("distributed");
    });

    // Every cart the Family gets is weighed at more than 0 lb first. See ADR 0039.
    describe("weighing before distributing", () => {
      async function confirmedCard(overrides: object = {}) {
        const card = await addCard(await openShift(), overrides);
        await patchCard(card.id, frontDesk, { revision: 1, status: "called" });
        await patchCard(card.id, distribution, { revision: 2, status: "confirmed" });
        return card;
      }

      it("refuses to mark a Family distributed before every cart is weighed", async () => {
        const card = await confirmedCard();
        await patchCard(card.id, distribution, { revision: 3, loads: [9, null, null] });
        const response = await patchCard(card.id, distribution, {
          revision: 4,
          status: "distributed",
        });
        expect(response.statusCode).toBe(400);
        expect(response.json().error).toBe("Weigh cart 2, then mark the Family distributed");
      });

      it("names every cart still to weigh", async () => {
        const card = await confirmedCard({ familySize: 12 });
        const response = await patchCard(card.id, distribution, {
          revision: 3,
          status: "distributed",
        });
        expect(response.json().error).toBe(
          "Weigh carts 1, 2 and 3, then mark the Family distributed",
        );
      });

      it("keeps the weights of a Family already distributed", async () => {
        const card = await confirmedCard();
        await patchCard(card.id, distribution, {
          revision: 3,
          status: "distributed",
          loads: [9, 8, null],
        });
        const response = await patchCard(card.id, distribution, {
          revision: 4,
          loads: [9, null, null],
        });
        expect(response.statusCode).toBe(400);
      });

      it("lets a weight be cleared once the Family is no longer distributed", async () => {
        const card = await confirmedCard();
        const response = await patchCard(card.id, distribution, {
          revision: 3,
          loads: [9, null, null],
        });
        expect(response.statusCode).toBe(200);
      });
    });

    it("rejects a status change the role may not make", async () => {
      const card = await addCard(await openShift());
      const response = await patchCard(card.id, distribution, { revision: 1, status: "called" });
      expect(response.statusCode).toBe(403);
    });

    describe("calling back from distribution", () => {
      // 5pm in Phoenix on the shift's day, when it is already the next day in UTC.
      const SAME_DAY = Date.parse("2026-11-08T00:00:00Z");
      const NEXT_DAY = Date.parse("2026-11-08T15:00:00Z");

      async function callBackAt(instant: number) {
        const { id } = await addCard(await openShift());
        const later = await buildApp({
          db,
          cookieSecure: true,
          now: () => instant,
          autoCloseTimeZone: "America/Phoenix",
        });
        try {
          return await later.inject({
            method: "PATCH",
            url: `/api/cards/${id}`,
            headers: { cookie: await signIn(later, "distribution") },
            payload: { revision: 1, status: "called" },
          });
        } finally {
          await later.close();
        }
      }

      it("is refused during the shift's own day, by the food bank's clock", async () => {
        expect((await callBackAt(SAME_DAY)).statusCode).toBe(403);
      });

      it("is allowed once that day is over, so that the card can be finished", async () => {
        const response = await callBackAt(NEXT_DAY);
        expect(response.statusCode).toBe(200);
        expect(response.json()).toMatchObject({ status: "called", calledOrder: 1 });
      });
    });

    it("rejects a skipped step even for an admin", async () => {
      const card = await addCard(await openShift());
      const response = await patchCard(card.id, admin, {
        revision: 1,
        status: "distributed",
        loads: [9, 8, null],
      });
      expect(response.statusCode).toBe(403);
    });

    it("lets distribution record up to three load weights", async () => {
      const card = await addCard(await openShift());
      const response = await patchCard(card.id, distribution, {
        revision: 1,
        loads: [12.5, 8, null],
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ loads: [12.5, 8, null], totalWeight: 20.5 });
    });

    it("refuses a weight for a cart the Family does not get", async () => {
      const card = await addCard(await openShift(), { familySize: 4 });
      const response = await patchCard(card.id, distribution, {
        revision: 1,
        loads: [12, 3, null],
      });
      expect(response.statusCode).toBe(400);
    });

    // Carts follow the Family's size, not its TEFAP bags. See ADR 0045.
    describe("carts by family size", () => {
      it.each([
        [6, [9, null, null]],
        [8, [9, 8, null]],
        [12, [9, 8, 7]],
      ])("takes a weight for each cart of a Family of %i", async (familySize, loads) => {
        const card = await addCard(await openShift(), { familySize });
        const response = await patchCard(card.id, distribution, { revision: 1, loads });
        expect(response.statusCode).toBe(200);
      });

      it.each([
        [6, [9, 8, null], "This Family gets 1 cart, so only one weight can be recorded"],
        [8, [9, 8, 7], "This Family gets 2 carts, so only 2 weights can be recorded"],
      ])("refuses one weight more for a Family of %i", async (familySize, loads, error) => {
        const card = await addCard(await openShift(), { familySize });
        const response = await patchCard(card.id, distribution, { revision: 1, loads });
        expect(response.statusCode).toBe(400);
        expect(response.json().error).toBe(error);
      });

      it("ignores TEFAP bags set by hand when counting carts", async () => {
        const card = await addCard(await openShift(), { familySize: 4, tefapBags: 3 }, admin);
        const response = await patchCard(card.id, distribution, {
          revision: 1,
          loads: [9, 8, null],
        });
        expect(response.statusCode).toBe(400);
        expect(response.json().error).toBe(
          "This Family gets 1 cart, so only one weight can be recorded",
        );
      });

      it("counts carts by the size a correction gives", async () => {
        const card = await addCard(await openShift(), { familySize: 7 });
        const response = await patchCard(card.id, distribution, {
          revision: 1,
          familySize: 8,
          loads: [9, 8, null],
        });
        expect(response.statusCode).toBe(200);
      });

      it("refuses a partner Family of 6 with a second cart weight", async () => {
        const response = await request("POST", `/api/shifts/${await openShift()}/cards`, admin, {
          clientId: crypto.randomUUID(),
          ...PARTNER_DETAILS,
          familySize: 6,
          loads: [10, 8, null],
        });
        expect(response.statusCode).toBe(400);
      });
    });

    // A weight records what left the building, so only someone changing it may change it. See the
    // amendment to ADR 0045.
    describe("a weight for a cart the corrected Family no longer gets", () => {
      async function correctedToThree() {
        const card = await addCard(await openShift(), { familySize: 8 });
        await patchCard(card.id, distribution, { revision: 1, loads: [68, 94, null] });
        const response = await patchCard(card.id, distribution, { revision: 2, familySize: 3 });
        return { id: card.id, response };
      }

      it("is kept", async () => {
        const { response } = await correctedToThree();
        expect(response.statusCode).toBe(200);
        expect(response.json()).toMatchObject({
          familySize: 3,
          loads: [68, 94, null],
          totalWeight: 162,
        });
      });

      it("can be corrected or cleared, and not entered again", async () => {
        const { id } = await correctedToThree();
        const changed = await patchCard(id, distribution, { revision: 3, loads: [68, 90, null] });
        expect(changed.json()).toMatchObject({ loads: [68, 90, null] });
        const cleared = await patchCard(id, distribution, { revision: 4, loads: [68, null, null] });
        expect(cleared.json()).toMatchObject({ loads: [68, null, null] });
        const again = await patchCard(id, distribution, { revision: 5, loads: [68, 94, null] });
        expect(again.statusCode).toBe(400);
      });

      it("does not let a weight in for a further cart", async () => {
        const { id } = await correctedToThree();
        const response = await patchCard(id, distribution, { revision: 3, loads: [68, 94, 5] });
        expect(response.statusCode).toBe(400);
      });
    });

    // A write queued on a device still running an older version may carry them.
    it("accepts and drops extras sent by an older version", async () => {
      const card = await addCard(await openShift());
      const response = await patchCard(card.id, distribution, {
        revision: 1,
        loads: [9, null, null],
        extrasAdded: true,
        extrasNote: "x".repeat(201),
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ loads: [9, null, null], revision: 2 });
      expect(response.json()).not.toHaveProperty("extrasAdded");
    });

    it("changes a card to and from a partner Family until the Family is served", async () => {
      const card = await addCard(await openShift(), { seniorBox: false, familySize: 3 });
      const toPartner = await patchCard(card.id, frontDesk, { revision: 1, arrivalMethod: "DD" });
      expect(toPartner.statusCode).toBe(200);
      await patchCard(card.id, frontDesk, { revision: 2, status: "called" });
      const back = await patchCard(card.id, distribution, { revision: 3, arrivalMethod: "Bus" });
      expect(back.statusCode).toBe(200);
      await patchCard(card.id, distribution, { revision: 4, status: "confirmed" });
      await patchCard(card.id, distribution, {
        revision: 5,
        status: "distributed",
        loads: [9, null, null],
      });
      const late = await patchCard(card.id, distribution, {
        revision: 6,
        status: "confirmed",
        arrivalMethod: "DD",
      });
      expect(late.statusCode).toBe(400);
      expect(late.json().error).toBe(
        "Once a Family is served, their card can't change to or from Door Dash or Helping Hands",
      );
    });

    it("keeps a partner Family entered by distribution a partner Family", async () => {
      const created = await request(
        "POST",
        `/api/shifts/${await openShift()}/cards`,
        distribution,
        {
          clientId: crypto.randomUUID(),
          ...PARTNER_DETAILS,
        },
      );
      const { id } = created.json();
      await patchCard(id, distribution, { revision: 1, status: "confirmed" });
      const response = await patchCard(id, distribution, { revision: 2, arrivalMethod: "Walk" });
      expect(response.statusCode).toBe(400);
    });

    it("lets the front desk correct the initials on a partner card it entered", async () => {
      const card = await addCard(await openShift(), { arrivalMethod: "HH" });
      const response = await patchCard(card.id, frontDesk, { revision: 1, intakeInitials: "CD" });
      expect(response.json().intakeInitials).toBe("CD");
    });

    it("stops the front desk recording weights", async () => {
      const card = await addCard(await openShift());
      const response = await patchCard(card.id, frontDesk, { revision: 1, loads: [1, null, null] });
      expect(response.statusCode).toBe(403);
    });

    it.each([
      ["a negative weight", [-1, null, null]],
      ["a weight of zero", [0, null, null]],
      ["more than three loads", [1, 2, 3, 4]],
    ])("rejects %s", async (_name, loads) => {
      const card = await addCard(await openShift());
      const response = await patchCard(card.id, distribution, { revision: 1, loads });
      expect(response.statusCode).toBe(400);
    });

    it("returns 404 for an unknown card", async () => {
      const response = await patchCard(999, distribution, { revision: 1, familySize: 2 });
      expect(response.statusCode).toBe(404);
    });

    it("rejects a change on a closed shift", async () => {
      const shiftId = await openShift();
      const card = await addCard(shiftId);
      db.prepare("UPDATE shift SET status = 'closed' WHERE id = ?").run(shiftId);
      const response = await patchCard(card.id, distribution, { revision: 1, familySize: 2 });
      expect(response.statusCode).toBe(409);
    });

    it("rejects changing a card number to one already used", async () => {
      const shiftId = await openShift();
      await addCard(shiftId);
      const second = await addCard(shiftId, { number: 2 });
      const response = await patchCard(second.id, frontDesk, { revision: 1, number: 1 });
      expect(response.statusCode).toBe(409);
    });

    // The front desk corrects its own mistakes before the Family is called back. See ADR 0024.
    describe("correcting at the front desk", () => {
      it("lets the front desk correct a waiting card's details and initials", async () => {
        const card = await addCard(await openShift());
        const response = await patchCard(card.id, frontDesk, {
          revision: 1,
          number: 7,
          familySize: 3,
          other: "Needs a hand to the car",
          intakeInitials: "cd ",
        });
        expect(response.statusCode).toBe(200);
        expect(response.json()).toMatchObject({
          number: 7,
          familySize: 3,
          other: "Needs a hand to the car",
          intakeInitials: "CD",
        });
      });

      it("refuses the front desk's correction once the card is called back", async () => {
        const card = await addCard(await openShift());
        await patchCard(card.id, frontDesk, { revision: 1, status: "called" });
        const response = await patchCard(card.id, frontDesk, { revision: 2, familySize: 3 });
        expect(response.statusCode).toBe(403);
        expect(response.json().error).toBe(
          "The front desk can correct a card only while it is waiting",
        );
      });

      it("still lets the front desk undo a call back", async () => {
        const card = await addCard(await openShift());
        await patchCard(card.id, frontDesk, { revision: 1, status: "called" });
        const response = await patchCard(card.id, frontDesk, { revision: 2, status: "entered" });
        expect(response.statusCode).toBe(200);
      });

      it.each([
        ["one letter", "A"],
        ["a digit", "A1"],
        ["nothing", ""],
      ])("refuses initials of %s", async (_name, intakeInitials) => {
        const card = await addCard(await openShift());
        const response = await patchCard(card.id, frontDesk, { revision: 1, intakeInitials });
        expect(response.statusCode).toBe(400);
        expect(response.json().error).toBe("The intake operator's initials must be 2 to 4 letters");
      });

      it("stops distribution changing the initials", async () => {
        const card = await addCard(await openShift());
        const response = await patchCard(card.id, distribution, {
          revision: 1,
          intakeInitials: "CD",
        });
        expect(response.statusCode).toBe(403);
      });

      it("lets an admin correct the initials after the call back", async () => {
        const card = await addCard(await openShift());
        await patchCard(card.id, frontDesk, { revision: 1, status: "called" });
        const response = await patchCard(card.id, admin, { revision: 2, intakeInitials: "CD" });
        expect(response.statusCode).toBe(200);
        expect(response.json().intakeInitials).toBe("CD");
      });

      it("refuses initials on a partner card entered without any", async () => {
        const created = await request("POST", `/api/shifts/${await openShift()}/cards`, admin, {
          clientId: crypto.randomUUID(),
          ...PARTNER_DETAILS,
        });
        const response = await patchCard(created.json().id, admin, {
          revision: 1,
          intakeInitials: "CD",
        });
        expect(response.statusCode).toBe(400);
        expect(response.json().error).toBe(
          "A partner Family entered at distribution has no intake initials",
        );
      });

      it("records the corrected initials in the activity log", async () => {
        const card = await addCard(await openShift());
        await patchCard(card.id, frontDesk, { revision: 1, intakeInitials: "cd" });
        const { detail } = db
          .prepare("SELECT detail FROM audit_log WHERE action = 'card.update'")
          .get() as { detail: string };
        expect(JSON.parse(detail).changes).toEqual({ intakeInitials: "CD" });
      });
    });
  });

  describe("leaving without food", () => {
    it("lets distribution record that a family left, and put them back", async () => {
      const card = await addCard(await openShift());
      const left = await patchCard(card.id, distribution, { revision: 1, status: "left" });
      expect(left.statusCode).toBe(200);
      expect(left.json().status).toBe("left");

      const back = await patchCard(card.id, distribution, { revision: 2, status: "entered" });
      expect(back.json().status).toBe("entered");
    });

    it("refuses it once the family has been served", async () => {
      const card = await addCard(await openShift());
      await patchCard(card.id, frontDesk, { revision: 1, status: "called" });
      await patchCard(card.id, distribution, { revision: 2, status: "confirmed" });
      await patchCard(card.id, distribution, {
        revision: 3,
        status: "distributed",
        loads: [9, 8, null],
      });
      const response = await patchCard(card.id, distribution, { revision: 4, status: "left" });
      expect(response.statusCode).toBe(403);
    });

    it("refuses it from the front desk", async () => {
      const card = await addCard(await openShift());
      const response = await patchCard(card.id, frontDesk, { revision: 1, status: "left" });
      expect(response.statusCode).toBe(403);
    });
  });

  describe("deleting a card", () => {
    it("keeps a card an admin deletes, marked as deleted", async () => {
      const shiftId = await openShift();
      const card = await addCard(shiftId);

      const response = await request("DELETE", `/api/cards/${card.id}`, admin);

      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ id: card.id, number: 1, status: "deleted" });
      expect(response.json().revision).toBe(card.revision + 1);
      const shift = await request("GET", `/api/shifts?date=${DATE}`, admin);
      expect(shift.json().cards).toMatchObject([{ id: card.id, number: 1, status: "deleted" }]);
    });

    it("records the deleted card's details in the activity log", async () => {
      const card = await addCard(await openShift(), { number: 7, familySize: 3 });
      await request("DELETE", `/api/cards/${card.id}`, admin);

      const entry = db
        .prepare("SELECT actor, detail FROM audit_log WHERE action = 'card.delete'")
        .get() as { actor: string; detail: string };
      expect(entry.actor).toBe("pat");
      expect(JSON.parse(entry.detail)).toMatchObject({
        card: { number: 7, familySize: 3, arrivalMethod: "East" },
      });
    });

    it("tells every station the card is deleted, and sends the card itself", async () => {
      const shiftId = await openShift();
      const card = await addCard(shiftId);
      const socket = await stationSocket(app, frontDesk);
      const message = new Promise<string>((resolve) => {
        socket.once("message", (data) => resolve(messageText(data)));
      });

      await request("DELETE", `/api/cards/${card.id}`, admin);

      expect(JSON.parse(await message)).toMatchObject({
        type: "card",
        card: { id: card.id, shiftId, status: "deleted" },
      });
      socket.terminate();
    });

    it("is for admins only", async () => {
      const card = await addCard(await openShift());
      for (const station of [frontDesk, distribution]) {
        const response = await request("DELETE", `/api/cards/${card.id}`, station);
        expect(response.statusCode).toBe(403);
      }
      const shift = await request("GET", `/api/shifts?date=${DATE}`, admin);
      expect(shift.json().cards[0].status).toBe("entered");
    });

    it("refuses a card on a closed shift", async () => {
      const shiftId = await openShift();
      const card = await addCard(shiftId);
      db.prepare("UPDATE shift SET status = 'closed' WHERE id = ?").run(shiftId);
      const response = await request("DELETE", `/api/cards/${card.id}`, admin);
      expect(response.statusCode).toBe(409);
    });

    it("returns 404 for an unknown card", async () => {
      const response = await request("DELETE", "/api/cards/999", admin);
      expect(response.statusCode).toBe(404);
    });

    it("refuses a card that is already deleted, and says so", async () => {
      const card = await addCard(await openShift());
      await request("DELETE", `/api/cards/${card.id}`, admin);

      const response = await request("DELETE", `/api/cards/${card.id}`, admin);

      expect(response.statusCode).toBe(409);
      expect(response.json().card.status).toBe("deleted");
      expect(db.prepare("SELECT revision FROM card").get()).toEqual({ revision: 2 });
    });

    describe("once deleted", () => {
      async function deleted() {
        const shiftId = await openShift();
        const card = await addCard(shiftId);
        const response = await request("DELETE", `/api/cards/${card.id}`, admin);
        return { shiftId, card: response.json() };
      }

      it("refuses every change, from every role, and returns the card", async () => {
        const { card } = await deleted();
        const changes = [{ familySize: 2 }, { status: "called" }, { status: "entered" }];
        for (const station of [frontDesk, distribution, admin]) {
          for (const change of changes) {
            const response = await patchCard(card.id, station, {
              revision: card.revision,
              ...change,
            });
            expect(response.statusCode).toBe(409);
            expect(response.json().card).toMatchObject({ id: card.id, status: "deleted" });
          }
        }
        expect(db.prepare("SELECT family_size, status FROM card").get()).toEqual({
          family_size: 8,
          status: "deleted",
        });
      });

      it("cannot be set by a request that asks for the deleted status", async () => {
        const shiftId = await openShift();
        const card = await addCard(shiftId);
        for (const station of [frontDesk, distribution, admin]) {
          const response = await patchCard(card.id, station, { revision: 1, status: "deleted" });
          expect(response.statusCode).toBe(400);
        }
        expect(db.prepare("SELECT status FROM card").get()).toEqual({ status: "entered" });
      });

      it("keeps its number, so the next card does not reuse it", async () => {
        const shiftId = await openShift();
        await addCard(shiftId, { number: 1 });
        const top = await addCard(shiftId, { number: 2 });
        await request("DELETE", `/api/cards/${top.id}`, admin);

        const next = await addCard(shiftId, { number: undefined });

        expect(next.number).toBe(3);
      });

      it("keeps its number against one typed offline", async () => {
        const { shiftId } = await deleted();
        const response = await request("POST", `/api/shifts/${shiftId}/cards`, frontDesk, {
          clientId: crypto.randomUUID(),
          ...DETAILS,
        });
        expect(response.statusCode).toBe(409);
        expect(response.json().reason).toBe("number-taken");
      });

      it("is returned, still deleted, to a create that is sent again", async () => {
        const shiftId = await openShift();
        const clientId = crypto.randomUUID();
        const first = await addCard(shiftId, { clientId });
        await request("DELETE", `/api/cards/${first.id}`, admin);

        const again = await request("POST", `/api/shifts/${shiftId}/cards`, frontDesk, {
          clientId,
          ...DETAILS,
        });

        expect(again.statusCode).toBe(200);
        expect(again.json()).toMatchObject({ id: first.id, status: "deleted" });
      });

      it("is left out of the summary's figures and counted on its own line", async () => {
        const shiftId = await openShift();
        await addCard(shiftId, { number: 1 });
        const mistake = await addCard(shiftId, { number: 2 });
        await request("DELETE", `/api/cards/${mistake.id}`, admin);

        const shift = await request("GET", `/api/shifts?date=${DATE}`, admin);

        expect(shift.json().summary.families).toMatchObject({ total: 1, deleted: 1 });
        expect(shift.json().summary.tefapBags).toBe(2);
      });
    });
  });

  // Shown to the volunteer word for word, so "Bad Request" would tell them nothing.
  describe("a value outside its limits", () => {
    it.each([
      ["a size of 0", { familySize: 0 }, "# in Family must be a whole number from 1 to 100"],
      ["half a person", { familySize: 2.5 }, "# in Family must be a whole number from 1 to 100"],
      ["a card number of 0", { number: 0 }, "Card # must be a whole number from 1 to 9999"],
      ["anything else", { loads: [-1, null, null] }, "Check what you entered, then try again"],
    ])("is refused in plain words: %s", async (_what, changes, error) => {
      const shiftId = await openShift();
      const card = await addCard(shiftId, { number: 1 });

      const response = await request("PATCH", `/api/cards/${card.id}`, frontDesk, {
        revision: card.revision,
        ...changes,
      });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({ error });
    });
  });

  describe("live updates", () => {
    it("requires a session to connect", async () => {
      await app.ready();
      await expect(app.injectWS("/api/live")).rejects.toThrow("401");
    });

    it.each([
      ["another site", "https://evil.example.org"],
      ["another site on the same domain", "https://other.example.test"],
      ["another port", "https://mc.example.test:8443"],
      ["a page with no address of its own", "null"],
    ])("refuses a connection from %s", async (_what, origin) => {
      await app.ready();
      const headers = { cookie: frontDesk, host: "mc.example.test", origin };
      await expect(app.injectWS("/api/live", { headers })).rejects.toThrow("403");
    });

    it("accepts a connection from the app's own pages", async () => {
      await app.ready();
      const headers = {
        cookie: frontDesk,
        host: "mc.example.test",
        origin: "https://mc.example.test",
      };
      const socket = await app.injectWS("/api/live", { headers });
      expect(socket.readyState).toBe(socket.OPEN);
      socket.terminate();
    });

    // So that a report of a screen that fell behind can be checked against its connection.
    it("logs which connection closed, how, and how long it was open", async () => {
      const lines: Record<string, unknown>[] = [];
      let time = Date.parse(`${DATE}T18:00:00Z`);
      const logged = await buildApp({
        db,
        cookieSecure: true,
        now: () => time,
        logger: { stream: { write: (line) => void lines.push(JSON.parse(line)) } },
      });
      try {
        await logged.ready();
        const socket = await stationSocket(logged, admin);
        time += 90_000;
        // As when a device loses its Wi-Fi: no goodbye, which is code 1006.
        socket.terminate();

        await vi.waitFor(() =>
          expect(lines).toContainEqual(
            expect.objectContaining({
              msg: "live connection closed",
              username: "pat",
              wall: false,
              code: 1006,
              seconds: 90,
            }),
          ),
        );
      } finally {
        await logged.close();
      }
    });

    // Cloudflare cut a silent connection after about two minutes, so each station kept saying it
    // was offline for a moment while a shift was quiet.
    it("keeps a quiet connection alive, sending nothing the station must read", async () => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      const quiet = await buildApp({ db, cookieSecure: true });
      try {
        await quiet.ready();
        const socket = await stationSocket(quiet, frontDesk);
        let pings = 0;
        const messages: string[] = [];
        socket.on("ping", () => (pings += 1));
        socket.on("message", (data) => messages.push(messageText(data)));

        vi.advanceTimersByTime(60_000);

        await vi.waitFor(() => expect(pings).toBe(2));
        expect(messages).toEqual([]);
        socket.terminate();
      } finally {
        await quiet.close();
        vi.useRealTimers();
      }
    });

    it("sends a new card to a connected station straight away", async () => {
      const shiftId = await openShift();
      const socket = await stationSocket(app, distribution);
      const message = new Promise<string>((resolve) => {
        socket.once("message", (data) => resolve(messageText(data)));
      });

      const card = await addCard(shiftId);

      expect(JSON.parse(await message)).toEqual({ type: "card", card });
      socket.terminate();
    });

    it("sends a card update to a connected station", async () => {
      const card = await addCard(await openShift());
      const socket = await stationSocket(app, frontDesk);
      const message = new Promise<string>((resolve) => {
        socket.once("message", (data) => resolve(messageText(data)));
      });

      await patchCard(card.id, distribution, { revision: 1, familySize: 2 });

      expect(JSON.parse(await message)).toMatchObject({
        type: "card",
        card: { id: card.id, familySize: 2, revision: 2 },
      });
      socket.terminate();
    });

    it("no longer announces how many front desks are open", async () => {
      const heard: unknown[] = [];
      const socket = await app.injectWS(
        "/api/live",
        { headers: { cookie: frontDesk } },
        { onInit: (ws) => ws.on("message", (data) => heard.push(JSON.parse(messageText(data)))) },
      );
      await addCard(await openShift());
      const types = () => heard.map((m) => (m as { type: string }).type);
      await vi.waitFor(() => expect(types()).toContain("card"));
      expect(types()).not.toContain("front-desks");
      socket.terminate();
    });

    it("does not broadcast a safe retry again", async () => {
      const shiftId = await openShift();
      const payload = { clientId: crypto.randomUUID(), ...DETAILS };
      await request("POST", `/api/shifts/${shiftId}/cards`, frontDesk, payload);

      const socket = await stationSocket(app, distribution);
      const messages: string[] = [];
      socket.on("message", (data) => messages.push(messageText(data)));

      await request("POST", `/api/shifts/${shiftId}/cards`, frontDesk, payload);
      await addCard(shiftId, { number: 2 });
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(messages).toHaveLength(1);
      expect(JSON.parse(messages[0] ?? "{}").card.number).toBe(2);
      socket.terminate();
    });
  });
});
