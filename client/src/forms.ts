import {
  arrivalLabel,
  breaksDoorDashRule,
  cartCount,
  DOOR_DASH_RULE,
  isPartnerMethod,
  missesOtherText,
  normalizeInitials,
  OTHER_TEXT_RULE,
  tefapBags,
  unweighedCarts,
  weighRule,
} from "../../server/rules.js";
import type { ArrivalMethod, PartnerMethod } from "../../server/rules.js";
import type { QueuedWrite } from "./outbox.js";
import type { ShiftView } from "./pending.js";
import { loadsForCarts, nextCardNumber, parseLoads } from "./state.js";

export interface CardForm {
  number: string;
  familySize: string;
  method: ArrivalMethod | null;
  // The intake operator's initials, chosen or typed. See ADR 0024.
  initials: string;
  // What is in the New initials box, kept apart so a quick button does not overwrite typing.
  typedInitials: string;
  seniorBox: boolean;
  cheese: boolean;
  other: string;
}

export const EMPTY_FORM: CardForm = {
  number: "",
  familySize: "",
  method: null,
  initials: "",
  typedInitials: "",
  seniorBox: false,
  cheese: false,
  other: "",
};

// The form for the next Family: blank, but the intake operator stays chosen, since the radio
// person often takes several Families from one operator in a row. See ADR 0024.
export function formAfterSave(form: CardForm): CardForm {
  return { ...EMPTY_FORM, initials: form.initials };
}

// Whether nothing has been entered since `entry` was saved, so that a failed save can bring
// its details back without overwriting the next Family's.
export function untouchedSince(form: CardForm, entry: CardForm): boolean {
  const after = formAfterSave(entry);
  return Object.entries(form).every(([field, value]) => value === after[field as keyof CardForm]);
}

// What the front desk shows of the shift. `saving` holds the numbers of cards still being
// saved, so that the next card is not offered one of them.
export function frontDeskView(shift: ShiftView, saving: readonly number[]) {
  return {
    // Partner cards share the card stack, so they count here though the lists leave them out.
    suggested: nextCardNumber([
      ...shift.cards,
      ...shift.pendingCards,
      ...saving.map((pending) => ({ number: pending })),
    ]),
    // Door Dash and Helping Hands cards are entered at Batches, not here. See ADR 0023.
    cards: shift.cards.filter((card) => !isPartnerMethod(card.arrivalMethod)),
    pendingCards: shift.pendingCards.filter((card) => !isPartnerMethod(card.arrivalMethod)),
    knownInitials: [
      ...new Set(shift.cards.flatMap((card) => (card.intakeInitials ? [card.intakeInitials] : []))),
    ].sort(),
  };
}

export interface SavedCard {
  number: number;
  familySize: number;
  arrivalMethod: ArrivalMethod;
  seniorBox: boolean;
  cheese: boolean;
}

export type PreparedCard =
  | { ok: false; error: string }
  | {
      ok: true;
      cardNumber: number;
      label: string;
      write: Omit<QueuedWrite, "id">;
      // What is confirmed under the form once the card is saved.
      saved: SavedCard;
    };

// Checks what the volunteer entered and builds the write that saves it. With no `suggested`
// number, because another front desk is open, the volunteer must type one. See ADR 0047.
export function prepareCard(
  form: CardForm,
  shiftId: number,
  suggested: number | null,
): PreparedCard {
  const { method, familySize, seniorBox, cheese, other } = form;
  if (!method) {
    return { ok: false, error: "Choose the Family's location or transport." };
  }
  if (missesOtherText({ arrivalMethod: method, other })) {
    return { ok: false, error: OTHER_TEXT_RULE };
  }
  const intakeInitials = normalizeInitials(form.initials);
  if (!intakeInitials) {
    return { ok: false, error: "Choose the intake operator's initials." };
  }
  const cardNumber = Number(form.number) || suggested;
  if (!cardNumber) {
    return { ok: false, error: "Type the card number: another front desk is open." };
  }
  const size = Number(familySize);
  const label = `Card ${cardNumber} (Family of ${size}, ${method})`;
  return {
    ok: true,
    cardNumber,
    label,
    write: {
      kind: "card-create",
      method: "POST",
      url: `/api/shifts/${shiftId}/cards`,
      body: {
        clientId: crypto.randomUUID(),
        number: cardNumber,
        familySize: size,
        arrivalMethod: method,
        intakeInitials,
        seniorBox,
        cheese,
        other,
      },
      label,
    },
    saved: { number: cardNumber, familySize: size, arrivalMethod: method, seniorBox, cheese },
  };
}

export interface PartnerForm {
  partner: PartnerMethod | null;
  number: string;
  familySize: string;
  seniorBox: boolean;
  cheese: boolean;
  loads: string[];
}

export const EMPTY_PARTNER_FORM: PartnerForm = {
  partner: null,
  number: "",
  familySize: "",
  seniorBox: false,
  cheese: false,
  loads: ["", "", ""],
};

// A Door Dash Family gets no Senior Box, and so no Cheese. See the amendment to ADR 0023.
export function choosePartner(partner: PartnerMethod): Partial<PartnerForm> {
  return partner === "DD" ? { partner, seniorBox: false, cheese: false } : { partner };
}

// What a family size means for the form: how many bags and carts.
function partnerSizing(familySize: string) {
  const size = Number(familySize);
  const bags = size > 0 ? tefapBags(size) : 0;
  return { size, bags, carts: size > 0 ? cartCount({ familySize: size }) : 0 };
}

// What the partner form shows of the form and the shift.
export function partnerFormView(form: PartnerForm, shift: ShiftView) {
  const partnerCards = shift.cards.filter((card) => isPartnerMethod(card.arrivalMethod));
  const pendingPartnerCards = shift.pendingCards.filter((card) =>
    isPartnerMethod(card.arrivalMethod),
  );
  return {
    ...partnerSizing(form.familySize),
    // Partner cards come from the same card stack as the front desk's.
    suggested: nextCardNumber([...shift.cards, ...shift.pendingCards]),
    partnerCards,
    pendingPartnerCards,
    count: partnerCards.length + pendingPartnerCards.length,
  };
}

export type PreparedPartnerCard =
  { ok: false; error: string } | { ok: true; write: Omit<QueuedWrite, "id"> };

// Checks what the volunteer entered and builds the write that saves it. With no number typed,
// the card takes the next one, as on the front desk.
export function preparePartnerCard(
  form: PartnerForm,
  shiftId: number,
  suggested: number,
): PreparedPartnerCard {
  const { partner, seniorBox, cheese } = form;
  if (!partner) {
    return { ok: false, error: "Choose a partner." };
  }
  if (breaksDoorDashRule({ arrivalMethod: partner, seniorBox })) {
    return { ok: false, error: DOOR_DASH_RULE };
  }
  const { size, carts } = partnerSizing(form.familySize);
  // Saved as distributed, so every cart is weighed first, as the server requires (ADR 0039).
  const unweighed = unweighedCarts(parseLoads(form.loads), carts);
  if (unweighed.length > 0) {
    return { ok: false, error: weighRule(unweighed, "add the partner Family") };
  }
  const cardNumber = Number(form.number) || suggested;
  return {
    ok: true,
    write: {
      kind: "card-create",
      method: "POST",
      url: `/api/shifts/${shiftId}/cards`,
      body: {
        clientId: crypto.randomUUID(),
        number: cardNumber,
        familySize: size,
        arrivalMethod: partner,
        seniorBox,
        cheese,
        other: "",
        // Only the carts this Family gets are shown, so any others are sent empty.
        loads: loadsForCarts(form.loads, carts),
      },
      label: `${arrivalLabel(partner)} card ${cardNumber}`,
    },
  };
}
