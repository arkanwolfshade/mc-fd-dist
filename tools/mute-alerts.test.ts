import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parse } from "yaml";
import { muteBoth, muteWindow, SITE_DOWN } from "./mute-alerts.js";

const WINDOW = { start: "2026-12-25T10:25:00.000Z", end: "2026-12-25T10:45:00.000Z" };
const SETTINGS = {
  googleProject: "food-bank",
  googleToken: "google-token",
  cloudflareAccount: "account",
  cloudflareToken: "cloudflare-token",
};
const SITE_POLICY = "projects/food-bank/alertPolicies/1";

interface Answer {
  status?: number;
  body: unknown;
}

// Stands in for both services: answers each address from the list, and records what was sent.
function answering(answers: Record<string, Answer>) {
  const sent: { url: string; token: string | null; body: unknown }[] = [];
  vi.stubGlobal("fetch", (address: string, init: RequestInit) => {
    const url = address.split("?")[0] ?? "";
    const key = `${init.method ?? "GET"} ${url}`;
    const answer = answers[key];
    if (!answer) throw new Error(`Unexpected request: ${key}`);
    if (typeof init.body === "string") {
      const token = new Headers(init.headers).get("authorization");
      sent.push({ url, token, body: JSON.parse(init.body) });
    }
    return Promise.resolve(Response.json(answer.body, { status: answer.status ?? 200 }));
  });
  return sent;
}

const GOOGLE = "https://monitoring.googleapis.com/v3/projects/food-bank";
const CLOUDFLARE = "https://api.cloudflare.com/client/v4/accounts/account/alerting/v3";
const WORKING: Record<string, Answer> = {
  [`GET ${GOOGLE}/alertPolicies`]: {
    body: {
      alertPolicies: [
        { name: SITE_POLICY, displayName: SITE_DOWN },
        { name: "projects/food-bank/alertPolicies/2", displayName: "mc-fd-dist: no backup" },
      ],
    },
  },
  [`POST ${GOOGLE}/snoozes`]: { body: {} },
  [`GET ${CLOUDFLARE}/policies`]: {
    body: {
      success: true,
      result: [
        { id: "tunnel", alert_type: "tunnel_health_event" },
        { id: "other", alert_type: "billing_usage_alert" },
      ],
    },
  },
  [`POST ${CLOUDFLARE}/silences`]: { body: { success: true } },
};

afterEach(() => vi.unstubAllGlobals());

describe("the time to mute", () => {
  it("covers the server's 3:30am restart in Phoenix, booked beforehand", () => {
    expect(muteWindow("restart", new Date("2026-12-25T06:07:00Z"))).toEqual(WINDOW);
  });

  it("is the next night's when this one has begun, since a mute can't start in the past", () => {
    expect(muteWindow("restart", new Date("2026-12-24T10:25:00Z"))).toEqual(WINDOW);
  });

  it("is a quarter of an hour for a deploy, starting at once", () => {
    expect(muteWindow("deploy", new Date("2026-12-25T01:00:00Z"))).toEqual({
      start: "2026-12-25T01:00:10.000Z",
      end: "2026-12-25T01:15:10.000Z",
    });
  });
});

describe("muting", () => {
  it("mutes only the two outage alerts, so a missed backup still tells someone", async () => {
    const sent = answering(WORKING);
    expect(await muteBoth(SETTINGS, "restart", WINDOW)).toEqual([]);
    expect(sent).toHaveLength(2);
    expect(sent).toContainEqual({
      url: `${GOOGLE}/snoozes`,
      token: "Bearer google-token",
      body: {
        displayName: "Planned restart",
        criteria: { policies: [SITE_POLICY] },
        interval: { startTime: WINDOW.start, endTime: WINDOW.end },
      },
    });
    expect(sent).toContainEqual({
      url: `${CLOUDFLARE}/silences`,
      token: "Bearer cloudflare-token",
      body: [{ policy_id: "tunnel", start_time: WINDOW.start, end_time: WINDOW.end }],
    });
  });

  it("still mutes one service when the other refuses, and says which and why", async () => {
    const sent = answering({
      ...WORKING,
      [`GET ${GOOGLE}/alertPolicies`]: { status: 403, body: { error: { message: "denied" } } },
    });
    expect(await muteBoth(SETTINGS, "deploy", WINDOW)).toEqual(["Google: 403 denied"]);
    expect(sent.map((request) => request.url)).toEqual([`${CLOUDFLARE}/silences`]);
  });

  it("does not take Cloudflare's refusal for success when it comes with a 200", async () => {
    answering({
      ...WORKING,
      [`POST ${CLOUDFLARE}/silences`]: {
        body: { success: false, errors: [{ message: "bad time" }] },
      },
    });
    expect(await muteBoth(SETTINGS, "deploy", WINDOW)).toEqual(["Cloudflare: 200 bad time"]);
  });

  it("says so when an alert is gone, instead of muting nothing", async () => {
    answering({
      ...WORKING,
      [`GET ${GOOGLE}/alertPolicies`]: { body: {} },
      [`GET ${CLOUDFLARE}/policies`]: { body: { success: true, result: [] } },
    });
    expect(await muteBoth(SETTINGS, "deploy", WINDOW)).toEqual([
      "Google: the outage alert was not found",
      "Cloudflare: the outage alert was not found",
    ]);
  });
});

interface Step {
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
}
interface Workflow {
  on: { schedule?: { cron: string }[] };
  jobs: Record<
    string,
    { if?: string; environment?: string; permissions?: Record<string, string>; steps: Step[] }
  >;
}

function workflow(name: string): Workflow {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed names, below
  return parse(readFileSync(`.github/workflows/${name}.yml`, "utf8")) as Workflow;
}

describe("the workflow", () => {
  const { on, jobs } = workflow("mute-alerts");
  const job = jobs.mute;

  // GitHub has started this repository's scheduled runs up to 21 hours late.
  it("still books the next night when GitHub starts it 21 hours late", () => {
    const [minute, hour] = (on.schedule?.[0]?.cron ?? "").split(" ").map(Number);
    const due = Date.UTC(2026, 11, 24, hour, minute);
    const late = new Date(due + 21 * 60 * 60 * 1000);
    expect(muteWindow("restart", new Date(due))).toEqual(WINDOW);
    expect(muteWindow("restart", late)).toEqual(WINDOW);
  });

  it("signs in from its own environment, on main, apart from the one that deploys", () => {
    expect(job?.environment).toBe("alert-mute");
    expect(job?.if).toBe("github.ref == 'refs/heads/main'");
    expect(job?.permissions).toEqual({ contents: "read", "id-token": "write" });
  });

  // An installed package would run beside the Cloudflare key.
  it("installs no packages", () => {
    expect(JSON.stringify(job?.steps)).not.toMatch(/npm|npx/);
  });
});

describe("the deploy", () => {
  const steps = workflow("deploy").jobs.gcp?.steps ?? [];
  const at = (text: string) => steps.findIndex((step) => step.run?.includes(text));
  const mute = steps[at("mute-alerts.yml")];

  it("mutes the alerts after waiting for the shift and before it touches the server", () => {
    expect(at("mute-alerts.yml")).toBeGreaterThan(at("deploy-checks.ts wait"));
    expect(at("mute-alerts.yml")).toBeLessThan(at("update-stack.sh"));
  });

  it("goes on with a warning when it can't", () => {
    expect(mute?.run).toContain("|| echo");
    expect(mute?.run).toContain("::warning");
  });
});

describe("the Google sign-in", () => {
  const terraform = readFileSync("deploy/gcp/bootstrap/main.tf", "utf8");
  const block = (start: string) => {
    const from = terraform.indexOf(start);
    expect(from, `${start} is missing`).toBeGreaterThan(-1);
    return terraform.slice(from, terraform.indexOf("\n}\n", from));
  };

  // github-deploy trusts every token that the pool "github" lets in. The daily job has no
  // reviewer, so in that pool it could deploy.
  it("has a pool of its own, so it can never act as the deploy account", () => {
    const provider = block('resource "google_iam_workload_identity_pool_provider" "mute"');
    expect(provider).toContain("google_iam_workload_identity_pool.mute.");
    expect(provider).toContain(":environment:${var.mute_environment}'");
    const member = block('resource "google_service_account_iam_member" "github_can_mute"');
    expect(member).toContain("google_iam_workload_identity_pool.mute.name");
    expect(member).toContain("google_service_account.github_mute.name");
  });

  it("can find alerts and mute them, and nothing else", () => {
    const roles = block('resource "google_project_iam_member" "mute"').match(/roles\/[\w.]+/g);
    expect(roles).toEqual(["roles/monitoring.snoozeEditor", "roles/monitoring.alertPolicyViewer"]);
    expect(terraform.match(/google_service_account\.github_mute\.email/g)).toHaveLength(1);
  });

  it("looks for the alert by the name the stack gives it", () => {
    expect(SITE_DOWN).toBe("mc-fd-dist: the site is not answering");
    expect(readFileSync("deploy/gcp/stack/monitoring.tf", "utf8")).toContain(
      '"${local.name}: the site is not answering"',
    );
  });
});
