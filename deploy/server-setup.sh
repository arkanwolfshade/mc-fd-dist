#!/usr/bin/env bash
# Prepares a fresh Ubuntu 24.04 server to run the app. It runs as root from the server's
# launch script, and is safe to run again.
#   server-setup.sh <git commit>
# The app is not started here: fill in /opt/mc-fd-dist/.env first.
set -euo pipefail

commit="${1:?Usage: server-setup.sh <git commit>}"
source="https://raw.githubusercontent.com/arkanwolfshade/mc-fd-dist/$commit/deploy"
dir=/opt/mc-fd-dist

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y --no-install-recommends docker.io docker-compose-v2 unattended-upgrades
systemctl enable --now docker
# Lightsail's images have an "ubuntu" user for console sign-in; other clouds' may not.
if id ubuntu > /dev/null 2>&1; then
  usermod -aG docker ubuntu
fi
timedatectl set-timezone America/Phoenix

# Swap, so that a memory spike slows the server down instead of stopping the app.
if [ ! -f /swapfile ]; then
  fallocate -l 1G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# Security updates install daily. A restart, when one is needed, happens overnight.
cat > /etc/apt/apt.conf.d/52mc-fd-dist <<'EOF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "03:30";
EOF

mkdir -p "$dir"
for file in compose.yaml Caddyfile backup.sh restore.sh release.sh block-metadata.sh .env.example; do
  curl -fsSL "$source/$file" -o "$dir/$file"
done
chmod +x "$dir"/*.sh
if [ ! -f "$dir/.env" ]; then
  install -m 600 "$dir/.env.example" "$dir/.env"
fi
"$dir/block-metadata.sh"
echo "$commit" > "$dir/setup-commit"

cat > /etc/systemd/system/mc-fd-dist-backup.service <<EOF
[Unit]
Description=Nightly backup of the shift tracker database
After=docker.service
Requires=docker.service

[Service]
Type=oneshot
ExecStart=$dir/backup.sh
EOF

# Shifts close at midnight, so 02:00 catches the whole day before the 03:30 update window.
cat > /etc/systemd/system/mc-fd-dist-backup.timer <<'EOF'
[Unit]
Description=Run the shift tracker backup nightly

[Timer]
OnCalendar=*-*-* 02:00:00
Persistent=true

[Install]
WantedBy=timers.target
EOF

# During a shift, a backup every 15 minutes, so a lost server costs at most that much. The
# bucket deletes them after 2 days. These are the shifts in tools/deploy-window.ts, plus a
# final backup as each one ends; change both together.
cat > /etc/systemd/system/mc-fd-dist-backup-intraday.service <<EOF
[Unit]
Description=Shift-time backup of the shift tracker database
After=docker.service
Requires=docker.service

[Service]
Type=oneshot
ExecStart=$dir/backup.sh --intraday
EOF

cat > /etc/systemd/system/mc-fd-dist-backup-intraday.timer <<'EOF'
[Unit]
Description=Run the shift tracker backup every 15 minutes during a shift

[Timer]
OnCalendar=Mon,Tue,Thu,Fri *-*-* 07..13:00/15:00
OnCalendar=Mon,Tue,Thu,Fri *-*-* 14:00:00
OnCalendar=Wed *-*-* 13..19:00/15:00
OnCalendar=Wed *-*-* 20:00:00

[Install]
WantedBy=timers.target
EOF

systemctl daemon-reload
systemctl enable --now mc-fd-dist-backup.timer mc-fd-dist-backup-intraday.timer
echo "Server set up from commit $commit. Fill in $dir/.env, then run: docker compose up -d"
