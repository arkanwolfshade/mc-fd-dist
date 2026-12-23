import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

// The Deploy workflow can release to more than one cloud, chosen by its `target` input. A
// mistake here would send a release to the wrong place, let one target's deploy cancel
// another's, or skip the shift-hours guard in production. See ADRs 0029 and 0037.

interface Step {
  name?: string;
  if?: string;
  id?: string;
  env?: Record<string, string>;
  run?: string;
  uses?: string;
  with?: Record<string, string | boolean | number>;
}

interface Job {
  needs?: string | string[];
  if?: string;
  environment?: string | { name: string };
  concurrency?: string | { group: string; "cancel-in-progress"?: boolean };
  permissions?: Record<string, string>;
  outputs?: Record<string, string>;
  "timeout-minutes"?: number;
  steps?: Step[];
}

const text = readFileSync(".github/workflows/deploy.yml", "utf8");
const workflow = parse(text) as {
  on: {
    workflow_dispatch: {
      inputs: Record<string, { type?: string; default?: unknown; options?: string[] }>;
    };
  };
  concurrency?: unknown;
  jobs: Record<string, Job>;
};

function jobNamed(id: string): Job {
  const found = workflow.jobs[id];
  if (!found) throw new Error(`deploy.yml has no job named ${id}`);
  return found;
}

function needsOf(job: Job): string[] {
  return [job.needs ?? []].flat();
}

function environmentOf(job: Job): string | undefined {
  return typeof job.environment === "string" ? job.environment : job.environment?.name;
}

function concurrencyOf(job: Job): string | undefined {
  return typeof job.concurrency === "string" ? job.concurrency : job.concurrency?.group;
}

const target = workflow.on.workflow_dispatch.inputs.target;
const targets = target?.options ?? [];
// Every job other than the one that checks the release deploys to one target.
const targetJobs = Object.keys(workflow.jobs).filter((id) => id !== "verify");

describe("the deploy target", () => {
  it("is chosen from a fixed list, and is GCP unless chosen otherwise", () => {
    expect(target?.type).toBe("choice");
    expect(targets).toContain("gcp");
    expect(target?.default).toBe("gcp");
  });

  it("has exactly one job for each target, and no job for a target that is not offered", () => {
    const byName = (a: string, b: string) => a.localeCompare(b);
    expect([...targetJobs].sort(byName)).toEqual([...targets].sort(byName));
  });

  it("runs only the chosen target's job", () => {
    for (const id of targetJobs) {
      expect(jobNamed(id).if, `${id} does not check the target`).toBe(`inputs.target == '${id}'`);
    }
  });

  it("is what the Release workflow deploys to when it starts a deploy itself", () => {
    const release = readFileSync(".github/workflows/release.yml", "utf8");
    const dispatch = release
      .split("\n")
      .find((line) => line.includes("gh workflow run deploy.yml"));
    expect(dispatch, "release.yml no longer starts Deploy").toBeDefined();
    const chosen = /--field target=(\S+)/.exec(dispatch ?? "")?.[1];
    expect(chosen ?? target?.default).toBe("gcp");
  });
});

describe("the release check", () => {
  it("comes first, and every target deploys only what it checked", () => {
    const verify = jobNamed("verify");
    for (const id of targetJobs) {
      const job = jobNamed(id);
      expect(needsOf(job), `${id} does not wait for the check`).toContain("verify");
      const checkout = (job.steps ?? []).find((step) => step.uses?.startsWith("actions/checkout@"));
      expect(checkout?.with?.ref, `${id} does not deploy the checked commit`).toBe(
        "${{ needs.verify.outputs.commit }}",
      );
    }
    expect(Object.keys(verify.outputs ?? {})).toEqual(
      expect.arrayContaining(["tag", "digest", "commit"]),
    );
  });

  it("refuses a release too old for the target, before anyone is asked to approve it", () => {
    const check = (jobNamed("verify").steps ?? []).find((step) => step.id === "release");
    expect(check?.run).toContain('release-checks.ts deployable "$TARGET" "$tag"');
    expect(check?.env?.TARGET).toBe("${{ inputs.target }}");
    expect(check?.if, "the check can be skipped").toBeUndefined();
  });

  it("needs no approval and no cloud credentials", () => {
    const verify = jobNamed("verify");
    expect(environmentOf(verify)).toBeUndefined();
    expect(verify.permissions?.["id-token"]).toBeUndefined();
  });
});

describe("each target", () => {
  it("is approved in its own environment and queued apart from the others", () => {
    expect(workflow.concurrency, "one queue for the whole workflow mixes the targets").toBe(
      undefined,
    );
    const environments = targetJobs.map((id) => environmentOf(jobNamed(id)));
    const groups = targetJobs.map((id) => concurrencyOf(jobNamed(id)));
    for (const [index, id] of targetJobs.entries()) {
      expect(environments[index], `${id} has no environment`).toBeDefined();
      expect(groups[index], `${id} has no concurrency group`).toBeDefined();
    }
    expect(new Set(environments).size).toBe(targetJobs.length);
    expect(new Set(groups).size).toBe(targetJobs.length);
  });

  // The only secret is where alerts are emailed. It is no credential, and the repository is
  // public, so the address cannot live in a file.
  it("signs in to its cloud without a stored key", () => {
    expect(text.replaceAll("secrets.ALERT_EMAIL", "")).not.toMatch(/secrets\./);
  });
});

describe("the AWS target", () => {
  it("deploys in the environment named for its platform, queued apart from the others", () => {
    const aws = jobNamed("aws");
    expect(environmentOf(aws)).toBe("aws");
    expect(concurrencyOf(aws)).toBe("deploy-aws");
  });

  it("waits for the shift to end unless forced", () => {
    const aws = jobNamed("aws");
    const wait = (aws.steps ?? []).find((step) => step.run?.includes("deploy-checks.ts wait"));
    expect(wait, "the AWS deploy no longer waits for a shift to end").toBeDefined();
    expect(wait?.if).toBe("${{ !inputs.force }}");
  });
});

describe("the Google Cloud target", () => {
  const stepsOf = (id: string) => jobNamed(id).steps ?? [];
  const textOf = (id: string) => JSON.stringify(jobNamed(id));

  it("is offered, and deploys to the trial, queued apart from production", () => {
    expect(targets).toContain("gcp");
    const gcp = jobNamed("gcp");
    expect(environmentOf(gcp)).toBe("gcp-trial");
    expect(concurrencyOf(gcp)).toBe("deploy-gcp-trial");
  });

  it("signs in through workload identity, never with a key or the AWS role", () => {
    const auth = stepsOf("gcp").find((step) =>
      step.uses?.startsWith("google-github-actions/auth@"),
    );
    expect(auth, "the Google job does not sign in to Google").toBeDefined();
    expect(auth?.with?.workload_identity_provider).toBe(
      "${{ vars.GCP_WORKLOAD_IDENTITY_PROVIDER }}",
    );
    expect(auth?.with?.service_account).toBe("${{ vars.GCP_DEPLOY_SERVICE_ACCOUNT }}");
    expect(auth?.with).not.toHaveProperty("credentials_json");
    expect(textOf("gcp")).not.toContain("AWS_DEPLOY_ROLE_ARN");
    expect(textOf("aws")).not.toMatch(/vars\.GCP_/);
  });

  it("waits for the shift to end unless forced, before it signs in to Google", () => {
    const steps = stepsOf("gcp");
    const waitAt = steps.findIndex((step) => step.run?.includes("deploy-checks.ts wait"));
    expect(waitAt, "the Google deploy no longer waits for a shift to end").toBeGreaterThan(-1);
    expect(steps[waitAt]?.if).toBe("${{ !inputs.force }}");
    const authAt = steps.findIndex((step) => step.uses?.startsWith("google-github-actions/auth@"));
    expect(waitAt, "a token made before a long wait could expire").toBeLessThan(authAt);
  });

  it("finds the server through its group, which names it", () => {
    const steps = stepsOf("gcp");
    const find = steps.find((step) => step.run?.includes("instance-groups managed list-instances"));
    expect(find, "the Google job does not look the server up").toBeDefined();
    expect(textOf("gcp"), "the group names the server, so no fixed name may be used").not.toMatch(
      /INSTANCE: mc-fd-dist/,
    );
    const release = steps.find((step) => step.run?.includes("release-on-server.sh"));
    expect(release?.env?.INSTANCE).toBe(`\${{ steps.${find?.id}.outputs.name }}`);
  });

  it("gives the stack update the alert address from a secret, and only that step", () => {
    const steps = stepsOf("gcp");
    const update = steps.find((step) => step.run?.includes("update-stack.sh"));
    expect(update?.env?.ALERT_EMAIL).toBe("${{ secrets.ALERT_EMAIL }}");
    const others = steps.filter((step) => step !== update);
    expect(
      JSON.stringify(others),
      "the address reaches a step that does not need it",
    ).not.toContain("ALERT_EMAIL");
  });

  it("gives the stack update the site's hostname from the environment's settings", () => {
    const update = stepsOf("gcp").find((step) => step.run?.includes("update-stack.sh"));
    expect(update?.env?.SITE_HOST).toBe("${{ vars.SITE_HOST }}");
  });

  it("can wait as long as the AWS job, with room left for the release", () => {
    expect(jobNamed("gcp")["timeout-minutes"]).toBe(jobNamed("aws")["timeout-minutes"]);
  });
});
