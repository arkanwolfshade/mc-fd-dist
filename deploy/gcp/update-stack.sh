#!/usr/bin/env bash
# Applies deploy/gcp/stack through Infrastructure Manager, which runs it as im-stack. The
# deploy workflow runs this before each release; the maintainer runs it once by hand to make
# the first server. A new server is set up from <release commit>. A running server is left
# alone: the group takes the new template, and its startup script, only when it makes a server,
# and setup does nothing on a disk that already has it.
#   SITE_HOST=<hostname> ALERT_EMAIL=<address> update-stack.sh <project id> <release commit> <release tag>
# The site's hostname and the alert address come from the environment (a variable and a secret of
# the deploy workflow's environment), never from an argument or the repository.
set -euo pipefail

usage="Usage: update-stack.sh <project id> <release commit> <release tag>"
project="${1:?$usage}"
commit="${2:?$usage}"
tag="${3:?$usage}"
if ! [[ "$project" =~ ^[a-z][a-z0-9-]{4,28}[a-z0-9]$ ]]; then
  echo "Not a project ID: $project" >&2
  exit 2
fi
if ! [[ "$commit" =~ ^[0-9a-f]{40}$ ]]; then
  echo "Not a full commit hash: $commit" >&2
  exit 2
fi
if ! [[ "$tag" =~ ^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]; then
  echo "Not a release tag like v0.5.1: $tag" >&2
  exit 2
fi
site_host="${SITE_HOST:?Set SITE_HOST to the hostname stations use, such as shifts.food-bank.example}"
# It goes into a comma-separated list of inputs, so it is held to the characters of a hostname.
if ! [[ "$site_host" =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]]; then
  echo "SITE_HOST is not a hostname like shifts.food-bank.example." >&2
  exit 2
fi
alert_email="${ALERT_EMAIL:?Set ALERT_EMAIL to the address that receives alerts}"
if ! [[ "$alert_email" =~ ^[^[:space:],]+@[^[:space:],]+$ ]]; then
  echo "ALERT_EMAIL is not one email address." >&2
  exit 2
fi
region=us-west1

# Infrastructure Manager fetches the Terraform itself from the public repository, at the
# release's tag, which can't move because releases are immutable. Nothing is uploaded from
# here, so the deploy account needs no access to storage. Waits for Terraform to finish, and
# fails if it does. gcloud wants the project as a flag too, even though the name contains it.
gcloud infra-manager deployments apply \
  "projects/$project/locations/$region/deployments/mc-fd-dist-stack" \
  --project "$project" \
  --service-account "projects/$project/serviceAccounts/im-stack@$project.iam.gserviceaccount.com" \
  --git-source-repo "https://github.com/arkanwolfshade/mc-fd-dist.git" \
  --git-source-directory deploy/gcp/stack \
  --git-source-ref "$tag" \
  --tf-version-constraint "=1.5.7" \
  --input-values "project_id=$project,setup_commit=$commit,vm_service_account_email=mc-fd-dist-vm@$project.iam.gserviceaccount.com,alert_email=$alert_email,site_host=$site_host"
echo "The stack is updated."
