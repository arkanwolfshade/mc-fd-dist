import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { weeklyAction } from "./release-version.js";

// Each week the newest commits are released unattended if, and only if, Dependabot wrote all of
// them. A release can never be changed, so a mistake here publishes work nobody meant to ship.
// See ADR 0056.
const DEPENDABOT = "49699333+dependabot[bot]@users.noreply.github.com";
const PERSON = "someone@example.org";
const TAGS = ["v0.16.7", "v0.16.6", "v0.9.0", "not-a-version"];

describe("the weekly release", () => {
  it("does nothing when nothing has changed since the last release", () => {
    expect(weeklyAction(TAGS, [])).toEqual({ action: "none" });
  });

  it("releases the next patch version when Dependabot wrote every commit", () => {
    expect(weeklyAction(TAGS, [DEPENDABOT, DEPENDABOT])).toEqual({
      action: "release",
      version: "v0.16.8",
    });
  });

  it.each([
    ["a person wrote one of them", [DEPENDABOT, PERSON, DEPENDABOT]],
    ["a person wrote them all", [PERSON]],
    ["an address only looks like Dependabot's", ["dependabot[bot]@example.org"]],
  ])("only reminds when %s", (_name, authors) => {
    expect(weeklyAction(TAGS, authors)).toEqual({ action: "remind" });
  });

  it("only reminds when there is no release to count from", () => {
    expect(weeklyAction([], [DEPENDABOT])).toEqual({ action: "remind" });
  });
});

interface Step {
  id?: string;
  if?: string;
  run?: string;
  env?: Record<string, string>;
}

const workflow = parse(readFileSync(".github/workflows/weekly-release.yml", "utf8")) as {
  on: { schedule: { cron: string }[]; workflow_dispatch?: unknown; pull_request?: unknown };
  permissions: Record<string, string>;
  jobs: Record<string, { if?: string; permissions: Record<string, string>; steps: Step[] }>;
};

describe("the weekly release workflow", () => {
  const job = workflow.jobs.weekly;
  const steps = job?.steps ?? [];
  const publish = steps.find((step) => step.run?.includes("release.yml"));

  it("runs on Sunday at noon in Phoenix, and only on main", () => {
    expect(workflow.on.schedule).toEqual([{ cron: "0 19 * * 0" }]);
    expect(workflow.on.pull_request).toBeUndefined();
    expect(job?.if).toBe("github.ref == 'refs/heads/main'");
  });

  it("can only read, apart from starting a release and writing the reminder", () => {
    expect(workflow.permissions).toEqual({ contents: "read" });
    expect(job?.permissions).toEqual({ contents: "read", actions: "write", issues: "write" });
  });

  it("publishes the very commit it looked at, and only when told to release", () => {
    expect(publish?.if).toBe("steps.decide.outputs.action == 'release'");
    expect(publish?.run).toContain('-f commit="$GITHUB_SHA"');
    expect(publish?.run).toContain("-f dry_run=false");
  });

  // With any other spelling of the name the search finds nothing, and each week opens a new issue.
  it("finds the reminder it opened before", () => {
    const remind = steps.find((step) => step.run?.includes("gh issue create"));
    expect(remind?.run).toContain('--author "github-actions[bot]"');
  });

  // The deploy that Release starts waits for the maintainer in its environment. Nothing here
  // may go around that.
  it("never starts a deploy or approves one itself", () => {
    const all = steps.map((step) => step.run ?? "").join("\n");
    expect(all).not.toContain("deploy.yml");
    expect(all).not.toContain("pending_deployments");
  });
});
