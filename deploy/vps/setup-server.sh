#!/usr/bin/env bash
# One-time preparation of an Ubuntu 24.04 / 26.04 VPS. Run as root; safe to run again.
#   bash setup-server.sh erp.example.com
set -euo pipefail
cd "$(dirname "$0")"
DOMAIN="${1:-}"
[ "$(id -u)" = 0 ] || { echo "Run as root"; exit 1; }
if [ -n "$DOMAIN" ] || [ ! -f .env ]; then
  [[ "$DOMAIN" =~ ^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || { echo "Usage: bash setup-server.sh <domain that points to this server>"; exit 1; }
fi
export DEBIAN_FRONTEND=noninteractive

echo "== Packages and automatic security updates"
apt-get update -q
apt-get install -yq ufw fail2ban unattended-upgrades openssl
printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' > /etc/apt/apt.conf.d/20auto-upgrades
command -v docker >/dev/null || apt-get install -yq docker.io
docker compose version >/dev/null 2>&1 || apt-get install -yq docker-compose-v2
systemctl enable --now docker fail2ban

echo "== Firewall: SSH, HTTP, HTTPS only"
mkdir -p /run/sshd # sshd -T needs it when SSH is socket-activated
ufw allow 22/tcp   # always, so the firewall can never lock SSH out
for p in $(sshd -T 2>/dev/null | awk '$1=="port"{print $2}'); do ufw allow "$p/tcp"; done
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

echo "== Swap (helps the build on small servers)"
if [ -z "$(swapon --show --noheadings)" ] && [ ! -e /swapfile ]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "== SSH"
SSHD=/etc/ssh/sshd_config.d/00-erp.conf # read first, so it wins over the provider's own settings
if [ -s /root/.ssh/authorized_keys ]; then
  printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin prohibit-password\n' > "$SSHD"
  if sshd -t; then
    systemctl reload ssh
    echo "Password login over SSH is off; the SSH key is required."
  else
    mv "$SSHD" "$SSHD.disabled"
    echo "WARNING: SSH settings not changed (sshd -t failed)"
  fi
else
  echo "No SSH key installed: password login stays on (fail2ban blocks repeated guesses). Use a long random password."
fi

if [ ! -f .env ]; then
  echo "== Creating .env with random secrets"
  (
    umask 077
    {
      echo "ERP_DOMAIN=$DOMAIN"
      echo "POSTGRES_USER=erp_app"
      echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)"
      echo "POSTGRES_DB=mangesh_erp"
      echo "JWT_SECRET=$(openssl rand -hex 48)"
      echo "POWERBI_PASSWORD=$(openssl rand -hex 20)"
      echo "POWERBI_HR_PASSWORD=$(openssl rand -hex 20)"
      echo "GROQ_API_KEY="
    } > .env
  )
elif [ -n "$DOMAIN" ]; then
  sed -i "s/^ERP_DOMAIN=.*/ERP_DOMAIN=$DOMAIN/" .env
fi
mkdir -p backups
echo "Server is ready."
