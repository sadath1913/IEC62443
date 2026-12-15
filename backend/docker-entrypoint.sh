#!/bin/sh
# Container entrypoint shared by the api, worker and beat services.
#
#   api     (no arguments)            -> wait for DB, migrate, collectstatic, sync_roles, run gunicorn
#   worker  (celery -A core worker …) -> wait for DB, then run exactly the command given
#   beat    (celery -A core beat …)   -> wait for DB, then run exactly the command given
#   one-off (python manage.py …)      -> wait for DB, then run exactly the command given
#
# IMPORTANT: only the API container runs migrations, so the three containers never
# race each other. Worker/beat must run the command they are given (an earlier
# version ignored it and started a second gunicorn instead of Celery, so reports
# and background jobs never ran in Docker).
set -e

# ── 1. Fix ownership of host folders, then drop root ────────────────────────
# ./backend/media and ./backend/backups are bind-mounted from the host. On Linux
# Docker creates them owned by root, which the unprivileged app user cannot write
# to (evidence uploads, reports and backups would fail with "Permission denied").
if [ "$(id -u)" = "0" ]; then
  mkdir -p /app/media /app/backups
  find /app/media /app/backups ! -user appuser -exec chown appuser:appuser {} + 2>/dev/null || true
  export HOME=/home/appuser
  if command -v setpriv >/dev/null 2>&1; then
    exec setpriv --reuid=appuser --regid=appuser --init-groups "$0" "$@"
  elif command -v gosu >/dev/null 2>&1; then
    exec gosu appuser "$0" "$@"
  fi
  echo "WARNING: could not switch to the unprivileged user (no setpriv/gosu); continuing as root." >&2
fi

# ── 2. Wait for PostgreSQL ───────────────────────────────────────────────────
echo "Waiting for PostgreSQL at ${DB_HOST:-localhost}:${DB_PORT:-5432}..."
for i in $(seq 1 30); do
  if python -c "
import os, socket
s = socket.socket()
s.settimeout(2)
s.connect((os.environ.get('DB_HOST', 'localhost'), int(os.environ.get('DB_PORT', '5432'))))
" 2>/dev/null; then
    break
  fi
  sleep 2
done

# ── 3. Run what the service asked for ────────────────────────────────────────
case "${1:-}" in
  celery|python|python3|sh|bash)
    exec "$@"
    ;;
esac

# Default: the web API
python manage.py migrate --noinput
python manage.py collectstatic --noinput
python manage.py sync_roles || true

# gthread workers tolerate the long-lived SSE connections (/api/events/).
exec gunicorn core.wsgi:application \
  --bind 0.0.0.0:8000 \
  --worker-class gthread \
  --workers 2 \
  --threads 8 \
  --timeout 120 \
  --access-logfile - \
  --error-logfile -
