#!/usr/bin/env bash
# Runs on the server, started by deploy.ps1 after it uploaded and unpacked the bundle.
#   bash install.sh [--domain D] [--passwd] [--data file.dump] [--replace] [--auto-deploy owner/repository]
set -euo pipefail
cd "$(dirname "$0")"
DOMAIN=""; DUMP=""; REPLACE=""; PASSWD=""; REPO=""
while [ $# -gt 0 ]; do
  case "$1" in
    --domain) DOMAIN="$2"; shift 2 ;;
    --data) DUMP="$2"; shift 2 ;;
    --replace) REPLACE="--replace"; shift ;;
    --passwd) PASSWD=1; shift ;;
    --auto-deploy) REPO="$2"; shift 2 ;;
    *) echo "Unknown option $1"; exit 1 ;;
  esac
done

if [ -n "$PASSWD" ]; then
  echo
  echo "== Choose a NEW root password for this server (long and random; nothing shows while you type)"
  until passwd; do echo "Not changed, please try again."; done
fi
if [ -n "$DOMAIN" ]; then bash setup-server.sh "$DOMAIN"; fi

# never at the same time as an automatic update (autodeploy.sh uses the same lock)
exec 9>/run/lock/mangesh-erp-deploy.lock
flock -n 9 || { echo "Waiting for an automatic update to finish..."; flock 9; }
echo manual > ../../server/VERSION

echo "== Building and starting the ERP (several minutes the first time)"
docker compose up -d --build --wait
if [ -n "$DUMP" ]; then
  echo "== Loading the data"
  bash restore-data.sh "$DUMP" $REPLACE
  docker compose up -d --wait
fi
docker compose ps --format 'table {{.Service}}\t{{.Status}}'
echo
flock -u 9
if [ -n "$REPO" ]; then
  echo "== Turning on automatic updates from GitHub"
  bash setup-autodeploy.sh "$REPO"
  echo
fi
echo "ERP address: https://$(sed -n 's/^ERP_DOMAIN=//p' .env)"
