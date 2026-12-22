#!/usr/bin/env bash
# Turns on automatic installation of tested versions from GitHub (see autodeploy.sh). Run as root; safe to run again.
#   bash setup-autodeploy.sh Jaydeep-Nadkarni/ERP-System
set -euo pipefail
REPO="${1:?usage: setup-autodeploy.sh <owner>/<repository>}"
[[ "$REPO" =~ ^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$ ]] || { echo "Not a repository: $REPO"; exit 1; }
APP=/opt/mangesh-erp
KEY=/root/.ssh/mangesh_erp_github
HOSTS=/root/.ssh/mangesh_erp_known_hosts
command -v git >/dev/null || { apt-get update -q; DEBIAN_FRONTEND=noninteractive apt-get install -yq git; }

# Read-only key for this one repository (only needed when the repository is private)
mkdir -p -m 700 /root/.ssh
[ -f "$KEY" ] || ssh-keygen -q -t ed25519 -N '' -C "mangesh-erp server (read only)" -f "$KEY"
# GitHub's published host key
echo 'github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl' > "$HOSTS"

export GIT_SSH_COMMAND="ssh -i $KEY -o IdentitiesOnly=yes -o BatchMode=yes -o UserKnownHostsFile=$HOSTS" GIT_TERMINAL_PROMPT=0
if git ls-remote -q "git@github.com:$REPO.git" HEAD >/dev/null 2>&1; then
  echo "git@github.com:$REPO.git" > "$APP/.repo-url"
  echo "Reading $REPO with this server's own read-only key."
else
  echo "https://github.com/$REPO.git" > "$APP/.repo-url"
  if git ls-remote -q "https://github.com/$REPO.git" HEAD >/dev/null 2>&1; then
    echo "Reading $REPO as a public repository."
  else
    echo "WARNING: this server cannot read $REPO yet."
  fi
  echo
  echo "BEFORE making the repository private: GitHub -> $REPO -> Settings -> Deploy keys -> Add deploy key."
  echo "Leave 'Allow write access' off, paste this line, then run this command again:"
  echo
  cat "$KEY.pub"
  echo
fi

cat > /etc/systemd/system/mangesh-erp-deploy.service <<UNIT
[Unit]
Description=Install the newest tested Mangesh Alloys ERP version
After=docker.service network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/bin/bash $APP/deploy/vps/autodeploy.sh
TimeoutStartSec=30min
Nice=10
UNIT
cat > /etc/systemd/system/mangesh-erp-deploy.timer <<UNIT
[Unit]
Description=Look for a new Mangesh Alloys ERP version every minute

[Timer]
OnBootSec=2min
OnUnitInactiveSec=1min
AccuracySec=10s

[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable mangesh-erp-deploy.timer
systemctl restart mangesh-erp-deploy.timer
systemctl start --no-block mangesh-erp-deploy.service # OnUnitInactiveSec counts from a first run
echo "Automatic updates are on. Watch them with: journalctl -u mangesh-erp-deploy -f"
