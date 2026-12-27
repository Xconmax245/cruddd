#!/usr/bin/env bash
# Run the database test suites (harness + migrations + supabase/tests/*.test.sql)
# against a real Postgres.
#
#   bash scripts/test-db.sh
#
# Uses DATABASE_URL when set. Otherwise starts a throwaway postgres:17 container
# with Docker and runs against it (requires Docker).
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -z "${DATABASE_URL:-}" ]; then
  if ! command -v docker >/dev/null 2>&1; then
    echo "Set DATABASE_URL=postgres://user:pass@host:port/db, or install Docker." >&2
    exit 2
  fi
  CONTAINER="crudd-db-test-$$"
  echo "Starting $CONTAINER (postgres:17)..."
  docker run -d --name "$CONTAINER" -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=crudd_test -p 127.0.0.1::5432 postgres:17 >/dev/null
  cleanup() { docker rm -f "$CONTAINER" >/dev/null 2>&1 || true; }
  trap cleanup EXIT
  for _ in $(seq 1 30); do
    if docker exec "$CONTAINER" pg_isready -U postgres -d crudd_test >/dev/null 2>&1; then break; fi
    sleep 1
  done
  PORT="$(docker port "$CONTAINER" 5432/tcp | head -1 | sed 's/.*://')"
  export DATABASE_URL="postgres://postgres:postgres@127.0.0.1:${PORT}/crudd_test"
fi

# The 'pg' package is only needed by the test runner; install without saving.
if ! node -e "require.resolve('pg')" >/dev/null 2>&1; then
  echo "Installing pg (not saved to package.json)..."
  npm install --no-save --no-audit --no-fund pg >/dev/null
fi

RESET_DB=1 node scripts/run-db-tests.mjs
