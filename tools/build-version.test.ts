import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// A release does not rebuild (ADR 0029), so the commit must go in when CI builds the image.
describe("the commit in the image", () => {
  it("is passed to every image CI builds", () => {
    const builds = readFileSync(".github/workflows/ci.yml", "utf8")
      .split("\n")
      .filter((line) => line.includes("docker build "));
    expect(builds).toHaveLength(2);
    for (const build of builds) {
      expect(build).toContain('--build-arg APP_COMMIT="$GITHUB_SHA"');
    }
  });
});
