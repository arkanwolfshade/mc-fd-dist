#!/usr/bin/env bash
# Keeps the server patched, and says so. It runs as root, from server-setup.sh and from every
# release, and is safe to run again. See ADR 0055.
#   patching.sh        sets up the nightly updates and the hourly check
#   patching.sh check  reports to Cloud Monitoring that updates are working; an alert fires when
#                      the reports stop for a day
set -euo pipefail

# Tests stand a folder in for the server's root.
root="${PATCHING_ROOT:-}"
dir="$(cd "$(dirname "$0")" && pwd)"

check() {
  local stamp metadata project token now
  # apt touches the first when it has fetched the package lists, and the second when an install
  # run ends well. Each should be younger than 30 hours.
  for stamp in update-stamp upgrade-stamp; do
    if [ -z "$(find "$root/var/lib/apt/periodic/$stamp" -mmin -1800 2> /dev/null)" ]; then
      echo "Updates are not working: $stamp is missing or old." >&2
      return 1
    fi
  done
  # A restart is normally pending for an hour, and the alert waits most of a day.
  if [ -f "$root/var/run/reboot-required" ]; then
    echo "A restart is pending." >&2
    return 1
  fi
  metadata=http://metadata.google.internal/computeMetadata/v1
  project="$(curl -fsS -H 'Metadata-Flavor: Google' "$metadata/project/project-id")"
  token="$(curl -fsS -H 'Metadata-Flavor: Google' "$metadata/instance/service-accounts/default/token" |
    sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p')"
  now="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  curl -fsS -X POST -H "Authorization: Bearer $token" -H 'Content-Type: application/json' \
    "https://monitoring.googleapis.com/v3/projects/$project/timeSeries" \
    -d "{\"timeSeries\":[{\"metric\":{\"type\":\"custom.googleapis.com/mc_fd_dist/patching_ok\"},\"resource\":{\"type\":\"global\",\"labels\":{\"project_id\":\"$project\"}},\"points\":[{\"interval\":{\"endTime\":\"$now\"},\"value\":{\"int64Value\":\"1\"}}]}]}" \
    > /dev/null
}

if [ "${1:-}" = check ]; then
  check
  exit
fi

# Ordinary updates as well as Ubuntu's security ones. A restart, when one is needed, is at night.
cat > "$root/etc/apt/apt.conf.d/52mc-fd-dist" <<'EOF'
Unattended-Upgrade::Allowed-Origins:: "${distro_id}:${distro_codename}-updates";
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "03:30";
EOF

# Ubuntu installs at about 6am, when a shift can be starting, and an update to Docker restarts
# the app. So the lists are fetched after the 02:00 backup and installed before the restart time.
# A run missed while the server was off is not made up, so that none happens during the day.
night() {
  mkdir -p "$root/etc/systemd/system/$1.timer.d"
  cat > "$root/etc/systemd/system/$1.timer.d/mc-fd-dist.conf" <<EOF
[Timer]
OnCalendar=
OnCalendar=*-*-* $2
RandomizedDelaySec=0
Persistent=false
EOF
}
night apt-daily 02:15
night apt-daily-upgrade 02:30

cat > "$root/etc/systemd/system/mc-fd-dist-patching.service" <<EOF
[Unit]
Description=Report that the server's automatic updates are working

[Service]
Type=oneshot
ExecStart=$dir/patching.sh check
EOF

cat > "$root/etc/systemd/system/mc-fd-dist-patching.timer" <<'EOF'
[Unit]
Description=Check the server's automatic updates every hour

[Timer]
OnCalendar=hourly

[Install]
WantedBy=timers.target
EOF

systemctl daemon-reload
systemctl restart apt-daily.timer apt-daily-upgrade.timer
systemctl enable --quiet --now mc-fd-dist-patching.timer
echo "Updates install at night"
# Report at once, so that the alert does not wait for the next hour. A failure here says
# nothing about the release; the alert is there for it.
check || true
