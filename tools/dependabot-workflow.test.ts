import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

// Dependabot's minor, patch and digest updates merge with nobody reading them (ADR 0044). A
// mistake here could merge a major update, hand the maintainer's token to someone else's code,
// or leave a record that says a person reviewed what no person did.

interface Step {
  id?: string;
  if?: string;
  run?: string;
  uses?: string;
  shell?: string;
  env?: Record<string, string>;
}

interface Job {
  needs?: string[];
  if?: string;
  environment?: string;
  permissions?: Record<string, string>;
  steps: Step[];
}

const path = ".github/workflows/dependabot-auto-merge.yml";
const text = readFileSync(path, "utf8");
const workflow = parse(text) as {
  on: {
    pull_request?: unknown;
    pull_request_target?: unknown;
    push: { branches: string[] };
    workflow_run: { workflows: string[]; types: string[]; branches: string[] };
  };
  permissions: Record<string, string>;
  jobs: Record<string, Job>;
};

function jobNamed(id: string): Job {
  const found = workflow.jobs[id];
  if (!found) throw new Error(`${path} has no job named ${id}`);
  return found;
}

const script = (job: Job) => job.steps.map((step) => step.run ?? "").join("\n");
const oneLine = (condition = "") => condition.replace(/\s+/g, " ");
const TOKEN = "${{ secrets.DEPENDABOT_AUTOMERGE_TOKEN }}";

describe("the Dependabot workflow", () => {
  it("never runs a pull request's code with the base branch's secrets", () => {
    expect(workflow.on).toHaveProperty("pull_request");
    expect(workflow.on.pull_request_target).toBeUndefined();
    expect(text).not.toContain("actions/checkout");
  });

  it("can only read, unless a job asks for more", () => {
    expect(workflow.permissions).toEqual({ contents: "read" });
    expect(jobNamed("approve").permissions).toEqual({ "pull-requests": "read" });
    expect(jobNamed("nudge").permissions).toEqual({});
    expect(jobNamed("alert").permissions).toEqual({ issues: "write", "pull-requests": "read" });
  });

  it("pins every action to a full commit, with its version in a comment", () => {
    const uses = text.split("\n").filter((line) => /^\s*(- )?uses:/.test(line));
    expect(uses.length).toBeGreaterThan(0);
    for (const line of uses) expect(line).toMatch(/@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
  });
});

describe("approving an update", () => {
  const approve = () => jobNamed("approve");
  const act = () => {
    const found = approve().steps.find((step) => step.run?.includes("--approve"));
    if (!found) throw new Error("no step approves");
    return found;
  };

  it("happens only for a pull request that Dependabot opened and last pushed to", () => {
    const condition = oneLine(approve().if);
    expect(condition).toContain("github.event_name == 'pull_request'");
    expect(condition).toContain("github.event.pull_request.user.login == 'dependabot[bot]'");
    expect(condition).toContain("github.actor == 'dependabot[bot]'");
  });

  it("leaves a major update for a person", () => {
    expect(act().if).toBe("steps.metadata.outputs.update-type != 'version-update:semver-major'");
    expect(approve().steps[0]?.id).toBe("metadata");
    expect(approve().steps[0]?.uses).toContain("dependabot/fetch-metadata@");
  });

  it("says plainly that no person reviewed the change, and labels it", () => {
    expect(act().run).toContain("No person reviewed this change");
    expect(act().run).toContain("ADR 0044");
    expect(act().run).toContain("labels[]=auto-merged");
  });

  it("merges by squashing, once the required checks pass", () => {
    expect(act().run).toContain('gh pr merge "$PR" --auto --squash');
    expect(act().run).not.toContain("--admin");
  });

  it("acts with the maintainer's token, so that the merge starts CI on main", () => {
    expect(act().env?.["GH_TOKEN"]).toBe(TOKEN);
  });
});

describe("bringing the next update up to date", () => {
  const nudge = () => jobNamed("nudge");

  it("happens after a push to main, from the environment that only main can use", () => {
    expect(workflow.on.push.branches).toEqual(["main"]);
    expect(oneLine(nudge().if)).toBe(
      "github.event_name == 'push' && github.ref == 'refs/heads/main'",
    );
    expect(nudge().environment).toBe("dependabot-automation");
  });

  it("asks Dependabot to rebase only its own pull requests that are set to merge", () => {
    const run = script(nudge());
    expect(run).toContain("--author app/dependabot");
    expect(run).toContain("select(.autoMergeRequest)");
    expect(run).toContain("behind_by");
    expect(run).toContain('--body "@dependabot rebase"');
  });

  it("fails loudly when the token no longer works", () => {
    // bash with pipefail: without it, a failed list piped into a loop would look like success.
    expect(nudge().steps.map((step) => step.shell)).toEqual(["bash"]);
  });
});

describe("raising the alarm", () => {
  const alert = () => jobNamed("alert");

  it("watches CI and CodeQL on Dependabot's branches", () => {
    expect(workflow.on.workflow_run).toEqual({
      workflows: ["CI", "CodeQL"],
      types: ["completed"],
      branches: ["dependabot/**"],
    });
  });

  it("covers a failed approval, rebase request, or check, from this repository only", () => {
    expect(alert().needs).toEqual(["approve", "nudge"]);
    const condition = oneLine(alert().if);
    expect(condition).toContain("always()");
    expect(condition).toContain("needs.approve.result == 'failure'");
    expect(condition).toContain("needs.nudge.result == 'failure'");
    expect(condition).toContain("github.event.workflow_run.conclusion == 'failure'");
    expect(condition).toContain(
      "github.event.workflow_run.head_repository.full_name == github.repository",
    );
  });

  it("holds no token of the maintainer's, and puts no outside text into a script", () => {
    expect(JSON.stringify(alert())).not.toContain("secrets.DEPENDABOT");
    expect(script(alert())).not.toContain("${{");
  });
});

describe("what Dependabot proposes", () => {
  // Dependabot's own default is 3 days. Security updates are not held back at all.
  it("holds every new release back a week, since nobody reads what merges", () => {
    const { updates } = parse(readFileSync(".github/dependabot.yml", "utf8")) as {
      updates: { "package-ecosystem": string; cooldown?: { "default-days": number } }[];
    };
    expect(updates.length).toBeGreaterThan(0);
    const held = updates.map((update) => [update["package-ecosystem"], update.cooldown]);
    expect(held).toEqual(
      updates.map((update) => [update["package-ecosystem"], { "default-days": 7 }]),
    );
  });
});

describe("what the automation relies on", () => {
  it("lets an administrator bypass a ruleset only through a pull request", () => {
    for (const name of ["protect-main", "pull-requests-need-ci"]) {
      const ruleset = JSON.parse(readFileSync(`.github/rulesets/${name}.json`, "utf8")) as {
        bypass_actors: { bypass_mode: string }[];
      };
      expect(ruleset.bypass_actors.map((actor) => actor.bypass_mode)).toEqual(["pull_request"]);
    }
  });

  it("checks that the image still runs the Node major the project asks for", () => {
    const ci = parse(readFileSync(".github/workflows/ci.yml", "utf8")) as {
      jobs: Record<string, Job>;
    };
    const run = script(ci.jobs["container"] ?? { steps: [] });
    expect(run).toContain(".engines.node");
    expect(run).toContain("process.versions.node");
  });
});
