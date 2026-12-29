import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { describe, expect, it } from "vitest";

// release.sh runs on the server, so these run it for real against a stand-in for docker.
// On Windows they need Git's bash; elsewhere they use the system's.
const WINDOWS = process.platform === "win32";
const BASH = WINDOWS ? "C:\\Program Files\\Git\\bin\\bash.exe" : "bash";
const GIT_TOOLS = "C:\\Program Files\\Git\\usr\\bin";

const IMAGE = "ghcr.io/arkanwolfshade/mc-fd-dist";
const VERSION = "v0.2.0";
const RELEASED = `sha256:${"a".repeat(64)}`;
const PREVIOUS = `${IMAGE}@sha256:${"b".repeat(64)}`;
// What the server runs today: an image named by its commit tag, from before releases.
const BEFORE_RELEASES = `${IMAGE}:${"c".repeat(40)}`;

// `compose up` fails for an image whose name ends with FAILING, as it does when the app
// never becomes healthy, because Caddy waits for it. Everything else succeeds.
const DOCKER = `#!/usr/bin/env bash
case "$1 $2" in
  "compose up")
    if grep -q "^APP_IMAGE=.*[:@]$FAILING$" .env; then
      echo "dependency failed to start: container mc-fd-dist-app-1 is unhealthy" >&2
      exit 1
    fi ;;
  "compose ps") case "$*" in *--status*) ;; *) echo container-id ;; esac ;;
  "inspect "*) echo healthy ;;
  "image prune") echo "$*" > pruned; exit "\${PRUNE_EXIT:-0}" ;;
esac
`;

// Stands in for the script that changes the server's firewall. It notes which image .env named.
const BLOCK_METADATA = `#!/usr/bin/env bash
[ "\${BLOCK:-works}" = works ] || { echo "no firewall chain" >&2; exit 1; }
grep '^APP_IMAGE=' .env > blocked-while
`;

// Stands in for the script that sets up the server's automatic updates.
const PATCHING = `#!/usr/bin/env bash
[ "\${PATCH:-works}" = works ] || { echo "no timers" >&2; exit 1; }
touch patched
`;

// Every path written here is inside the temporary folder this test has just made, and none comes
// from outside it.
function put(path: string, text: string) {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- paths are in the test's own temp folder
  writeFileSync(path, text);
}

interface Run {
  failing: string;
  previous?: string;
  previousVersion?: string;
  version?: string;
  digest?: string;
  block?: "works" | "fails";
  patch?: "works" | "fails";
  prune?: "works" | "fails";
}

function release({
  failing,
  previous = PREVIOUS,
  previousVersion,
  version = VERSION,
  digest = RELEASED,
  block = "works",
  patch = "works",
  prune = "works",
}: Run) {
  const dir = mkdtempSync(join(tmpdir(), "release-")).replaceAll("\\", "/");
  const bin = `${dir}/bin`;
  mkdirSync(bin);
  put(`${bin}/docker`, DOCKER);
  chmodSync(`${bin}/docker`, 0o755);
  copyFileSync("deploy/release.sh", `${dir}/release.sh`);
  put(`${dir}/block-metadata.sh`, BLOCK_METADATA);
  chmodSync(`${dir}/block-metadata.sh`, 0o755);
  put(`${dir}/patching.sh`, PATCHING);
  chmodSync(`${dir}/patching.sh`, 0o755);
  const versionLine = previousVersion ? `APP_VERSION=${previousVersion}\n` : "";
  put(`${dir}/.env`, `APP_IMAGE=${previous}\n${versionLine}`);
  // Left by a release made before versions.
  put(`${dir}/release-commit`, `${"c".repeat(40)}\n`);

  const path = [bin, WINDOWS ? GIT_TOOLS : "", process.env.PATH ?? ""]
    .filter(Boolean)
    .join(delimiter);
  const result = spawnSync(BASH, [`${dir}/release.sh`, version, digest], {
    cwd: dir,
    env: {
      ...process.env,
      PATH: path,
      FAILING: failing,
      BLOCK: block,
      PATCH: patch,
      PRUNE_EXIT: prune === "works" ? "0" : "1",
    },
    encoding: "utf8",
  });
  const read = (file: string) =>
    existsSync(`${dir}/${file}`) ? readFileSync(`${dir}/${file}`, "utf8").trim() : undefined;
  return {
    ...result,
    env: read(".env"),
    releaseVersion: read("release-version"),
    releaseCommit: read("release-commit"),
    blockedWhile: read("blocked-while"),
    patched: read("patched") !== undefined,
    pruned: read("pruned"),
  };
}

// Each test starts bash and runs the script, which takes over 5 s (Vitest's default limit) on
// Windows when the whole suite runs in parallel, as the commit hook's coverage run does.
describe.skipIf(WINDOWS && !existsSync(BASH))("release.sh", { timeout: 30_000 }, () => {
  it("records the release when the new image comes up healthy", () => {
    const result = release({ failing: "no-such-image" });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`Released ${VERSION}`);
    expect(result.releaseVersion).toBe(`${VERSION} ${RELEASED}`);
    expect(result.env).toBe(`APP_IMAGE=${IMAGE}@${RELEASED}\nAPP_VERSION=${VERSION}`);
  });

  it("runs the image by its digest and drops the record of the old commit-based release", () => {
    const result = release({ failing: "no-such-image" });
    expect(result.env).toContain(`@${RELEASED}`);
    expect(result.releaseCommit).toBeUndefined();
  });

  it("keeps containers from the server's credentials before it changes the image", () => {
    const result = release({ failing: "no-such-image" });
    expect(result.blockedWhile).toBe(`APP_IMAGE=${PREVIOUS}`);
  });

  it("leaves the running version alone when it cannot do that", () => {
    const result = release({ failing: "no-such-image", block: "fails" });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("no firewall chain");
    expect(result.env).toBe(`APP_IMAGE=${PREVIOUS}`);
    expect(result.releaseVersion).toBeUndefined();
  });

  it("sets up the server's automatic updates, which a running server gets no other way", () => {
    expect(release({ failing: "no-such-image" }).patched).toBe(true);
  });

  it("leaves the running version alone when it cannot set them up", () => {
    const result = release({ failing: "no-such-image", patch: "fails" });
    expect(result.status).toBe(1);
    expect(result.env).toBe(`APP_IMAGE=${PREVIOUS}`);
  });

  it("deletes images no longer used, once the new one is healthy", () => {
    const { pruned } = release({ failing: "no-such-image" });
    expect(pruned).toBe("image prune --all --force --filter until=720h");
  });

  it("deletes nothing when the new image cannot start, so that it can go back", () => {
    expect(release({ failing: RELEASED }).pruned).toBeUndefined();
  });

  it("still counts as released when old images cannot be deleted", () => {
    const result = release({ failing: "no-such-image", prune: "fails" });
    expect(result.status).toBe(0);
    expect(result.releaseVersion).toBe(`${VERSION} ${RELEASED}`);
  });

  it("goes back to the previous image when the new one cannot start", () => {
    const result = release({ failing: RELEASED });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Going back to");
    expect(result.env).toBe(`APP_IMAGE=${PREVIOUS}\nAPP_VERSION=`);
    expect(result.releaseVersion).toBeUndefined();
  });

  it("names the previous release again when it goes back to it", () => {
    const result = release({ failing: RELEASED, previousVersion: "v0.1.9" });
    expect(result.env).toBe(`APP_IMAGE=${PREVIOUS}\nAPP_VERSION=v0.1.9`);
  });

  it("goes back to an image named by a commit tag, which is what runs before the first release", () => {
    const result = release({ failing: RELEASED, previous: BEFORE_RELEASES });
    expect(result.status).toBe(1);
    expect(result.env).toBe(`APP_IMAGE=${BEFORE_RELEASES}\nAPP_VERSION=`);
  });

  it("says so when the previous image cannot start either", () => {
    const result = release({ failing: "[0-9a-f]*" });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("The previous image is not healthy either");
  });

  it.each([
    ["a version without the v", { version: "0.2.0" }],
    ["a version that is not three numbers", { version: "v0.2" }],
    ["a version with a leading zero", { version: "v01.2.0" }],
    ["a digest that is too short", { digest: "sha256:abc" }],
    ["a digest of another kind", { digest: `sha512:${"a".repeat(64)}` }],
    ["a tag in place of a digest", { digest: "latest" }],
  ])("refuses %s before touching anything", (_name, change) => {
    const result = release({ failing: "no-such-image", ...change });
    expect(result.status).toBe(2);
    expect(result.env).toBe(`APP_IMAGE=${PREVIOUS}`);
    expect(result.releaseVersion).toBeUndefined();
  });
});

// A new server downloads its files in server-setup.sh, and a release copies them again.
describe("the files a server gets", () => {
  const read = (script: "server-setup" | "push-release") =>
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- one of two fixed names
    readFileSync(`deploy/${script}.sh`, "utf8");
  const listed = (text: string) => text.match(/^for file in (.+); do$/m)?.[1]?.split(" ");

  it("are the same from its setup and from a release, and include every script release.sh runs", () => {
    const files = listed(read("push-release"));
    expect(listed(read("server-setup"))).toEqual(files);
    const run = readFileSync("deploy/release.sh", "utf8").matchAll(/^\s*\.\/(\S+\.sh)/gm);
    expect(files).toEqual(expect.arrayContaining([...run].map(([, name]) => name)));
  });

  it("are all copied by a release", () => {
    const text = read("push-release");
    const copied = text.match(/^scp [^"]*"[^"]*" ((?:.|\\\n)*?) "\$destination/m)?.[1];
    const names = copied?.split(/[\s\\]+/).map((path) => path.replace("deploy/", ""));
    expect(names).toEqual(listed(text));
  });
});
