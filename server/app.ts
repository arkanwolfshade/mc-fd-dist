import cookie from "@fastify/cookie";
import rateLimit, { normalizeIP } from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import websocket from "@fastify/websocket";
import type { WebSocket } from "@fastify/websocket";
import type { Database } from "better-sqlite3";
import Fastify from "fastify";
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { ROLES, WORKING_ROLES } from "./accounts.js";
import type { Account, Connection, Role } from "./accounts.js";
import { registerAdminRoutes } from "./admin-routes.js";
import { recordAudit } from "./audit.js";
import { registerAuthRoutes, SESSION_COOKIE } from "./auth-routes.js";
import { registerBatchRoutes } from "./batch-routes.js";
import { registerCardRoutes } from "./card-routes.js";
import type { LiveMessage } from "./card-routes.js";
import { displayMessage, DISPLAY_ROUTES, hearsAsWall, registerDisplayRoutes } from "./display.js";
import { findSessionAccount } from "./sessions.js";
import { localDate, scheduleAutoClose } from "./shift-closing.js";

const SESSION_ENDED_CLOSE_CODE = 4401;
const KEEP_ALIVE_INTERVAL_MS = 30 * 1000;
const SAFE_HOST = /^[a-z0-9.-]+(:\d+)?$/i;

export interface AppOptions {
  db: Database;
  cookieSecure: boolean;
  trustProxy?: boolean;
  // Names a request header (lower case) that holds the client's address, for counting sign-in
  // attempts. Set it only when a proxy you control, such as the Cloudflare Tunnel, always writes
  // it: on a server reachable directly, a client could write it and dodge the limit.
  clientIpHeader?: string;
  // A test gives a stream of its own, to read what is logged.
  logger?: boolean | { stream: { write(line: string): void } };
  now?: () => number;
  clientDir?: string;
  autoCloseTimeZone?: string;
  // The release this server runs and the commit it was built from, when it knows them.
  build?: { version: string; commit: string };
}

// Browsers have differed on whether 'self' covers the live socket's ws: or wss:
// address, so it is listed by host. A host that could alter the policy is left out.
function registerSecurityHeaders(app: FastifyInstance, cookieSecure: boolean): void {
  app.addHook("onRequest", async (request, reply) => {
    // nosemgrep: rules_lgpl_javascript_dos_rule-regex-dos -- SAFE_HOST is anchored and has no nested repetition, so it runs in linear time
    const socketSource = SAFE_HOST.test(request.host)
      ? ` ${cookieSecure ? "wss" : "ws"}://${request.host}`
      : "";
    reply.header(
      "content-security-policy",
      `default-src 'self'; connect-src 'self'${socketSource}; object-src 'none'; ` +
        "base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
    );
    reply.header("x-content-type-options", "nosniff");
    reply.header("referrer-policy", "no-referrer");
    reply.header("x-frame-options", "DENY");
    reply.header(
      "permissions-policy",
      "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    );
    // The app loads nothing from other sites, so it can isolate itself from them entirely.
    reply.header("cross-origin-opener-policy", "same-origin");
    reply.header("cross-origin-embedder-policy", "require-corp");
    reply.header("cross-origin-resource-policy", "same-origin");
    if (cookieSecure) {
      reply.header("strict-transport-security", "max-age=31536000");
    }
    // Stations can be shared devices, so shift data must not be kept in any cache.
    if (request.url.startsWith("/api/")) {
      reply.header("cache-control", "no-store");
    }
  });
}

// The same-origin rule does not cover WebSockets, so a page on another site could try to listen
// with a station's cookie. Browsers always name the page's origin on these requests. A client that
// names none is not a browser, and still needs a session.
async function refuseOtherOrigins(request: FastifyRequest, reply: FastifyReply) {
  const { origin, host } = request.headers;
  if (origin !== undefined && URL.parse(origin)?.host !== host?.toLowerCase()) {
    return reply.code(403).send({ error: "Not allowed" });
  }
  return undefined;
}

// What the sign-in limit counts by: the address in the named header when there is one, else the
// connection's own address.
function clientAddress(header: string | undefined) {
  return (request: FastifyRequest): string => {
    const reported = header ? request.headers[header] : undefined;
    // One IPv6 connection holds a whole /64 of addresses, which this counts as one visitor.
    return normalizeIP(typeof reported === "string" && reported !== "" ? reported : request.ip);
  };
}

// The limits themselves are in CARD_DETAIL_PROPERTIES (card-routes.ts).
const LIMITS: Record<string, string> = {
  "/familySize": "# in Family must be a whole number from 1 to 100",
  "/number": "Card # must be a whole number from 1 to 9999",
};

// Fastify answers a value outside a route's schema with "Bad Request", and the stations show a
// refusal to the volunteer word for word.
function explainRefusedValues(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (!error.validation) return reply.send(error);
    request.log.info({ err: error }, error.message);
    const field = error.validation[0]?.instancePath ?? "";
    return reply
      .code(400)
      .send({ error: LIMITS[field] ?? "Check what you entered, then try again" });
  });
}

// For uptime monitoring and the container health check, so it needs no sign-in.
function registerHealthRoute(app: FastifyInstance, db: Database, build: AppOptions["build"]): void {
  app.get("/api/health", async (_request, reply) => {
    try {
      db.prepare("SELECT 1").get();
      const { version, commit } = build ?? {};
      return { status: "ok", ...(version ? { version } : {}), ...(commit ? { commit } : {}) };
    } catch {
      return reply.code(503).send({ status: "unavailable" });
    }
  });
}

// Cloudflare closes a connection that carries nothing for about two minutes, as in a quiet part of
// a shift, and each station then says it is offline for a moment. Browsers answer a ping themselves.
function keepConnectionsAlive(app: FastifyInstance): void {
  const timer = setInterval(() => {
    for (const client of app.websocketServer.clients) client.ping();
  }, KEEP_ALIVE_INTERVAL_MS);
  timer.unref();
  app.addHook("onClose", async () => clearInterval(timer));
}

// A device that fell behind can then be checked against its connection. The opening is logged as a
// request, but nothing else says that a live connection ended.
function logClose(
  socket: WebSocket,
  request: FastifyRequest,
  who: { username: string; wall: boolean },
  now: () => number,
): void {
  const openedAt = now();
  socket.on("close", (code) => {
    const seconds = Math.round((now() - openedAt) / 1000);
    request.log.info({ ...who, code, seconds }, "live connection closed");
  });
}

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const { db, cookieSecure, clientIpHeader, now = Date.now } = options;
  const app = Fastify({
    logger: options.logger ?? false,
    trustProxy: options.trustProxy ?? false,
  });

  registerSecurityHeaders(app, cookieSecure);
  explainRefusedValues(app);

  await app.register(cookie);
  await app.register(rateLimit, { global: false, keyGenerator: clientAddress(clientIpHeader) });
  await app.register(websocket);
  keepConnectionsAlive(app);
  if (options.clientDir) {
    await app.register(fastifyStatic, { root: options.clientDir });
  }

  function currentAccount(request: FastifyRequest): Account | null {
    const token = request.cookies[SESSION_COOKIE];
    return token ? findSessionAccount(db, token, now()) : null;
  }

  // The wall display may use only its own routes. Decided on the route the router matched, not
  // on the address as written, and before any route runs, so a route added later is closed to it
  // unless it is listed in DISPLAY_ROUTES. A request that matched no route is refused too. See
  // ADR 0033.
  app.addHook("onRequest", async (request, reply) => {
    const route = request.routeOptions.url;
    const open = route !== undefined && (!route.startsWith("/api/") || DISPLAY_ROUTES.has(route));
    if (!open && currentAccount(request)?.role === "display") {
      return reply.code(403).send({ error: "Not allowed" });
    }
    return undefined;
  });

  // With no roles named, a route is for those who work a shift. The display, which only reads,
  // must be named, so a route written without thinking of it is closed to it.
  function requireRole(...roles: Role[]) {
    const allowed: readonly Role[] = roles.length > 0 ? roles : WORKING_ROLES;
    return async (request: FastifyRequest, reply: FastifyReply) => {
      const account = currentAccount(request);
      if (!account) {
        return reply.code(401).send({ error: "Not signed in" });
      }
      if (!allowed.includes(account.role)) {
        return reply.code(403).send({ error: "Not allowed" });
      }
      return undefined;
    };
  }

  registerAuthRoutes(app, { db, cookieSecure, now, currentAccount, requireRole });

  registerHealthRoute(app, db, options.build);

  // Stations only listen on this socket. All writes go through the HTTP routes, so
  // that validation and role checks live in one place.
  const listeners = new WeakMap<object, Connection & { wall: boolean }>();
  app.get(
    "/api/live",
    { websocket: true, preValidation: [refuseOtherOrigins, requireRole(...ROLES)] },
    (socket, request) => {
      const { username, role } = currentAccount(request) as Account;
      const token = request.cookies[SESSION_COOKIE] as string;
      const wall = hearsAsWall(role, request.url);
      listeners.set(socket, { username, token, wall });
      logClose(socket, request, { username, wall }, now);
    },
  );

  // A socket outlives its session unless checked, so a changed password, a sign-out
  // or an expiry must also stop live updates. See ADR 0007.
  function openSocketsWithSessions() {
    const sockets = [];
    for (const client of app.websocketServer.clients) {
      if (client.readyState !== client.OPEN) continue;
      const token = listeners.get(client)?.token;
      if (token && findSessionAccount(db, token, now())) {
        sockets.push(client);
      } else {
        client.close(SESSION_ENDED_CLOSE_CODE, "Session ended");
      }
    }
    return sockets;
  }

  // Who holds each open live connection, for the Admin screen.
  function connections(): Connection[] {
    return openSocketsWithSessions().map((socket) => listeners.get(socket) as Connection);
  }

  // A wall is sent a trimmed copy of each change, or nothing. The stations get it whole.
  function broadcast(message: LiveMessage): void {
    const everything = JSON.stringify(message);
    const shown = displayMessage(message);
    const trimmed = shown ? JSON.stringify(shown) : null;
    for (const socket of openSocketsWithSessions()) {
      const data = listeners.get(socket)?.wall ? trimmed : everything;
      if (data) socket.send(data);
    }
  }

  const routeContext = {
    db,
    currentAccount,
    requireRole,
    broadcast,
    today: () => localDate(now(), options.autoCloseTimeZone),
    closeEndedSockets: () => void openSocketsWithSessions(),
    audit: (request: FastifyRequest, action: string, detail?: object) => {
      const actor = currentAccount(request)?.username ?? "unknown";
      recordAudit(db, { at: now(), actor, action, ...(detail ? { detail } : {}) });
    },
  };
  registerCardRoutes(app, routeContext);
  registerBatchRoutes(app, routeContext);
  registerDisplayRoutes(app, routeContext);
  registerAdminRoutes(app, { ...routeContext, connections, timeZone: options.autoCloseTimeZone });

  if (options.autoCloseTimeZone) {
    scheduleAutoClose(app, { db, timeZone: options.autoCloseTimeZone, now, broadcast });
  }

  return app;
}
