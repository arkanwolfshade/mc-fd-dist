# 0053. Keep installing npm packages from npm, not Chainguard Libraries

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

Chainguard Libraries serves JavaScript packages that Chainguard has checked or rebuilt from source, in place of the copies on npm. That guards against a package that was tampered with after its source was written. The app image already builds on Chainguard's node images (ADR 0027).

It was measured on 2026-11-22 against `package-lock.json`. Of 98 runtime packages, 32 were verified as they are, 51 were rebuilt with different bytes and 15 were not built. The 15 included `argon2`, which handles passwords, and `better-sqlite3`, which holds the database. The coverage was not measured again for this decision.

On 2026-12-21 [Chainguard's plans page](https://www.chainguard.dev/docs/get-started/self-serve/plans/index.md) gave the free plan 50,000 pulls a month, refused past that from 2027-01-01, and [the next plan](https://www.chainguard.dev/pricing.md) cost $500 a month. This repository's CI is estimated to make about 89,000 pulls a month: about 373 image builds, each installing about 238 packages without a cache.

## Decision

Keep installing from `registry.npmjs.org`. Do not adopt Chainguard Libraries.

## Alternatives considered

- **Adopt it on the free plan.** At the present rate CI would pass the limit, and installs would then fail, which blocks builds and releases. It also needs credentials in CI, in the image build, on each developer's machine and in Dependabot. The free plan's tokens last at most 30 days, so Dependabot's would probably need replacing every month.
- **Adopt it on the paid plan.** $500 a month, against a server that is expected to cost about $4 (ADR 0052).
- **Adopt it with a package cache in the image builds.** Could bring the pulls under the limit, but leaves the tokens, and the gap in `argon2` and `better-sqlite3`.

## Consequences

- The packages come from npm as published. What guards them is what the repository already has: the lockfile's hashes, exact versions, a seven-day wait before Dependabot proposes a routine update, `npm audit` and a list of the packages allowed to run install scripts.
- A package tampered with at npm and not noticed within the wait could still reach the app.
- Look again if Chainguard offers a free or nonprofit plan with enough pulls, Dependabot can sign in without a monthly token, and `argon2` and `better-sqlite3` are covered.
