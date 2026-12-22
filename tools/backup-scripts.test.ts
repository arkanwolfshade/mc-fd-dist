import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { describe, expect, it } from "vitest";

// backup.sh and restore.sh run on the server, so these run them for real against stand-ins for
// docker and curl. Two folders stand in for the server's backups volume and for the bucket. On
// Windows they need Git's bash; elsewhere they use the system's. It is the one in usr/bin, because
// the one in bin puts Git's own curl ahead of the stand-in.
const WINDOWS = process.platform === "win32";
const BASH = WINDOWS ? "C:\\Program Files\\Git\\usr\\bin\\bash.exe" : "bash";
const GIT_TOOLS = "C:\\Program Files\\Git\\usr\\bin";

const KEY = "ab".repeat(32);
const OTHER_KEY = "cd".repeat(32);

const DOCKER = `#!/usr/bin/env bash
bucket() { echo "$PWD/bucket/\${1#s3://test-bucket/}"; }
volume() { echo "\${1/#\\/data\\/backups/$PWD/volume}" | sed "s|^/backups|$PWD/volume|"; }
last="\${!#}"
case "$*" in
  *"backup.js create "*) echo "database $(basename "$last")" > "$(volume "$last")" ;;
  *"backup.js restore "*) cp "$(volume "$last")" restored; echo restore >> log ;;
  "compose exec -T app cat "*) cat "$(volume "$last")" ;;
  *"--entrypoint test aws -f "*) test -f "$(volume "$last")" ;;
  *"--entrypoint cat aws "*) cat "$(volume "$last")" ;;
  *"--entrypoint sh aws -c "*) bash -c "\${last//\\/backups/$PWD/volume}" ;;
  *" aws s3 cp "*)
    from="\${*: -2:1}"
    case "$from" in s3://*) from="$(bucket "$from")" ;; -) ;; *) from="$(volume "$from")" ;; esac
    [ "$from" = - ] || [ -f "$from" ] || { echo "not found" >&2; exit 1; }
    case "$last" in s3://*) cat "$from" > "$(bucket "$last")" ;; -) cat "$from" ;; *) cat "$from" > "$(volume "$last")" ;; esac ;;
  "compose stop app") echo stop >> log ;;
  "compose start app") echo start >> log ;;
  "compose ps "*) echo container-id ;;
  "inspect "*) echo healthy ;;
esac
`;

const CURL = `#!/usr/bin/env bash
url="\${!#}"
case "$url" in
  http://metadata.google.internal/*) echo '{"access_token":"token","expires_in":3599}' ;;
  */upload/*)
    object="bucket/\${url##*name=}"
    [ -e "$object" ] && { echo "412" >&2; exit 22; }
    cat > "$object" ;;
  *"?alt=media")
    object="\${url##*/o/}"; object="\${object%\\?alt=media}"; object="bucket/\${object/\\%2F//}"
    [ -f "$object" ] || { echo "404" >&2; exit 22; }
    cat "$object" ;;
esac
`;

// Every path used here is inside the temporary folder that server() has just made.
function put(path: string, text: string) {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- paths are in the test's own temp folder
  writeFileSync(path, text);
}

function server(bucket: string) {
  const dir = mkdtempSync(join(tmpdir(), "backup-")).replaceAll("\\", "/");
  for (const folder of ["bin", "volume", "bucket", "bucket/nightly", "bucket/intraday"]) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- in the test's own temp folder
    mkdirSync(`${dir}/${folder}`);
  }
  for (const [name, text] of [
    ["docker", DOCKER],
    ["curl", CURL],
  ] as const) {
    put(`${dir}/bin/${name}`, text);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- in the test's own temp folder
    chmodSync(`${dir}/bin/${name}`, 0o755);
  }
  const setKey = (key?: string) =>
    put(`${dir}/.env`, `BACKUP_BUCKET=${bucket}\n${key ? `BACKUP_SIGNING_KEY=${key}\n` : ""}`);
  setKey(KEY);

  const run = (script: "backup" | "restore", ...args: string[]) => {
    copyFileSync(`deploy/${script}.sh`, `${dir}/${script}.sh`);
    const path = [`${dir}/bin`, WINDOWS ? GIT_TOOLS : "", process.env.PATH ?? ""]
      .filter(Boolean)
      .join(delimiter);
    return spawnSync(BASH, [`${dir}/${script}.sh`, ...args], {
      cwd: dir,
      env: { ...process.env, PATH: path },
      encoding: "utf8",
    });
  };
  const list = (folder: string) =>
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- in the test's own temp folder
    readdirSync(`${dir}/${folder}`).sort();
  const read = (file: string) =>
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- in the test's own temp folder
    existsSync(`${dir}/${file}`) ? readFileSync(`${dir}/${file}`, "utf8") : undefined;

  // Makes a backup, then loses the server's own copy, so that a restore has to download it.
  const uploaded = (...args: string[]) => {
    const result = run("backup", ...args);
    expect({ status: result.status, stderr: result.stderr }).toMatchObject({ status: 0 });
    const name = list("volume").at(0) ?? "";
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- in the test's own temp folder
    renameSync(`${dir}/volume/${name}`, `${dir}/lost.db`);
    return name;
  };
  return { dir, run, list, read, setKey, uploaded };
}

// What a restore that was refused leaves behind.
function restoring(site: ReturnType<typeof server>, name: string) {
  const { status, stderr } = site.run("restore", name);
  return { status, stderr, log: site.read("log"), onServer: site.list("volume") };
}

// The app never stopped, and nothing is left that a second try would take for a trusted copy.
const refusal = (message: string) => ({
  status: 1,
  stderr: expect.stringContaining(message) as string,
  log: undefined,
  onServer: [],
});

describe.skipIf(WINDOWS && !existsSync(BASH)).each([
  ["Cloud Storage", "gs://test-bucket"],
  ["S3", "test-bucket"],
])("backups in %s", { timeout: 60_000 }, (_where, bucket) => {
  it.each([
    ["nightly", []],
    ["intraday", ["--intraday"]],
  ])("signs a %s backup, and restores it from the bucket", (folder, args) => {
    const site = server(bucket);
    const name = site.uploaded(...args);
    expect(site.list(`bucket/${folder}`)).toEqual([name, `${name}.sig`]);

    const result = site.run("restore", name);

    expect({ status: result.status, stderr: result.stderr }).toMatchObject({ status: 0 });
    expect(site.read("restored")).toBe(`database ${name}\n`);
    expect(site.read("log")).toBe("stop\nrestore\nstart\n");
  });

  it("refuses a backup that was changed", () => {
    const site = server(bucket);
    const name = site.uploaded();
    put(`${site.dir}/bucket/nightly/${name}`, "planted");
    expect(restoring(site, name)).toEqual(refusal("does not match its signature"));
  });

  it("refuses an old backup passed off as a newer one", () => {
    const site = server(bucket);
    const name = site.uploaded();
    const newer = "mc-fd-dist-2099-01-01T000000Z.db";
    for (const end of ["", ".sig"]) {
      copyFileSync(
        `${site.dir}/bucket/nightly/${name}${end}`,
        `${site.dir}/bucket/nightly/${newer}${end}`,
      );
    }
    expect(restoring(site, newer)).toEqual(refusal("does not match its signature"));
  });

  it("refuses a backup signed with another key", () => {
    const site = server(bucket);
    site.setKey(OTHER_KEY);
    const name = site.uploaded();
    site.setKey(KEY);
    expect(restoring(site, name)).toEqual(refusal("does not match its signature"));
  });

  it("still uploads without a key, says so, and restores that backup only when told to", () => {
    const site = server(bucket);
    site.setKey();
    const backup = site.run("backup");
    expect(backup.status).toBe(0);
    expect(backup.stderr).toContain("not signed");
    const name = site.list("volume").at(0) ?? "";
    expect(site.list("bucket/nightly")).toEqual([name]);
    renameSync(`${site.dir}/volume/${name}`, `${site.dir}/lost.db`);

    expect(restoring(site, name)).toEqual(refusal("BACKUP_SIGNING_KEY is not set"));
    site.setKey(KEY);
    expect(restoring(site, name)).toEqual(refusal("has no signature"));
    expect(site.run("restore", name, "--unsigned").status).toBe(0);
    expect(site.read("restored")).toBe(`database ${name}\n`);
  });

  it("restores the server's own copy without a signature", () => {
    const site = server(bucket);
    const backup = site.run("backup", "--local-only");
    expect(backup.status).toBe(0);
    expect(site.list("bucket/nightly")).toEqual([]);
    expect(site.run("restore", site.list("volume").at(0) ?? "").status).toBe(0);
  });
});

describe.skipIf(WINDOWS && !existsSync(BASH))("backup scripts", { timeout: 60_000 }, () => {
  it("uploads the backup even when the key is malformed, then fails", () => {
    const site = server("gs://test-bucket");
    site.setKey("not-a-key");
    const result = site.run("backup");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("64 hexadecimal digits");
    expect(site.list("bucket/nightly")).toEqual(site.list("volume"));
  });

  it("refuses an option it does not know, before it touches anything", () => {
    const site = server("gs://test-bucket");
    const name = site.uploaded();
    expect(site.run("restore", name, "--unsinged").status).toBe(1);
    expect(site.run("restore", `${name}.part`).status).toBe(1);
    expect(site.read("log")).toBeUndefined();
  });
});
