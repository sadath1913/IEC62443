> **Note:** This is the original developer-oriented README, kept unchanged for reference. The beginner-friendly setup guide is now in the main `README.md`.

# ICAT — React + Django + PostgreSQL

IEC 62443 audit / checklist management app with RBAC, evidence versioning,
per-requirement Maturity Level (ML) assessment (Phase 1; SL arrives in
Phase 2), and a dark/light theme.

ML is assessor-set per BR/RE (or SPE) requirement on a 0–4 scale
(0 not addressed · 1 Initial · 2 Managed · 3 Defined/Practiced ·
4 Improving), gated on typed evidence (ML2 procedure, ML3 operating
record, ML4 metric/analysis), aggregated weakest-link for 2-4-style
standards. ML never feeds into Compliance %. See `docs/ML_SL_METHOD.md`.

Evidence uploads are versioned (re-uploading the same file name creates a new
version, old versions are preserved). Open any audit via
`/checklists/:id/detail` → `Attachments` tab → `🕓 History — who changed it`
(or the `🕓` button on the `Questions` page) to see every version with uploader
+ timestamp, plus the who/when/what change trail (uploaded / versioned /
mapped / unmapped / mapping-note edited).

**PostgreSQL is the only supported database.** SQLite is not used anywhere in
this project.

---

## Project Structure

```
checklist-portal/
├── backend/      ← Django REST API (port 8000)
│   ├── .env.example   ← copy to .env and fill in your DB credentials
│   └── ...
└── frontend/     ← React app (port 3000)
```

---

## Prerequisites

| Component  | Version                          |
|------------|----------------------------------|
| Python     | 3.10 – 3.13 (tested on 3.12)     |
| PostgreSQL | 13 or newer (server + client)    |
| Node.js    | 18 or newer (npm 9+)             |

On Debian/Ubuntu the Postgres pieces are:

```bash
sudo apt install postgresql postgresql-contrib libpq-dev
```

---

## 1. Database setup (do this first)

Create the role and database the app will use. Pick your own password and
remember it — it goes into `backend/.env` in the next step.

```bash
sudo -u postgres psql -c "CREATE USER ot_audit WITH PASSWORD 'your-strong-password';"
sudo -u postgres psql -c "CREATE DATABASE ot_audit OWNER ot_audit;"
sudo -u postgres psql -c "ALTER ROLE ot_audit SET client_encoding TO 'utf8';"
sudo -u postgres psql -c "ALTER ROLE ot_audit SET default_transaction_isolation TO 'read committed';"
sudo -u postgres psql -c "ALTER ROLE ot_audit SET timezone TO 'UTC';"
```

Verify you can log in over TCP (this is exactly how Django connects):

```bash
psql "host=localhost port=5432 dbname=ot_audit user=ot_audit password=your-strong-password" -c '\conninfo'
```

---

## 2. Backend (Django)

```bash
cd checklist-portal/backend

# Create and activate a virtual environment
python3 -m venv venv
source venv/bin/activate          # Windows: venv\Scripts\activate

# Install dependencies
pip install --upgrade pip
pip install -r requirements.txt

# !! REQUIRED — database credentials !!
cp .env.example .env
# then edit .env and set DB_PASSWORD (and DB_NAME / DB_USER / DB_HOST / DB_PORT
# if they differ from the defaults)

# Apply the schema (migrations are committed — do NOT run makemigrations)
python manage.py migrate

# Fix roles for any existing users (safe to re-run)
python manage.py sync_roles

# Create your admin superuser
python manage.py createsuperuser

# Start the API
python manage.py runserver
```

> Superusers always get the **Admin** role automatically.

### Environment variables (`backend/.env`)

`backend/core/settings.py` reads `backend/.env` at startup; real environment
variables take precedence over the file.

| Variable          | Default     | Notes                                        |
|-------------------|-------------|----------------------------------------------|
| `DB_NAME`         | `ot_audit`  | Database name                                 |
| `DB_USER`         | `ot_audit`  | Role name                                     |
| `DB_PASSWORD`     | *(empty)*   | Required for password-authenticated PostgreSQL; may be empty for peer/trust auth |
| `DB_HOST`         | `localhost` | Host or `/var/run/postgresql` for a unix socket |
| `DB_PORT`         | `5432`      | Port                                          |
| `DB_SSLMODE`      | `prefer`    | Use `require` for remote/managed Postgres     |
| `DB_CONN_MAX_AGE` | `60`        | Seconds to keep connections alive             |
| `SECURE_SSL`      | `0`         | Set `1` behind HTTPS/TLS termination          |
| `LOG_LEVEL`       | `INFO`      | Django root log level                         |

Never commit `.env` — it is git-ignored.

---

## 3. Frontend (React)

Open a **second terminal**:

```bash
cd frontend
npm install
npm start            # plain HTTP  → http://localhost:3000
npm run dev:https    # HTTPS       → https://localhost:3000   (recommended; see docs/LOCAL_HTTPS.md)
```

The dev server forwards `/api` and `/media` to Django at `http://127.0.0.1:8000`
(`frontend/src/setupProxy.js`), so the backend must be running.

**Local HTTPS** uses a locally-trusted [mkcert](https://github.com/FiloSottile/mkcert) certificate:
install mkcert once, run `npm run https:setup`, add `DEV_HTTPS=1` to `backend/.env`, then `npm run dev:https`.
Full cross-platform steps, phone testing and troubleshooting: **`docs/LOCAL_HTTPS.md`**.
Production TLS (TLS 1.3, real certificate) is separate: **`docs/DEPLOYMENT.md`**.

---

## 4. Open the App

Visit <https://localhost:3000> (or <http://localhost:3000> without `DEV_HTTPS`) and log in with the superuser you created
(the login form includes a CAPTCHA).

---

## 5. Docker Deployment (PostgreSQL + Redis + Django + Celery + React)

The repository root contains a full-stack `docker-compose.yml`.
PostgreSQL is the authoritative database; its data persists in the
`postgres-data` Docker volume (outside the source tree). Redis stays a
disposable cache/broker layer.

```bash
# from the repository root
cp backend/.env.example backend/.env
# edit backend/.env: set DB_PASSWORD, SECRET_KEY, DEBUG=0, ALLOWED_HOSTS
docker-compose --env-file backend/.env up -d --build
docker-compose exec api python manage.py createsuperuser
```

* App: <http://localhost:8080> (nginx serves the React build, `/api` proxied to Django)
* API: <http://localhost:8000>
* Logs: `docker-compose logs -f api worker`
* Stop: `docker-compose down` (add `-v` only if you really want to delete the database volume)

For local database/queue infrastructure only (still using `runserver` +
`npm start`), use `backend/docker-compose.yml` instead:

```bash
cd backend && docker-compose up -d
```

---

## Troubleshooting

**`psycopg2.OperationalError: ... fe_sendauth: no password supplied`**
`DB_PASSWORD` is empty or `backend/.env` is missing. Copy `.env.example` to
`.env`, set the password, and restart Django. CAPTCHA does not require a
database connection, so it remains available while database setup is repaired.

**`connection refused ... port 5432`**
PostgreSQL is not running: `sudo systemctl start postgresql`.

**`FATAL: password authentication failed for user "ot_audit"`**
The password in `.env` does not match the role. Reset it:
`sudo -u postgres psql -c "ALTER USER ot_audit WITH PASSWORD 'new-password';"`

**`FATAL: database "ot_audit" does not exist"`**
Run the `CREATE DATABASE` step in section 1.

**`No changes detected in app 'checklist'` from `makemigrations`**
Expected — all migrations are committed to the repo. Only run `migrate`.

**`peer authentication failed`**
You are connecting over a unix socket as the wrong OS user. Keep
`DB_HOST=localhost` so Postgres uses TCP + password (`md5`/`scram`) auth.

---

## Roles

| Role    | Create | Edit Own | Edit All | Delete | Manage Users |
|---------|--------|----------|----------|--------|--------------|
| Admin   | ✅     | ✅        | ✅        | ✅     | ✅            |
| Auditor | ✅     | ✅        | ✗        | ✗      | ✗            |
| Viewer  | ✗      | ✗        | ✗        | ✗      | ✗            |

- **Superusers** are always treated as **Admin**.
- Auditors only see audits they created, unless explicitly granted access.
- Users cannot disable or delete their own account.

---

## API Endpoints

| Method     | Endpoint                 | Who        | Description              |
|------------|--------------------------|------------|--------------------------|
| GET        | `/api/csrf/`             | Anyone     | Get CSRF token           |
| GET        | `/api/captcha/`          | Anyone     | Login CAPTCHA challenge  |
| POST       | `/api/login/`            | Anyone     | Login                    |
| POST       | `/api/logout/`           | Auth       | Logout                   |
| GET        | `/api/me/`               | Auth       | Current user + role      |
| GET/POST   | `/api/users/`            | Admin      | List / create users      |
| GET/PATCH/DELETE | `/api/users/:id/`  | Admin      | View / edit / delete     |
| GET/POST   | `/api/companies/`        | Auth       | Company register         |
| GET/POST   | `/api/checklists/`       | Auth       | List / create audits     |
| GET/PATCH/DELETE | `/api/checklists/:id/` | Auth | Detail / update / delete |
| POST       | `/api/audits/start/`     | Auth       | Start multi-checklist audit |
| GET        | `/api/checklists/:id/files/` | Auth   | List evidence (`?versions=all` for history) |
| GET        | `/api/checklists/:id/files/:fid/history/` | Auth | Evidence versions + who/when/what trail |
| GET        | `/api/checklists/:id/activities/` | Auth | Audit activity trail (filter `?event=evidence.*`) |
| GET        | `/api/checklists/:id/maturity/` | Auth | ML records + suggestion + gate status (ML-enabled standards) |
| GET/PUT/PATCH | `/api/checklists/:id/maturity/:requirement_id/` | Edit | Read / set ML, target, N/A, rationale, override (evidence-gated) |
| PATCH      | `/api/checklists/:id/` | Edit | Also accepts `ml_target_default` (1–4, audit-wide ML target) |
| PATCH      | `/api/checklists/:id/files/:fid/` | Edit | Retag `evidence_kind` (procedure / record / metric) |
| PATCH      | `/api/types/:id/` | Admin | Toggle `features.ml_enabled` / `features.sl_enabled` per standard |

Evidence uploads accept `evidence_kind` (`procedure` / `record` / `metric`;
blank = unspecified). Import columns are unchanged in Phase 1 (Summary /
Function, Requirement, BR/R, Question, Response Type, Guidance, Evidence
Required); retired `ML-n Evidence` columns are still ignored.

---

## Tech Stack

- **Backend**: Django 4.2.7, Django REST Framework 3.14, PostgreSQL (psycopg2 2.9.10)
- **Frontend**: React 18, React Router v6, Axios, jsPDF
- **Auth**: Django session auth + CSRF tokens, Argon2id password hashing
- **Fonts**: Inter / DM Sans

---

## Verified Setup

The commands above were run end-to-end against PostgreSQL 16:
`migrate` (all checklist migrations applied, including `0018` for the
`evidence.note_changed` audit event), `sync_roles`,
`createsuperuser`, `manage.py check` (0 issues) and `runserver`
(`GET /api/csrf/` → 200).

---

## Governance layer (v12)

Added on top of the ML/SL work. Every item is covered by `backend/checklist/tests_governance.py`.

| Area | Behaviour | Where |
|---|---|---|
| Account lockout | Locks after **5** consecutive failed sign-ins for an **Admin-set duration** (default 30 min, flat). | `Security Policy` page → `PUT /api/settings/security/` |
| Idle timeout | Sliding, **Admin-set** (default 30 min). The browser sends a keep-alive while the user is active so both timers agree. | `core.middleware.ConfigurableIdleTimeoutMiddleware`, `useSessionTimeout.js` |
| Last Admin | Disabling, demoting or deleting the last active Admin is rejected (HTTP 400). | `governance.would_remove_last_admin` |
| Scope & finalising | IEC 62443 parts catalogue (`GET /api/standards/parts/`); an audit cannot be finalised unless it is scoped to a standard that has ≥ 1 requirement. | `governance.finalisation_errors` |
| Question bank | `DELETE /api/questions/<id>/` **retires** (soft-deletes) a question; `PATCH {"is_active": true}` restores it. Retired questions are hidden from new audits, kept where answers exist. | `QuestionTemplate.is_active` |
| Tags | Audit: site, system, business unit, audit cycle, domain. Requirement: domain + free tags. Filterable on audits, dashboard, search. | `Checklist`, `Requirement` |
| Decisions | ML / Target SL per requirement with decision source, client contact and client-input note. | `RequirementMaturity` |
| Findings | `Finding` with **mandatory severity**, observation, comment, recommendation. **Not Applicable** (finding status *and* question answers) requires a justification. | `/api/checklists/<id>/findings/` |
| Remediation | `RemediationAction`: owner (user or name), due date, status, closure note; a finding cannot close while actions are open. | `/api/checklists/<id>/findings/<fid>/actions/` |
| Dashboard / reports | Filters + breakdowns by standard, site, system, owner, audit cycle, business unit; PDF/Excel gain *Findings* and *Remediation*. | `GET /api/dashboard/`, `reporting.py` |
| Search | `GET /api/search/?q=&types=assessments,requirements,evidence,findings&sort=` | `gov_views.search_view` |
| Audit trail | `AuditActivity` is the single trail: login/logout/lockout, user/role/company changes, settings, findings, remediation, archive — with before/after values. (`AuthEvent` is kept as the sign-in security log and mirrored.) | `security.log_auth_event` |
| Archive | `POST /api/checklists/<id>/archive/` (completed audits only) makes an audit **read-only for everyone**; deletion is blocked in the API, on the model and on cascades. Archiving is one-way. | `Checklist.is_archived` |

### Upgrade
```bash
cd backend && python manage.py migrate     # 0024 (schema) + 0025 (settings row)
cd ../frontend && npm ci && npm run build
```
Run the tests (they need no PostgreSQL if you point `DJANGO_SETTINGS_MODULE` at a settings module using SQLite):
`python manage.py test checklist`.

---

## Requirements baseline (v13)

Every ID in `Requirements.xlsx` is mapped in **`docs/REQUIREMENTS_TRACEABILITY.md`**. Added in this release:
optional **TOTP 2FA**, **12-char / 90-day password policy**, **AES-256-GCM evidence encryption + SHA-256 re-verification on download**,
**TLS 1.3 nginx config**, **air-gapped build** (bundled fonts, offline bundle script), **consolidated multi-facility report**, **evidence title/description**, **in-assessment search/filter**, **asset-inventory ingestion API**,
**backup success metric + restore command**, **audit-cycle trend + compliance score on the dashboard**, **server-side pagination** (1000+ audits).
Deployment/hardening: `docs/DEPLOYMENT.md`. New settings: `EVIDENCE_ENCRYPTION_KEY`, `SECURE_SSL` (see `backend/.env.example`).
Run `python manage.py migrate` (0026–0027) before first start. Existing evidence files stay readable (legacy plaintext is served unchanged; new uploads are encrypted).


---

## In-app guidance (v15)

First-time users get an optional **1-minute tour** (replay with the **?** button), an **Audit Guide** page (`/guide`: 10 steps, Maturity Level 0–4 and
Security Level 0–4 guides, evidence examples, labelled worked examples, glossary), **ⓘ help tips** beside the Maturity, Security Level, evidence-type,
N/A and tag fields, a **Level guide** pop-up on every maturity box, and an **Audit progress** checklist on the summary page.
Content: `frontend/src/content/guidance.js` — see `docs/IN_APP_HELP.md`. Tests: `cd frontend && npm test`.


---

## v16 — LAN HTTPS, secure account activation, audit-page changes

* **HTTPS on localhost and the local network:** `npm run dev:https` (this computer) · `npm run dev:https:lan` (other devices; adds your LAN IP to the certificate, binds the dev server to the network, prints the URLs). Backend stays on loopback. Firewall + per-OS certificate trust: `docs/LOCAL_HTTPS.md`.
* **Account activation e-mail:** admin activates → user gets a single-use, expiring link to choose their own password; resend + failure handling; sign in with username or e-mail. `docs/ACCOUNT_ACTIVATION.md`. Set `APP_BASE_URL` in `backend/.env`.
* **Audit page:** points / numeric scores are no longer displayed (`SHOW_SCORES = false` in `Questions.jsx`); scoring, summary, dashboard and reports are unchanged.
* **Maturity assessor sets** now appear directly after their own question (by requirement id), not in a block after all questions.
Run `python manage.py migrate` (0028) before starting.
