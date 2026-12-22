#!/usr/bin/env bash
# Installs the newest tested version (branch "production") on this server. Started every minute by
# mangesh-erp-deploy.timer; does nothing when there is nothing new.
#   bash autodeploy.sh           check now
#   bash autodeploy.sh --retry   also try again a version that failed before
# A failed download or build is tried 3 times, then once an hour (the live ERP is not touched by that).
# A version that was built but did not start is not tried again until a newer one is published, or --retry.
# Order: build (the live ERP keeps running) -> database copy -> switch -> health check -> back to the old one if it fails.
# Undoing goes for the program only: database changes of a version are kept, the copy is in /opt/mangesh-erp/deploy-dumps.
set -euo pipefail

APP="${ERP_APP:-/opt/mangesh-erp}"
SRC="${ERP_SRC:-/opt/mangesh-erp-git}"
LOCK="${ERP_LOCK:-/run/lock/mangesh-erp-deploy.lock}"
KEY=/root/.ssh/mangesh_erp_github
PROJECT="${COMPOSE_PROJECT_NAME:-mangesh-erp-vps}"
IMAGE="$PROJECT-api"
MAX_TRIES=3

swap_code() { # $1 = folder holding client, server, deploy
  local d
  mkdir -p "$APP/.previous"
  for d in client server; do
    rm -rf "$APP/.previous/$d"
    if [ -d "$APP/$d" ]; then mv "$APP/$d" "$APP/.previous/$d"; fi
    cp -a "$1/$d" "$APP/$d"
  done
  # deploy/vps also holds .env and backups: keep a copy of the program files, then overwrite only those
  rm -rf "$APP/.previous/deploy"
  mkdir -p "$APP/.previous/deploy/vps"
  find "$APP/deploy/vps" -maxdepth 1 -type f ! -name .env -exec cp -a {} "$APP/.previous/deploy/vps/" \;
  cp -a "$1/deploy/." "$APP/deploy/"
}

live() { docker compose -p "$PROJECT" -f "$APP/deploy/vps/docker-compose.yml" --env-file "$APP/deploy/vps/.env" "$@"; }

main() {
  exec 9>"$LOCK"
  flock -n 9 || exit 0 # an installation is running

  local url have want tries next caddy_before stamp
  url="$(cat "$APP/.repo-url")"
  export GIT_SSH_COMMAND="ssh -i $KEY -o IdentitiesOnly=yes -o BatchMode=yes -o UserKnownHostsFile=/root/.ssh/mangesh_erp_known_hosts" GIT_TERMINAL_PROMPT=0
  want="$(git ls-remote "$url" refs/heads/production | cut -f1)"
  [ -n "$want" ] || exit 0 # nothing published yet
  have="$(cat "$APP/.deployed" 2>/dev/null || true)"
  [ "$want" != "$have" ] || exit 0
  tries=0
  if [ "$(cut -d' ' -f1 "$APP/.failed" 2>/dev/null || true)" = "$want" ]; then tries="$(cut -d' ' -f2 "$APP/.failed")"; fi
  if [ "${1:-}" != "--retry" ]; then
    if [ "$tries" = never ]; then exit 0; fi
    if [ "$tries" -ge "$MAX_TRIES" ] && [ -z "$(find "$APP/.failed" -mmin +60)" ]; then exit 0; fi
  fi
  if [ "$tries" = never ]; then tries=0; fi
  echo "$want $((tries + 1))" > "$APP/.failed" # removed again when everything worked

  echo "== New version ${want:0:7}: downloading"
  [ -d "$SRC" ] || git init -q --bare "$SRC"
  git -C "$SRC" fetch -q --depth 1 "$url" "$want"
  next="$APP/.next"
  rm -rf "$next"
  mkdir -p -m 700 "$next"
  git -C "$SRC" archive "$want" client server deploy | tar -x -C "$next"

  echo "== Building (the ERP keeps running)"
  docker image inspect "$IMAGE:latest" >/dev/null 2>&1 && docker tag "$IMAGE:latest" "$IMAGE:previous"
  docker compose -p "$PROJECT" -f "$next/deploy/vps/docker-compose.yml" --env-file "$APP/deploy/vps/.env" build api

  echo "== Copying the database first"
  stamp="$(date +%Y%m%d-%H%M%S)"
  mkdir -p -m 700 "$APP/deploy-dumps"
  # shellcheck disable=SC2016
  live exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' < /dev/null > "$APP/deploy-dumps/$stamp.dump"
  [ -s "$APP/deploy-dumps/$stamp.dump" ] || { echo "Database copy failed; nothing was changed."; exit 1; }
  find "$APP/deploy-dumps" -maxdepth 1 -name '*.dump' | sort | head -n -10 | xargs -r rm -f

  echo "== Switching"
  echo "$want never" > "$APP/.failed"
  caddy_before="$(sha256sum < "$APP/deploy/vps/Caddyfile")"
  swap_code "$next"
  if live up -d --no-build --wait < /dev/null; then
    if [ "$caddy_before" != "$(sha256sum < "$APP/deploy/vps/Caddyfile")" ]; then live up -d --no-build --no-deps --force-recreate caddy < /dev/null; fi
    echo "$want" > "$APP/.deployed"
    rm -rf "$APP/.failed" "$next"
    docker image prune -f --filter "label=com.docker.compose.project=$PROJECT" >/dev/null || true
    docker builder prune -f --filter until=168h >/dev/null || true
    echo "== Live: $(cut -c1-7 "$APP/server/VERSION" 2>/dev/null || echo "${want:0:7}")"
    return 0
  fi

  echo "== The new version did not start. Going back to the previous one."
  live logs --tail 40 api < /dev/null || true
  mv "$APP/.previous" "$APP/.restore"
  swap_code "$APP/.restore"
  rm -rf "$APP/.restore" "$next"
  docker tag "$IMAGE:previous" "$IMAGE:latest"
  live up -d --no-build --wait < /dev/null
  echo "== The previous version is running again. ${want:0:7} was not installed."
  exit 1
}

main "$@"
exit # the script may have replaced itself: never read further
