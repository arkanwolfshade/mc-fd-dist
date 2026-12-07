# 0044. Merge Dependabot's minor, patch and digest updates automatically

- **Status:** Accepted
- **Date:** 2026-12-07
- **Amends:** 0016, 0017, 0027, 0028 and 0029
- **Corrected:** 2026-12-07. The first version left Issues out of the token's permissions. With the token as first set up, GitHub refused the approval; it worked with Contents, Pull requests and Issues all read and write. Whether Issues alone was the missing one was not tested.

## Context

Dependabot opens pull requests every Sunday for npm, the Dockerfile, `deploy/compose.yaml` and GitHub Actions, and the maintainer merged each by hand once CI passed. The required checks (unit and browser tests, `npm audit`, the image scan and smoke test, CodeQL, Codacy, signatures) did most of the work of judging them.

`main` requires the code owner's review, which only the maintainer can give, and a branch that is up to date. A merge made with a workflow's own token starts no workflow, so no image would be built for it, and a release needs that image. The repository belongs to a personal account, which GitHub's merge queue does not support.

## Decision

- **What merges by itself:** every Dependabot update that is not a major, including image digest updates. Major updates wait for the maintainer.
- **Who approves:** `.github/workflows/dependabot-auto-merge.yml` approves with the maintainer's fine-grained token and turns on auto-merge (squash). GitHub shows the maintainer's name, so the approval says that no person reviewed the change, and the pull request is labeled `auto-merged`.
- **Waiting first:** every ecosystem in `.github/dependabot.yml` has a 7-day `cooldown` (Dependabot's default is 3), so that a bad release has time to be noticed and withdrawn. Security updates are not held back.
- **What gates the merge:** the rulesets' required checks, unchanged. The `container` job also fails if the image's Node major differs from the one in `package.json`, which a person reading the pull request used to watch for.
- **Staying up to date:** after each push to `main`, the workflow comments `@dependabot rebase` on the pull requests that are set to merge and have fallen behind. They land one after another.
- **Failures:** a failed approval, rebase request, CI run or CodeQL run opens or adds to the issue **Dependabot auto-merge needs attention**.
- **The token:** limited to this repository, with Contents, Pull requests and Issues read and write, expiring after 90 days. It is a Dependabot secret, and also a secret of the environment `dependabot-automation`, which only `main` may use.
- **Administrator bypass:** both rulesets allow it only for a pull request, no longer for a direct push.
- **Codacy:** the `CODACY` token is also a Dependabot secret, so that Dependabot's pull requests get the required coverage checks.

## Alternatives considered

- **Drop the code owner's review rule:** needs no token to approve, and no approval in anyone's name. Rejected by the maintainer, who keeps the rule for every other pull request.
- **A merge queue:** not available to a repository owned by a personal account.
- **Approve with the token, merge with the workflow's own:** the token could not push code, but no image would be built for the merged commit without a scheduled run.
- **Update the branch from the workflow:** the merge commit makes Dependabot stop maintaining the pull request.
- **Stop requiring up-to-date branches:** two updates that each pass alone could break `main` together.

## Consequences

- Updates arrive without weekly work. Nothing reaches the server until a release is cut by hand (ADR 0029).
- **Nobody reads these changes.** A harmful release of a dependency, action or image that passes the checks is merged. A new action version then runs in CI, and may run in the job that publishes the image. Before a release, look at what merged (`label:auto-merged`). The cooldown lowers the risk but does not remove it, and does nothing for a security update.
- Fixes that are not Dependabot security updates, such as a rebuilt base image, also wait out the cooldown, up to two weeks with the weekly schedule. How the cooldown treats an image digest is not documented, so watch that the Chainguard digest updates keep arriving.
- **The token acts as the maintainer.** If it leaked, its holder could push a branch, open a pull request and merge it past the rules, because the bypass still covers pull requests. It cannot push to `main` directly, and the merge would show as a pull request.
- The token has to be replaced every 90 days, in both places. An expired one shows up as the issue above.
- Repairing `main` now takes a pull request, which an administrator can still merge past failing checks.
- A commit that a person pushes to an approved Dependabot pull request merges under the automated approval.
- A failing Codacy or commit-signing check raises only GitHub's own notifications.
- The maintainer's own pull requests are unchanged.
