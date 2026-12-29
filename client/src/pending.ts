import { bagsAfter, overrideAfter, tefapBags } from "../../server/rules.js";
import type { ArrivalMethod } from "../../server/rules.js";
import { totalWeight } from "../../server/summary.js";
import type { QueuedWrite } from "./outbox.js";
import type { Card, CardChanges, ShiftWithCards } from "./types.js";

export interface PendingCard {
  id: string;
  // Null until the server gives the card its number. See ADR 0049.
  number: number | null;
  familySize: number;
  arrivalMethod: ArrivalMethod;
  seniorBox: boolean;
  cheese: boolean;
  tefapBags: number;
  loads: (number | null)[];
  // Null for a partner Family entered at Distribution. See ADR 0060.
  intakeInitials: string | null;
  // Its typed number went to another card first, so it waits for a new one.
  taken: boolean;
}

export interface ShiftView extends ShiftWithCards {
  pendingCards: PendingCard[];
  pendingReturned: { id: string; weight: number }[];
}

function applyChange(card: Card, body: Record<string, unknown>): Card {
  const { revision: _revision, ...rest } = body;
  const changes = rest as CardChanges;
  const loads = changes.loads
    ? ([
        changes.loads[0] ?? null,
        changes.loads[1] ?? null,
        changes.loads[2] ?? null,
      ] as Card["loads"])
    : card.loads;

  // The same rules the server applies, so the card shows what will be saved.
  return {
    ...card,
    ...(changes as Partial<Card>),
    familySize: changes.familySize ?? card.familySize,
    loads,
    totalWeight: totalWeight(loads),
    tefapOverride: overrideAfter(card, changes),
    tefapBags: bagsAfter(card, changes),
  };
}

// What a station should show: the server's state plus writes still waiting to send.
export function withPending(shift: ShiftWithCards, items: readonly QueuedWrite[]): ShiftView {
  const view: ShiftView = {
    ...shift,
    cards: shift.cards,
    pendingCards: [],
    pendingReturned: [],
  };

  for (const item of items) {
    const body = item.body;
    if (item.kind === "card-update" && item.cardId !== undefined) {
      view.cards = view.cards.map((card) =>
        card.id === item.cardId ? applyChange(card, body) : card,
      );
    } else if (item.kind === "card-create") {
      const familySize = body.familySize as number;
      view.pendingCards.push({
        id: item.id,
        number: (body.number as number | undefined) ?? null,
        familySize,
        arrivalMethod: body.arrivalMethod as ArrivalMethod,
        seniorBox: Boolean(body.seniorBox),
        cheese: Boolean(body.cheese),
        tefapBags: (body.tefapBags as number | undefined) ?? tefapBags(familySize),
        loads: (body.loads as (number | null)[] | undefined) ?? [],
        intakeInitials: (body.intakeInitials as string | undefined) ?? null,
        taken: item.taken === true,
      });
    } else if (item.kind === "returned") {
      view.pendingReturned.push({ id: item.id, weight: body.weight as number });
    }
  }
  return view;
}
