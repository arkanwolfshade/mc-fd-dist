# 0056. Release dependency updates weekly, without being asked

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

Dependabot merges minor, patch and digest updates into `main` by itself (ADR 0044). The app, Caddy and the tunnel reach the server only in a release, which someone had to remember to cut. Security fixes could sit on `main` for weeks.

## Decision

A workflow runs every Sunday at noon, Phoenix time.

- **If Dependabot wrote every commit since the last release,** it starts **Release** with the next patch version and that exact commit. The release starts **Deploy**, which still waits for the maintainer's approval.
- **If anyone else wrote one,** it releases nothing and opens an issue listing what is waiting, or comments on the open one.
- **If nothing changed,** it does nothing, and closes the reminder.

## Alternatives considered

- **Deploy without approval.** Fixes arrive sooner, but an update that no person has read would reach the server unseen.
- **Release everything each week.** Work that was being held back would ship on its own.
- **Only remind.** Keeps every release by hand, and the delay this was meant to end.

## Consequences

- A release can now be published with no one looking, and a published release can never be changed (ADR 0029). This amends ADR 0029, which had a person run every release.
- While any other work is waiting, dependency updates wait with it. The reminder is how this is noticed.
- A commit counts as Dependabot's by its author address. Anyone able to merge to `main` could write that address, and can already release by hand.
- GitHub pauses a schedule after 60 days without activity in the repository.
- A release still needs CI to have passed for the commit. If it has not, the run fails and the next Sunday tries again.
