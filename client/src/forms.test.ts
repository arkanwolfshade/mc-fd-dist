import { describe, expect, it } from "vitest";
import type { Card } from "../../server/cards.js";
import {
  chooseMethod,
  choosePartner,
  correctedFields,
  EMPTY_FORM,
  EMPTY_PARTNER_FORM,
  formAfterSave,
  frontDeskView,
  methodChoices,
  partnerFormView,
  prepareCard,
  preparePartnerCard,
  untouchedSince,
} from "./forms.js";
import type { CardForm } from "./forms.js";
import type { PendingCard, ShiftView } from "./pending.js";

function card(overrides: Partial<Card>): Card {
  return {
    id: 1,
    shiftId: 3,
    number: 1,
    familySize: 3,
    arrivalMethod: "East",
    seniorBox: false,
    cheese: false,
    other: "",
    tefapBags: 1,
    tefapOverride: false,
    status: "entered",
    loads: [null, null, null],
    totalWeight: 0,
    revision: 1,
    intakeInitials: "AB",
    calledOrder: null,
    enteredBy: null,
    ...overrides,
  };
}

function pendingCard(overrides: Partial<PendingCard>): PendingCard {
  return {
    id: "pending-1",
    number: 1,
    familySize: 2,
    arrivalMethod: "Walk",
    seniorBox: false,
    cheese: false,
    tefapBags: 1,
    loads: [null, null, null],
    intakeInitials: "AB",
    taken: false,
    ...overrides,
  };
}

function shiftView(cards: Card[], pendingCards: PendingCard[] = []): ShiftView {
  return {
    id: 3,
    date: "2026-11-12",
    status: "open",
    cards,
    returnedBatches: [],
    pendingCards,
    pendingReturned: [],
  };
}

// A card as typed, initials included, just before Save card.
const ENTRY: CardForm = {
  number: "12",
  familySize: "4",
  method: "Walk",
  initials: "AB",
  typedInitials: "ab",
  seniorBox: true,
  cheese: true,
  other: "stroller",
};

describe("formAfterSave", () => {
  it("clears the form for the next Family but keeps the intake operator's initials", () => {
    expect(formAfterSave(ENTRY)).toEqual({ ...EMPTY_FORM, initials: "AB" });
  });
});

describe("untouchedSince", () => {
  it("is true while nothing has been entered for the next Family", () => {
    expect(untouchedSince(formAfterSave(ENTRY), ENTRY)).toBe(true);
  });

  it("is false once anything has been entered or chosen for the next Family", () => {
    const next = formAfterSave(ENTRY);
    expect(untouchedSince({ ...next, other: "stroller" }, ENTRY)).toBe(false);
    expect(untouchedSince({ ...next, method: "Walk" }, ENTRY)).toBe(false);
    expect(untouchedSince({ ...next, seniorBox: true }, ENTRY)).toBe(false);
    expect(untouchedSince({ ...next, initials: "CD" }, ENTRY)).toBe(false);
  });
});

describe("frontDeskView", () => {
  it("suggests no number: the server gives them out", () => {
    const view = frontDeskView(shiftView([card({ number: 4 })], [pendingCard({ number: 6 })]));
    expect(view).not.toHaveProperty("suggested");
  });

  it("lists the partner cards entered here, not those entered by distribution", () => {
    const view = frontDeskView(
      shiftView(
        [
          card({ id: 1, number: 1, arrivalMethod: "HH", intakeInitials: "AB" }),
          card({ id: 2, number: 2, arrivalMethod: "DD", intakeInitials: null }),
        ],
        [
          pendingCard({ number: 3, arrivalMethod: "HH", intakeInitials: null }),
          pendingCard({ id: "p2", number: 4, arrivalMethod: "DD" }),
        ],
      ),
    );
    expect(view.cards.map((c) => c.number)).toEqual([1]);
    expect(view.pendingCards.map((c) => c.number)).toEqual([4]);
  });

  it("keeps a deleted card in the list, but does not count it", () => {
    const view = frontDeskView(
      shiftView(
        [card({ id: 1, number: 1 }), card({ id: 2, number: 2, status: "deleted" })],
        [pendingCard({ number: 3 })],
      ),
    );
    expect(view.cards.map((c) => c.number)).toEqual([1, 2]);
    expect(view.count).toBe(1);
  });

  it("lists each set of intake initials once, in order", () => {
    const view = frontDeskView(
      shiftView([
        card({ id: 1, intakeInitials: "PT" }),
        card({ id: 2, number: 2, intakeInitials: "AB" }),
        card({ id: 3, number: 3, intakeInitials: "PT" }),
        card({ id: 4, number: 4, intakeInitials: "" }),
      ]),
    );
    expect(view.knownInitials).toEqual(["AB", "PT"]);
  });
});

describe("prepareCard", () => {
  const filled = {
    ...EMPTY_FORM,
    familySize: "4",
    method: "Walk" as const,
    initials: "ab",
    seniorBox: true,
    cheese: true,
    other: "stroller",
  };

  it("asks for a location or transport first", () => {
    expect(prepareCard({ ...filled, method: null }, 3, true)).toEqual({
      ok: false,
      error: "Choose the Family's location or transport.",
    });
  });

  it("asks for the intake operator's initials", () => {
    expect(prepareCard({ ...filled, initials: "" }, 3, true)).toEqual({
      ok: false,
      error: "Choose the intake operator's initials.",
    });
    expect(prepareCard({ ...filled, initials: "A1" }, 3, true)).toMatchObject({ ok: false });
  });

  it("asks for a description in Other when Other is the location or transport", () => {
    expect(prepareCard({ ...filled, method: "Other", other: "  " }, 3, true)).toEqual({
      ok: false,
      error: "Describe the Family's location or transport in Note for distribution",
    });
    expect(prepareCard({ ...filled, method: "Other", other: "Taxi" }, 3, true)).toMatchObject({
      ok: true,
      write: { body: { arrivalMethod: "Other", other: "Taxi" } },
    });
  });

  // The server gives out the number, so nothing is sent for it. See ADR 0049.
  it("builds a write with no number while connected", () => {
    const prepared = prepareCard(filled, 3, true);
    expect(prepared).toEqual({
      ok: true,
      cardNumber: null,
      label: "New card (Family of 4, Walk)",
      write: {
        kind: "card-create",
        method: "POST",
        url: "/api/shifts/3/cards",
        label: "New card (Family of 4, Walk)",
        body: {
          clientId: expect.any(String),
          familySize: 4,
          arrivalMethod: "Walk",
          intakeInitials: "AB",
          seniorBox: true,
          cheese: true,
          other: "stroller",
        },
      },
      saved: { number: null, familySize: 4, arrivalMethod: "Walk", seniorBox: true, cheese: true },
    });
    expect(prepared.ok && prepared.write.body).not.toHaveProperty("number");
  });

  it("sends the number typed from the stack, connected or not", () => {
    for (const connected of [true, false]) {
      expect(prepareCard({ ...filled, number: "12" }, 3, connected)).toMatchObject({
        ok: true,
        cardNumber: 12,
        label: "Card 12 (Family of 4, Walk)",
        write: { body: { number: 12 } },
        saved: { number: 12 },
      });
    }
  });

  it("asks for a typed number while offline, because only the server can give one", () => {
    expect(prepareCard(filled, 3, false)).toEqual({
      ok: false,
      error: "Type the card number from the stack: this station is offline.",
    });
  });

  it("gives each write its own client ID, so a retry can be told from a new card", () => {
    const first = prepareCard(filled, 3, true);
    const second = prepareCard(filled, 3, true);
    expect(first.ok && second.ok && first.write.body.clientId).not.toBe(
      second.ok && second.write.body.clientId,
    );
  });
});

describe("partnerFormView", () => {
  const sized = (familySize: string) => ({ ...EMPTY_PARTNER_FORM, familySize });
  const shift = shiftView([card({})]);

  it("expects nothing until a family size is typed", () => {
    expect(partnerFormView(sized(""), shift)).toMatchObject({ size: 0, bags: 0, carts: 0 });
  });

  it("gives a family of four one bag and one cart", () => {
    expect(partnerFormView(sized("4"), shift)).toMatchObject({ size: 4, bags: 1, carts: 1 });
  });

  // Carts follow the Family's size, not its TEFAP bags. See ADR 0045.
  it("gives a family of six two bags but one cart", () => {
    expect(partnerFormView(sized("6"), shift)).toMatchObject({ bags: 2, carts: 1 });
  });

  it("gives a family of eight a second cart, and of twelve a third", () => {
    expect(partnerFormView(sized("8"), shift)).toMatchObject({ bags: 2, carts: 2 });
    expect(partnerFormView(sized("12"), shift)).toMatchObject({ bags: 3, carts: 3 });
  });

  // Extras are no longer recorded. See ADR 0023.
  it("asks for no extras check", () => {
    expect(partnerFormView(sized("6"), shift)).not.toHaveProperty("checkExtras");
  });

  it("counts only partner cards, saved and waiting", () => {
    const view = partnerFormView(
      EMPTY_PARTNER_FORM,
      shiftView(
        [
          card({ id: 1, number: 1 }),
          card({ id: 2, number: 2, arrivalMethod: "DD", intakeInitials: null }),
        ],
        [
          pendingCard({ id: "p1", number: 3, arrivalMethod: "HH", intakeInitials: null }),
          pendingCard({ number: 4 }),
        ],
      ),
    );
    expect(view.partnerCards.map((c) => c.number)).toEqual([2]);
    expect(view.pendingPartnerCards.map((c) => c.number)).toEqual([3]);
    expect(view.count).toBe(2);
  });

  it("keeps a deleted partner card in the list, but does not count it", () => {
    const view = partnerFormView(
      EMPTY_PARTNER_FORM,
      shiftView([
        card({ id: 2, number: 2, arrivalMethod: "DD", intakeInitials: null }),
        card({
          id: 3,
          number: 3,
          arrivalMethod: "HH",
          intakeInitials: null,
          status: "deleted",
        }),
      ]),
    );
    expect(view.partnerCards.map((c) => c.number)).toEqual([2, 3]);
    expect(view.count).toBe(1);
  });

  // Shown above the form, so that no Family is entered twice. See ADR 0060.
  it("lists apart the partner cards the front desk entered, and counts them", () => {
    const view = partnerFormView(
      EMPTY_PARTNER_FORM,
      shiftView([
        card({ id: 2, number: 2, arrivalMethod: "DD", intakeInitials: null }),
        card({ id: 3, number: 3, arrivalMethod: "HH", intakeInitials: "AB" }),
        card({ id: 4, number: 4, arrivalMethod: "HH", intakeInitials: "AB", status: "deleted" }),
      ]),
    );
    expect(view.partnerCards.map((c) => c.number)).toEqual([2]);
    expect(view.frontDeskCards.map((c) => c.number)).toEqual([3]);
    expect(view.count).toBe(2);
  });
});

describe("chooseMethod", () => {
  it("clears the Senior Box and Cheese when Door Dash is chosen", () => {
    expect(chooseMethod("DD")).toEqual({ method: "DD", seniorBox: false, cheese: false });
  });

  it("leaves them alone for any other", () => {
    expect(chooseMethod("Walk")).toEqual({ method: "Walk" });
  });
});

describe("correctedFields", () => {
  const opened = card({ familySize: 3, other: "", intakeInitials: "AB" });
  const { number, familySize, arrivalMethod, seniorBox, cheese, other, intakeInitials } = opened;
  const form = { number, familySize, arrivalMethod, seniorBox, cheese, other, intakeInitials };

  // Another desk may have corrected the rest while the form was open.
  it("gives only what the volunteer changed", () => {
    expect(correctedFields(opened, { ...form, other: "wheelchair" })).toEqual({
      other: "wheelchair",
    });
  });

  it("gives nothing when nothing was changed", () => {
    expect(correctedFields(opened, form)).toEqual({});
  });

  it("gives a box that was taken off and a note that was cleared", () => {
    const before = card({ seniorBox: true, cheese: true, other: "note" });
    expect(correctedFields(before, { seniorBox: false, cheese: false, other: "" })).toEqual({
      seniorBox: false,
      cheese: false,
      other: "",
    });
  });
});

describe("methodChoices", () => {
  it("offers every location or transport until the Family is served", () => {
    expect(methodChoices(card({ status: "confirmed" }))).toContain("DD");
    expect(methodChoices(card({ arrivalMethod: "HH", intakeInitials: "AB" }))).toContain("Walk");
  });

  it("keeps a served Family among its own kind", () => {
    expect(methodChoices(card({ status: "distributed" }))).not.toContain("DD");
    const partner = card({ status: "distributed", arrivalMethod: "HH", intakeInitials: "AB" });
    expect(methodChoices(partner)).toEqual(["DD", "HH"]);
  });
});

describe("choosePartner", () => {
  it("clears the Senior Box and Cheese when Door Dash is chosen", () => {
    expect(choosePartner("DD")).toEqual({ partner: "DD", seniorBox: false, cheese: false });
  });

  it("leaves the Senior Box and Cheese alone for Helping Hands", () => {
    expect(choosePartner("HH")).toEqual({ partner: "HH" });
  });
});

describe("preparePartnerCard", () => {
  const filled = {
    ...EMPTY_PARTNER_FORM,
    partner: "DD" as const,
    number: "9",
    familySize: "4",
    loads: ["30", "12", ""],
  };

  it("refuses a Senior Box for Door Dash, but not for Helping Hands", () => {
    expect(preparePartnerCard({ ...filled, seniorBox: true }, 3, true)).toEqual({
      ok: false,
      error: "Door Dash Families don't get a Senior Box",
    });
    const helpingHands = { ...filled, partner: "HH" as const, seniorBox: true, cheese: true };
    expect(preparePartnerCard(helpingHands, 3, true)).toMatchObject({
      ok: true,
      write: { body: { seniorBox: true, cheese: true } },
    });
  });

  it("asks for every cart's weight, each above 0 lb", () => {
    const eightPeople = { ...filled, familySize: "8" };
    expect(preparePartnerCard({ ...eightPeople, loads: ["30", "", ""] }, 3, true)).toEqual({
      ok: false,
      error: "Weigh cart 2, then add the partner Family",
    });
    expect(preparePartnerCard({ ...eightPeople, loads: ["30", "0", ""] }, 3, true)).toMatchObject({
      ok: false,
    });
  });

  it("asks for a partner first", () => {
    expect(preparePartnerCard({ ...filled, partner: null }, 3, true)).toEqual({
      ok: false,
      error: "Choose a partner.",
    });
  });

  it("builds the write, sending empty any cart the family does not get", () => {
    expect(preparePartnerCard(filled, 3, true)).toEqual({
      ok: true,
      write: {
        kind: "card-create",
        method: "POST",
        url: "/api/shifts/3/cards",
        label: "Door Dash card 9",
        body: {
          clientId: expect.any(String),
          number: 9,
          familySize: 4,
          arrivalMethod: "DD",
          seniorBox: false,
          cheese: false,
          other: "",
          loads: [30, null, null],
        },
      },
    });
  });

  it("sends no extras, even for a family that gets them", () => {
    const six = preparePartnerCard(
      { ...filled, familySize: "6", loads: ["30", "12", ""] },
      3,
      true,
    );
    expect(six.ok).toBe(true);
    expect(six.ok && six.write.body).not.toHaveProperty("extrasAdded");
    expect(six.ok && six.write.body).not.toHaveProperty("extrasNote");
  });

  it("leaves the number to the server when none is typed", () => {
    const prepared = preparePartnerCard({ ...filled, number: "" }, 3, true);
    expect(prepared).toMatchObject({ ok: true, write: { label: "New Door Dash card" } });
    expect(prepared.ok && prepared.write.body).not.toHaveProperty("number");
  });

  it("asks for a typed number while offline", () => {
    expect(preparePartnerCard({ ...filled, number: "" }, 3, false)).toEqual({
      ok: false,
      error: "Type the card number from the stack: this station is offline.",
    });
    expect(preparePartnerCard(filled, 3, false)).toMatchObject({ ok: true });
  });

  it("labels a Helping Hands card with its own name", () => {
    expect(preparePartnerCard({ ...filled, partner: "HH" }, 3, true)).toMatchObject({
      write: { label: "Helping Hands card 9" },
    });
  });
});
