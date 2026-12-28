import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  AccountExistsError,
  changePassword,
  createAccount,
  deleteAccount,
  findAccountByUsername,
  listAccounts,
  ROLES,
  setAccountDisabled,
  withDevices,
} from "./accounts.js";
import type { Account, Connection, Role } from "./accounts.js";
import { activityCsv, listAudit } from "./audit.js";
import { listReturnedBatches } from "./batches.js";
import { ID_PARAMS } from "./card-routes.js";
import type { CardRouteContext } from "./card-routes.js";
import { findOpenShift, listCards, listShiftsBetween, waitingCardNumbers } from "./cards.js";
import { toCsv } from "./csv.js";
import { dailyRecapCsv, DAY_MS } from "./recap.js";
import { arrivalLabel, stillOpenRule, waitingCardsRule } from "./rules.js";
import { setShiftStatus } from "./shift-closing.js";
import { deleteAccountSessions } from "./sessions.js";
import { shiftSummary } from "./summary.js";

const AUDIT_LIMIT = 200;
const RECAP_MAX_DAYS = 366;

const USERNAME_PARAMS = { type: "object", properties: { username: { type: "string" } } } as const;
const PASSWORD_SCHEMA = { type: "string", minLength: 10, maxLength: 200 } as const;
const RANGE_QUERY = {
  type: "object",
  required: ["from", "to"],
  properties: {
    from: { type: "string", format: "date" },
    to: { type: "string", format: "date" },
  },
} as const;

type RangeQuery = { Querystring: { from: string; to: string } };

export interface AdminRouteContext extends CardRouteContext {
  connections: () => Connection[];
  timeZone: string | undefined;
}

// Every report checks its range, so that a reversed one is refused rather than answered empty.
async function refuseReversedRange(request: FastifyRequest<RangeQuery>, reply: FastifyReply) {
  if (request.query.from > request.query.to) {
    return reply.code(400).send({ error: "The start date must not be after the end date" });
  }
  return undefined;
}

// The newest changes for the Admin screen, and every change of a range of days as a file.
function registerActivityRoutes(app: FastifyInstance, context: AdminRouteContext): void {
  const { db, requireRole, timeZone } = context;
  const adminOnly = requireRole("admin");

  app.get("/api/admin/audit", { preHandler: adminOnly }, async () => listAudit(db, AUDIT_LIMIT));

  app.get<RangeQuery>(
    "/api/admin/reports/activity.csv",
    { preHandler: [adminOnly, refuseReversedRange], schema: { querystring: RANGE_QUERY } },
    async (request, reply) => {
      const { from, to } = request.query;
      return reply
        .type("text/csv; charset=utf-8")
        .header("content-disposition", `attachment; filename="activity-${from}-to-${to}.csv"`)
        .send(activityCsv(db, from, to, timeZone));
    },
  );
}

export function registerAdminRoutes(app: FastifyInstance, context: AdminRouteContext): void {
  const { db, currentAccount, requireRole, broadcast, closeEndedSockets, audit } = context;
  const adminOnly = requireRole("admin");

  function shiftsInRange(from: string, to: string) {
    // nosemgrep: rules_lgpl_javascript_dos_rule-layer7-object-dos -- loops over rows from our own database, which the date range only selects
    return listShiftsBetween(db, from, to).map((shift) => {
      const cards = listCards(db, shift.id);
      const returnedBatches = listReturnedBatches(db, shift.id);
      return {
        ...shift,
        cards,
        returnedBatches,
        summary: shiftSummary(cards, returnedBatches),
      };
    });
  }

  app.post<{ Params: { id: number } }>(
    "/api/shifts/:id/close",
    { preHandler: requireRole("distribution", "admin"), schema: { params: ID_PARAMS } },
    async (request, reply) => {
      const waiting = waitingCardNumbers(db, request.params.id);
      if (waiting.length > 0) {
        return reply.code(409).send({ error: waitingCardsRule(waiting) });
      }
      const shift = setShiftStatus(db, request.params.id, "closed");
      if (!shift) {
        return reply.code(404).send({ error: "Shift not found" });
      }
      audit(request, "shift.close", { date: shift.date });
      broadcast({ type: "shift", shift });
      return shift;
    },
  );

  app.post<{ Params: { id: number } }>(
    "/api/admin/shifts/:id/reopen",
    { preHandler: adminOnly, schema: { params: ID_PARAMS } },
    async (request, reply) => {
      const open = findOpenShift(db);
      if (open && open.id !== request.params.id) {
        return reply.code(409).send({ error: stillOpenRule(open.date, "reopening") });
      }
      const shift = setShiftStatus(db, request.params.id, "open");
      if (!shift) {
        return reply.code(404).send({ error: "Shift not found" });
      }
      audit(request, "shift.reopen", { date: shift.date });
      broadcast({ type: "shift", shift });
      return shift;
    },
  );

  const rangeRoute = {
    preHandler: [adminOnly, refuseReversedRange],
    schema: { querystring: RANGE_QUERY },
  };

  app.get<RangeQuery>("/api/admin/reports/totals", rangeRoute, async (request) => {
    const shifts = shiftsInRange(request.query.from, request.query.to);
    return {
      // nosemgrep: rules_lgpl_javascript_dos_rule-layer7-object-dos -- loops over rows from our own database, which the date range only selects
      shifts: shifts.map(({ id, date, status, summary }) => ({ id, date, status, summary })),
      totals: shiftSummary(
        shifts.flatMap((shift) => shift.cards),
        shifts.flatMap((shift) => shift.returnedBatches),
      ),
    };
  });

  app.get<RangeQuery>("/api/admin/reports/shifts.csv", rangeRoute, async (request, reply) => {
    const { from, to } = request.query;
    // nosemgrep: rules_lgpl_javascript_dos_rule-layer7-object-dos -- loops over rows from our own database, which the date range only selects
    const rows = shiftsInRange(from, to).map(({ date, status, summary }) => [
      date,
      status,
      summary.families.total,
      summary.families.cards,
      summary.families.partners,
      summary.families.left,
      summary.weight.total,
      summary.weight.cards,
      summary.weight.partners,
      summary.returnedWeight,
      summary.netWeight,
      summary.tefapBags,
      summary.seniorBoxes,
      summary.cheese,
      summary.distributedWithoutWeight,
      summary.families.deleted,
    ]);
    return reply
      .type("text/csv; charset=utf-8")
      .header("content-disposition", `attachment; filename="shifts-${from}-to-${to}.csv"`)
      .send(
        toCsv(
          [
            "date",
            "status",
            "families_total",
            "families_cards",
            "families_partners",
            "families_left",
            "weight_total",
            "weight_cards",
            "weight_partners",
            "returned_weight",
            "net_weight",
            "tefap_bags",
            "senior_boxes",
            "cheese",
            "distributed_without_weight",
            "cards_deleted",
          ],
          rows,
        ),
      );
  });

  app.get<RangeQuery>("/api/admin/reports/cards.csv", rangeRoute, async (request, reply) => {
    const { from, to } = request.query;
    const rows = shiftsInRange(from, to).flatMap((shift) =>
      // nosemgrep: rules_lgpl_javascript_dos_rule-layer7-object-dos -- loops over rows from our own database, which the date range only selects
      shift.cards.map((card) => [
        shift.date,
        card.number,
        card.familySize,
        arrivalLabel(card.arrivalMethod),
        card.seniorBox,
        card.cheese,
        card.tefapBags,
        card.tefapOverride,
        card.status,
        card.loads[0],
        card.loads[1],
        card.loads[2],
        card.totalWeight,
        card.other,
        card.intakeInitials,
      ]),
    );
    return reply
      .type("text/csv; charset=utf-8")
      .header("content-disposition", `attachment; filename="cards-${from}-to-${to}.csv"`)
      .send(
        toCsv(
          [
            "date",
            "card_number",
            "family_size",
            "arrival_method",
            "senior_box",
            "cheese",
            "tefap_bags",
            "tefap_override",
            "status",
            "cart_1",
            "cart_2",
            "cart_3",
            "total_weight",
            "other",
            "intake_initials",
          ],
          rows,
        ),
      );
  });

  app.get<RangeQuery>("/api/admin/reports/daily-recap.csv", rangeRoute, async (request, reply) => {
    const { from, to } = request.query;
    // The recap writes a row for every day, so a mistyped year must not tie up the server.
    if ((Date.parse(to) - Date.parse(from)) / DAY_MS >= RECAP_MAX_DAYS) {
      return reply.code(400).send({ error: `A daily recap covers at most ${RECAP_MAX_DAYS} days` });
    }
    return reply
      .type("text/csv; charset=utf-8")
      .header("content-disposition", `attachment; filename="daily-recap-${from}-to-${to}.csv"`)
      .send(dailyRecapCsv(from, to, shiftsInRange(from, to)));
  });

  app.get("/api/admin/accounts", { preHandler: adminOnly }, async () => {
    return withDevices(listAccounts(db), context.connections());
  });

  app.post<{ Body: { username: string; password: string; role: Role } }>(
    "/api/admin/accounts",
    {
      preHandler: adminOnly,
      schema: {
        body: {
          type: "object",
          required: ["username", "password", "role"],
          properties: {
            username: { type: "string", minLength: 1, maxLength: 100 },
            password: PASSWORD_SCHEMA,
            role: { enum: ROLES },
          },
        },
      },
    },
    async (request, reply) => {
      const { username, password, role } = request.body;
      try {
        await createAccount(db, { username, password, role });
      } catch (error) {
        if (error instanceof AccountExistsError) {
          return reply.code(409).send({ error: error.message });
        }
        throw error;
      }
      audit(request, "account.create", { username, role });
      return reply.code(201).send({ username, role });
    },
  );

  app.put<{ Params: { username: string }; Body: { disabled: boolean } }>(
    "/api/admin/accounts/:username/disabled",
    {
      preHandler: adminOnly,
      schema: {
        params: USERNAME_PARAMS,
        body: {
          type: "object",
          required: ["disabled"],
          properties: { disabled: { type: "boolean" } },
        },
      },
    },
    async (request, reply) => {
      const actor = currentAccount(request) as Account;
      const target = findAccountByUsername(db, request.params.username);
      if (!target) {
        return reply.code(404).send({ error: "Account not found" });
      }
      const { disabled } = request.body;
      if (disabled && target.id === actor.id) {
        return reply.code(409).send({ error: "You cannot turn off your own account" });
      }
      setAccountDisabled(db, target.id, disabled);
      audit(request, disabled ? "account.disable" : "account.enable", {
        username: target.username,
      });
      if (disabled) {
        // Every device signed in to it stops at once, as when a password changes.
        deleteAccountSessions(db, target.id);
        closeEndedSockets();
      }
      return reply.code(204).send();
    },
  );

  app.put<{ Params: { username: string }; Body: { password: string } }>(
    "/api/admin/accounts/:username/password",
    {
      preHandler: adminOnly,
      schema: {
        params: USERNAME_PARAMS,
        body: { type: "object", required: ["password"], properties: { password: PASSWORD_SCHEMA } },
      },
    },
    async (request, reply) => {
      const target = findAccountByUsername(db, request.params.username);
      if (!target) {
        return reply.code(404).send({ error: "Account not found" });
      }
      await changePassword(db, target.id, request.body.password);
      // Recorded first, because admins changing their own password end their session.
      audit(request, "account.password", { username: target.username });
      // A leaked shared password must stop working everywhere. See ADR 0007.
      deleteAccountSessions(db, target.id);
      closeEndedSockets();
      return reply.code(204).send();
    },
  );

  app.delete<{ Params: { username: string } }>(
    "/api/admin/accounts/:username",
    { preHandler: adminOnly, schema: { params: USERNAME_PARAMS } },
    async (request, reply) => {
      const actor = currentAccount(request) as Account;
      const target = findAccountByUsername(db, request.params.username);
      if (!target) {
        return reply.code(404).send({ error: "Account not found" });
      }
      if (target.id === actor.id) {
        return reply.code(409).send({ error: "You cannot remove your own account" });
      }
      // The activity log names accounts by username, so a name that has acted stays taken.
      if (listAccounts(db).some((a) => a.username === target.username && a.used)) {
        return reply.code(409).send({ error: "This account has been used. Turn it off instead." });
      }
      deleteAccount(db, target.id);
      closeEndedSockets();
      audit(request, "account.delete", { username: target.username });
      return reply.code(204).send();
    },
  );

  registerActivityRoutes(app, context);
}
