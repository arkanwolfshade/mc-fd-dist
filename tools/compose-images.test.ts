import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

// Whatever a floating tag points to when the server pulls is what runs, including on a rebuilt
// server during a restore. So every image the server runs, except the app's own (which
// release.sh sets by digest through APP_IMAGE), is pinned by digest. See ADR 0029.

const compose = parse(readFileSync("deploy/compose.yaml", "utf8")) as {
  services: Record<
    string,
    {
      image: string;
      profiles?: string[];
      ports?: string[];
      environment?: Record<string, string>;
      read_only?: boolean;
      cap_drop?: string[];
      cap_add?: string[];
      security_opt?: string[];
      logging?: { driver: string };
    }
  >;
};

const pinned = /^[a-z0-9./-]+:\d+\.\d+\.\d+@sha256:[0-9a-f]{64}$/;

describe("deploy/compose.yaml", () => {
  const others = Object.entries(compose.services).filter(
    ([, service]) => !service.image.startsWith("${APP_IMAGE"),
  );

  it("runs the app by the image that .env names, and three other images", () => {
    expect(others.map(([name]) => name).sort()).toEqual(["aws", "caddy", "cloudflared"]);
  });

  it.each(others)("pins the %s image by version and digest", (_name, service) => {
    expect(service.image).toMatch(pinned);
  });

  // These run all the time and handle requests from the internet.
  it.each(["app", "caddy", "cloudflared"])("gives %s no privileges it does not need", (name) => {
    const service = compose.services[name];
    expect(service?.read_only).toBe(true);
    expect(service?.cap_drop).toEqual(["ALL"]);
    expect(service?.security_opt).toEqual(["no-new-privileges:true"]);
    // Caddy listens on ports 80 and 443.
    expect(service?.cap_add).toEqual(name === "caddy" ? ["NET_BIND_SERVICE"] : undefined);
  });

  // A release replaces containers, and Docker deletes a container's own log file with it.
  it.each(["app", "caddy", "cloudflared"])(
    "keeps the log of %s in the server's journal",
    (name) => {
      expect(compose.services[name]?.logging).toEqual({ driver: "journald" });
    },
  );

  // Some of GitHub's runners already use port 443, so the CI scripts publish HTTPS elsewhere. A
  // server sets nothing and gets 443. See actions/runner-images#15496.
  it("publishes HTTPS on 443 unless told otherwise, as both CI scripts do", () => {
    expect(compose.services.caddy?.ports).toEqual([
      "80:80",
      "${HTTPS_PORT:-443}:443",
      "${HTTPS_PORT:-443}:443/udp",
    ]);
    expect(readFileSync("deploy/smoke-test.sh", "utf8")).toMatch(/^HTTPS_PORT=8443$/m);
    expect(readFileSync("deploy/dast.sh", "utf8")).toMatch(/^HTTPS_PORT=8443$/m);
    expect(readFileSync("deploy/.env.example", "utf8")).not.toContain("HTTPS_PORT");
  });

  // Compose reads the whole file even for a service that is switched off, so a required variable
  // here would stop every server without a tunnel (and CI) from starting.
  it("starts the tunnel only when .env asks for it, and needs no token otherwise", () => {
    const tunnel = compose.services.cloudflared;
    expect(tunnel?.profiles).toEqual(["tunnel"]);
    expect(tunnel?.environment?.TUNNEL_TOKEN).not.toContain(":?");
  });
});
