# Development
**Version 1.28.0** · mc-fd-dist · 2026-12-28 · For developers

---

## AI READING INSTRUCTION

Read `[SPEC]` and `[BUG]` blocks for authoritative facts about building, testing and changing the code.
Always read `[BUG]` blocks before changing the build, CI or deployment scripts.
Read `[NOTE]` only if additional context is needed.

---

## 1. Requirements

**[SPEC]**
- Node.js 26.13.0 or later (the current LTS release).
- gitleaks, for the commit hook's secret scan (`winget install Gitleaks.Gitleaks` on Windows).
- Chromium and WebKit for Playwright: `npx playwright install chromium webkit`.
- Docker is optional. CI builds and tests the container; build it locally only to debug it. In Git Bash on Windows, set `MSYS_NO_PATHCONV=1` first (see known pitfalls).

---

## 2. Getting started

**[SPEC]**
```sh
npm install                      # also installs the git hooks
npm run account -- pat admin     # create an admin; the password is read from standard input
COOKIE_SECURE=false npm run dev  # server on http://127.0.0.1:3000
npm run dev:client               # in a second terminal: the client, with hot reload
```

---

## 3. Commands

**[SPEC]**
The npm scripts:

| Command | Does |
|---|---|
| `npm test` | Unit tests (Vitest) |
| `npm run test:watch` | Unit tests, rerun on every change |
| `npm run test:coverage` | Unit tests with coverage thresholds |
| `npm run test:e2e` | Builds the client, then runs the browser tests (Playwright) |
| `npm run typecheck` | Type checks the server, client and tests |
| `npm run lint` | Oxlint, with type-aware rules |
| `npm run format` / `format:check` | Prettier |
| `npm run build` | Builds the server and client into `dist/`; the client build also writes `third-party-notices.txt` (ADR 0026) |
| `npm run demo` | Runs the side-by-side walkthrough. `DEMO_STEP_SECONDS` sets the pace |
| `npm run docs:screenshots` | Retakes the guide screenshots |
| `npm run docs:pdf` | Builds printable guides into `dist/guides/` |
| `npm run docs:handbooks` | Builds a handbook for each station into `dist/handbooks/`, as Word files to upload to Google Docs (ADR 0018) |
| `npm run docs:check` | Checks HADS format, links and pictures |
| `npm run licenses:check` | Checks that every installed package has an allowed license (ADR 0026) |

---

## 4. Workflow

**[SPEC]**
- Write a failing test first and watch it fail, then make it pass (CONTRIBUTING.md).
- Work on a branch and open a pull request with a Conventional Commit title, and merge it with **Squash and merge**, the only method allowed (ADR 0028). The title becomes the commit message on `main`, which GitHub signs (ADR 0025).
- Two rulesets guard `main` (ADR 0017). One requires a pull request, signed commits, the code owner's review, clean CodeQL results and the three Codacy checks. The other requires the `check`, `container` and `secrets` jobs, and Chainguard's **Enforce - Commit Signing** check, which fails a pull request with a commit not signed by a key in `.chainguard/source.yaml` (ADR 0030). Repository administrators can bypass both, only on a pull request and not by pushing (ADR 0044). That is kept for repairing `main`, not for routine changes. Their definitions are in `.github/rulesets/` and are applied by hand, so keep the files in step with the settings page.
- The commit hook formats and lints staged files, runs the unit tests with coverage, and scans the staged changes for secrets. The push hook runs the type checks and unit tests.
- Unit test coverage has a floor of 96% for lines, statements and functions, and 91% for branches, set in `vitest.config.ts`. Below it, `npm run test:coverage` fails, so the commit hook refuses the commit and the required `check` job fails the pull request. Raise the floor as coverage grows; ask the maintainer before lowering it.
- Add an ADR in the same commit as any decision that is hard to reverse or crosses parts of the system.
- Dependencies in `package.json` are pinned to exact versions, and `.npmrc` sets `save-exact` so that `npm install <package>` records one. Dependabot raises the pins.
- npm runs a dependency's install script only if `allowScripts` in `package.json` approves it. `argon2` and `esbuild` are approved at their pinned versions. `better-sqlite3` is denied: it ships a prebuilt binary for every platform the app runs on, and its script would compile SQLite from source, which fails on a machine with no C++ compiler. When Dependabot raises an approved package, npm skips the new version's script and warns until it is reviewed with `npm install-scripts ls` and approved with `npm install-scripts approve <package>`. Both packages load prebuilt binaries, so a skipped script does not break the app.
- When a screen changes, run `npm run docs:screenshots` and check the guides still describe it.

**[SPEC]**
Screens work on phones and tablets as well as desktop, and the browser tests check it (ADR 0031). `playwright.config.ts` runs the files in `STATION_TESTS` on an iPhone, an iPhone turned sideways, an iPad, an Android phone and a 320 px window (which stands in for 200% text), and every file on desktop:

- A new test file for a screen people use at a station goes in `STATION_TESTS`. Do not set a window size inside a test; the project sets it.
- `e2e/layout.spec.ts` fails a change that makes the page scroll sideways or lets a control leave its panel. On touch profiles it also fails a button, link, field or choice smaller than 44×44 px, and a text field with text under 16 px (iOS Safari zooms the page on those). Keep new controls above both.
- The wall display's tests (`e2e/display.spec.ts`) are not in `STATION_TESTS`, because it is for a large landscape screen. They run on desktop and on the 1920×1080 `wall` project, and their server has a display account only because the file sets `withDisplay` (an account costs a password hash, so other tests do not get one).
- Run one profile with `npx playwright test --project=iphone`. Under a full local run with every worker the WebKit profiles can time out; `--workers=2` is closer to CI.
- WebKit reports no touch points even when emulating touch, so a test that needs to know about touch uses `matchMedia("(pointer: coarse)")`.

**[SPEC]**
Screens follow these rules for screen readers, and `e2e/accessibility.spec.ts` checks them. The shared pieces are in `client/src/Controls.tsx`:

- Show an error with `ErrorMessage`, which keeps its alert region on the page so that the error is read out when it appears. Status messages go in an element with class `live` and `aria-live` or `role="status"` that is always present.
- A button in a list says which item it acts on: the visible word, then the card or account in `ScreenReaderText`, as in "Call back card 3".
- A question that replaces a button moves focus to its safe answer, and answering puts focus back on the button, or on the section's heading if the row may go. Use `ConfirmButton`, or `afterRender` to focus something the change puts on the page.
- Each screen has one `main` area and a level-one heading, which a change of screen moves focus to.

**[SPEC]**
Colors come only from the custom properties at the top of `client/src/styles.css`. Each one has a dark value in two blocks that must match: one for a device set to dark, one for Dark chosen on the Help screen (`client/src/scheme.ts`). Color-blind friendly colors (ADR 0041) add three more blocks under `data-color-blind`: one light, and two dark ones that must match. A new color needs a dark value in both dark blocks, and a meaning color (go, alert, called, confirmed) also needs color-blind values that stay apart under a red-green simulation. Text needs 4.5:1 against its background, and `e2e/colors.spec.ts` checks the choice itself. Windows High Contrast replaces every color, so anything shown only by a fill needs a rule in the `forced-colors` block.

---

## 5. Continuous integration

**[SPEC]**
The CI jobs and what each runs:

| Job | Runs |
|---|---|
| `quality` | Formatting, lint, types, documentation check, license check, unit tests with coverage, coverage upload to Codacy, `npm audit`, PDF build |
| `e2e` | The browser tests, in three groups of device profiles that run at the same time |
| `check` | The job the ruleset requires. It waits for `quality` and every group of `e2e`, and fails unless all of them succeeded |
| `container` | shellcheck, hadolint, cfn-lint, Terraform fmt and validate (1.5.7), Checkov, image build, Node major check, Grype, smoke test, OWASP ZAP baseline |
| `secrets` | gitleaks over the whole history |
| `publish` | Pushes the image to `ghcr.io` after the other jobs pass on `main`, attests where it was built, and attests its SBOM |
| CodeQL | Separate workflow: security analysis of the TypeScript and the workflows |

**[SPEC]**
Two outside services help to protect the workflows (ADR 0058):

- **StepSecurity's Harden-Runner** is the first step of `quality`, `container`, `secrets` and CodeQL's `analyze`. It records what each job connects to, and blocks only addresses that StepSecurity knows to be part of an attack. To see a run's connections, open the link in that step's log.
- It cannot run in `e2e`, because that whole job runs in a container. It is left out of the jobs that hold write access or deploy.
- Give it to any new job that checks out the code and is not a container. `tools/ci-gate.test.ts` fails until it has it.
- If a job fails because an address was blocked, treat it as a possible attack first: find which package or action made the call before running it again.
- **Chainguard** comments on a pull request that changes a workflow when it has its own reviewed copy of an action (`.chainguard/actions.yaml`). Taking a suggestion is optional, and the comments block nothing.

**[SPEC]**
How the jobs fit together, and what keeps them honest:

- The jobs run at the same time, so a run takes as long as the slowest one. The browser tests were the slowest, which is why they are split. Each group installs the browsers and builds the client again, so more groups use more runner minutes.
- The groups are sets of device profiles, balanced by how long each profile takes, not by Playwright's own `--shard`. `--shard` splits by test count in order, which put all of the slow WebKit profiles into one shard. Measured on 2026-11-23, in seconds of test time: ipad 136, desktop 119, iphone-landscape 108, iphone 107, android 63, reflow 62, wall 10. Measure again (`npx playwright test --reporter=json`) if the groups drift, and move a profile between groups in `ci.yml`.
- The groups run in Playwright's own image, `mcr.microsoft.com/playwright`, pinned by digest. It holds every browser and the system packages they need, so the groups install nothing from Ubuntu's mirror. That install took 30 to 70 seconds in most runs, and 380 to 1,035 seconds in about a quarter of those checked on 2026-11-23. `quality` still installs Chromium for the PDFs.
- The image must be the same version as `@playwright/test` in `package.json`, or Playwright finds no browsers. When Dependabot bumps Playwright, change the image's tag and digest in the same pull request; `tools/ci-gate.test.ts` fails until they match. `docker buildx imagetools inspect mcr.microsoft.com/playwright:v<version>-resolute` prints the digest.
- A new profile in `playwright.config.ts` must be added to exactly one group in `ci.yml`. `tools/ci-gate.test.ts` fails until it is, so that no profile goes untested.
- The ruleset requires `check`, `container` and `secrets` by name (ADR 0017). `check` runs even when a job it waits for failed, because GitHub counts a required check that is skipped as passing.
- A job added to `ci.yml` that the ruleset does not require must be added to `check`'s `needs`, or a failure in it would not stop a merge. `tools/ci-gate.test.ts` fails until it is, and also fails if `check` stops running after a failure.
- A failed group uploads its traces as `playwright-traces-<group number>`. Open the failed group's log first: the other groups still ran, so one run shows every failure.

**[SPEC]**
The `quality` job uploads coverage to Codacy:

- It reads the repository's Codacy token from the `CODACY` secret, which is set both as an Actions secret and as a Dependabot secret, because Dependabot's runs cannot read Actions secrets and `main` requires the coverage checks. Where neither can be read, as in a fork's pull request, the step is skipped with a notice.
- A failed upload is a warning, not a failure, so that an outage at Codacy cannot hold up a release.
- It runs no downloaded script. It does not use Codacy's own action, which runs a script from Codacy's `master` branch, or Codacy's `get.sh`. A step with no secrets downloads the reporter binary from its GitHub release and checks it against a SHA-512 kept in `ci.yml`, and only then does the upload step get the token.
- To update the reporter, change the version and the hash together in `ci.yml`. The hash is in the release's `codacy-coverage-reporter-linux.SHA512SUM`.

**[SPEC]**
Dependabot (`.github/dependabot.yml`) covers these dependencies:

- Weekly, Sunday 03:00 Phoenix time, so no pull request arrives during a shift. It checks npm (`/`), the Dockerfile (`/`, which pins Chainguard's two node images by digest, ADR 0027), `deploy/compose.yaml` (`/deploy`, the Caddy, cloudflared and aws-cli images, which are pinned by version and digest, ADR 0029) and GitHub Actions (`/`).
- Minor and patch updates are one pull request per ecosystem. A major update is its own pull request. Titles are `chore(deps): ...`, or `ci: ...` for Actions.
- Dependabot rewrites a pinned action's commit and the version in the comment on the same line, so keep that comment on the `uses:` line.
- It cannot update the gitleaks image digest in `ci.yml`, the ZAP digest in `deploy/dast.sh` or the CloudFormation templates. Bump those by hand.
- Dependabot security alerts and security updates are switched on in the repository settings, not in this file.
- Each ecosystem has a 7-day `cooldown`, so a version update is proposed only once the release is a week old. Security updates are not held back (ADR 0044). If a fix is needed sooner, such as for a Grype finding in a base image, bump it by hand.

**[SPEC]**
How Dependabot's pull requests are merged (`.github/workflows/dependabot-auto-merge.yml`, ADR 0044):

- Minor, patch and digest updates are approved and set to squash-merge once the required checks pass. **No person reviews them.** They are labeled `auto-merged`. This includes security updates that are not majors.
- Major updates are reviewed and merged by hand with Squash and merge.
- After each push to `main`, the workflow asks Dependabot to rebase the waiting pull requests that have fallen behind, so they merge one after another.
- Merged updates are released each Sunday by `.github/workflows/weekly-release.yml`, unless other work is also waiting (ADR 0056).
- A failed approval, rebase request, CI or CodeQL run opens the issue **Dependabot auto-merge needs attention**. A failing Codacy or commit-signing check shows only in GitHub's notifications.
- If you push a fix to one of these pull requests, it merges under the earlier automated approval. Turn auto-merge off first if you want to look again.
- A Playwright update does not merge by itself until `ci.yml`'s image matches it (section 5, above).
- The workflow uses the secret `DEPENDABOT_AUTOMERGE_TOKEN`: a fine-grained token of the maintainer's for this repository only, with Contents, Pull requests and Issues read and write. Replace it every 90 days in both places: the Dependabot secrets, and the environment `dependabot-automation` (deployment branches: `main` only). The repository setting **Allow auto-merge** must be on.

**[SPEC]**
Dependabot moves the two `cgr.dev` digests in the Dockerfile together, in one pull request (first seen in #28). The `container` job fails if the final image's Node major is not the one in `package.json`'s `engines`. The build stage's major is not checked directly.

**[SPEC]**
Codacy analyzes every pull request and reads `.codacy.yaml` from the default branch. Each exclusion there says why. Its gate fails a pull request only for a new issue, not for an old one that gets worse.

**[SPEC]**
Codacy runs Lizard with three of its twelve rules on: a function with a complexity of 10 or more (Minor), a file of 500 lines of code or more (Medium), and a function with 8 parameters or more (Medium). They are set in the coding standard "Copy of Default coding standard" (organization Policies, then Coding standards), which only this repository uses; the repository's Code patterns page shows them but cannot change them. Until 2026-12-20 all twelve were off, which is why Codacy had reported no long or complex function, not even one of 286 lines. None of Lizard's function-length rules is on, so Oxlint is what limits a function's length (below).

**[?]**
Whether Codacy counts a change to a function that already has a complexity of 10 or more as a new issue, and so fails the pull request, has not been seen yet.

**[SPEC]**
`npm run lint` fails a function over 55 lines of code or over a complexity of 20 (ADR 0016). Blank lines and comments do not count, and tests have no length limit. Files that already had a longer function have their own limit in `.oxlintrc.json`. When one of those functions gets shorter, lower its number, and remove the entry once it reaches 55. If a change goes over a limit, move code out of the function instead of raising the number. Only an urgent fix may raise it: write the reason beside the number, and lower it again in a follow-up.

**[SPEC]**
The Deploy workflow (`.github/workflows/deploy.yml`) is started by the Release workflow after it publishes, or by hand with a version and a `target`. It is not part of CI. Section 4 of `docs/developer/operations.md` describes using it. It does this (ADR 0037):

- The `verify` job checks the release with `gh release verify` and the image's build attestation (which must come from `ci.yml` on `main`, for the commit the release's tag names), and takes the image's digest from the release's `image.txt`. It refuses a release too old for the Google server (section 4 of `operations.md`). It needs no approval and no cloud credentials.
- Then only the chosen target's job runs. `target` defaults to `gcp` (since 2026-11-30), and the Release workflow's deploy always uses that default, so an automatic deploy goes to the Google Cloud server, which is production (ADR 0052). `aws` has no server to deploy to until its stack is rebuilt (ADR 0048). Each target's job has its own GitHub environment, so a reviewer must approve it, and its own concurrency group.
- The `aws` job runs in the `aws` environment. It waits for a window outside shift hours, and fails at once if the window is more than 340 minutes away (ADR 0022). It then checks out the release's own commit, so the release's scripts and templates do the deploy, applies the stack, and releases the image on the server through `deploy/push-release.sh`.
- The `gcp` job deploys to the Google Cloud server (section 9 of `docs/developer/operations.md`). It runs in the `gcp-trial` environment, signs in through workload identity with no stored key, applies `deploy/gcp/stack` through Infrastructure Manager, and releases through Google's Identity-Aware Proxy. Like the `aws` job it waits for a running shift to end before it signs in (the same limit applies: an approval more than 340 minutes before the window opens fails at once), and `force` skips the wait.
- `tools/deploy-workflow.test.ts` checks these rules: one job per target, each with its own environment and queue, the default of `gcp`, the shift guard on both, and keyless sign-in on `gcp`.

**[SPEC]**
The Release workflow (`.github/workflows/release.yml`) is run by hand from `main` (ADR 0029):

- It takes a version such as `0.2.0`, and refuses one that is not higher than every existing `v` tag. The rules are in `tools/release-version.ts`.
- It takes the latest commit on `main`, or a full commit hash you give, and requires that CI passed for it and that its image carries this repository's build attestation and an SBOM attestation. An image built before CI attested SBOMs is refused.
- **Dry run** is ticked by default. It runs every check, takes the image's attested SBOM and shows the release notes in the job summary, and publishes nothing.
- Unticked, it creates a draft release with `image.txt` (the image's name by digest) and `sbom.spdx.json`, adds the version tag to the image, publishes the release and verifies it with `gh release verify`, retrying for two minutes because GitHub writes the release's attestation a moment after publishing. Publishing makes the tag and files permanent. It then starts Deploy for the version, which waits for approval.
- To check a release yourself: `gh release verify v0.2.0`, and `gh attestation verify oci://<image from image.txt> --repo arkanwolfshade/mc-fd-dist`. Add `--predicate-type https://spdx.dev/Document/v2.3` to check the SBOM attestation, whose document is the release's `sbom.spdx.json`.

**[NOTE]**
Findings from Grype, hadolint and ZAP are written as annotations, because the job logs need a signed-in GitHub session and the annotations do not.

---

## 6. Documentation

**[SPEC]**
- Guides and developer docs follow HADS 1.0.0: a title, a version line, an AI reading instruction, then `[SPEC]`, `[NOTE]`, `[BUG]` and `[?]` blocks.
- Volunteer guides live in `docs/guides/<language>/`. Pictures live in `docs/guides/images/`.
- The Help tab and the PDFs remove the AI reading instruction and block tags, and show `[BUG]` blocks as "Problem, What you see, Why, What to do".
- A guide line ending in `<!-- help:key -->` is also shown in the app's help popout of that name (ADR 0038). The popouts are listed in `client/src/help-topics.ts`, and `tools/help-topics.test.ts` keeps the two in step. Read a marked line as a popout before changing it.
- `tools/hads.ts` checks the format. Unlike the reference validator, it also checks titled `[BUG]` blocks.

---

## 7. Known pitfalls

**[BUG] typescript-eslint cannot lint this project**
Symptom: Installing typescript-eslint fails with a peer dependency error.
Cause: typescript-eslint supports TypeScript only below 6.1, and this project uses TypeScript 7.
Fix: Lint with Oxlint and oxlint-tsgolint, with the rules in `.oxlintrc.json`. Type-aware rules run because `npm run lint` and the commit hook pass `--type-aware`; Codacy reads the same file and fails if the file turns them on, because its Oxlint has no oxlint-tsgolint. An editor's Oxlint extension needs its own type-aware setting. Revisit when typescript-eslint supports TypeScript 7.

**[BUG] The container build fails while installing better-sqlite3**
Symptom: `npm ci` fails in the Docker build with a node-gyp error.
Cause: npm ran better-sqlite3's compile, which needs Python, `make` and a C++ compiler. The package ships prebuilt binaries for every platform the app runs on, so the compile is not needed.
Fix: Keep `"better-sqlite3": false` in `allowScripts` in `package.json`, so npm uses the prebuilt binary. If a new version stops shipping one for `linux-x64`, approve the script and add `python3` back to the build stage with `apk`; `latest-dev` already has `make` and `g++`.

**[BUG] The deploy scripts or the smoke test fail on Windows with `C:/Program Files/Git/...` in an error**
Symptom: `deploy/smoke-test.sh` or a `docker` command run from Git Bash fails with, for example, `ENOENT: no such file or directory, mkdir 'C:/Program Files/Git/data/backups'`.
Cause: Git Bash rewrites any argument that starts with `/` into a Windows path, including paths meant for inside a container.
Fix: Set `MSYS_NO_PATHCONV=1` for the command. CI runs on Linux and is not affected.

**[BUG] The git hooks do not run**
Symptom: A commit is not formatted or linted, or a push with a failing test goes through, and CI finds the problem instead.
Cause: `git config core.hooksPath` prints nothing, so git runs no hooks. Husky installs them when `npm install` runs the `prepare` script, which did not happen in this checkout.
Fix: Run `npx husky`, then check that `git config core.hooksPath` prints `.husky/_`.

**[BUG] `npm ci` fails on Windows while building better-sqlite3**
Symptom: `npm ci` ends with `gyp ERR! find VS` and `node-gyp rebuild` failing for `better-sqlite3`, and leaves `node_modules` empty.
Cause: npm runs `node-gyp rebuild` for the package because it has a `binding.gyp`, and that needs Visual Studio's C++ tools. The package already contains prebuilt binaries for Windows, macOS and Linux, so the build is not needed.
Fix: Run `npm ci --ignore-scripts`, which installs everything and uses the prebuilt binary. CI and the container build use the prebuilt binary too.

**[BUG] A new shell script fails in CI with exit code 126**
Symptom: CI reports exit code 126 when running a script in `deploy/`.
Cause: The file was committed without the executable flag, which is easy to miss on Windows.
Fix: Run `git update-index --chmod=+x deploy/<script>.sh` and commit.

**[BUG] Browser tests that go offline still see live updates**
Symptom: After `context.setOffline(true)`, a station still receives socket messages.
Cause: Playwright's offline mode may not close a WebSocket that is already open. In WebKit it never does, so the two tests that wait for the Offline banner skip WebKit (`WEBKIT_KEEPS_SOCKET` in `e2e/fixtures.ts`).
Fix: The app also watches the browser's `offline` and `online` events and failed requests. In tests, mute the socket with the `muteLive` option of `signIn` where a test needs it silent.

**[BUG] A test that holds back a request hangs on WebKit**
Symptom: A test that delays a response with `page.route` times out on the iPhone and iPad profiles, waiting for a request it never sees, and passes on Chromium.
Cause: The app installs a service worker in a production build. WebKit sends every request from a page that a worker controls around Playwright's `page.route`, even when the worker lets it through. Chromium does not.
Fix: Run the test without the worker, with `test.use({ serviceWorkers: "block" })` inside a `test.describe`, as the "reload answered late" test in `e2e/shift-flow.spec.ts` does. Check that the test still fails against the code it guards, because a test that cannot see the request proves nothing.

**[BUG] A test with a fast-forwarded clock passes even though the code is wrong**
Symptom: A clock-based browser test passes, but the race it targets is still there.
Cause: `clock.fastForward` runs each due timer once, often in an order that hides the race.
Fix: Delay the specific network response with `page.route`, and assert again after the late answer arrives, as the overnight test does.

**[BUG] The Google stack update fails with a 400 that `terraform validate` did not predict**
Symptom: The Deploy fails at "Update the stack" with `Invalid value for field 'resource...': '20'. Must be less than or equal to 10` (for example on `unhealthy_threshold` of the health check).
Cause: `terraform validate` and `fmt` check only the syntax. Google's API limits show up only when a real apply sends the request. A failed apply may already have changed the project: Terraform removes and creates resources one at a time and stops at the first error.
Fix: Read the limit in the error and change the value in `deploy/gcp/stack/main.tf`. The health check allows at most 10 failed checks in a row, so five minutes of silence is 10 checks 30 seconds apart. Look at the revision's `tfErrors` (`gcloud infra-manager revisions describe`) to see what was and was not applied before the failure.

**[BUG] The Deploy fails with `storage.objects.delete` denied after someone applied the stack by hand**
Symptom: "Update the stack" fails with HTTP 403: `github-deploy@... does not have storage.objects.delete access` on an object under `im_source_staging/.../mc-fd-dist-stack/` in the `<project>_infra_manager_staging` bucket.
Cause: `gcloud infra-manager deployments apply --local-source` uploads a zip to that bucket and makes the deployment read from it. The next apply from Git makes gcloud delete the old zip, and `github-deploy` is deliberately not allowed to delete (`deploy/gcp/prepare-project.sh` grants it viewing only).
Fix: As the project owner, delete that one zip (`gcloud storage rm gs://<project>_infra_manager_staging/im_source_staging/us-west1/mc-fd-dist-stack/<file>.zip`), then re-run the failed Deploy job. Leave the bootstrap zip in the same bucket alone. Do not widen `github-deploy`; prefer fixing through a pull request and a release, and use `--local-source` only to recover from a failed apply.
