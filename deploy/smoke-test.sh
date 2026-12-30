#!/usr/bin/env bash
# Runs the deployment stack against a freshly built image, the way the server runs it,
# but over plain HTTP, plus one check that HTTPS offers post-quantum key exchange (ADR 0043).
# Used by CI: ./smoke-test.sh <image>
set -euo pipefail
cd "$(dirname "$0")"

image="${1:?Usage: ./smoke-test.sh <image>}"
cat > .env <<EOF
APP_IMAGE=$image
APP_VERSION=v0.0.0
SITE_ADDRESS=:80
HTTPS_PORT=8443
ACME_EMAIL=ci@example.test
TIME_ZONE=America/Phoenix
EOF
trap 'docker compose logs --no-color > smoke-test.log 2>&1 || true; docker rm -f tls-probe > /dev/null 2>&1 || true; docker compose down -v; rm -f .env' EXIT

wait_healthy() {
  for _ in $(seq 1 30); do
    if [ "$(docker inspect --format '{{.State.Health.Status}}' "$(docker compose ps -q app)")" = healthy ]; then
      return 0
    fi
    sleep 2
  done
  echo "The app did not report healthy" >&2
  return 1
}

sign_in() {
  curl -fsS "$@" -H 'content-type: application/json' \
    -d "{\"username\":\"smoke-admin\",\"password\":\"$password\"}" http://localhost/api/login
}

docker compose up -d
wait_healthy

echo "--- Health and headers through the proxy"
# The proxy has only just started and may drop connections until it is ready.
health="$(curl -fsS --retry 10 --retry-delay 1 --retry-all-errors http://localhost/api/health)"
grep -q '"status":"ok"' <<<"$health"
grep -q '"version":"v0.0.0"' <<<"$health"
grep -Eq '"commit":"[0-9a-f]{40}"' <<<"$health"
headers="$(curl -fsS -D - -o page.html http://localhost/)"
grep -qi '^content-security-policy:' <<<"$headers"
grep -q 'Food bank shift tracker' page.html
rm -f page.html

echo "--- Post-quantum key exchange over HTTPS"
# The proxy image the stack runs, started again with our Caddyfile and a certificate for
# localhost, so that HTTPS can be tested without a public name. A client that offers only
# X25519MLKEM768 can connect only if Caddy supports that group.
openssl="alpine/openssl@sha256:b5d60ce9b9a318fa4efda9b0cd2111fa1e536342072885e8e2ce37c40f653ed9" # 3.5.9; ML-KEM needs OpenSSL 3.5
caddy_image="$(docker inspect --format '{{.Config.Image}}' "$(docker compose ps -q caddy)")"
docker run -d --name tls-probe -e SITE_ADDRESS=localhost -e ACME_EMAIL=ci@example.test \
  -v "$PWD/Caddyfile:/etc/caddy/Caddyfile:ro" "$caddy_image" > /dev/null
negotiated=""
for _ in $(seq 1 15); do
  # Caddy needs a moment to make its certificate, so early attempts may fail.
  negotiated="$(docker run --rm --network container:tls-probe "$openssl" s_client \
    -connect localhost:443 -servername localhost -groups X25519MLKEM768 < /dev/null 2>&1 |
    grep 'Negotiated TLS1.3 group: X25519MLKEM768' || true)"
  [ -n "$negotiated" ] && break
  sleep 2
done
if [ -z "$negotiated" ]; then
  echo "HTTPS did not negotiate X25519MLKEM768" >&2
  docker logs tls-probe >&2
  exit 1
fi
echo "$negotiated"
docker rm -f tls-probe > /dev/null

echo "--- Account and sign-in"
# nosemgrep: codacy.bash.security.hard-coded-password -- generated at run time, not a stored secret
password="$(openssl rand -base64 18)"
printf '%s\n' "$password" | docker compose exec -T app node dist/server/cli/account.js smoke-admin admin
grep -q '"role":"admin"' <<<"$(sign_in)"

echo "--- Container hardening"
[ "$(docker compose exec -T app id -u)" != 0 ]
if docker compose exec -T app touch /app/written 2>/dev/null; then
  echo "The app's files should be read-only" >&2
  exit 1
fi

if docker compose exec -T caddy touch /written 2>/dev/null; then
  echo "Caddy's files should be read-only" >&2
  exit 1
fi

echo "--- No cloud credentials for containers"
# Twice, because every release runs it again.
sudo ./block-metadata.sh
sudo ./block-metadata.sh
[ "$(sudo iptables -S DOCKER-USER | grep -c 169.254.169.254)" = 1 ]
# The rule must also come back when Docker restarts. The containers restart with it.
sudo systemctl restart docker
wait_healthy
[ "$(sudo iptables -S DOCKER-USER | grep -c 169.254.169.254)" = 1 ]
# Refused at once by the rule, not merely unanswered.
docker compose exec -T app node -e '
  fetch("http://169.254.169.254/").then(
    () => { console.error("A container reached the metadata address"); process.exit(1); },
    (error) => { console.log(error.cause?.code); process.exit(error.cause?.code === "ECONNREFUSED" ? 0 : 1); },
  );'
curl -fsS --retry 10 --retry-delay 1 --retry-all-errors http://localhost/api/health > /dev/null

echo "--- Backup and restore"
session="$(sign_in -o /dev/null -D - | sed -n 's/^[Ss]et-[Cc]ookie: \(session=[^;]*\).*/\1/p')"
session_status() {
  curl -sS -o /dev/null -w '%{http_code}' -H "cookie: $session" http://localhost/api/me
}
[ "$(session_status)" = 200 ]
./backup.sh --local-only
name="$(docker compose exec -T app ls /data/backups | grep '^mc-fd-dist-' | tail -1 | tr -d '\r')"
./restore.sh "$name"
# The backup holds that session, and a restore ends it.
[ "$(session_status)" = 401 ]
grep -q '"role":"admin"' <<<"$(sign_in)"

echo "--- Memory after sign-in, backup and restore"
memory="$(docker stats --no-stream --format '{{.Name}}: {{.MemUsage}}' | tr '\n' ';')"
echo "$memory"
# Annotations can be read without access to the job log.
if [ -n "${GITHUB_ACTIONS:-}" ]; then
  echo "::notice title=Container memory::$memory"
fi

echo "--- The log of a replaced container"
# A release replaces the app's container. The command in operations.md must still find what the
# old one logged, and what the new one logs, by the same name.
name="$(docker compose ps --format '{{.Name}}' app)"
docker compose up -d --force-recreate app
wait_healthy
logged="$(sudo journalctl "CONTAINER_NAME=$name" --since '1 hour ago' -o json --output-fields=CONTAINER_ID)"
[ "$(grep -o '"CONTAINER_ID":"[0-9a-f]*"' <<<"$logged" | sort -u | wc -l)" -ge 2 ]

echo "Smoke test passed"
