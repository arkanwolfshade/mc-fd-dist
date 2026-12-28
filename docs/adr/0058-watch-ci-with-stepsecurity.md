# 0058. Watch CI's connections with StepSecurity, and take suggestions from Chainguard

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

CI runs code that other people wrote: npm packages, GitHub Actions and scanners. Each is pinned, and updates wait 7 days (ADR 0044), but nothing showed what that code does while it runs. A tampered package that sent data out would have left no trace here.

StepSecurity's two GitHub Apps and Chainguard's app were already installed for this repository. StepSecurity's did nothing here, because no workflow used its Harden-Runner. Chainguard's checked commit signatures (ADR 0030) and nothing else. Both companies also publish reviewed copies of popular actions, so using both for that would overlap.

## Decision

- **StepSecurity watches.** Harden-Runner is the first step of every job that checks out the code on a pull request and can run it: `quality`, `container`, `secrets` and CodeQL's `analyze`.
- **It records and does not enforce a list** (`egress-policy: audit`). Even so, it blocks addresses that StepSecurity lists as part of a current attack. That cannot be turned off.
- **Chainguard suggests.** `.chainguard/actions.yaml` turns on comments that offer its reviewed copy of an action when a pull request changes a workflow. A person decides. Its automatic pull requests stay off.
- **Not in jobs that hold write access or deploy:** `publish`, Release, Deploy, Weekly release, Mute alerts and Dependabot auto-merge. Harden-Runner runs as root, and those jobs hold the keys. The npm packages they install are the ones that `quality` has already run under watch.

## Alternatives considered

- **Allow only listed addresses (`egress-policy: block`).** Stronger, but the list is not known yet, and a missing address would fail a required check. Audit mode collects what is needed to write it.
- **Harden-Runner in every job.** It would also watch the jobs whose keys matter most. But the jobs left out cannot be tried on a pull request, and a fault there would stop a release or a deploy. Look again once it has run here for a while.
- **StepSecurity's Secure Registry.** It holds back new npm packages and blocks known bad ones, but it would put another service between CI and npm. Dependabot's 7-day wait covers most of the same risk.
- **StepSecurity's reviewed copies of actions.** Free for a public repository, but offering them automatically needs its paid plan, and two sources of reviewed copies would overlap.
- **Chainguard's automatic pull requests.** They would replace the actions in the deploy and release workflows as well, for a repository whose actions are already pinned to a commit.

## Consequences

- Each watched job sends StepSecurity, in the United States, the addresses it contacts and details of the programs it runs and the files it writes. The repository and its logs are public, and CI holds no data about Families or the food bank. Do not pass a secret as a command-line argument in these jobs, because arguments are among those details.
- StepSecurity can block an address in CI without a change here. If it lists one by mistake, a required check fails until the list or the workflow is corrected.
- The browser tests are not watched, because Harden-Runner cannot run in a job that is itself a container. They install the same packages as `quality`.
- Dependabot updates Harden-Runner like any other action (ADR 0044).
- Chainguard's suggestions are in early access, and need the maintainer's Chainguard organization to be linked to the GitHub account. If no comment appears on a pull request that changes a workflow, check that link.
- Look at the recorded connections by the end of March 2027, and decide whether to allow only the listed addresses.
