#!/usr/bin/env bash
# Writes a verified backup of the live database and uploads it to S3 or Cloud Storage,
# whichever BACKUP_BUCKET names: gs://bucket for Google, a bare bucket name for AWS.
#   ./backup.sh               nightly use: fails if the upload is not configured
#   ./backup.sh --intraday    during a shift: the same, filed under intraday/ instead of nightly/
#   ./backup.sh --local-only  keep the copy on the server only, for example before an update
# A server that holds only test data can set BACKUP_UPLOAD=off in .env to keep every backup
# on the server. Unset means on; any value other than on or off is refused.
set -euo pipefail
cd "$(dirname "$0")"
set -a
# shellcheck source=/dev/null
. ./.env
set +a

# Checked before anything is written, so that a typo can't pass for a working backup.
case "${BACKUP_UPLOAD:-on}" in
  on | off) ;;
  *)
    echo "BACKUP_UPLOAD in .env must be on or off, not ${BACKUP_UPLOAD}" >&2
    exit 1
    ;;
esac

kind=nightly
prefix=mc-fd-dist
if [ "${1:-}" = "--intraday" ]; then
  kind=intraday
  prefix=mc-fd-dist-intraday
fi
name="$prefix-$(date -u +%Y-%m-%dT%H%M%SZ).db"
docker compose exec -T app node dist/server/cli/backup.js create "/data/backups/$name"

if [ "${1:-}" = "--local-only" ]; then
  : # kept on the server, as asked
elif [ "${BACKUP_UPLOAD:-on}" = off ]; then
  echo "BACKUP_UPLOAD is off in .env, so the backup stays on this server only"
else
  if [ -z "${BACKUP_BUCKET:-}" ]; then
    echo "BACKUP_BUCKET is not set in .env, so the backup was not uploaded" >&2
    exit 1
  fi
  case "$BACKUP_BUCKET" in
    gs://*)
      # The server's own Google account can add objects but not replace or delete them, and
      # ifGenerationMatch=0 refuses an upload that would overwrite one.
      token="$(curl -fsS -H 'Metadata-Flavor: Google' \
        http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token |
        sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p')"
      docker compose exec -T app cat "/data/backups/$name" |
        curl -fsS -X POST -H "Authorization: Bearer $token" -H 'Content-Type: application/octet-stream' \
          --data-binary @- \
          "https://storage.googleapis.com/upload/storage/v1/b/${BACKUP_BUCKET#gs://}/o?uploadType=media&ifGenerationMatch=0&name=$kind/$name" > /dev/null
      ;;
    *)
      docker compose run --rm -T aws s3 cp "/backups/$name" "s3://$BACKUP_BUCKET/$kind/$name"
      ;;
  esac
fi

# Copies on the server are for quick restores. The bucket keeps the longer history.
docker compose exec -T app find /data/backups -name 'mc-fd-dist-intraday-*.db' -mtime +1 -delete
docker compose exec -T app find /data/backups -name 'mc-fd-dist-*.db' -mtime +7 -delete
echo "Backed up $name"
