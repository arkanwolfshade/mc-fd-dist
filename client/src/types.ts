import type { Role, WorkingRole } from "../../server/accounts.js";
import type { ReturnedBatch } from "../../server/batches.js";
import type { Outbox } from "./outbox.js";
import type { Card, CardChanges, Shift } from "../../server/cards.js";

export type { Card, CardChanges, ReturnedBatch, Shift };

export interface Identity {
  username: string;
  role: Role;
}

// Someone signed in at a station, as opposed to the wall display.
export interface StationIdentity extends Identity {
  role: WorkingRole;
}

export type ShiftWithCards = Shift & {
  cards: Card[];
  returnedBatches: ReturnedBatch[];
};

export type Submit = Outbox["submit"];

// What a screen that enters cards needs for their numbers, which the server gives out. See
// ADR 0049.
export interface Numbering {
  connected: boolean;
  // Cards created on this device, by the id of the write that made them, so that a card saved
  // while the connection was poor can show the number once it arrives.
  madeHere: readonly { clientId: string; card: Card }[];
  // Asks for a new number for a waiting card whose typed number was taken.
  onRetake: (id: string) => void;
}

// Sends a change to one card. The parent handles stale writes and shows errors. Answers why
// the change was refused, or null if it was saved or is waiting to send.
export type UpdateCard = (card: Card, changes: CardChanges) => Promise<string | null>;
