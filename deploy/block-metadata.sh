#!/usr/bin/env bash
# Keeps containers from the cloud's metadata address. On Google anything on the server can ask it
# for the server's own access token, which reads and adds backups. Only the backup and restore
# scripts need that, and they run on the server itself, which this rule does not touch.
# It runs as root, from server-setup.sh and from every release, and is safe to run again.
#   To undo: systemctl disable --now mc-fd-dist-block-metadata.service, then restart the server.
set -euo pipefail

# Google answers DNS at the same address, and some versions of Docker send a container's DNS
# questions from the container, so port 53 stays open. Docker keeps the DOCKER-USER chain for
# rules like this one, and makes it when it starts, so the service runs after Docker each time.
cat > /etc/systemd/system/mc-fd-dist-block-metadata.service <<'EOF'
[Unit]
Description=Keep containers from the server's cloud credentials
After=docker.service
PartOf=docker.service

[Service]
Type=oneshot
RemainAfterExit=yes
Environment="RULE=-d 169.254.169.254/32 -p tcp ! --dport 53 -j REJECT"
ExecStart=/bin/sh -c 'iptables -w -C DOCKER-USER $RULE 2>/dev/null || iptables -w -I DOCKER-USER $RULE'

[Install]
WantedBy=docker.service
EOF
systemctl daemon-reload
systemctl enable --quiet mc-fd-dist-block-metadata.service
systemctl restart mc-fd-dist-block-metadata.service
echo "Containers can't reach the server's cloud credentials"
