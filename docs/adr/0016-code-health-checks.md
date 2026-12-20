# 0016. Enforce code health checks in CI

- **Status:** Accepted; amended by 0044
- **Date:** 2026-11-07
- **Amended:** 2026-12-07. Dependabot's minor, patch and digest updates now merge with no review (ADR 0044).
- **Amended:** 2026-12-20. Oxlint also limits how long and how complex one function may be.

## Context

The project had type checking, unit and browser tests, a container smoke test, shellcheck and cfn-lint. It had no linting, no formatting standard, and no security scanning of the code, its dependencies, the container image or the running app. The app will hold a food bank's records and run on the public internet, maintained mostly by one person.

## Decision

Every push and pull request runs these checks, and any failure blocks the build and the image publication:

| Area | Tool |
|---|---|
| Formatting | Prettier, 100-character lines, Markdown excluded |
| Linting | Oxlint with oxlint-tsgolint for type-aware rules; correctness, suspicious and performance rules are errors |
| Types | `tsc` for the server, client and tests |
| Tests | Vitest with coverage thresholds set just below the first measurement, plus Playwright |
| SAST | GitHub CodeQL with the extended security queries, for TypeScript and for the workflows themselves |
| Dependencies | `npm audit` at high severity, and Dependabot update pull requests for npm, Docker, Docker Compose and Actions |
| Container image | Grype, failing on fixable high or critical vulnerabilities |
| Dockerfile and template | hadolint, Checkov, cfn-lint |
| Scripts | shellcheck |
| Secrets | gitleaks over the whole history |
| DAST | OWASP ZAP baseline scan against the deployed stack running in CI |

Third-party actions and scanner images are pinned to a full commit or image digest, never to a tag.

Each rule turned off, and each finding skipped, is recorded where it applies with the reason: in `.oxlintrc.json` (explained in the commit that added it), `.hadolint.yaml`, the template's Checkov metadata, and `deploy/zap/rules.tsv`.

*Amended 2026-12-20:* Oxlint also fails a function over 55 lines of code or over a complexity of 20. `Station` had grown past 270 lines a little at a time, and nothing stopped it. Codacy runs Lizard, but all of its rules were off in the repository's coding standard, so it reported nothing, even for a function of 286 lines. Three were turned on the same day (a complexity of 10, a file of 500 lines and 8 parameters); none of them limits a function's length. Thirteen files already had a longer function, so each has its own limit in `.oxlintrc.json`, set to its longest function's length that day. Those functions can shrink but not grow. An urgent fix may raise a limit, with the reason beside it, so that nobody has to reorganize a screen while a shift waits; a follow-up lowers it again. Test files have no length limit, because a `describe` block is one long function.

## Alternatives considered

- **ESLint with typescript-eslint:** The usual choice, but typescript-eslint supports TypeScript only below 6.1, and this project uses TypeScript 7.
- **Biome:** One tool for linting and formatting, but its type-aware rules are limited, and it would have meant a second reformatting.
- **Trivy:** One tool for the image, the Dockerfile and the template. In March 2026 attackers rewrote nearly all of `trivy-action`'s version tags to run a credential stealer, so Grype and Checkov were chosen instead.
- **Semgrep alongside CodeQL:** Overlapping coverage and more noise for one maintainer. It can be added if CodeQL proves too narrow.
- **Codacy's complexity gate, for the function limits:** It counts the complexity a whole pull request adds, tests included, so a limit low enough to notice one growing function would fail most feature pull requests.
- **An authenticated DAST scan:** Would reach the screens behind sign-in. The baseline scan comes first; an authenticated scan can follow.

## Consequences

- Problems are caught before code reaches the server, at the cost of a slower CI and more tools to keep current.
- Dependabot opens pull requests, while other work is committed straight to main (ADR 0008). They are reviewed and merged by hand.
- Oxlint's type-aware linting is younger than typescript-eslint, so it may miss problems typescript-eslint would catch. Revisit once typescript-eslint supports TypeScript 7.
- A change that adds lines to a function already at its limit must move some code out first, which makes some small changes larger. In the 90 days before this, 15 of the 23 commits to `FrontDesk.tsx` made its longest function longer. A file's limit covers every function in it, so a shorter one there can still grow up to that limit.
- Coverage thresholds stop coverage from falling, but do not show that the tests are meaningful.
