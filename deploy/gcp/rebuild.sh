#!/usr/bin/env bash
# Brings a rebuilt Google server back to a working site. It runs in two steps with a Deploy
# between them, because the Deploy puts the app on the server and waits for an approval.
#   TUNNEL_TOKEN=<token> ACME_EMAIL=<address> BACKUP_SIGNING_KEY=<key> \
#     rebuild.sh <project id> <zone> prepare
#   rebuild.sh <project id> <zone> restore <backup file name> [--unsigned]
# prepare: waits for the group's one server and for its setup, then writes the settings into
#   its .env. The tunnel token comes from the Cloudflare dashboard, and is not stored anywhere else.
#   The signing key comes from the password manager. If it is lost, make a new one with
#   `openssl rand -hex 32`; backups signed with the old one then need --unsigned.
# restore: replaces the database with a backup from the project's bucket, and checks that the
#   app answers. List backups first: gcloud storage ls gs://<project id>-backups/nightly/
# The group makes the server itself when the instance is lost. If the whole stack is gone,
# run update-stack.sh first. See docs/developer/operations.md.
set -euo pipefail

usage="Usage: [TUNNEL_TOKEN=... ACME_EMAIL=... BACKUP_SIGNING_KEY=...] rebuild.sh <project id> <zone> prepare
       rebuild.sh <project id> <zone> restore <backup file name> [--unsigned]"
project="${1:?$usage}"
zone="${2:?$usage}"
step="${3:?$usage}"
if ! [[ "$project" =~ ^[a-z][a-z0-9-]{4,28}[a-z0-9]$ ]]; then
  echo "Not a project ID: $project" >&2
  exit 2
fi
if ! [[ "$zone" =~ ^[a-z]+-[a-z]+[0-9]+-[a-z]$ ]]; then
  echo "Not a zone like us-west1-b: $zone" >&2
  exit 2
fi
case "$step" in
  prepare | restore) ;;
  *) echo "$usage" >&2; exit 2 ;;
esac

group=mc-fd-dist
dir=/opt/mc-fd-dist
poll="${REBUILD_POLL:-30}"
attempts="${REBUILD_ATTEMPTS:-30}"

# The values are written into a sed command on the server, so they are held to the characters
# that can't change it: no `|`, `&`, `\`, quotes or spaces.
if [ "$step" = prepare ]; then
  token="${TUNNEL_TOKEN:?Set TUNNEL_TOKEN to the token from the tunnel page in the Cloudflare dashboard}"
  email="${ACME_EMAIL:?Set ACME_EMAIL}"
  key="${BACKUP_SIGNING_KEY:?Set BACKUP_SIGNING_KEY to the key in the password manager, or to a new one from: openssl rand -hex 32}"
  if ! [[ "$key" =~ ^[0-9a-f]{64}$ ]]; then
    echo "BACKUP_SIGNING_KEY is not 64 hexadecimal digits." >&2
    exit 2
  fi
  if ! [[ "$token" =~ ^[A-Za-z0-9+/=_.-]{20,}$ ]]; then
    echo "TUNNEL_TOKEN does not look like a tunnel token." >&2
    exit 2
  fi
  if ! [[ "$email" =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+$ ]]; then
    echo "ACME_EMAIL is not one email address." >&2
    exit 2
  fi
else
  name="${4:?$usage}"
  if ! [[ "$name" =~ ^mc-fd-dist-(intraday-)?[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{6}Z\.db$ ]]; then
    echo "Not a backup file name like mc-fd-dist-2026-11-07T090000Z.db: $name" >&2
    exit 2
  fi
  unsigned="${5:-}"
  if [ -n "$unsigned" ] && [ "$unsigned" != --unsigned ]; then
    echo "$usage" >&2
    exit 2
  fi
fi

# The group names its server, and a new one may still be starting, so wait for exactly one.
server=""
count=0
for _ in $(seq 1 "$attempts"); do
  names="$(gcloud compute instance-groups managed list-instances "$group" \
    --zone "$zone" --project "$project" --format 'value(instance.basename())')"
  count="$(printf '%s\n' "$names" | grep -c . || true)"
  if [ "$count" -eq 1 ]; then
    server="$names"
    break
  fi
  sleep "$poll"
done
if [ -z "$server" ]; then
  echo "Expected exactly one server in $group, found $count." >&2
  exit 1
fi
echo "Server: $server"

remote() {
  gcloud compute ssh "$server" --zone "$zone" --project "$project" \
    --tunnel-through-iap --quiet --command "$1"
}

if [ "$step" = restore ]; then
  if ! remote "cd $dir && sudo docker compose ps --status running --quiet app | grep -q ."; then
    echo "The app is not running on $server. Run the Deploy first, then this step." >&2
    exit 1
  fi
  remote "cd $dir && sudo ./restore.sh '$name' $unsigned"
  remote "curl -fsS http://localhost/api/health"
  echo
  echo "Restored $name."
  exit 0
fi

ready=""
for _ in $(seq 1 "$attempts"); do
  if remote "test -f $dir/setup-commit"; then
    ready=yes
    break
  fi
  sleep "$poll"
done
if [ -z "$ready" ]; then
  echo "$server has not finished its setup yet. Try again in a few minutes." >&2
  exit 1
fi

# The script goes over as base64 in the command, not as typed arguments or standard input, which
# plink on Windows does not pass reliably. The secrets are visible to the server's admins in the
# process list for an instant, and never reach its shell history.
script="$(
  cat <<EOF
set -eu
cd $dir
set_env() { if grep -q "^\$1=" .env; then sed -i "s|^\$1=.*|\$1=\$2|" .env; else echo "\$1=\$2" >> .env; fi; }
set_env SITE_ADDRESS ':80'
set_env COMPOSE_PROFILES tunnel
set_env CLIENT_IP_HEADER cf-connecting-ip
set_env TUNNEL_TOKEN '$token'
set_env ACME_EMAIL '$email'
set_env BACKUP_UPLOAD on
set_env BACKUP_BUCKET 'gs://$project-backups'
set_env BACKUP_SIGNING_KEY '$key'
grep -E '^(SITE_ADDRESS|COMPOSE_PROFILES|CLIENT_IP_HEADER|BACKUP_UPLOAD|BACKUP_BUCKET)=' .env
echo "TUNNEL_TOKEN length: \$(grep '^TUNNEL_TOKEN=' .env | cut -c14- | wc -c)"
EOF
)"
encoded="$(printf '%s\n' "$script" | base64 | tr -d '\n')"
remote "echo $encoded | base64 -d | sudo bash"
echo
echo "Settings written on $server. Now run the Deploy (target gcp) within an hour, approve it,"
echo "then: rebuild.sh $project $zone restore <backup file name>"
