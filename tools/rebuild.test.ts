import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { describe, expect, it } from "vitest";

// rebuild.sh drives a real server through gcloud, so these run it for real against a stand-in
// gcloud that records what it was asked and answers from the environment. On Windows they need
// Git's bash; elsewhere they use the system's.
const WINDOWS = process.platform === "win32";
const BASH = WINDOWS ? "C:\\Program Files\\Git\\bin\\bash.exe" : "bash";
const GIT_TOOLS = "C:\\Program Files\\Git\\usr\\bin";

const PROJECT = "mc-fd-dist";
const ZONE = "us-west1-b";
const TOKEN = `eyJ${"a".repeat(60)}`;
const EMAIL = "alerts@example.org";
const KEY = "ab".repeat(32);
const BACKUP = "mc-fd-dist-2026-12-20T234851Z.db";

// `compute instance-groups` lists the servers named in STUB_SERVERS. `compute ssh` records the
// command and fails for the one that checks the app is running when STUB_APP is "down".
const GCLOUD = `#!/usr/bin/env bash
echo "$*" >> "$STUB_LOG"
case "$1 $2" in
  "compute instance-groups") printf '%b\\n' "$STUB_SERVERS" ;;
  "compute ssh")
    command=""; previous=""
    for argument in "$@"; do
      [ "$previous" = "--command" ] && command="$argument"
      previous="$argument"
    done
    case "$command" in
      *"ps --status running"*) [ "\${STUB_APP:-up}" = up ] || exit 1 ;;
      *"test -f"*) [ "\${STUB_SETUP:-done}" = done ] || exit 1 ;;
    esac ;;
esac
`;

// Every path written here is inside the temporary folder this test has just made.
function put(path: string, text: string) {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- paths are in the test's own temp folder
  writeFileSync(path, text);
}

interface Run {
  args: string[];
  env?: Record<string, string>;
}

function rebuild({ args, env = {} }: Run) {
  const dir = mkdtempSync(join(tmpdir(), "rebuild-")).replaceAll("\\", "/");
  const bin = `${dir}/bin`;
  mkdirSync(bin);
  put(`${bin}/gcloud`, GCLOUD);
  chmodSync(`${bin}/gcloud`, 0o755);
  const log = `${dir}/gcloud.log`;
  put(log, "");

  const path = [bin, WINDOWS ? GIT_TOOLS : "", process.env.PATH ?? ""]
    .filter(Boolean)
    .join(delimiter);
  const result = spawnSync(BASH, ["deploy/gcp/rebuild.sh", ...args], {
    env: {
      ...process.env,
      PATH: path,
      STUB_LOG: log,
      STUB_SERVERS: "mc-fd-dist-abcd",
      REBUILD_POLL: "0",
      REBUILD_ATTEMPTS: "2",
      ...env,
    },
    encoding: "utf8",
  });
  const calls = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean) : [];
  return { ...result, calls };
}

// What the prepare step sends to the server: the script, which went over as base64.
function sentScript(calls: string[]) {
  const send = calls.find((call) => call.includes("base64 -d | sudo bash"));
  const encoded = send?.match(/echo (\S+) \| base64 -d/)?.[1];
  return encoded ? Buffer.from(encoded, "base64").toString("utf8") : undefined;
}

const prepare = (env: Record<string, string> = {}) =>
  rebuild({
    args: [PROJECT, ZONE, "prepare"],
    env: { TUNNEL_TOKEN: TOKEN, ACME_EMAIL: EMAIL, BACKUP_SIGNING_KEY: KEY, ...env },
  });

// Each test starts bash and runs the script, which takes over 5 s (Vitest's default limit) on
// Windows when the whole suite runs in parallel, as the commit hook's coverage run does.
describe.skipIf(WINDOWS && !existsSync(BASH))("rebuild.sh", { timeout: 30_000 }, () => {
  it.each([
    ["a project id", ["Not-A-Project", ZONE, "prepare"]],
    ["a zone", [PROJECT, "somewhere", "prepare"]],
    ["a step", [PROJECT, ZONE, "destroy"]],
  ])("refuses %s it does not recognize, before it touches Google", (_what, args) => {
    const result = rebuild({
      args,
      env: { TUNNEL_TOKEN: TOKEN, ACME_EMAIL: EMAIL, BACKUP_SIGNING_KEY: KEY },
    });
    expect(result.status).toBe(2);
    expect(result.calls).toEqual([]);
  });

  describe("prepare", () => {
    it("needs the tunnel token and an address, and takes nothing that could change a sed command", () => {
      expect(prepare({ TUNNEL_TOKEN: "" }).status).not.toBe(0);
      expect(prepare({ ACME_EMAIL: "" }).status).not.toBe(0);
      for (const token of ["short", `${TOKEN}|x`, `${TOKEN} x`, `${TOKEN}&x`, `${TOKEN}'x`]) {
        const result = prepare({ TUNNEL_TOKEN: token });
        expect(result.status, `accepted ${token}`).toBe(2);
        expect(result.calls).toEqual([]);
      }
      for (const email of ["not-an-address", "a@b.org|c", "a b@c.org"]) {
        expect(prepare({ ACME_EMAIL: email }).status, `accepted ${email}`).toBe(2);
      }
    });

    it.each(["", "short", `${KEY}0`, KEY.toUpperCase(), `${KEY.slice(1)}|`])(
      "refuses the signing key '%s'",
      (key) => {
        const result = prepare({ BACKUP_SIGNING_KEY: key });
        expect(result.status).not.toBe(0);
        expect(result.stderr).toContain("BACKUP_SIGNING_KEY");
        expect(result.calls).toEqual([]);
      },
    );

    it("writes the settings for a server behind the tunnel, with backups on", () => {
      const result = prepare();
      expect({ status: result.status, stderr: result.stderr }).toMatchObject({ status: 0 });
      const script = sentScript(result.calls) ?? "";
      expect(script).toContain("set_env SITE_ADDRESS ':80'");
      expect(script).toContain("set_env COMPOSE_PROFILES tunnel");
      expect(script).toContain("set_env CLIENT_IP_HEADER cf-connecting-ip");
      expect(script).toContain(`set_env TUNNEL_TOKEN '${TOKEN}'`);
      expect(script).toContain(`set_env ACME_EMAIL '${EMAIL}'`);
      expect(script).toContain("set_env BACKUP_UPLOAD on");
      expect(script).toContain(`set_env BACKUP_BUCKET 'gs://${PROJECT}-backups'`);
      expect(script).toContain(`set_env BACKUP_SIGNING_KEY '${KEY}'`);
      expect(result.stdout).toContain("run the Deploy");
    });

    it("replaces a setting that is in .env and adds one that is not", () => {
      const script = sentScript(prepare().calls) ?? "";
      const definition = script.split("\n").find((line) => line.startsWith("set_env()"));
      const dir = mkdtempSync(join(tmpdir(), "set-env-")).replaceAll("\\", "/");
      put(`${dir}/.env`, "KEPT=1\nCHANGED=old\n");
      const result = spawnSync(
        BASH,
        ["-c", `${definition}\ncd "${dir}"\nset_env CHANGED new\nset_env ADDED yes\ncat .env`],
        {
          env: {
            ...process.env,
            PATH: [WINDOWS ? GIT_TOOLS : "", process.env.PATH ?? ""]
              .filter(Boolean)
              .join(delimiter),
          },
          encoding: "utf8",
        },
      );
      expect(result.stdout.trim().split("\n")).toEqual(["KEPT=1", "CHANGED=new", "ADDED=yes"]);
    });

    it.each([
      ["token", TOKEN],
      ["signing key", KEY],
    ])("never puts the %s in a command in the clear, or prints it", (_what, secret) => {
      const result = prepare();
      expect(result.calls.join("\n")).not.toContain(secret);
      expect(result.stdout + result.stderr).not.toContain(secret);
    });

    it("waits for the server's setup, and says so when it does not finish", () => {
      const result = prepare({ STUB_SETUP: "pending" });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("has not finished its setup");
      expect(sentScript(result.calls)).toBeUndefined();
    });
  });

  describe("a server count other than one", () => {
    it.each([
      ["none", ""],
      ["two", "mc-fd-dist-abcd\\nmc-fd-dist-wxyz"],
    ])("stops when the group has %s", (_what, servers) => {
      const result = prepare({ STUB_SERVERS: servers });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("Expected exactly one server");
      expect(result.calls.some((call) => call.startsWith("compute ssh"))).toBe(false);
    });
  });

  describe("restore", () => {
    const restore = (name: string, env: Record<string, string> = {}, ...options: string[]) =>
      rebuild({ args: [PROJECT, ZONE, "restore", name, ...options], env });

    it.each(["../../etc/passwd", "backup.db", `${BACKUP}; reboot`, "mc-fd-dist-x.db"])(
      "refuses the file name %s, before it touches Google",
      (name) => {
        const result = restore(name);
        expect(result.status).toBe(2);
        expect(result.calls).toEqual([]);
      },
    );

    it("restores the named backup on the server, then checks the app answers", () => {
      const result = restore(BACKUP);
      expect({ status: result.status, stderr: result.stderr }).toMatchObject({ status: 0 });
      expect(result.calls.some((call) => call.includes(`sudo ./restore.sh '${BACKUP}'`))).toBe(
        true,
      );
      expect(
        result.calls.some((call) => call.includes("curl -fsS http://localhost/api/health")),
      ).toBe(true);
      expect(result.stdout).toContain(`Restored ${BACKUP}`);
    });

    it("passes --unsigned on, and refuses any other option before it touches Google", () => {
      const unsigned = restore(BACKUP, {}, "--unsigned");
      expect(unsigned.status).toBe(0);
      expect(unsigned.calls.join("\n")).toContain(`./restore.sh '${BACKUP}' --unsigned`);
      const other = restore(BACKUP, {}, "--unsigned; reboot");
      expect(other.status).toBe(2);
      expect(other.calls).toEqual([]);
    });

    it("stops with a pointer to the Deploy when the app is not running", () => {
      const result = restore(BACKUP, { STUB_APP: "down" });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("Run the Deploy first");
      expect(result.calls.some((call) => call.includes("restore.sh"))).toBe(false);
    });
  });
});
