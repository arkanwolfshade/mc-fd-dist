import { describe, expect, it } from "vitest";
import type { Card } from "../../server/cards.js";
import {
  choosePartner,
  EMPTY_FORM,
  EMPTY_PARTNER_FORM,
  formAfterSave,
  frontDeskView,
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
  it("suggests the number after every card, waiting card and card still saving", () => {
    const view = frontDeskView(shiftView([card({ number: 4 })], [pendingCard({ number: 6 })]), [8]);
    expect(view.suggested).toBe(9);
  });

  it("counts partner cards toward the next number but leaves them out of the lists", () => {
    const view = frontDeskView(
      shiftView(
        [card({ id: 1, number: 1 }), card({ id: 2, number: 2, arrivalMethod: "DD" })],
        [pendingCard({ number: 3, arrivalMethod: "HH" }), pendingCard({ id: "p2", number: 4 })],
      ),
      [],
    );
    expect(view.suggested).toBe(5);
    expect(view.cards.map((c) => c.number)).toEqual([1]);
    expect(view.pendingCards.map((c) => c.number)).toEqual([4]);
  });

  it("lists each set of intake initials once, in order", () => {
    const view = frontDeskView(
      shiftView([
        card({ id: 1, intakeInitials: "PT" }),
        card({ id: 2, number: 2, intakeInitials: "AB" }),
        card({ id: 3, number: 3, intakeInitials: "PT" }),
        card({ id: 4, number: 4, intakeInitials: "" }),
      ]),
      [],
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
    expect(prepareCard({ ...filled, method: null }, 3, 7)).toEqual({
      ok: false,
      error: "Choose the Family's location or transport.",
    });
  });

  it("asks for the intake operator's initials", () => {
    expect(prepareCard({ ...filled, initials: "" }, 3, 7)).toEqual({
      ok: false,
      error: "Choose the intake operator's initials.",
    });
    expect(prepareCard({ ...filled, initials: "A1" }, 3, 7)).toMatchObject({ ok: false });
  });

  it("asks for a description in Other when Other is the location or transport", () => {
    expect(prepareCard({ ...filled, method: "Other", other: "  " }, 3, 7)).toEqual({
      ok: false,
      error: "Describe the Family's location or transport in Other",
    });
    expect(prepareCard({ ...filled, method: "Other", other: "Taxi" }, 3, 7)).toMatchObject({
      ok: true,
      write: { body: { arrivalMethod: "Other", other: "Taxi" } },
    });
  });

  it("builds the write for the suggested number", () => {
    const prepared = prepareCard(filled, 3, 7);
    expect(prepared).toEqual({
      ok: true,
      cardNumber: 7,
      label: "Card 7 (Family of 4, Walk)",
      write: {
        kind: "card-create",
        method: "POST",
        url: "/api/shifts/3/cards",
        label: "Card 7 (Family of 4, Walk)",
        body: {
          clientId: expect.any(String),
          number: 7,
          familySize: 4,
          arrivalMethod: "Walk",
          intakeInitials: "AB",
          seniorBox: true,
          cheese: true,
          other: "stroller",
        },
      },
      saved: { number: 7, familySize: 4, arrivalMethod: "Walk", seniorBox: true, cheese: true },
    });
  });

  it("uses the number typed in place of the suggestion", () => {
    expect(prepareCard({ ...filled, number: "12" }, 3, 7)).toMatchObject({
      ok: true,
      cardNumber: 12,
      label: "Card 12 (Family of 4, Walk)",
    });
  });

  it("asks for a typed number when nothing can be suggested", () => {
    expect(prepareCard(filled, 3, null)).toEqual({
      ok: false,
      error: "Type the card number: another front desk is open.",
    });
    expect(prepareCard({ ...filled, number: "12" }, 3, null)).toMatchObject({
      ok: true,
      cardNumber: 12,
    });
  });

  it("gives each write its own client ID, so a retry can be told from a new card", () => {
    const first = prepareCard(filled, 3, 7);
    const second = prepareCard(filled, 3, 7);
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

  it("suggests the number after every card, including those waiting to send", () => {
    const view = partnerFormView(
      EMPTY_PARTNER_FORM,
      shiftView([card({ number: 4 })], [pendingCard({ number: 6 })]),
    );
    expect(view.suggested).toBe(7);
  });

  it("counts only partner cards, saved and waiting", () => {
    const view = partnerFormView(
      EMPTY_PARTNER_FORM,
      shiftView(
        [card({ id: 1, number: 1 }), card({ id: 2, number: 2, arrivalMethod: "DD" })],
        [pendingCard({ id: "p1", number: 3, arrivalMethod: "HH" }), pendingCard({ number: 4 })],
      ),
    );
    expect(view.partnerCards.map((c) => c.number)).toEqual([2]);
    expect(view.pendingPartnerCards.map((c) => c.number)).toEqual([3]);
    expect(view.count).toBe(2);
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
    expect(preparePartnerCard({ ...filled, seniorBox: true }, 3, 12)).toEqual({
      ok: false,
      error: "Door Dash Families don't get a Senior Box",
    });
    const helpingHands = { ...filled, partner: "HH" as const, seniorBox: true, cheese: true };
    expect(preparePartnerCard(helpingHands, 3, 12)).toMatchObject({
      ok: true,
      write: { body: { seniorBox: true, cheese: true } },
    });
  });

  it("asks for every cart's weight, each above 0 lb", () => {
    const eightPeople = { ...filled, familySize: "8" };
    expect(preparePartnerCard({ ...eightPeople, loads: ["30", "", ""] }, 3, 12)).toEqual({
      ok: false,
      error: "Weigh cart 2, then add the partner Family",
    });
    expect(preparePartnerCard({ ...eightPeople, loads: ["30", "0", ""] }, 3, 12)).toMatchObject({
      ok: false,
    });
  });

  it("asks for a partner first", () => {
    expect(preparePartnerCard({ ...filled, partner: null }, 3, 12)).toEqual({
      ok: false,
      error: "Choose a partner.",
    });
  });

  it("builds the write, sending empty any cart the family does not get", () => {
    expect(preparePartnerCard(filled, 3, 12)).toEqual({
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
    const six = preparePartnerCard({ ...filled, familySize: "6", loads: ["30", "12", ""] }, 3, 12);
    expect(six.ok).toBe(true);
    expect(six.ok && six.write.body).not.toHaveProperty("extrasAdded");
    expect(six.ok && six.write.body).not.toHaveProperty("extrasNote");
  });

  it("uses the next card number when none is typed", () => {
    const prepared = preparePartnerCard({ ...filled, number: "" }, 3, 12);
    expect(prepared).toMatchObject({
      ok: true,
      write: { label: "Door Dash card 12", body: { number: 12 } },
    });
  });

  it("labels a Helping Hands card with its own name", () => {
    expect(preparePartnerCard({ ...filled, partner: "HH" }, 3, 12)).toMatchObject({
      write: { label: "Helping Hands card 9" },
    });
  });
});
