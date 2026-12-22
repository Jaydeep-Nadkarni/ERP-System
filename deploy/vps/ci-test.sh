#!/usr/bin/env bash
# Builds the same image the server runs, fills an empty database with demo data and checks the ERP answers correctly.
# Used by GitHub Actions; also works on a PC with Docker. Uses its own project name, throw-away data and no open ports.
set -euo pipefail
cd "$(dirname "$0")"
export COMPOSE_PROJECT_NAME=erp-ci MSYS_NO_PATHCONV=1
export ERP_DOMAIN=localhost POSTGRES_USER=erp_ci POSTGRES_PASSWORD=ci-only POSTGRES_DB=erp_ci
export JWT_SECRET=ci-only-secret-0123456789abcdef POWERBI_PASSWORD=ci-only-a POWERBI_HR_PASSWORD=ci-only-b GROQ_API_KEY=
DEMO_PASSWORD="Ci-demo-1"
compose() { docker compose -f docker-compose.yml -f ci-compose.yml "$@"; }
finish() {
  code=$?
  if [ $code -ne 0 ]; then compose logs --tail 60 api || true; fi
  compose down -v --remove-orphans >/dev/null 2>&1 || true
  exit $code
}
trap finish EXIT

bash -n autodeploy.sh install.sh setup-server.sh setup-autodeploy.sh restore-data.sh publish-release.sh
for f in *.sh; do bash -n "$f"; done
compose up -d --build --wait db api
echo "== Demo data"
compose exec -T -e SEED_DEMO_PASSWORD="$DEMO_PASSWORD" api node prisma/seed.js --force | tail -3
echo "== Checks"
compose exec -T -e DEMO_PASSWORD="$DEMO_PASSWORD" api node - < ../../server/test/smoke.js
docker run --rm -e ERP_DOMAIN=localhost -i caddy:2-alpine sh -c 'cat > /tmp/Caddyfile && caddy validate --adapter caddyfile --config /tmp/Caddyfile' < Caddyfile >/dev/null 2>&1 && echo "ok   Caddyfile is valid"
