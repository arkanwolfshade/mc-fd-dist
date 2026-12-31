# Architecture decision records

Each record captures one significant decision, why it was made, and what it costs.

- Add a new numbered file using [template.md](template.md).
- Records are not rewritten once accepted. To change a decision, add a new record and mark the old one as superseded.
- Record a decision when it is hard to reverse, affects more than one part of the system, or rejects an obvious alternative.

| # | Decision | Status |
|---|---|---|
| [0001](0001-record-architecture-decisions.md) | Record architecture decisions | Accepted |
| [0002](0002-anonymous-same-day-tickets.md) | Treat Card # as an anonymous same-day ticket | Accepted |
| [0003](0003-enter-once-workflow.md) | Enter card details once and share them live | Accepted |
| [0004](0004-installable-web-app.md) | Build one installable web app for all platforms | Accepted |
| [0005](0005-self-host-on-lightsail.md) | Self-host on AWS Lightsail instead of Firebase | Accepted; account arrangement superseded by 0015; AWS stack torn down by 0048 |
| [0006](0006-sqlite-with-nightly-backups.md) | Use SQLite with nightly backups | Accepted |
| [0007](0007-shared-role-logins.md) | Use shared role logins and named admin accounts | Accepted |
| [0008](0008-commit-to-main-until-in-use.md) | Commit directly to main until the app is in use | Superseded by 0028 |
| [0009](0009-node-typescript-fastify.md) | Use Node.js, TypeScript and Fastify on the server | Accepted |
| [0010](0010-single-forward-card-status.md) | Move each card along a single status path | Accepted; amended by 0019 |
| [0011](0011-one-shift-per-date.md) | Allow one shift per date | Accepted |
| [0012](0012-shift-totals.md) | Define shift totals in one shared calculation | Accepted; amended by 0019, 0023 and 0050 |
| [0013](0013-closing-shifts.md) | Close shifts by hand and automatically overnight | Accepted |
| [0014](0014-keep-working-through-dropouts.md) | Queue writes on the device during connection dropouts | Accepted |
| [0015](0015-deployment-and-backups.md) | Deploy with Docker Compose on Lightsail from a CloudFormation stack | Accepted; amended by 0022 and 0052; AWS stack torn down by 0048 |
| [0016](0016-code-health-checks.md) | Enforce code health checks in CI | Accepted; amended by 0044 |
| [0017](0017-branch-rulesets.md) | Protect main with branch rulesets | Accepted; amended by 0025, 0028 and 0044 |
| [0018](0018-documentation.md) | Write the guides and developer docs once, in HADS Markdown | Accepted |
| [0019](0019-correcting-unserved-cards.md) | Correct unserved cards by recording them as left, or by deleting them | Accepted; amended by 0020 and 0050 |
| [0020](0020-food-bank-process-rules.md) | Follow the food bank's own process and words | Accepted; amended by 0023 |
| [0021](0021-visual-design.md) | Give the screens a quiet design with the card number as a ticket | Accepted; amended by 0059 |
| [0022](0022-github-deployments.md) | Release from GitHub Actions after approval, through narrow AWS roles | Accepted; amended by 0029; AWS stack torn down by 0048 |
| [0023](0023-partner-families-carts-and-extras.md) | Enter partner Families as cards, and match carts and extras to the Family | Accepted; amended by 0039, 0045 and 0060 |
| [0024](0024-intake-initials.md) | Record the intake volunteer's initials on each walk-in card | Accepted; amended by 0060 |
| [0025](0025-require-signed-commits.md) | Require signed commits on main | Accepted |
| [0026](0026-license-the-project-under-mit.md) | License the project under MIT | Accepted |
| [0027](0027-build-on-chainguard-node-images.md) | Build the app image on Chainguard's node images | Accepted; amended by 0044 |
| [0028](0028-change-main-only-through-pull-requests.md) | Change main only through pull requests | Accepted; amended by 0044 |
| [0029](0029-immutable-versioned-releases.md) | Cut immutable, versioned releases and deploy only releases | Accepted; amended by 0044, 0056 |
| [0030](0030-verify-signatures-on-pull-request-commits.md) | Verify the signature of every commit in a pull request | Accepted |
| [0031](0031-check-station-screens-on-phones-and-tablets.md) | Check the station screens on phones and tablets | Accepted |
| [0032](0032-list-the-queue-in-the-order-families-were-called.md) | List the queue in the order families were called | Accepted |
| [0033](0033-add-a-read-only-display-role.md) | Add a read-only role for the wall display | Accepted |
| [0034](0034-show-the-queue-on-a-wall-display.md) | Show the queue on a wall display | Accepted |
| [0035](0035-publish-community-standards-files.md) | Publish a Code of Conduct, issue forms and an accessibility commitment | Accepted |
| [0036](0036-add-free-aws-security-features-in-a-separate-stack.md) | Add free AWS security features in a stack the release pipeline cannot change | Accepted; AWS stack torn down by 0048 |
| [0037](0037-choose-the-deploy-target-with-an-input.md) | Choose the deploy target with an input, and check a release before approval | Accepted; amended by 0052 |
| [0038](0038-show-help-popouts-from-the-guides.md) | Show help popouts taken from the guides | Accepted |
| [0039](0039-require-a-positive-weight-for-every-cart.md) | Require a positive weight for every cart, and show stops in red | Accepted |
| [0040](0040-one-open-shift-closed-when-every-card-is-resolved.md) | Keep one shift open at a time, and close it only when every card is resolved | Accepted |
| [0041](0041-offer-color-blind-friendly-colors.md) | Offer color-blind friendly colors | Accepted; amended by 0059 |
| [0042](0042-show-getting-started-before-sign-in.md) | Show the getting started guide before sign-in | Accepted |
| [0043](0043-prefer-post-quantum-key-exchange.md) | Prefer post-quantum key exchange where clients support it | Accepted |
| [0044](0044-merge-dependabot-updates-automatically.md) | Merge Dependabot's minor, patch and digest updates automatically | Accepted |
| [0045](0045-give-carts-by-family-size.md) | Give carts by family size | Accepted |
| [0046](0046-add-other-as-a-location-or-transport.md) | Add Other as a location or transport | Accepted |
| [0047](0047-type-card-numbers-when-more-than-one-front-desk-is-open.md) | Type card numbers when more than one front desk is open | Superseded by 0049 |
| [0048](0048-tear-down-the-aws-proof-of-concept.md) | Tear down the AWS proof-of-concept stack | Accepted |
| [0049](0049-let-the-server-give-out-card-numbers.md) | Let the server give out card numbers | Accepted; amended by 0050 |
| [0050](0050-keep-deleted-cards-struck-out.md) | Keep deleted cards, struck out | Accepted |
| [0051](0051-unit-test-station-hooks-in-a-simulated-dom.md) | Unit-test the station's hooks in a simulated DOM | Accepted |
| [0052](0052-run-production-on-google-cloud.md) | Run production on Google Cloud, with backups, a shield and a way back | Accepted |
| [0053](0053-decline-chainguard-libraries.md) | Keep installing npm packages from npm, not Chainguard Libraries | Accepted |
| [0054](0054-sign-uploaded-backups.md) | Sign uploaded backups, and refuse to restore an unsigned download | Accepted |
| [0055](0055-install-all-updates-at-night.md) | Install all of Ubuntu's updates at night, and alert when that stops | Accepted |
| [0056](0056-release-dependency-updates-weekly.md) | Release dependency updates weekly, without being asked | Accepted |
| [0057](0057-mute-outage-alerts-during-planned-downtime.md) | Mute the outage alerts while the site is meant to be down | Accepted |
| [0058](0058-watch-ci-with-stepsecurity.md) | Watch CI's connections with StepSecurity, and take suggestions from Chainguard | Accepted |
| [0059](0059-show-each-card-state-as-a-colored-label-with-an-icon.md) | Show each card state as a colored label with an icon | Accepted |
| [0060](0060-let-the-front-desk-enter-partner-families.md) | Let the front desk enter partner Families | Accepted |
| [0061](0061-let-a-screen-load-the-new-version-by-itself.md) | Let a screen load the new version by itself | Accepted |
| [0062](0062-color-each-front-desk-login.md) | Show which login saved each card, in that login's color | Accepted |
