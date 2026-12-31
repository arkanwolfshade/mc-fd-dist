import type { Database } from "better-sqlite3";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Account, Role } from "./accounts.js";
import { listReturnedBatches } from "./batches.js";
import type { ReturnedBatch } from "./batches.js";
import {
  createCard,
  createShift,
  deleteCard,
  findCard,
  findCardByClientId,
  findOpenShift,
  findShift,
  findShiftByDate,
  listCards,
  updateCard,
} from "./cards.js";
import type { Card, CardChanges, NewCard, Shift } from "./cards.js";
import {
  ALL_ARRIVAL_METHODS,
  breaksCheeseRule,
  breaksDoorDashRule,
  canChangeStatus,
  canSwapPartner,
  cartCount,
  cartRule,
  cartsShown,
  CHEESE_RULE,
  DELETED,
  DOOR_DASH_RULE,
  enteredServed,
  fitsCarts,
  INITIALS_RULE,
  isLateCallBack,
  isPartnerMethod,
  missesOtherText,
  normalizeInitials,
  OTHER_TEXT_RULE,
  PARTNER_SWAP_RULE,
  SETTABLE_STATUSES,
  stillOpenRule,
  unweighedCarts,
  weighRule,
} from "./rules.js";
import { shiftSummary } from "./summary.js";

export const SHIFT_PARAMS = {
  type: "object",
  properties: { shiftId: { type: "integer" } },
} as const;
export const ID_PARAMS = { type: "object", properties: { id: { type: "integer" } } } as const;

export const DATE_OBJECT = {
  type: "object",
  required: ["date"],
  properties: { date: { type: "string", format: "date" } },
} as const;

// Sends the error reply and returns false unless the shift exists and accepts changes.
export function checkShiftOpen(db: Database, shiftId: number, reply: FastifyReply): boolean {
  const shift = findShift(db, shiftId);
  if (!shift) {
    void reply.code(404).send({ error: "Shift not found" });
    return false;
  }
  if (shift.status === "closed") {
    void reply.code(409).send({ error: "This shift is closed" });
    return false;
  }
  return true;
}

const CARD_DETAIL_PROPERTIES = {
  // The cap keeps a stray typed number from pushing the next number out of reach. See ADR 0049.
  number: { type: "integer", minimum: 1, maximum: 9999 },
  familySize: { type: "integer", minimum: 1, maximum: 100 },
  arrivalMethod: { type: "string", enum: ALL_ARRIVAL_METHODS },
  seniorBox: { type: "boolean" },
  cheese: { type: "boolean" },
  other: { type: "string", maxLength: 500 },
} as const;

const LOADS = {
  type: "array",
  maxItems: 3,
  items: { type: ["number", "null"], exclusiveMinimum: 0 },
} as const;

const NEW_CARD_BODY = {
  type: "object",
  required: ["clientId", "familySize", "arrivalMethod"],
  // Fields not listed here, such as status, are dropped before the handler sees them. So are the
  // extras an older version may still send from its queue of writes (ADR 0023).
  additionalProperties: false,
  properties: {
    clientId: { type: "string", minLength: 1, maxLength: 100 },
    ...CARD_DETAIL_PROPERTIES,
    seniorBox: { type: "boolean", default: false },
    cheese: { type: "boolean", default: false },
    other: { type: "string", maxLength: 500, default: "" },
    tefapBags: { type: "integer", minimum: 0, maximum: 20 },
    intakeInitials: { type: "string", maxLength: 10 },
    loads: LOADS,
  },
} as const;

const CARD_CHANGES_BODY = {
  type: "object",
  required: ["revision"],
  // Fields not listed here are dropped, so the activity log records only what changes.
  additionalProperties: false,
  properties: {
    revision: { type: "integer", minimum: 1 },
    writeId: { type: "string", minLength: 1, maxLength: 100 },
    ...CARD_DETAIL_PROPERTIES,
    tefapBags: { type: ["integer", "null"], minimum: 0, maximum: 20 },
    intakeInitials: { type: "string", maxLength: 10 },
    status: { type: "string", enum: SETTABLE_STATUSES },
    loads: LOADS,
  },
} as const;

export interface CardRouteContext {
  db: Database;
  currentAccount: (request: FastifyRequest) => Account | null;
  requireRole: (
    ...roles: Role[]
  ) => (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>;
  broadcast: (message: LiveMessage) => void;
  // The date at the food bank, as YYYY-MM-DD.
  today: () => string;
  closeEndedSockets: () => void;
  audit: (request: FastifyRequest, action: string, detail?: object) => void;
}

export type LiveMessage =
  | { type: "card"; card: Card }
  | { type: "shift"; shift: Shift }
  | { type: "batches"; shiftId: number; returnedBatches: ReturnedBatch[] };

// A request the rules refuse, with the status code to answer it with.
interface Refusal {
  code: 400 | 403;
  error: string;
}

// The fields of a new card that a request may set. Anything else it carries, such as the
// status, is left out, because the role rules below decide that.
function allowedFields(body: NewCard): NewCard {
  return {
    clientId: body.clientId,
    ...(body.number !== undefined ? { number: body.number } : {}),
    familySize: body.familySize,
    arrivalMethod: body.arrivalMethod,
    seniorBox: body.seniorBox,
    cheese: body.cheese,
    other: body.other,
    ...(body.tefapBags !== undefined ? { tefapBags: body.tefapBags } : {}),
    ...(body.intakeInitials !== undefined ? { intakeInitials: body.intakeInitials } : {}),
    ...(body.loads !== undefined ? { loads: body.loads } : {}),
    status: "entered",
  };
}

// The bags follow the Family's size, and only an admin may set them by hand. See ADR 0045.
function refuseBags(
  account: Account,
  { tefapBags }: Pick<CardChanges, "tefapBags">,
): Refusal | null {
  return tefapBags !== undefined && account.role !== "admin"
    ? { code: 403, error: "Only an admin can set the TEFAP bags" }
    : null;
}

const NO_INITIALS_RULE = "A partner Family entered at distribution has no intake initials";

// Whether this is a Door Dash or Helping Hands Family from Distribution's form. An admin uses both
// stations' forms, and only the front desk's gives initials. See ADR 0060.
function isFromDistribution(account: Account, input: NewCard): boolean {
  if (!isPartnerMethod(input.arrivalMethod)) return false;
  return (
    account.role === "distribution" ||
    (account.role === "admin" && input.intakeInitials === undefined)
  );
}

// A partner Family entered by Distribution: already served, no initials.
function settleServed(input: NewCard): Refusal | null {
  if (input.intakeInitials !== undefined) {
    return { code: 400, error: NO_INITIALS_RULE };
  }
  input.status = "distributed";
  return null;
}

// Any Family entered at the front desk, with the initials of who gave the details.
function settleWaiting(account: Account, input: NewCard): Refusal | null {
  if (account.role === "distribution") {
    return { code: 403, error: "Walk-in Families are entered at the front desk" };
  }
  if (input.loads) {
    return { code: 403, error: "Only distribution can record weights" };
  }
  const initials = normalizeInitials(input.intakeInitials ?? "");
  if (!initials) {
    return { code: 400, error: INITIALS_RULE };
  }
  input.intakeInitials = initials;
  return null;
}

// Builds the card to create, or says why it cannot be.
export function newCardFrom(account: Account, body: NewCard): NewCard | Refusal {
  if (breaksCheeseRule({ seniorBox: body.seniorBox, cheese: body.cheese })) {
    return { code: 400, error: CHEESE_RULE };
  }
  if (breaksDoorDashRule(body)) {
    return { code: 400, error: DOOR_DASH_RULE };
  }
  if (missesOtherText(body)) {
    return { code: 400, error: OTHER_TEXT_RULE };
  }
  const input = allowedFields(body);
  const refusal =
    refuseBags(account, input) ??
    (isFromDistribution(account, input) ? settleServed(input) : settleWaiting(account, input));
  if (refusal) {
    return refusal;
  }
  const carts = cartCount(input);
  if (!fitsCarts(input.loads ?? [], carts)) {
    return { code: 400, error: cartRule(carts) };
  }
  // One saved as distributed has its carts weighed already.
  const unweighed = unweighedCarts(input.loads ?? [], carts);
  if (input.status === "distributed" && unweighed.length > 0) {
    return { code: 400, error: weighRule(unweighed, "add the partner Family") };
  }
  return input;
}

// What the card would say after the change.
function refuseDescription(
  after: Pick<Card, "seniorBox" | "cheese" | "arrivalMethod" | "other">,
): Refusal | null {
  if (breaksCheeseRule(after)) {
    return { code: 400, error: CHEESE_RULE };
  }
  return missesOtherText(after) ? { code: 400, error: OTHER_TEXT_RULE } : null;
}

function refuseMethod(
  current: Card,
  after: Pick<Card, "arrivalMethod" | "seniorBox">,
): Refusal | null {
  const swaps = isPartnerMethod(after.arrivalMethod) !== isPartnerMethod(current.arrivalMethod);
  if (swaps && !canSwapPartner(current)) {
    return { code: 400, error: PARTNER_SWAP_RULE };
  }
  return breaksDoorDashRule(after) ? { code: 400, error: DOOR_DASH_RULE } : null;
}

// Tidies new initials in `changes`, or says why they can't be saved.
function settleInitials(current: Card, changes: CardChanges): Refusal | null {
  if (changes.intakeInitials === undefined) {
    return null;
  }
  if (enteredServed(current)) {
    return { code: 400, error: NO_INITIALS_RULE };
  }
  const initials = normalizeInitials(changes.intakeInitials);
  if (!initials) {
    return { code: 400, error: INITIALS_RULE };
  }
  changes.intakeInitials = initials;
  return null;
}

function refuseWeights(
  current: Card,
  after: Pick<Card, "familySize" | "status"> & Required<Pick<CardChanges, "loads">>,
): Refusal | null {
  const carts = cartCount(after);
  // A cart weighed before the Family's size was corrected keeps its place.
  const allowed = cartsShown({ familySize: after.familySize, loads: current.loads });
  if (!fitsCarts(after.loads, allowed)) {
    return { code: 400, error: cartRule(carts) };
  }
  // Checked whenever the card is distributed after the change, so that a weight can't be
  // cleared from a Family already served either.
  const unweighed = unweighedCarts(after.loads, carts);
  return after.status === "distributed" && unweighed.length > 0
    ? { code: 400, error: weighRule(unweighed) }
    : null;
}

// The rules about the card itself, whoever makes the change. The first one broken is the one shown.
function refuseByRules(current: Card, changes: CardChanges): Refusal | null {
  const after = { ...current, ...changes };
  return (
    refuseDescription(after) ??
    refuseMethod(current, after) ??
    settleInitials(current, changes) ??
    refuseWeights(current, after)
  );
}

// The details that Distribution's form leaves out, because the front desk gives them.
function refuseFrontDeskDetails(changes: CardChanges): Refusal | null {
  // Initials name who took the Family's details, so only the front desk and admins change them.
  if (changes.intakeInitials !== undefined) {
    return { code: 403, error: "Only the front desk can change the intake initials" };
  }
  if (changes.number !== undefined) {
    return { code: 403, error: "Only the front desk can change the card number" };
  }
  return null;
}

// The rules about who may change which details.
function refuseDetails(account: Account, changes: CardChanges): Refusal | null {
  if (changes.loads && account.role === "front_desk") {
    return { code: 403, error: "Only distribution can record weights" };
  }
  const refusal = account.role === "distribution" ? refuseFrontDeskDetails(changes) : null;
  return refusal ?? refuseBags(account, changes);
}

// The rules about who may make which change.
function refuseByRole(account: Account, current: Card, changes: CardChanges): Refusal | null {
  const refusal = refuseDetails(account, changes);
  if (refusal) {
    return refusal;
  }
  // Once the Family is called back, Distribution holds the card. See ADR 0024.
  const changesDetails = Object.keys(changes).some((field) => field !== "status");
  if (account.role === "front_desk" && changesDetails && current.status !== "entered") {
    return { code: 403, error: "The front desk can correct a card only while it is waiting" };
  }
  if (
    changes.status &&
    changes.status !== current.status &&
    !canChangeStatus(account.role, current.status, changes.status)
  ) {
    return { code: 403, error: "That status change is not allowed" };
  }
  return null;
}

// Says why `account` may not make `changes` to `current`, or null if it may.
function refuseChanges(
  account: Account,
  current: Card,
  changes: CardChanges,
  dayIsOver: boolean,
): Refusal | null {
  const { status, ...otherChanges } = changes;
  const lateCallBack = dayIsOver && isLateCallBack(account.role, current.status, status);
  return (
    refuseByRules(current, changes) ??
    refuseByRole(account, current, lateCallBack ? otherChanges : changes)
  );
}

// Whether a card's shift is of an earlier day than today at the food bank.
function isDayOver({ db, today }: CardRouteContext, card: Card): boolean {
  return (findShift(db, card.shiftId) as Shift).date < today();
}

// For a card entered by mistake. The card stays, struck out, and the activity log keeps what it
// held. See ADR 0019 and 0050.
function registerDeleteRoute(
  app: FastifyInstance,
  { db, requireRole, broadcast, audit }: CardRouteContext,
  lastWrites: Map<number, string | undefined>,
): void {
  app.delete<{ Params: { id: number } }>(
    "/api/cards/:id",
    {
      preHandler: requireRole("admin"),
      schema: { params: ID_PARAMS },
    },
    async (request, reply) => {
      const card = findCard(db, request.params.id);
      if (!card) {
        return reply.code(404).send({ error: "Card not found" });
      }
      if (!checkShiftOpen(db, card.shiftId, reply)) {
        return reply;
      }

      if (card.status === DELETED) {
        return reply.code(409).send({ error: "That card was already deleted", card });
      }

      const deleted = deleteCard(db, card.id);
      lastWrites.delete(card.id);
      const { id: _id, ...details } = card;
      audit(request, "card.delete", { shiftId: card.shiftId, number: card.number, card: details });
      broadcast({ type: "card", card: deleted });
      return deleted;
    },
  );
}

export function registerCardRoutes(app: FastifyInstance, context: CardRouteContext): void {
  const { db, currentAccount, requireRole, broadcast, audit } = context;

  app.post<{ Body: { date: string } }>(
    "/api/shifts",
    {
      preHandler: requireRole(),
      schema: { body: DATE_OBJECT },
    },
    async (request, reply) => {
      // Checked and written with no await between, so two stations can't both get past it.
      const open = findOpenShift(db);
      if (open && open.date !== request.body.date) {
        return reply.code(409).send({ error: stillOpenRule(open.date, "opening") });
      }
      const shift = createShift(db, request.body.date);
      if (shift === "duplicate") {
        return reply.code(409).send({ error: "A shift already exists for that date" });
      }
      audit(request, "shift.open", { date: shift.date });
      broadcast({ type: "shift", shift });
      return reply.code(201).send(shift);
    },
  );

  app.get<{ Querystring: { date: string } }>(
    "/api/shifts",
    {
      preHandler: requireRole(),
      schema: { querystring: DATE_OBJECT },
    },
    async (request, reply) => {
      // Unless the day's own shift is open, an earlier one that is open is answered instead: one
      // left open is finished before the day's opens, and one an admin reopened is corrected.
      // See ADR 0040.
      const requested = findShiftByDate(db, request.query.date);
      const open = findOpenShift(db);
      const shift =
        requested?.status !== "open" && open && open.date < request.query.date ? open : requested;
      if (!shift) {
        return reply.code(404).send({ error: "No shift for that date" });
      }
      const cards = listCards(db, shift.id);
      const returnedBatches = listReturnedBatches(db, shift.id);
      return {
        ...shift,
        cards,
        returnedBatches,
        summary: shiftSummary(cards, returnedBatches),
      };
    },
  );

  // The front desk enters Families who wait. Distribution enters Door Dash and Helping Hands
  // Families at the end of a shift, already served. See ADR 0023 and 0060.
  app.post<{ Params: { shiftId: number }; Body: NewCard }>(
    "/api/shifts/:shiftId/cards",
    {
      preHandler: requireRole(),
      schema: { params: SHIFT_PARAMS, body: NEW_CARD_BODY },
    },
    async (request, reply) => {
      const account = currentAccount(request) as Account;
      const retried = findCardByClientId(db, request.body.clientId);
      if (retried) {
        return reply.code(200).send(retried);
      }

      const { shiftId } = request.params;
      if (!checkShiftOpen(db, shiftId, reply)) {
        return reply;
      }
      const input = newCardFrom(account, request.body);
      if ("error" in input) {
        return reply.code(input.code).send({ error: input.error });
      }

      const card = createCard(db, shiftId, input, account.id);
      if (card === "duplicate") {
        return reply
          .code(409)
          .send({ error: "That card number is already in use", reason: "number-taken" });
      }
      audit(request, "card.create", { shiftId, number: card.number });
      broadcast({ type: "card", card });
      return reply.code(201).send(card);
    },
  );

  // The change each card was last given, so that one sent again because its reply was lost is
  // recognized rather than refused as out of date. See ADR 0014.
  // shortcut: kept in memory, so a repeat after a restart is refused as before. Store it with the
  // card if that is ever seen in a shift.
  const lastWrites = new Map<number, string | undefined>();

  app.patch<{
    Params: { id: number };
    Body: CardChanges & { revision: number; writeId?: string };
  }>(
    "/api/cards/:id",
    {
      preHandler: requireRole(),
      schema: { params: ID_PARAMS, body: CARD_CHANGES_BODY },
    },
    async (request, reply) => {
      const account = currentAccount(request) as Account;
      const { revision, writeId, ...changes } = request.body;

      const current = findCard(db, request.params.id);
      if (!current) {
        return reply.code(404).send({ error: "Card not found" });
      }
      if (writeId && lastWrites.get(current.id) === writeId) {
        return current;
      }
      if (!checkShiftOpen(db, current.shiftId, reply)) {
        return reply;
      }
      // A deleted card is kept as a record only. See ADR 0050.
      if (current.status === DELETED) {
        return reply.code(409).send({ error: "This card was deleted", card: current });
      }
      const refusal = refuseChanges(account, current, changes, isDayOver(context, current));
      if (refusal) {
        return reply.code(refusal.code).send({ error: refusal.error });
      }

      const result = updateCard(db, current, revision, changes);
      if (result === "stale") {
        return reply.code(409).send({
          error: "This card was changed at another station",
          card: findCard(db, current.id),
        });
      }
      if (result === "duplicate") {
        return reply.code(409).send({ error: "That card number is already in use" });
      }
      lastWrites.set(result.id, writeId);
      audit(request, "card.update", { shiftId: result.shiftId, number: result.number, changes });
      broadcast({ type: "card", card: result });
      return result;
    },
  );

  registerDeleteRoute(app, context, lastWrites);
}
