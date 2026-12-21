import type { Database } from "better-sqlite3";
import type { FastifyInstance } from "fastify";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAccount } from "./accounts.js";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { openDatabase } from "./db.js";

const PASSWORD = "correct-horse-battery";
const HEADER = "cf-connecting-ip";

// Behind the Cloudflare Tunnel every request reaches the app from Caddy's address, so the sign-in
// limit has to count attempts by the address the edge reports. Each wrong password costs a
// deliberate hashing delay, so ten of them take over 5 s (Vitest's limit) when the suite runs in
// parallel, as the commit hook's coverage run does.
describe("sign-in limit by client address", { timeout: 30_000 }, () => {
  let db: Database;
  let app: FastifyInstance | undefined;

  beforeEach(async () => {
    db = openDatabase(":memory:");
    await createAccount(db, { username: "pat", password: PASSWORD, role: "admin" });
  });

  afterEach(async () => {
    await app?.close();
    db.close();
  });

  async function start(clientIpHeader?: string) {
    app = await buildApp({
      db,
      cookieSecure: true,
      ...(clientIpHeader ? { clientIpHeader } : {}),
    });
  }

  function login(password: string, address?: string) {
    return app!.inject({
      method: "POST",
      url: "/api/login",
      payload: { username: "pat", password },
      headers: address ? { [HEADER]: address } : {},
    });
  }

  async function fail(times: number, address?: string) {
    for (let i = 0; i < times; i++) {
      await login("wrong-password-here", address);
    }
  }

  it("counts each reported address separately", async () => {
    await start(HEADER);
    await fail(10, "203.0.113.1");
    expect((await login(PASSWORD, "203.0.113.1")).statusCode).toBe(429);
    expect((await login(PASSWORD, "203.0.113.2")).statusCode).toBe(200);
  });

  it("counts one IPv6 network as one visitor, so changing address does not dodge the limit", async () => {
    await start(HEADER);
    for (let i = 1; i <= 10; i++) {
      await login("wrong-password-here", `2001:db8:0:1::${i}`);
    }
    expect((await login(PASSWORD, "2001:db8:0:1::99")).statusCode).toBe(429);
    expect((await login(PASSWORD, "2001:db8:0:2::1")).statusCode).toBe(200);
  });

  it("falls back to the connection's address when the header is missing", async () => {
    await start(HEADER);
    await fail(10);
    expect((await login(PASSWORD)).statusCode).toBe(429);
  });

  it("ignores the header unless the setting names it, so it cannot be used to dodge the limit", async () => {
    await start();
    for (let i = 0; i < 10; i++) {
      await login("wrong-password-here", `203.0.113.${i + 1}`);
    }
    expect((await login(PASSWORD, "203.0.113.99")).statusCode).toBe(429);
  });

  describe("CLIENT_IP_HEADER", () => {
    const load = (value: string | undefined) =>
      loadConfig({
        DATABASE_PATH: join(mkdtempSync(join(tmpdir(), "client-ip-")), "test.db"),
        ...(value === undefined ? {} : { CLIENT_IP_HEADER: value }),
      }).clientIpHeader;

    it("names the header, in lower case", () => {
      expect(load(" CF-Connecting-IP ")).toBe(HEADER);
    });

    it("is off when empty or unset", () => {
      expect(load("")).toBeUndefined();
      expect(load(undefined)).toBeUndefined();
    });
  });
});
