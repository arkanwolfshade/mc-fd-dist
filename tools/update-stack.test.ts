import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { describe, expect, it } from "vitest";

// update-stack.sh hands the site's hostname and the alert address to Terraform, and neither is
// in the repository. It runs here for real against a stand-in gcloud that records what it was
// asked. On Windows this needs Git's bash; elsewhere it uses the system's.
const WINDOWS = process.platform === "win32";
const BASH = WINDOWS ? "C:\\Program Files\\Git\\bin\\bash.exe" : "bash";
const HOST = "shifts.food-bank.example";

function updateStack(env: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "stack-")).replaceAll("\\", "/");
  const log = `${dir}/gcloud.log`;
  // Every path written here is inside the temporary folder this test has just made.
  /* eslint-disable security/detect-non-literal-fs-filename */
  writeFileSync(log, "");
  writeFileSync(`${dir}/gcloud`, '#!/usr/bin/env bash\necho "$*" >> "$STUB_LOG"\n');
  chmodSync(`${dir}/gcloud`, 0o755);
  const result = spawnSync(
    BASH,
    ["deploy/gcp/update-stack.sh", "mc-fd-dist", "a".repeat(40), "v1.0.0"],
    {
      env: {
        ...process.env,
        SITE_HOST: "",
        ALERT_EMAIL: "alerts@example.org",
        ...env,
        PATH: `${dir}${delimiter}${process.env.PATH ?? ""}`,
        STUB_LOG: log,
      },
      encoding: "utf8",
    },
  );
  const calls = readFileSync(log, "utf8");
  /* eslint-enable security/detect-non-literal-fs-filename */
  return { ...result, calls };
}

describe("update-stack.sh", () => {
  it("passes the site's hostname to Terraform", () => {
    const run = updateStack({ SITE_HOST: HOST });
    expect(run.status).toBe(0);
    expect(run.calls).toContain(`site_host=${HOST}`);
  });

  it("refuses to run without the hostname, before asking Google for anything", () => {
    const run = updateStack({});
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain("SITE_HOST");
    expect(run.calls).toBe("");
  });

  // The values go to Terraform as one comma-separated list, so a comma could set another input.
  it.each([`${HOST},project_id=other`, `https://${HOST}`, "two words", "localhost"])(
    "refuses %s as a hostname",
    (host) => {
      const run = updateStack({ SITE_HOST: host });
      expect(run.status).toBe(2);
      expect(run.calls).toBe("");
    },
  );
});
