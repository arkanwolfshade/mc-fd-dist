import { SqliteError } from "better-sqlite3";
import type { Database } from "better-sqlite3";
import { bagsAfter, overrideAfter, tefapBags, WAITING_STATUSES } from "./rules.js";
import type { ArrivalMethod, CardStatus } from "./rules.js";
import { totalWeight } from "./summary.js";

export type Loads = [number | null, number | null, number | null];

export interface Card {
  id: number;
  shiftId: number;
  number: number;
  familySize: number;
  arrivalMethod: ArrivalMethod;
  seniorBox: boolean;
  cheese: boolean;
  other: string;
  tefapBags: number;
  tefapOverride: boolean;
  status: CardStatus;
  loads: Loads;
  totalWeight: number;
  revision: number;
  intakeInitials: string | null;
  // Which family in the shift was called first, second and so on. Null before a call.
  calledOrder: number | null;
  // The login that saved the card, and which of the front desk's colors it has. Null for a card
  // from before this was kept. Never sent to the wall. See ADR 0062.
  enteredBy: { login: string; color: number } | null;
}

export interface Shift {
  id: number;
  date: string;
  status: "open" | "closed";
}

export interface NewCard {
  clientId: string;
  // Left out, the server gives the card the next number in the shift. See ADR 0049.
  number?: number;
  familySize: number;
  arrivalMethod: ArrivalMethod;
  seniorBox: boolean;
  cheese: boolean;
  other: string;
  tefapBags?: number;
  intakeInitials?: string | null;
  status?: CardStatus;
  loads?: (number | null)[];
}

export interface CardChanges {
  number?: number;
  familySize?: number;
  arrivalMethod?: ArrivalMethod;
  seniorBox?: boolean;
  cheese?: boolean;
  other?: string;
  tefapBags?: number | null;
  intakeInitials?: string;
  status?: CardStatus;
  loads?: (number | null)[];
}

interface CardRow {
  id: number;
  shift_id: number;
  number: number;
  family_size: number;
  arrival_method: ArrivalMethod;
  senior_box: number;
  cheese: number;
  other: string;
  tefap_bags: number;
  tefap_override: number;
  status: CardStatus;
  load_1: number | null;
  load_2: number | null;
  load_3: number | null;
  revision: number;
  // extras_added and extras_note stay in the table, unused: extras are no longer recorded.
  // See ADR 0023.
  intake_initials: string | null;
  called_order: number | null;
  login: string | null;
  login_rank: number;
}

// How many colors the front desk's logins share: .entered-by-0 to .entered-by-5 in styles.css.
const LOGIN_COLORS = 6;

// A login's color follows from how many accounts that can use the front desk are older, so it is
// the same on every device and in every shift.
const SELECT_CARD = `SELECT card.*, account.username AS login,
    (SELECT COUNT(*) FROM account AS older
      WHERE older.role IN ('front_desk', 'admin') AND older.id < card.entered_by) AS login_rank
  FROM card LEFT JOIN account ON account.id = card.entered_by`;

function toCard(row: CardRow): Card {
  const loads: Loads = [row.load_1, row.load_2, row.load_3];
  return {
    id: row.id,
    shiftId: row.shift_id,
    number: row.number,
    familySize: row.family_size,
    arrivalMethod: row.arrival_method,
    seniorBox: row.senior_box === 1,
    cheese: row.cheese === 1,
    other: row.other,
    tefapBags: row.tefap_bags,
    tefapOverride: row.tefap_override === 1,
    status: row.status,
    loads,
    totalWeight: totalWeight(loads),
    revision: row.revision,
    intakeInitials: row.intake_initials,
    calledOrder: row.called_order,
    enteredBy:
      row.login === null ? null : { login: row.login, color: row.login_rank % LOGIN_COLORS },
  };
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof SqliteError && error.code === "SQLITE_CONSTRAINT_UNIQUE";
}

export function createShift(db: Database, date: string): Shift | "duplicate" {
  try {
    const { lastInsertRowid } = db.prepare("INSERT INTO shift (date) VALUES (?)").run(date);
    return { id: Number(lastInsertRowid), date, status: "open" };
  } catch (error) {
    if (isUniqueViolation(error)) return "duplicate";
    throw error;
  }
}

export function findShiftByDate(db: Database, date: string): Shift | null {
  const row = db.prepare("SELECT id, date, status FROM shift WHERE date = ?").get(date);
  return (row as Shift | undefined) ?? null;
}

// The open shift, if any: there is at most one (ADR 0040), but the earliest is taken in case an
// older database holds two.
export function findOpenShift(db: Database): Shift | null {
  const row = db
    .prepare("SELECT id, date, status FROM shift WHERE status = 'open' ORDER BY date LIMIT 1")
    .get();
  return (row as Shift | undefined) ?? null;
}

// The numbers of a shift's cards still waiting to be distributed or marked left.
export function waitingCardNumbers(db: Database, shiftId: number): number[] {
  const placeholders = WAITING_STATUSES.map(() => "?").join(", ");
  return (
    db
      .prepare(
        `SELECT number FROM card WHERE shift_id = ? AND status IN (${placeholders}) ORDER BY number`,
      )
      .all(shiftId, ...WAITING_STATUSES) as { number: number }[]
  ).map((row) => row.number);
}

export function findShift(db: Database, id: number): Shift | null {
  const row = db.prepare("SELECT id, date, status FROM shift WHERE id = ?").get(id);
  return (row as Shift | undefined) ?? null;
}

export function listShiftsBetween(db: Database, from: string, to: string): Shift[] {
  return db
    .prepare("SELECT id, date, status FROM shift WHERE date BETWEEN ? AND ? ORDER BY date")
    .all(from, to) as Shift[];
}

export function listCards(db: Database, shiftId: number): Card[] {
  const rows = db
    .prepare(`${SELECT_CARD} WHERE shift_id = ? ORDER BY number`)
    .all(shiftId) as CardRow[];
  return rows.map(toCard);
}

export function findCard(db: Database, id: number): Card | null {
  const row = db.prepare(`${SELECT_CARD} WHERE card.id = ?`).get(id) as CardRow | undefined;
  return row ? toCard(row) : null;
}

// The card stays, marked deleted, with its number. See ADR 0050.
export function deleteCard(db: Database, id: number): Card {
  db.prepare("UPDATE card SET status = 'deleted', revision = revision + 1 WHERE id = ?").run(id);
  return findCard(db, id) as Card;
}

export function findCardByClientId(db: Database, clientId: string): Card | null {
  const row = db.prepare(`${SELECT_CARD} WHERE client_id = ?`).get(clientId) as CardRow | undefined;
  return row ? toCard(row) : null;
}

// The TEFAP bags a new card gets: the Family's size rule, unless set by hand.
export function newCardBags(input: Pick<NewCard, "familySize" | "tefapBags">): number {
  return input.tefapBags ?? tefapBags(input.familySize);
}

// SQLite stores a flag as 0 or 1.
function flag(value: boolean): 0 | 1 {
  return value ? 1 : 0;
}

export function createCard(
  db: Database,
  shiftId: number,
  input: NewCard,
  accountId: number | null,
): Card | "duplicate" {
  try {
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO card (shift_id, client_id, number, family_size, arrival_method, senior_box,
           cheese, other, tefap_bags, tefap_override, status, load_1, load_2, load_3,
           intake_initials, entered_by)
         VALUES (?, ?, COALESCE(?, (SELECT COALESCE(MAX(number), 0) + 1 FROM card WHERE shift_id = ?)),
           ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        shiftId,
        input.clientId,
        input.number ?? null,
        shiftId,
        input.familySize,
        input.arrivalMethod,
        flag(input.seniorBox),
        flag(input.cheese),
        input.other,
        newCardBags(input),
        flag(input.tefapBags !== undefined),
        input.status ?? "entered",
        ...loadColumns(input.loads ?? []),
        input.intakeInitials ?? null,
        accountId,
      );
    return findCard(db, Number(lastInsertRowid)) as Card;
  } catch (error) {
    if (isUniqueViolation(error)) return "duplicate";
    throw error;
  }
}

export type UpdateResult = Card | "stale" | "duplicate";

// A card's weights fill three columns, one for each cart it can have.
function loadColumns(loads: readonly (number | null)[]): (number | null)[] {
  return [loads[0] ?? null, loads[1] ?? null, loads[2] ?? null];
}

// The changes that name a value: a missing or null field leaves the card as it was. The TEFAP
// bags are left out, because there null means "go back to the size rule".
function given(changes: CardChanges): Partial<Omit<CardChanges, "tefapBags">> {
  const { tefapBags: _byHand, ...rest } = changes;
  return Object.fromEntries(Object.entries(rest).filter(([, value]) => value != null));
}

export function updateCard(
  db: Database,
  current: Card,
  revision: number,
  changes: CardChanges,
): UpdateResult {
  const next = { ...current, ...given(changes) };

  try {
    const { changes: updated } = db
      .prepare(
        `UPDATE card SET number = ?, family_size = ?, arrival_method = ?, senior_box = ?,
           cheese = ?, other = ?, tefap_bags = ?, tefap_override = ?, status = ?,
           load_1 = ?, load_2 = ?, load_3 = ?, intake_initials = ?,
           called_order = CASE
             WHEN ? IN ('entered', 'left') THEN NULL
             WHEN called_order IS NULL AND ? IN ('called', 'confirmed')
               THEN (SELECT COALESCE(MAX(called_order), 0) + 1 FROM card WHERE shift_id = ?)
             ELSE called_order
           END,
           revision = revision + 1
         WHERE id = ? AND revision = ?`,
      )
      .run(
        next.number,
        next.familySize,
        next.arrivalMethod,
        flag(next.seniorBox),
        flag(next.cheese),
        next.other,
        bagsAfter(current, changes),
        flag(overrideAfter(current, changes)),
        next.status,
        ...loadColumns(next.loads),
        next.intakeInitials,
        next.status,
        next.status,
        current.shiftId,
        current.id,
        revision,
      );
    return updated === 0 ? "stale" : (findCard(db, current.id) as Card);
  } catch (error) {
    if (isUniqueViolation(error)) return "duplicate";
    throw error;
  }
}
