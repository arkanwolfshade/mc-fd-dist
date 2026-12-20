#!/usr/bin/env bash
# Replaces the live database with a backup, by file name. A copy still on the server is
# used if there is one; otherwise it is downloaded from the bucket (S3, or Cloud Storage when
# BACKUP_BUCKET starts with gs://), from the nightly folder, or intraday for an intraday file.
#   ./restore.sh mc-fd-dist-2026-11-07T090000Z.db
# The app is stopped during the restore, and the previous database is kept beside it.
set -euo pipefail
cd "$(dirname "$0")"
set -a
# shellcheck source=/dev/null
. ./.env
set +a

name="${1:?Usage: ./restore.sh <backup file name>}"
case "$name" in
  */* | .*) echo "Give a file name only, not a path" >&2; exit 1 ;;
esac

kind=nightly
case "$name" in mc-fd-dist-intraday-*) kind=intraday ;; esac

if ! docker compose run --rm --no-deps -T --entrypoint test aws -f "/backups/$name"; then
  : "${BACKUP_BUCKET:?BACKUP_BUCKET is not set in .env}"
  case "$BACKUP_BUCKET" in
    gs://*)
      token="$(curl -fsS -H 'Metadata-Flavor: Google' \
        http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token |
        sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p')"
      curl -fsS -H "Authorization: Bearer $token" \
        "https://storage.googleapis.com/storage/v1/b/${BACKUP_BUCKET#gs://}/o/$kind%2F$name?alt=media" |
        docker compose run --rm --no-deps -T --entrypoint sh aws -c "cat > '/backups/$name.part'"
      # Renamed only after the whole download succeeded, so a cut-off one is never restored.
      docker compose run --rm --no-deps -T --entrypoint sh aws -c "mv '/backups/$name.part' '/backups/$name'"
      ;;
    *)
      docker compose run --rm -T aws s3 cp "s3://$BACKUP_BUCKET/$kind/$name" "/backups/$name"
      ;;
  esac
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
