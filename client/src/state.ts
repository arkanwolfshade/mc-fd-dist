import type { Card } from "../../server/cards.js";
import type { LiveMessage } from "../../server/card-routes.js";
import {
  byCallOrder,
  cartCount,
  CHEESE_RULE,
  DOOR_DASH_RULE,
  inDistributionQueue,
  isPartnerMethod,
  unweighedCarts,
  WAITING_STATUSES,
  weighRule,
} from "../../server/rules.js";
import type { CardStatus } from "../../server/rules.js";
import { ApiError } from "./api.js";
import { classify } from "./outbox.js";
import type { ShiftWithCards } from "./types.js";

// null means no shift has been opened today; undefined means it hasn't loaded yet.
type KnownShift = ShiftWithCards | null | undefined;

// A change only applies to the shift it is about, so a late message about yesterday's shift
// cannot touch today's.
export function applyToShift(
  shift: KnownShift,
  shiftId: number,
  patch: (shift: ShiftWithCards) => ShiftWithCards,
): KnownShift {
  return shift && shift.id === shiftId ? patch(shift) : shift;
}

// How a change another station made, or this one's own save, reaches the shift on screen.
export function applyLiveMessage(shift: KnownShift, message: LiveMessage): KnownShift {
  if (message.type === "card") {
    return applyToShift(shift, message.card.shiftId, (current) => ({
      ...current,
      cards: mergeCard(current.cards, message.card),
    }));
  }
  if (message.type === "shift") {
    return applyToShift(shift, message.shift.id, (current) => ({
      ...current,
      status: message.shift.status,
    }));
  }
  return applyToShift(shift, message.shiftId, (current) => ({
    ...current,
    returnedBatches: message.returnedBatches,
  }));
}

// The shift as a reload answered it, with the changes made or heard while it waited put back on
// top. The server read its state when the request arrived, so a change announced in the meantime
// may be newer than the answer, and replacing the screen with the answer would erase it. Applying
// a change again is safe, because a card only replaces one of an older revision.
export function settleShiftLoad(
  loaded: ShiftWithCards,
  heardDuringLoad: readonly LiveMessage[],
): ShiftWithCards {
  let settled: KnownShift = loaded;
  for (const message of heardDuringLoad) {
    settled = applyLiveMessage(settled, message);
  }
  return settled as ShiftWithCards;
}

// What a station shows: today's shift, or an earlier one the server answered because it is still
// open. Once that one closes it counts as no shift, so today's can be opened. See ADR 0040.
export function shiftOnScreen<T extends { date: string; status: string }>(
  shift: T | null | undefined,
  today: string,
): T | null | undefined {
  return shift && shift.date < today && shift.status === "closed" ? null : shift;
}

// The last shift seen, for a reload during an outage. Only used for the same date.
export function savedShift(
  storage: Pick<Storage, "getItem">,
  key: string,
  date: string,
): ShiftWithCards | undefined {
  try {
    const saved = JSON.parse(storage.getItem(key) ?? "null") as ShiftWithCards | null;
    return saved?.date === date ? saved : undefined;
  } catch {
    return undefined;
  }
}

export type LoadFailure = "no-shift" | "sign-out" | "offline" | "notice";

// What a station does when loading today's shift fails. Anything the outbox would retry
// later, including a proxy's HTML error page, means the server can't be reached.
export function classifyLoadFailure(error: unknown): LoadFailure {
  if (error instanceof ApiError && error.status === 404) return "no-shift";
  const outcome = classify(error);
  if (outcome === "session-ended") return "sign-out";
  return outcome === "retry-later" ? "offline" : "notice";
}

// Updates can arrive out of order, for example a broadcast overtaking an HTTP
// response, so a card is only replaced by a newer revision.
export function mergeCard(cards: Card[], incoming: Card): Card[] {
  const existing = cards.find((card) => card.id === incoming.id);
  if (existing && existing.revision >= incoming.revision) {
    return cards;
  }
  return [...cards.filter((card) => card.id !== incoming.id), incoming].sort(
    (a, b) => a.number - b.number,
  );
}

// Shared with the server, which names a day in its messages.
export { dayInWords } from "../../server/rules.js";

export function isoDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function parseLoads(fields: string[]): (number | null)[] {
  return fields.map((field) => (field.trim() === "" ? null : Number(field)));
}

// Weights typed for carts the Family does not have, say after the family size was corrected,
// are dropped.
export function loadsForCarts(fields: string[], carts: number): (number | null)[] {
  return parseLoads(fields).map((load, index) => (index < carts ? load : null));
}

// Cheese comes only with a Senior Box, so it goes when the box does.
export function toggleSeniorBox(current: { seniorBox: boolean; cheese: boolean }): {
  seniorBox: boolean;
  cheese: boolean;
} {
  return { seniorBox: !current.seniorBox, cheese: current.seniorBox ? false : current.cheese };
}

// Why a box button can't be tapped, said under the buttons, or null when both can be.
export function boxesHint(boxes: { seniorBox: boolean; noSeniorBox?: boolean }): string | null {
  if (boxes.noSeniorBox) return `${DOOR_DASH_RULE}.`;
  return boxes.seniorBox ? null : `${CHEESE_RULE}.`;
}

export function hasWeight(loads: readonly (number | null)[]): boolean {
  return loads.some((load) => load !== null);
}

// Partner cards are saved as distributed, so they never wait in the queue. See ADR 0023.
export function distributionQueue(cards: Card[]): Card[] {
  return cards.filter(inDistributionQueue).sort(byCallOrder);
}

// Partner cards are listed in their own panel, where they were entered.
function isDone(card: Card): boolean {
  return card.status === "distributed" && !isPartnerMethod(card.arrivalMethod);
}

// The cards being corrected at Distribution, and the list where each form was opened.
export type Corrections = ReadonlyMap<number, "queue" | "done">;

// How Distribution sorts a shift's cards. A card being corrected also stays in the list where its
// form is open, so that a change at another station can't take the form away.
export function distributionLists(cards: Card[], corrections: Corrections = new Map()) {
  return {
    queue: distributionQueue(cards),
    shownQueue: cards
      .filter((card) => inDistributionQueue(card) || corrections.get(card.id) === "queue")
      .sort(byCallOrder),
    done: cards.filter(isDone),
    shownDone: cards.filter((card) => isDone(card) || corrections.get(card.id) === "done"),
    left: cards.filter((card) => card.status === "left"),
    // Kept, struck out, for the record. Partner cards stay in their own panel. See ADR 0050.
    deleted: cards.filter(
      (card) => card.status === "deleted" && !isPartnerMethod(card.arrivalMethod),
    ),
    // Still counted as families, but at the end of a shift each one needs correcting.
    unserved: cards.filter((card) => WAITING_STATUSES.includes(card.status)),
  };
}

// Said beside an open correction once its card has left the list where the form was opened.
export function movedText(card: { number: number; status: CardStatus }): string {
  if (card.status === "deleted") {
    return `Card ${card.number} was deleted, so your correction can't be saved.`;
  }
  return card.status === "distributed"
    ? `Card ${card.number} was marked distributed, and your correction is not saved yet. Saving it returns the card to Confirmed.`
    : `Card ${card.number} is no longer in this list, and your correction is not saved yet.`;
}

// What stops a Family being marked distributed, as the server would: a cart without a weight.
// Null when nothing does. See ADR 0039.
export function checkBeforeDistribution(
  card: { familySize: number },
  loads: readonly (number | null)[],
): string | null {
  const unweighed = unweighedCarts(loads, cartCount(card));
  return unweighed.length > 0 ? weighRule(unweighed) : null;
}

export function connectedText(devices: number): string {
  if (devices === 0) return "Not connected";
  return `Connected: ${devices} ${devices === 1 ? "device" : "devices"}`;
}
