#!/usr/bin/env bash
# Loads a pg_dump (custom format) into the ERP database on this server.
#   bash restore-data.sh <file.dump> [--replace]
# Without --replace it refuses when the server already holds users. Nothing is ever deleted: the previous
# database is kept under the name <db>_old_<time>.
set -euo pipefail
DUMP="$(realpath "${1:?usage: restore-data.sh <file.dump> [--replace]}")"
cd "$(dirname "$0")"
set -a; . ./.env; set +a
[ -s "$DUMP" ] || { echo "Dump is missing or empty: $DUMP"; exit 1; }
NOW="$(date +%Y%m%d_%H%M%S)"
NEW="erp_incoming_$NOW"
OLD="${POSTGRES_DB}_old_$NOW"
sql() { docker compose exec -T db psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" "$@" < /dev/null; }

docker compose up -d --wait db
users=0
if [ "$(sql -d "$POSTGRES_DB" -tAc "SELECT to_regclass('public.users') IS NOT NULL")" = t ]; then
  users="$(sql -d "$POSTGRES_DB" -tAc 'SELECT count(*) FROM users')"
fi
if [ "$users" -gt 0 ] && [ "${2:-}" != "--replace" ]; then
  echo "This server already holds ERP data ($users users). Nothing changed. Add --replace to load the dump instead."
  exit 1
fi

# Restore next to the live database; switch over only when the restore succeeded
sql -d postgres -c "CREATE DATABASE \"$NEW\""
if ! docker compose exec -T db pg_restore --no-owner --no-acl --exit-on-error -U "$POSTGRES_USER" -d "$NEW" < "$DUMP"; then
  echo "Restore failed. The live database was not changed (the partial copy is $NEW)."
  exit 1
fi
docker compose stop api backup
sql -d postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname IN ('$POSTGRES_DB', '$NEW') AND pid <> pg_backend_pid()" >/dev/null
sql -d postgres --single-transaction -c "ALTER DATABASE \"$POSTGRES_DB\" RENAME TO \"$OLD\"" -c "ALTER DATABASE \"$NEW\" RENAME TO \"$POSTGRES_DB\""
docker compose up -d
echo "Restored: $(sql -d "$POSTGRES_DB" -tAc "SELECT (SELECT count(*) FROM users) || ' users, ' || (SELECT count(*) FROM production_entries) || ' production entries'"). Previous database kept as $OLD."
