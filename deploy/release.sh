#!/usr/bin/env bash
# Runs on the server to release one version of the app. The image is named by its digest,
# which no one can move, unlike a tag. It backs the live database up to S3 first, and goes
# back to the previous image if the new one is not healthy.
#   sudo ./release.sh <version> <image digest>      for example: v0.2.0 sha256:...
set -euo pipefail
cd "$(dirname "$0")"

version="${1:?Usage: release.sh <version> <image digest>}"
digest="${2:?Usage: release.sh <version> <image digest>}"
if ! [[ "$version" =~ ^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]; then
  echo "Not a version like v0.2.0: $version" >&2
  exit 2
fi
if ! [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]; then
  echo "Not an image digest: $digest" >&2
  exit 2
fi
image="ghcr.io/arkanwolfshade/mc-fd-dist@$digest"

if [ ! -f .env ]; then
  echo "No .env here. Set the server up first (docs/developer/operations.md)." >&2
  exit 1
fi
docker compose config --quiet
# A server set up from .env.example still has the example site address, and starting would
# ask Let's Encrypt for a certificate the server can't get.
if grep -Eq '^SITE_ADDRESS=shifts\.example\.org$' .env; then
  echo "Fill in SITE_ADDRESS (and ACME_EMAIL) in .env first (docs/developer/operations.md)." >&2
  exit 1
fi

# A server that is already running never runs server-setup.sh again, so it gets this rule here.
# If it fails, the release stops with the running version untouched.
./block-metadata.sh
# The nightly updates reach a running server the same way.
./patching.sh

# The first release has no database to back up yet.
if [ -n "$(docker compose ps --status running --quiet app)" ]; then
  ./backup.sh
fi

previous="$(grep '^APP_IMAGE=' .env || true)"
previous_version="$(grep '^APP_VERSION=' .env || true)"
set_env() {
  if grep -q "^$1=" .env; then
    sed -i "s|^$1=.*|$1=$2|" .env
  else
    echo "$1=$2" >> .env
  fi
}

healthy() {
  local status
  for _ in $(seq 60); do
    status="$(docker inspect --format '{{.State.Health.Status}}' "$(docker compose ps --quiet app)")"
    [ "$status" = healthy ] && return 0
    sleep 2
  done
  return 1
}

# Caddy waits for a healthy app, so `up` itself fails when the app does not start. That must
# lead to going back, not end the script, and a container that keeps restarting must not hold
# the release for ever. Called from an `if`, so `set -e` does not cut it short.
start() {
  timeout 180 docker compose up -d --remove-orphans && healthy
}

set_env APP_IMAGE "$image"
# The app shows this in About, so it must follow the image, including back.
set_env APP_VERSION "$version"
docker compose pull --quiet
if start; then
  echo "$version $digest" > release-version
  rm -f release-commit
  # Every release leaves the last image behind, and a full disk would stop the app saving. A month
  # of them is kept. Going back further downloads the image again.
  docker image prune --all --force --filter until=720h > /dev/null ||
    echo "Old images could not be deleted. Check the disk's free space." >&2
  echo "Released $version"
  exit 0
fi

echo "The app did not become healthy on $image" >&2
docker compose logs --tail=50 app >&2
if [ -n "$previous" ]; then
  echo "Going back to ${previous#APP_IMAGE=}" >&2
  set_env APP_IMAGE "${previous#APP_IMAGE=}"
  set_env APP_VERSION "${previous_version#APP_VERSION=}"
  start || echo "The previous image is not healthy either" >&2
fi
exit 1
