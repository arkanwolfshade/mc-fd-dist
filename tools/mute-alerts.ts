// Mutes the two outage alerts, Google's and Cloudflare's, while the site is meant to be down
// (ADR 0057). Each mute ends by itself. The workflow runs this file with plain node and no
// installed packages, so it may import nothing but Node's own modules.
//
//   node tools/mute-alerts.ts restart    the server's next nightly restart
//   node tools/mute-alerts.ts deploy     the next 15 minutes

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export type Reason = "restart" | "deploy";

export interface Interval {
  start: string;
  end: string;
}

export interface Settings {
  googleProject: string;
  googleToken: string;
  cloudflareAccount: string;
  cloudflareToken: string;
}

// The alert's name in deploy/gcp/stack/monitoring.tf.
export const SITE_DOWN = "mc-fd-dist: the site is not answering";

function interval(start: number, minutes: number): Interval {
  return {
    start: new Date(start).toISOString(),
    end: new Date(start + minutes * MINUTE).toISOString(),
  };
}

export function muteWindow(reason: Reason, now: Date): Interval {
  // Google refuses a start in the past, so it is a few seconds ahead.
  if (reason === "deploy") return interval(now.getTime() + 10_000, 15);
  // 3:25am in Phoenix, which keeps the same time all year. The server restarts at 3:30.
  const tonight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 10, 25);
  return interval(tonight > now.getTime() ? tonight : tonight + DAY, 20);
}

interface Problems {
  success?: boolean;
  error?: { message?: string };
  errors?: { message?: string }[];
}

// Only the service's own error message is ever shown: these logs are public, and Cloudflare's
// list of alerts holds the email address they go to.
async function ask<T>(url: string, token: string, body?: unknown): Promise<T> {
  // nosemgrep: rules_lgpl_javascript_ssrf_rule-node-ssrf -- both hosts are fixed below; only the project and account IDs vary, and the maintainer sets those in GitHub
  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : null,
    signal: AbortSignal.timeout(30_000),
  });
  const data = (await response.json()) as T & Problems;
  if (!response.ok || data.success === false) {
    const message = data.error?.message ?? data.errors?.[0]?.message ?? "";
    throw new Error(`${response.status} ${message}`);
  }
  return data;
}

function found<T>(alert: T | undefined): T {
  if (!alert) throw new Error("the outage alert was not found");
  return alert;
}

async function muteGoogle(settings: Settings, reason: Reason, when: Interval): Promise<void> {
  const project = `https://monitoring.googleapis.com/v3/projects/${settings.googleProject}`;
  const { alertPolicies = [] } = await ask<{
    alertPolicies?: { name: string; displayName: string }[];
  }>(`${project}/alertPolicies?pageSize=1000`, settings.googleToken);
  const alert = found(alertPolicies.find((policy) => policy.displayName === SITE_DOWN));
  await ask(`${project}/snoozes`, settings.googleToken, {
    displayName: `Planned ${reason}`,
    criteria: { policies: [alert.name] },
    interval: { startTime: when.start, endTime: when.end },
  });
}

async function muteCloudflare(settings: Settings, when: Interval): Promise<void> {
  const alerting = `https://api.cloudflare.com/client/v4/accounts/${settings.cloudflareAccount}/alerting/v3`;
  const { result } = await ask<{ result: { id: string; alert_type: string }[] }>(
    `${alerting}/policies`,
    settings.cloudflareToken,
  );
  const alert = found(result.find((policy) => policy.alert_type === "tunnel_health_event"));
  await ask(`${alerting}/silences`, settings.cloudflareToken, [
    { policy_id: alert.id, start_time: when.start, end_time: when.end },
  ]);
}

// Tries both services whatever happens to the first, and returns what went wrong.
export async function muteBoth(
  settings: Settings,
  reason: Reason,
  when: Interval,
): Promise<string[]> {
  const results = await Promise.allSettled([
    muteGoogle(settings, reason, when),
    muteCloudflare(settings, when),
  ]);
  return results.flatMap((result, index) =>
    result.status === "rejected"
      ? [`${index === 0 ? "Google" : "Cloudflare"}: ${(result.reason as Error).message}`]
      : [],
  );
}

function setting(name: string): string {
  // eslint-disable-next-line security/detect-object-injection -- the names are fixed, below
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} on the alert-mute environment.`);
  return value;
}

if (import.meta.main) {
  const reason = process.argv[2];
  if (reason !== "restart" && reason !== "deploy") {
    throw new Error("Usage: node tools/mute-alerts.ts restart | deploy");
  }
  const settings = {
    googleProject: setting("GCP_PROJECT_ID"),
    googleToken: setting("GOOGLE_TOKEN"),
    cloudflareAccount: setting("CLOUDFLARE_ACCOUNT_ID"),
    cloudflareToken: setting("CLOUDFLARE_NOTIFICATIONS_TOKEN"),
  };
  const when = muteWindow(reason, new Date());
  const problems = await muteBoth(settings, reason, when);
  for (const problem of problems) console.error(`::error title=Not muted::${problem}`);
  if (problems.length > 0) process.exit(1);
  console.log(`The outage alerts are muted from ${when.start} to ${when.end}.`);
}
