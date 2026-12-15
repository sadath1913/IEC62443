# Redis integration — OT Audit backend

Redis is a **disposable performance layer**. PostgreSQL remains the single
source of truth for every audit, checklist, user and evidence record. If Redis
goes down the application keeps working: cache reads become misses, cache
writes are logged and dropped, and requests are served from PostgreSQL.

## What it is used for

| Use case | Where |
|---|---|
| Caching standard metadata (type groups, subtypes, phases) | `CachedReadMixin` on the type-system views |
| Caching IEC 62443 requirements and question templates | `CachedReadMixin` on requirement/question views |
| Caching derived compliance summaries | `assessment_view` |
| Short-lived derived state (namespace version counters) | `core/cache.py` |
| Celery broker / result backend | `core/celery.py` |

**Never stored in Redis:** passwords, password hashes, CAPTCHA answers,
session records (sessions stay in PostgreSQL), auth events, API tokens, or the
contents of uploaded evidence files.

## Configuration

All configuration is environment-driven — no host, port, database number or
password is hard-coded. See `backend/.env.example`.

```bash
# development
REDIS_URL=redis://127.0.0.1:6379/1
CELERY_BROKER_URL=redis://127.0.0.1:6379/2
CELERY_RESULT_BACKEND=redis://127.0.0.1:6379/3

# production (private network, TLS, authenticated)
REDIS_URL=rediss://redis.internal:6379/1
REDIS_PASSWORD=<from your secret manager>
```

Connection behaviour: `REDIS_CONNECT_TIMEOUT` / `REDIS_SOCKET_TIMEOUT`
(2s each by default), `RETRY_ON_TIMEOUT`, a 30s pool health check and
`IGNORE_EXCEPTIONS=True` so a Redis fault can never raise inside a request.

Set `CACHE_ENABLED=0` (or leave `REDIS_URL` empty) to fall back to a local
in-process cache — useful for tests and offline development.

## Cache keys, TTLs and invalidation

Keys look like `otcg:<namespace>:v<version>:<view>:<scope>:<hash of kwargs>`:

* `CACHE_KEY_PREFIX` (default `otcg`) prevents collisions with other apps.
* Namespaces: `standards`, `requirements`, `checklists`, `assessment`,
  `dashboard`.
* TTLs are per namespace (`CACHE_TTL_*`), with ±10% jitter to avoid stampedes.
* Invalidation is version-based: saving or deleting any metadata row bumps the
  namespace version counter (`checklist/cache.py` signal receivers), so all
  previously cached payloads become unreachable at once — no key scanning.

Only read-heavy, non-sensitive endpoints are cached; write paths and
authentication paths always hit PostgreSQL.

## Local development

```bash
cd backend
cp .env.example .env          # fill in DB + Redis values; .env is git-ignored
docker compose up -d          # PostgreSQL + Redis on 127.0.0.1 only
pip install -r requirements.txt
python manage.py migrate
python manage.py runserver
```

Without Docker: `sudo apt install redis-server && sudo systemctl start redis-server`.

Celery (optional, uses the same Redis server on separate databases):

```bash
celery -A core worker -l info
```

## Verification

```bash
python manage.py cache_check     # connectivity, set/get, expiry, invalidation
curl http://localhost:8000/api/health/
```

`/api/health/` reports database and cache status separately. It returns 200
with `"status": "degraded"` when Redis is down but PostgreSQL is healthy, and
503 only when the database itself is unreachable.

To confirm graceful degradation, stop Redis (`docker compose stop redis`) and
browse the app: pages still load from PostgreSQL and warnings appear in the
log under the `core.cache` logger. No PostgreSQL data is affected.

## Production hardening

* Bind Redis to a private interface/VPC; never expose 6379 publicly.
* Require authentication (`requirepass` or ACL users) and prefer TLS
  (`rediss://`).
* `maxmemory` + `allkeys-lru` so Redis evicts rather than fails.
* Persistence can stay off — nothing in Redis is authoritative.
* Keep secrets in the environment / secret manager, never in git.

## Celery on the same Redis

Celery uses the same Redis server on separate logical databases
(`CELERY_BROKER_URL` → db 2, `CELERY_RESULT_BACKEND` → db 3) so queue data and
cache keys never collide. Results are transient (1h); background job history is
stored in PostgreSQL. See `CELERY.md` for tasks, endpoints and worker startup.
