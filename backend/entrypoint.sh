#!/bin/sh
set -eu

# Wait for PostgreSQL before running the release job or application.
python <<'PY'
import os
import sys
import time

import psycopg2

host = os.environ.get("DB_HOST", "localhost")
port = int(os.environ.get("DB_PORT", "5432"))
name = os.environ["DB_NAME"]
user = os.environ["DB_USER"]
password = os.environ.get("DB_PASSWORD", "")

deadline = time.monotonic() + 60
while True:
    try:
        conn = psycopg2.connect(
            host=host,
            port=port,
            dbname=name,
            user=user,
            password=password,
            connect_timeout=3,
        )
        conn.close()
        print(f"database ready at {host}:{port}/{name}", flush=True)
        break
    except psycopg2.OperationalError as exc:
        if time.monotonic() >= deadline:
            print(f"database not ready: {exc}", file=sys.stderr, flush=True)
            sys.exit(1)
        time.sleep(1)
PY

# BEGIN database migrations
# Render's free tier does not provide an interactive shell or pre-deploy
# command. Apply committed migrations after PostgreSQL is reachable and before
# Gunicorn starts so the running code and database schema stay in sync.
#
# Migrations change tables, so they run with the migration account (the database owner),
# DB_MIGRATION_USER / DB_MIGRATION_PASSWORD. The website itself connects with DB_USER, which
# should be a limited account (DB_RUNTIME_USER, made by scripts/provision_runtime_role.py) that
# reads and writes rows but cannot create, change or drop tables. Without DB_MIGRATION_USER,
# DB_USER does both (one account), as before.
if [ -n "${DB_MIGRATION_USER:-}" ] && [ -z "${DB_MIGRATION_PASSWORD:-}" ]; then
  echo "DB_MIGRATION_USER is set but DB_MIGRATION_PASSWORD is empty." >&2
  exit 1
fi
migration_user="${DB_MIGRATION_USER:-$DB_USER}"
migration_password="${DB_MIGRATION_PASSWORD:-${DB_PASSWORD:-}}"
echo "Applying database migrations..."
DB_USER="$migration_user" DB_PASSWORD="$migration_password" python manage.py migrate --noinput
# The database cache (settings.CACHES "marketplace_cache") needs its table. Safe on every
# start: an existing table is left alone.
DB_USER="$migration_user" DB_PASSWORD="$migration_password" python manage.py createcachetable
# END database migrations

# BEGIN bootstrap administrator
# Render's free plan has no shell, so ensure_administrator cannot be run by hand. When both
# BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD are set, create that administrator. It only
# creates (never resets a password or promotes a customer). A failure is logged and does not
# stop the site. Remove BOOTSTRAP_ADMIN_PASSWORD once the account exists.
if [ "${1:-}" = "gunicorn" ] && [ -n "${BOOTSTRAP_ADMIN_EMAIL:-}" ] && [ -n "${BOOTSTRAP_ADMIN_PASSWORD:-}" ]; then
  python manage.py bootstrap_administrator || echo "bootstrap administrator was not created (see the message above)" >&2
fi
# END bootstrap administrator

# BEGIN startup checks
# Ask Django which profile it runs under. settings.py treats DEBUG=False without DEPLOYMENT_PROFILE
# as production, so reading the shell variable alone skipped these checks wherever it was unset
# (Render). A failed check stops the start; SKIP_STARTUP_CUTOVER=true is the escape hatch.
profile="$(python -c 'from config import settings; print(settings.DEPLOYMENT_PROFILE)')"
case "${SKIP_STARTUP_CUTOVER:-}" in
  1|true|True|yes|YES|on|ON) ;;
  *)
    case "$profile" in
      production|staging)
        python manage.py check_cutover --profile "$profile"
        # Strict once the two accounts are set up (see "database migrations" above).
        if [ -n "${DB_RUNTIME_USER:-}" ] || [ -n "${DB_MIGRATION_USER:-}" ]; then
          python manage.py check_db_runtime_role
        else
          echo "WARNING: the website connects to the database with the account that runs" \
            "migrations, which can drop tables. Set DB_MIGRATION_USER, DB_MIGRATION_PASSWORD and" \
            "DB_RUNTIME_USER (backend/scripts/provision_runtime_role.py)." >&2
        fi
        # Only when a scanner is configured: scanning is off on purpose without one.
        if [ -n "${PACKAGE_SCAN_HOST:-}" ]; then
          python manage.py check_package_scanner --check-signatures
        fi
        ;;
    esac
    ;;
esac
# END startup checks

# BEGIN web background jobs
# Render's free tier has no background worker service, and queued jobs (verification,
# password-reset and order emails) are only sent by `process_background_jobs`. Set
# RUN_BACKGROUND_JOBS_IN_WEB=true to run it beside Gunicorn in this container, restarting
# it if it exits. It does nothing for other commands, so a Compose `worker` is unaffected.
# Spaces are ignored, so "RUN_BACKGROUND_JOBS_IN_WEB= true" still counts as on.
case "$(printf '%s' "${RUN_BACKGROUND_JOBS_IN_WEB:-}" | tr -d '[:space:]')" in
  1|true|True|yes|YES|on|ON)
    if [ "${1:-}" = "gunicorn" ]; then
      echo "Starting the background job processor beside Gunicorn (RUN_BACKGROUND_JOBS_IN_WEB)"
      (
        while true; do
          python manage.py process_background_jobs || echo "background job processor stopped; restarting in 5s" >&2
          sleep 5
        done
      ) &
    fi
    ;;
esac
# END web background jobs

# BEGIN web maintenance loop
# Render's free plan has no cron. RUN_MAINTENANCE_LOOP_IN_WEB=true runs the daily housekeeping
# (prune old records, payment checks, Stripe comparison on a live account) beside Gunicorn.
case "$(printf '%s' "${RUN_MAINTENANCE_LOOP_IN_WEB:-}" | tr -d '[:space:]')" in
  1|true|True|yes|YES|on|ON)
    if [ "${1:-}" = "gunicorn" ]; then
      echo "Starting the daily maintenance loop beside Gunicorn (RUN_MAINTENANCE_LOOP_IN_WEB)"
      (
        while true; do
          python manage.py run_maintenance_loop || echo "maintenance loop stopped; restarting in 60s" >&2
          sleep 60
        done
      ) &
      # The monitor (alert emails for errors and outages) runs every minute beside it.
      echo "Starting the monitor beside Gunicorn (RUN_MAINTENANCE_LOOP_IN_WEB)"
      (
        while true; do
          python manage.py run_monitor || echo "monitor stopped; restarting in 60s" >&2
          sleep 60
        done
      ) &
    fi
    ;;
esac
# END web maintenance loop

exec "$@"
