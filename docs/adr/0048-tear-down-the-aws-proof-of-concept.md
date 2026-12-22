# 0048. Tear down the AWS proof-of-concept stack

- **Status:** Accepted
- **Date:** 2026-12-16

## Context

ADRs 0005 and 0015 put the app on one Lightsail server, built from CloudFormation stacks in a standalone AWS account. That server was only ever a proof of concept: the food bank has never used the app. Since 2026-11-30 the Deploy workflow's default target is `gcp` (ADR 0037), so releases stopped reaching AWS, and the Lightsail server was still running an old build whose health reply carries no version. It cost money and served nobody.

## Decision

The AWS stack was deleted on 2026-12-16, and the maintainer chose not to keep a copy of its backups:

- The CloudFormation stacks `mc-fd-dist` and `mc-fd-dist-github-deploy`, with the Lightsail server and its static address, the backup user, the monthly budget, the deploy and CloudFormation roles and the GitHub OpenID Connect provider.
- The backup bucket, with all 57 object versions. It was kept when the stack went (`DeletionPolicy: Retain`), so it was emptied and deleted by hand.
- The security baseline stack of ADR 0036 had never been applied, so there was nothing to delete.

The GitHub environment `production` was replaced by `aws`, with the same protections, and its `AWS_DEPLOY_ROLE_ARN` variable was dropped.

What stays: `deploy/aws/`, the `aws` job of the Deploy workflow, and the runbook sections that describe the AWS server, so the target can be rebuilt. An `aws` deploy fails at sign-in until it is.

## Alternatives considered

- **Keep AWS and remove the Google Cloud trial:** the trial is the copy that receives releases, and it is the cheaper one.
- **Keep both running:** it pays twice for a server nobody uses.
- **Also delete `deploy/aws/` and the `aws` target:** that discards a working template. It is cheap to keep and costs nothing while it is not applied.

## Consequences

- No production server exists. The only running copy is the Google Cloud trial, which holds test data only and keeps its backups on the server for 7 days (ADR 0037). Before the food bank uses the app, a production target has to be built, on AWS from the kept templates or elsewhere, and the restore drill onto a new server (runbook section 6) still has to be done.
- The stack's CloudFormation role cannot delete the server, the static address or the backup user's policy, by design. Deleting the stack therefore needed an administrator's own credentials to remove those by hand, and `--retain-resources` for the backup user. A rebuilt stack will need the same.
- `docs/project-plan.md` still describes the original AWS plan and has not been revised.

*Amended 2026-12-21:* the Google Cloud server is now the production server, and its backups go to Cloud Storage ([ADR 0052](0052-run-production-on-google-cloud.md)).
