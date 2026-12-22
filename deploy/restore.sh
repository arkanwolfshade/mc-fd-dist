#!/usr/bin/env bash
# Replaces the live database with a backup, by file name. A copy still on the server is
# used if there is one; otherwise it is downloaded from the bucket (S3, or Cloud Storage when
# BACKUP_BUCKET starts with gs://), from the nightly folder, or intraday for an intraday file.
#   ./restore.sh mc-fd-dist-2026-11-07T090000Z.db
#   ./restore.sh mc-fd-dist-2026-11-07T090000Z.db --unsigned
# A downloaded backup must carry this server's signature (see backup.sh). --unsigned skips that
# check, for a backup made before signing or a lost key: first check when the file was uploaded
# (docs/developer/operations.md, section 6).
# The app is stopped during the restore, and the previous database is kept beside it.
set -euo pipefail
cd "$(dirname "$0")"
set -a
# shellcheck source=/dev/null
. ./.env
set +a

usage="Usage: ./restore.sh <backup file name> [--unsigned]"
name="${1:?$usage}"
# Only .db: a refused or cut-off download can leave a .part file, which must never be restored.
case "$name" in
  */* | .*) echo "Give a file name only, not a path" >&2; exit 1 ;;
  *.db) ;;
  *) echo "$usage" >&2; exit 1 ;;
esac
case "${2:-}" in
  "" | --unsigned) ;;
  *) echo "$usage" >&2; exit 1 ;;
esac

kind=nightly
case "$name" in mc-fd-dist-intraday-*) kind=intraday ;; esac

# Signs the file on standard input. The name is signed too, so that an old backup can't be
# passed off as a newer one. backup.sh has the same function: change both together.
signature() {
  local hash
  hash="$(sha256sum | cut -d' ' -f1)"
  printf '%s %s' "$1" "$hash" |
    openssl dgst -sha256 -mac HMAC -macopt "hexkey:$BACKUP_SIGNING_KEY" -r | cut -d' ' -f1
}

# Writes a file from the bucket to standard output.
download() {
  case "$BACKUP_BUCKET" in
    gs://*)
      local token
      token="$(curl -fsS -H 'Metadata-Flavor: Google' \
        http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token |
        sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p')"
      curl -fsS -H "Authorization: Bearer $token" \
        "https://storage.googleapis.com/storage/v1/b/${BACKUP_BUCKET#gs://}/o/$kind%2F$1?alt=media"
      ;;
    *)
      docker compose run --rm -T aws s3 cp "s3://$BACKUP_BUCKET/$kind/$1" -
      ;;
  esac
}

in_backups() {
  docker compose run --rm --no-deps -T --entrypoint sh aws -c "$1"
}

if ! docker compose run --rm --no-deps -T --entrypoint test aws -f "/backups/$name"; then
  : "${BACKUP_BUCKET:?BACKUP_BUCKET is not set in .env}"
  if [ "${2:-}" != --unsigned ]; then
    if ! [[ "${BACKUP_SIGNING_KEY:-}" =~ ^[0-9a-f]{64}$ ]]; then
      echo "BACKUP_SIGNING_KEY is not set in .env to 64 hexadecimal digits, so $name can't be checked. Nothing was changed." >&2
      exit 1
    fi
    if ! expected="$(download "$name.sig")"; then
      echo "$name has no signature in the bucket, or it could not be downloaded. Nothing was changed." >&2
      exit 1
    fi
  fi
  download "$name" | in_backups "cat > '/backups/$name.part'"
  if [ "${2:-}" != --unsigned ]; then
    actual="$(in_backups "cat '/backups/$name.part'" | signature "$name")"
    if [ "$actual" != "$expected" ]; then
      in_backups "rm '/backups/$name.part'"
      echo "$name does not match its signature: it was changed, or signed with another key. Do not restore it. Nothing was changed." >&2
      exit 1
    fi
  fi
  # Renamed only once it is whole and checked, because a copy on the server is trusted.
  in_backups "mv '/backups/$name.part' '/backups/$name'"
fi

docker compose stop app
docker compose run --rm --no-deps -T app node dist/server/cli/backup.js restore "/data/backups/$name"
docker compose start app

for _ in $(seq 1 30); do
  if [ "$(docker inspect --format '{{.State.Health.Status}}' "$(docker compose ps -q app)")" = healthy ]; then
    echo "Restored $name, and the app is running"
    exit 0
  fi
  sleep 2
done
echo "Restored $name, but the app did not report healthy within a minute" >&2
exit 1
