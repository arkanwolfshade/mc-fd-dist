import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { describe, expect, it } from "vitest";

// patching.sh sets up a server's automatic updates and, run with `check`, reports that they are
// working. It runs here for real against a folder that stands in for the server's root, and
// stand-ins for systemctl and curl. See ADR 0055.
const WINDOWS = process.platform === "win32";
// The one in usr/bin, because the one in bin puts Git's own curl ahead of the stand-in.
const BASH = WINDOWS ? "C:\\Program Files\\Git\\usr\\bin\\bash.exe" : "bash";
const GIT_TOOLS = "C:\\Program Files\\Git\\usr\\bin";
const METRIC = "custom.googleapis.com/mc_fd_dist/patching_ok";

// Answers the two metadata questions, and records what is sent to Monitoring.
const CURL = `#!/usr/bin/env bash
case "$*" in
  *project/project-id*) echo mc-fd-dist ;;
  *service-accounts/default/token*) echo '{"access_token":"a-token","expires_in":3599}' ;;
  *) echo "$*" >> "$STUB_LOG" ;;
esac
`;
const SYSTEMCTL = `#!/usr/bin/env bash
echo "systemctl $*" >> "$STUB_LOG"
`;

// Every path used here is inside the temporary folder the test has just made.
/* eslint-disable security/detect-non-literal-fs-filename */
function server() {
  const root = mkdtempSync(join(tmpdir(), "patching-")).replaceAll("\\", "/");
  const log = `${root}/calls.log`;
  writeFileSync(log, "");
  for (const folder of ["bin", "etc/apt/apt.conf.d", "etc/systemd/system", "var/run"]) {
    mkdirSync(`${root}/${folder}`, { recursive: true });
  }
  mkdirSync(`${root}/var/lib/apt/periodic`, { recursive: true });
  for (const [name, text] of [
    ["curl", CURL],
    ["systemctl", SYSTEMCTL],
  ] as const) {
    writeFileSync(`${root}/bin/${name}`, text);
    chmodSync(`${root}/bin/${name}`, 0o755);
  }
  const path = [`${root}/bin`, WINDOWS ? GIT_TOOLS : "", process.env.PATH ?? ""]
    .filter(Boolean)
    .join(delimiter);

  return {
    run: (...args: string[]) =>
      spawnSync(BASH, ["deploy/patching.sh", ...args], {
        env: { ...process.env, PATH: path, PATCHING_ROOT: root, STUB_LOG: log },
        encoding: "utf8",
      }),
    // apt touches these when it has fetched the package lists, and when an install run ends well.
    stamp: (name: "update-stamp" | "upgrade-stamp", hoursAgo: number) => {
      const file = `${root}/var/lib/apt/periodic/${name}`;
      writeFileSync(file, "");
      const when = new Date(Date.now() - hoursAgo * 3_600_000);
      utimesSync(file, when, when);
    },
    needsRestart: () => writeFileSync(`${root}/var/run/reboot-required`, ""),
    read: (file: string) =>
      existsSync(`${root}/${file}`) ? readFileSync(`${root}/${file}`, "utf8") : "",
    sent: () =>
      readFileSync(log, "utf8")
        .split("\n")
        .filter((line) => line.includes("timeSeries")),
  };
}
/* eslint-enable security/detect-non-literal-fs-filename */

describe.skipIf(WINDOWS && !existsSync(BASH))("patching.sh", { timeout: 30_000 }, () => {
  it("installs ordinary updates as well as security ones, and restarts at night", () => {
    const host = server();
    expect(host.run().status).toBe(0);
    const apt = host.read("etc/apt/apt.conf.d/52mc-fd-dist");
    expect(apt).toContain('Allowed-Origins:: "${distro_id}:${distro_codename}-updates";');
    expect(apt).toContain('Automatic-Reboot "true";');
    expect(apt).toContain('Automatic-Reboot-Time "03:30";');
  });

  it.each([
    ["apt-daily", "02:15"],
    ["apt-daily-upgrade", "02:30"],
  ])("moves %s to %s, and never catches up during the day", (timer, time) => {
    const host = server();
    host.run();
    const text = host.read(`etc/systemd/system/${timer}.timer.d/mc-fd-dist.conf`);
    expect(text).toContain(`OnCalendar=\nOnCalendar=*-*-* ${time}`);
    expect(text).toContain("RandomizedDelaySec=0");
    expect(text).toContain("Persistent=false");
  });

  it("checks itself every hour, and is safe to run again", () => {
    const host = server();
    host.run();
    expect(host.run().status).toBe(0);
    expect(host.read("etc/systemd/system/mc-fd-dist-patching.timer")).toContain(
      "OnCalendar=hourly",
    );
    expect(host.read("etc/systemd/system/mc-fd-dist-patching.service")).toMatch(
      /ExecStart=.*\/patching\.sh check/,
    );
  });

  it("reports to Monitoring while updates are working", () => {
    const host = server();
    host.stamp("update-stamp", 2);
    host.stamp("upgrade-stamp", 29);
    expect(host.run("check").status).toBe(0);
    expect(host.sent()).toHaveLength(1);
    expect(host.sent()[0]).toContain("monitoring.googleapis.com/v3/projects/mc-fd-dist/timeSeries");
    expect(host.sent()[0]).toContain(METRIC);
  });

  it.each([
    ["the package lists are old", { "update-stamp": 31, "upgrade-stamp": 1 }],
    ["no install run has ended well lately", { "update-stamp": 1, "upgrade-stamp": 31 }],
    ["no install run has ever ended well", { "update-stamp": 1 }],
  ])("stays silent when %s", (_name, stamps) => {
    const host = server();
    for (const [name, hours] of Object.entries(stamps)) {
      host.stamp(name as "update-stamp", hours);
    }
    const result = host.run("check");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("-stamp");
    expect(host.sent()).toEqual([]);
  });

  // A restart is normally pending for an hour. The alert waits most of a day, so only one that
  // does not happen is reported.
  it("stays silent while a restart is pending", () => {
    const host = server();
    host.stamp("update-stamp", 1);
    host.stamp("upgrade-stamp", 1);
    host.needsRestart();
    expect(host.run("check").status).toBe(1);
    expect(host.sent()).toEqual([]);
  });
});

describe("the alert for patching", () => {
  const read = (file: string) =>
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- fixed names below
    readFileSync(file, "utf8");

  it("watches the metric the server writes, for a day", () => {
    expect(read("deploy/gcp/stack/monitoring.tf")).toContain(
      "absent_over_time(custom_googleapis_com:mc_fd_dist_patching_ok[23h])",
    );
  });

  it("lets the server write it", () => {
    expect(read("deploy/gcp/bootstrap/main.tf")).toContain("roles/monitoring.metricWriter");
    expect(read("deploy/gcp/prepare-project.sh")).toContain("monitoring.googleapis.com");
  });
});
