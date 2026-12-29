import {
  ALL_ARRIVAL_METHODS,
  ARRIVAL_METHODS,
  arrivalLabel,
  breaksDoorDashRule,
  canSwapPartner,
  cartCount,
  DELETED,
  DOOR_DASH_RULE,
  enteredServed,
  isPartnerMethod,
  missesOtherText,
  normalizeInitials,
  OTHER_TEXT_RULE,
  PARTNER_METHODS,
  tefapBags,
  unweighedCarts,
  weighRule,
} from "../../server/rules.js";
import type { ArrivalMethod, PartnerMethod } from "../../server/rules.js";
import type { QueuedWrite } from "./outbox.js";
import type { ShiftView } from "./pending.js";
import type { Card } from "./types.js";
import { loadsForCarts, parseLoads } from "./state.js";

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

// What the front desk shows of the shift.
export function frontDeskView(shift: ShiftView) {
  const cards = shift.cards.filter((card) => !enteredServed(card));
  return {
    // Those that Distribution enters at the end of a shift are not here. See ADR 0060.
    cards,
    // A deleted card stays in the list, struck out, but is no longer one of the cards. See ADR 0050.
    count: cards.filter((card) => card.status !== DELETED).length,
    pendingCards: shift.pendingCards.filter((card) => !enteredServed(card)),
    knownInitials: [
      ...new Set(shift.cards.flatMap((card) => (card.intakeInitials ? [card.intakeInitials] : []))),
    ].sort(),
  };
}

export interface SavedCard {
  // Null until the server gives the card its number. See ADR 0049.
  number: number | null;
  familySize: number;
  arrivalMethod: ArrivalMethod;
  seniorBox: boolean;
  cheese: boolean;
}

export type PreparedCard =
  | { ok: false; error: string }
  | {
      ok: true;
      cardNumber: number | null;
      label: string;
      write: Omit<QueuedWrite, "id">;
      // What is confirmed under the form once the card is saved.
      saved: SavedCard;
    };

export const OFFLINE_NUMBER_RULE = "Type the card number from the stack: this station is offline.";

// Checks what the volunteer entered and builds the write that saves it. The server gives the
// card its number, so one is sent only if the volunteer typed it, and offline they must, because
// nothing can give one. See ADR 0049.
export function prepareCard(form: CardForm, shiftId: number, connected: boolean): PreparedCard {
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
  const cardNumber = Number(form.number) || null;
  if (!cardNumber && !connected) {
    return { ok: false, error: OFFLINE_NUMBER_RULE };
  }
  const size = Number(familySize);
  const label = `${cardNumber ? `Card ${cardNumber}` : "New card"} (Family of ${size}, ${arrivalLabel(method)})`;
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
        ...(cardNumber ? { number: cardNumber } : {}),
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
function boxesFor(method: ArrivalMethod): { seniorBox?: false; cheese?: false } {
  return method === "DD" ? { seniorBox: false, cheese: false } : {};
}

export function chooseMethod(method: ArrivalMethod) {
  return { method, ...boxesFor(method) };
}

export function choosePartner(partner: PartnerMethod) {
  return { partner, ...boxesFor(partner) };
}

// What a card's location or transport can be corrected to. See ADR 0060.
export function methodChoices(
  card: Pick<Card, "arrivalMethod" | "intakeInitials" | "status">,
): readonly ArrivalMethod[] {
  if (canSwapPartner(card)) return ALL_ARRIVAL_METHODS;
  return isPartnerMethod(card.arrivalMethod) ? PARTNER_METHODS : ARRIVAL_METHODS;
}

type CorrectableFields = Pick<
  Card,
  "number" | "familySize" | "arrivalMethod" | "seniorBox" | "cheese" | "other" | "intakeInitials"
>;

// The fields of a correction that differ from the card as it was when the form was opened. The
// rest are left out, because another desk may have corrected them since.
export function correctedFields<T extends Partial<CorrectableFields>>(
  opened: CorrectableFields,
  form: T,
): Partial<T> {
  const changed = Object.entries(form).filter(
    ([field, value]) => value !== opened[field as keyof CorrectableFields],
  );
  return Object.fromEntries(changed) as Partial<T>;
}

// What a family size means for the form: how many bags and carts.
function partnerSizing(familySize: string) {
  const size = Number(familySize);
  const bags = size > 0 ? tefapBags(size) : 0;
  return { size, bags, carts: size > 0 ? cartCount({ familySize: size }) : 0 };
}

// What the partner form shows of the form and the shift.
export function partnerFormView(form: PartnerForm, shift: ShiftView) {
  const partnerCards = shift.cards.filter(enteredServed);
  // Shown so that Distribution does not enter them again. A deleted one is among its deleted cards.
  const frontDeskCards = shift.cards.filter(
    (card) =>
      isPartnerMethod(card.arrivalMethod) && !enteredServed(card) && card.status !== DELETED,
  );
  const pendingPartnerCards = shift.pendingCards.filter(enteredServed);
  return {
    ...partnerSizing(form.familySize),
    partnerCards,
    frontDeskCards,
    pendingPartnerCards,
    count:
      partnerCards.filter((card) => card.status !== DELETED).length +
      frontDeskCards.length +
      pendingPartnerCards.length,
  };
}

export type PreparedPartnerCard =
  { ok: false; error: string } | { ok: true; write: Omit<QueuedWrite, "id"> };

// Checks what the volunteer entered and builds the write that saves it. With no number typed,
// the server gives the card the next one, as on the front desk.
export function preparePartnerCard(
  form: PartnerForm,
  shiftId: number,
  connected: boolean,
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
  const cardNumber = Number(form.number) || null;
  if (!cardNumber && !connected) {
    return { ok: false, error: OFFLINE_NUMBER_RULE };
  }
  return {
    ok: true,
    write: {
      kind: "card-create",
      method: "POST",
      url: `/api/shifts/${shiftId}/cards`,
      body: {
        clientId: crypto.randomUUID(),
        ...(cardNumber ? { number: cardNumber } : {}),
        familySize: size,
        arrivalMethod: partner,
        seniorBox,
        cheese,
        other: "",
        // Only the carts this Family gets are shown, so any others are sent empty.
        loads: loadsForCarts(form.loads, carts),
      },
      label: cardNumber
        ? `${arrivalLabel(partner)} card ${cardNumber}`
        : `New ${arrivalLabel(partner)} card`,
    },
  };
}
