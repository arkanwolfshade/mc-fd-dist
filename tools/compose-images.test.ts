import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

// Whatever a floating tag points to when the server pulls is what runs, including on a rebuilt
// server during a restore. So every image the server runs, except the app's own (which
// release.sh sets by digest through APP_IMAGE), is pinned by digest. See ADR 0029.

const compose = parse(readFileSync("deploy/compose.yaml", "utf8")) as {
  services: Record<
    string,
    { image: string; profiles?: string[]; environment?: Record<string, string> }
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

  // Compose reads the whole file even for a service that is switched off, so a required variable
  // here would stop every server without a tunnel (and CI) from starting.
  it("starts the tunnel only when .env asks for it, and needs no token otherwise", () => {
    const tunnel = compose.services.cloudflared;
    expect(tunnel?.profiles).toEqual(["tunnel"]);
    expect(tunnel?.environment?.TUNNEL_TOKEN).not.toContain(":?");
  });
});
