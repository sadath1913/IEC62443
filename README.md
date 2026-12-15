# ICAT — IEC 62443 Audit & Checklist Tool

A web application for running **IEC 62443 cybersecurity audits**. You can create audits from question banks, answer questions, attach evidence files, rate maturity levels, record findings and remediation actions, and download PDF/Excel reports. It has user roles (Admin, Auditor, Viewer), a login CAPTCHA, optional two-factor login, and a full audit trail.

This guide is written for people with **no programming background**. Follow it from top to bottom and you will have the application running on your own computer.

> **Moving this folder to another computer and running it with HTTPS?** Go straight to [Section 0](#0-quick-start-run-with-https-on-a-new-computer-moving-the-folder-as-a-zip).

> **How this guide was checked.** Everything below was read from the real project files. The whole application was also run on a test machine with real PostgreSQL and Redis (Python 3.12, Node.js 22). Anything that could **not** be tested is marked **(unverified)**. See [Section 17](#17-what-was-and-was-not-verified).

---

## Table of contents

0. [Quick start: HTTPS on a new computer (zip)](#0-quick-start-run-with-https-on-a-new-computer-moving-the-folder-as-a-zip)
1. [What is in this project](#1-what-is-in-this-project)
2. [Choose your setup method](#2-choose-your-setup-method)
3. [Accounts and internet access you need](#3-accounts-and-internet-access-you-need)
4. [Settings file (environment variables)](#4-settings-file-environment-variables)
5. [Method A — Docker (recommended for beginners)](#5-method-a--docker-recommended-for-beginners)
6. [Method B — Manual setup (no Docker)](#6-method-b--manual-setup-no-docker)
7. [Complete command reference](#7-complete-command-reference)
8. [Opening the application and first login](#8-opening-the-application-and-first-login)
9. [Pre-launch checklist](#9-pre-launch-checklist)
10. [Testing and verification](#10-testing-and-verification)
11. [Stopping and restarting](#11-stopping-and-restarting)
12. [Troubleshooting](#12-troubleshooting)
13. [Optional: secure HTTPS](#13-optional-secure-https)
14. [Security notes](#14-security-notes)
15. [Production notes](#15-production-notes)
16. [Backups](#16-backups)
17. [What was and was not verified](#17-what-was-and-was-not-verified)
18. [Fixes made to the application](#18-fixes-made-to-the-application-this-version)
19. [Security test (VAPT) remediation](#19-security-test-vapt-remediation--october-2026)

---

## 0. Quick start: run with HTTPS on a new computer (moving the folder as a zip)

Use this section when you copy this folder to **another computer** (for example as a `.zip` file) and want to run the application there over **HTTPS** (`https://localhost`, or `https://<server-name>` for other computers on the network). It uses Docker (Method A) and the project's HTTPS override. The detailed background is in [Section 5](#5-method-a--docker-recommended-for-beginners) and [Section 13.1](#131-https-with-docker-method-a--verified-setup).

> **Verified on Windows 11 with Docker Desktop 29.8:** this whole HTTPS setup was built and started (all six containers), `https://localhost` served the login page with a CAPTCHA in Chrome, `http://localhost` redirected to HTTPS, TLS 1.2 was refused, the HSTS header was sent, and the Celery worker reported `ready`. The **backup → restore** path (Step 8, option B) was **not** run while writing this section, so it is **unverified**.

### 0.1 What goes into the zip, and what does not

> **Did you receive the clean export zip (`OTCyberGuard_IEC62443-v16_clean.zip`)?** It contains **no collected data**: no database, no uploaded evidence (`backend/media` is empty), no backups, and no HTTPS certificate. Its `backend/.env` is already set for HTTPS on `localhost` (`SECURE_SSL=1`, `DEBUG=0`, `APP_BASE_URL=https://localhost`, `ALLOWED_HOSTS=localhost,127.0.0.1`, e-mails written to the log). It also has **freshly generated** `DB_PASSWORD`, `SECRET_KEY` and `EVIDENCE_ENCRYPTION_KEY` that were never used on another computer. With that zip: **skip 0.2**, follow 0.3, and in particular **create the certificate in Step 5 (required)** and **create the first administrator in Step 8, option A**. You may replace the three secrets with your own before the first start ([Section 5.2](#52-step-2--edit-the-settings-file)), but **not** after the first start: `DB_PASSWORD` is fixed when the database is first created.

The table below describes a zip you make yourself from a working installation.

| Item | In the zip? | Notes |
|---|---|---|
| Program files (`backend/`, `frontend/`, `docker-compose*.yml`, `scripts/`, `docs/`, `*.xlsx`) | Yes | Everything needed to build and run. |
| `backend/.env` (your settings and **secrets**) | Yes | Contains `DB_PASSWORD`, `SECRET_KEY` and `EVIDENCE_ENCRYPTION_KEY`. **Treat the zip as confidential.** Copy it by USB stick or a secure file share, not by e-mail or a public cloud link. |
| `certs/server.crt` + `certs/server.key` (HTTPS certificate) | Yes, if you created them | Self-signed, valid for `localhost` and `127.0.0.1` only. `server.key` is private. On the new computer you can keep it (local use only) or make a new one (Step 5). |
| `backend/media/` (uploaded evidence, **encrypted**) | Yes | It can only be read with the **same** `EVIDENCE_ENCRYPTION_KEY`, so keep the `.env` from this computer if you bring evidence along. |
| `backend/backups/` | Yes | Contains backups you made, including the one from 0.2 below. |
| **The database** (users such as `admin`, companies, audits, answers, findings) | **No** | It lives in a Docker volume (`postgres-data`), **not** in the folder. To bring it along, make a backup first (0.2). Otherwise the new computer starts with an **empty** database. |

### 0.2 On the old computer, before zipping

Open PowerShell (or Terminal) **in the project folder**.

1. **(Only if you want to keep your users and audits) make a backup.** *(unverified)*
   ```powershell
   docker compose --env-file backend/.env -f docker-compose.yml -f docker-compose.tls.yml exec api python manage.py backup
   ```
   This creates a folder `backend/backups/icat-backup-<date>-<time>/`, which then goes into the zip.
2. **Stop the application.** Your data is kept:
   ```powershell
   docker compose --env-file backend/.env -f docker-compose.yml -f docker-compose.tls.yml down
   ```
   ⚠️ Never add `-v` here. `down -v` **deletes the database**.
3. **Zip the whole project folder.** On Windows: right-click the folder, then **Send to → Compressed (zipped) folder**. Afterwards, open the zip and check that `backend\.env` is inside. Files whose names start with a dot are easy to miss.

### 0.3 On the new computer

**Step 1: Install Docker Desktop and start it.** Download it from <https://www.docker.com/products/docker-desktop/>. On Windows keep the default **"Use WSL 2"** option, and restart if asked. Start Docker Desktop and wait until it says it is running. Then check:
```powershell
docker --version
docker compose version
```
Both commands must print a version number.

**Step 2: Unzip and open a terminal in the folder.** Extract the zip, for example to `C:\ICAT`. In PowerShell:
```powershell
cd "C:\ICAT\OTCyberGuard_IEC62443-v16"
dir
```
You must see `backend`, `frontend` and `docker-compose.yml`. If you only see another folder, `cd` into it. Zip tools often add an extra folder level.

**Step 3: Check that the ports are free.** HTTPS uses ports **443** and **80**, and the app also needs **5432**, **6379** and **8000** on `127.0.0.1`.
```powershell
netstat -ano | findstr "LISTENING" | findstr ":80 :443 :5432 :6379 :8000"
```
No output means the ports are free. If a line ends in exactly `:80`, `:443`, `:5432`, `:6379` or `:8000`, another program is using that port: often IIS ("World Wide Web Publishing Service"), another web server, or a locally installed PostgreSQL or Redis. Stop that program first. (Lines like `:8080` also match this filter and can be ignored.)

**Step 4: Check `backend/.env`.** Open it with Notepad. This copy is already prepared for HTTPS on `localhost`. Confirm these lines, and remember: **no `#` comments at the end of a line** ([Section 4.2](#42-rules-for-editing-env-important)).

| Setting | Value for HTTPS | Why |
|---|---|---|
| `SECURE_SSL` | `1` | Turns on HTTPS-only cookies, the redirect to HTTPS, and HSTS. |
| `DEBUG` | `0` | Production mode. |
| `APP_BASE_URL` | `https://localhost`, or `https://<server-name>` if others connect | Used in e-mailed links. No port number. |
| `ALLOWED_HOSTS` | `localhost,127.0.0.1`, plus the server name and IP if others connect, e.g. `localhost,127.0.0.1,icat-server,192.168.1.50` | Addresses the server accepts. A `*` in this list accepts **any** name. Remove it for real use. |
| `EMAIL_BACKEND` | `django.core.mail.backends.console.EmailBackend` if you have **no** mail server | With the SMTP backend you must also fill in `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD` and so on ([Section 4.4](#44-e-mail-settings)). Otherwise activation and password-reset e-mails fail. |
| `DB_PASSWORD`, `SECRET_KEY`, `EVIDENCE_ENCRYPTION_KEY` | **Keep them unchanged** if you bring a backup or evidence along | A backup and the encrypted evidence can only be used with the same keys. For a completely fresh start you may generate new ones ([Section 5.2](#52-step-2--edit-the-settings-file)). |

If `backend/.env` is missing (for example because you left it out of the zip on purpose), create it as described in [Section 4.1](#41-create-your-settings-file) and [Section 5.2](#52-step-2--edit-the-settings-file), then set the values in the table above.

**Step 5: HTTPS certificate.** The website needs `certs/server.crt` and `certs/server.key` in the project folder.

- **The `certs` folder is missing** (always the case with the clean export zip): run the command below. The HTTPS website cannot start without it.
- **Only this computer will use the app (`https://localhost`) and the zip contains `certs`:** the `certs` folder from the zip works as it is. Check with `dir certs`. Making a fresh one (command below) is still a good idea, so that the private key is unique to this computer.
- **Other computers will connect:** create a new certificate that lists **every address people will type**. You do not need to install OpenSSL; Docker runs it for you. Find your computer's name with `hostname` and its IP address with `ipconfig` ("IPv4 Address"). Replace `icat-server` and `192.168.1.50` below with yours, or delete those two entries if you only use `localhost`.

  Windows (PowerShell):
  ```powershell
  New-Item -ItemType Directory -Force certs
  docker run --rm -v "${PWD}\certs:/certs" alpine/openssl:3.3.2 req -x509 -nodes -newkey rsa:4096 -days 825 -keyout /certs/server.key -out /certs/server.crt -subj "/CN=icat-server" -addext "subjectAltName=DNS:localhost,IP:127.0.0.1,DNS:icat-server,IP:192.168.1.50"
  ```
  macOS / Linux (Terminal):
  ```bash
  mkdir -p certs
  docker run --rm -v "$PWD/certs:/certs" alpine/openssl:3.3.2 req -x509 -nodes -newkey rsa:4096 -days 825 -keyout /certs/server.key -out /certs/server.crt -subj "/CN=icat-server" -addext "subjectAltName=DNS:localhost,IP:127.0.0.1,DNS:icat-server,IP:192.168.1.50"
  ```
  *(Verified on Windows 11: both PowerShell and Git Bash create `certs/server.crt` and `certs/server.key` with the listed names and IPs. In Git Bash put `MSYS_NO_PATHCONV=1 ` in front of `docker run`, otherwise Git Bash rewrites `/certs` and `/CN=...` into Windows paths.)* The command overwrites old certificate files. Alternatives: the project script `sh scripts/make-selfsigned-cert.sh <name>` (needs `openssl`), or `mkcert` for a certificate that browsers trust ([Section 13.1](#131-https-with-docker-method-a--verified-setup)).

**Step 6: Build and start with HTTPS.** Always use **both** compose files:
```powershell
docker compose --env-file backend/.env -f docker-compose.yml -f docker-compose.tls.yml up -d --build
```
The first build downloads and builds everything, which takes about 5–10 minutes depending on your internet speed. At the end, `postgres`, `redis`, `api`, `worker`, `beat` and `frontend` show `Started`. A warning ``the attribute `version` is obsolete`` is harmless.

> **Tip (PowerShell): avoid typing the long command.** Paste this once into the PowerShell window:
> ```powershell
> function icat { docker compose --env-file backend/.env -f docker-compose.yml -f docker-compose.tls.yml @args }
> ```
> Then use `icat up -d`, `icat ps`, `icat logs api`, `icat down`. It lasts until you close the window. To keep it permanently, add the line to the file shown by `notepad $PROFILE`. macOS/Linux: see the `alias` in Section 13.1.

**Step 7: Check that it is running.** Wait about **one minute** after the first start; the backend creates the database tables first. A `502 Bad Gateway` during this minute is normal.
```powershell
docker compose --env-file backend/.env -f docker-compose.yml -f docker-compose.tls.yml ps
curl.exe -k https://localhost/api/health/
docker compose --env-file backend/.env -f docker-compose.yml -f docker-compose.tls.yml logs worker --tail 5
```
Expected results:
- **`ps`:** `postgres` and `redis` show `healthy`; `api`, `worker`, `beat` and `frontend` show `Up`.
- **`curl.exe`:** prints `{"status":"ok"}`. In Windows PowerShell type `curl.exe`, not `curl`. `-k` accepts the self-signed certificate.
- **`logs worker`:** the last lines include `celery@... ready.`

**Step 8: Create the users (the new database is empty).** Accounts from the old computer do **not** exist here unless you restore a backup. Choose **one** option:

- **A: fresh start.** Create a new administrator. Its password needs at least 12 characters.
  ```powershell
  docker compose --env-file backend/.env -f docker-compose.yml -f docker-compose.tls.yml exec api python manage.py createsuperuser
  ```
- **B: bring your data from the old computer** *(unverified)*. You need the backup folder from 0.2 and the **same** `backend/.env`. First do a dry run, which only checks the files, then the real restore. Replace the folder name with yours, as listed by `dir backend\backups`:
  ```powershell
  docker compose --env-file backend/.env -f docker-compose.yml -f docker-compose.tls.yml exec api python manage.py restore backups/icat-backup-YYYYMMDD-HHMMSS
  docker compose --env-file backend/.env -f docker-compose.yml -f docker-compose.tls.yml exec api python manage.py restore backups/icat-backup-YYYYMMDD-HHMMSS --confirm
  ```
  ⚠️ `--confirm` **replaces** everything in the new database. Do it right after installation, before you enter any data. Afterwards, sign in with your **old** usernames and passwords. Details: `docs/DEPLOYMENT.md` §5.

**Step 9: Open the application.** Go to **<https://localhost>** (no port number).
- **Certificate warning:** the browser shows a warning page once, because the certificate is self-signed. In Chrome/Edge click **Advanced → Continue to localhost (unsafe)**. In Firefox click **Advanced → Accept the Risk and Continue**.
- **Login page:** you then see the login page with a CAPTCHA. Sign in with the user from Step 8.
- **Plain HTTP:** `http://localhost` redirects to `https://localhost/` automatically. `http://localhost:8080` and `http://127.0.0.1:8000` are **not** used in HTTPS mode.
- **Removing the warning** *(optional, unverified)*: make this computer trust your own certificate with `certutil -user -addstore Root certs\server.crt` (Windows, current user), then restart the browser. Only do this for a certificate you created yourself.

**Step 10: First-time setup inside the app.** Load the question banks from the included Excel files ([Section 8.3](#83-load-a-question-bank-first-time-only)). Skip this if you restored a backup.

### 0.4 Letting other computers connect over HTTPS

1. **Certificate:** create it with the server name and IP in it (Step 5, second case).
2. **Settings:** in `backend/.env`, add the name and IP to `ALLOWED_HOSTS` and set `APP_BASE_URL=https://<server-name>` (Step 4).
3. **Firewall (Windows):** open the ports in an **Administrator** PowerShell:
   ```powershell
   New-NetFirewallRule -DisplayName "ICAT HTTPS" -Direction Inbound -Protocol TCP -LocalPort 443,80 -Action Allow
   ```
4. **Apply the changes:**
   ```powershell
   docker compose --env-file backend/.env -f docker-compose.yml -f docker-compose.tls.yml up -d --force-recreate
   ```
5. **Connect from the other computers:** they open `https://<server-name>` or `https://<IP>`. They see the certificate warning once, unless you install `certs/server.crt` as trusted on each of them or use a certificate from your organisation's CA (place it at `certs/server.crt` and `certs/server.key`).

### 0.5 Everyday commands in HTTPS mode

Run all commands in the project folder. Always include **both** `-f` files, or use the `icat` shortcut from Step 6.

| Goal | Command |
|---|---|
| Start | `docker compose --env-file backend/.env -f docker-compose.yml -f docker-compose.tls.yml up -d` |
| Status | `docker compose --env-file backend/.env -f docker-compose.yml -f docker-compose.tls.yml ps` |
| Logs | `docker compose --env-file backend/.env -f docker-compose.yml -f docker-compose.tls.yml logs --tail 50 api` (or `worker`, `frontend`) |
| Stop (keeps all data) | `docker compose --env-file backend/.env -f docker-compose.yml -f docker-compose.tls.yml down` |
| Apply `.env` changes | `docker compose --env-file backend/.env -f docker-compose.yml -f docker-compose.tls.yml up -d --force-recreate` |
| After changing program files | `docker compose --env-file backend/.env -f docker-compose.yml -f docker-compose.tls.yml up -d --build` |
| ⚠️ Never, unless you want to erase everything | `... down -v` (deletes the database) |

Docker Desktop must be running. By default it does not start with Windows: enable *Settings → General → Start Docker Desktop when you sign in*. The containers restart by themselves when Docker starts again.

### 0.6 HTTPS problems on the new computer

| What you see | Cause and fix |
|---|---|
| Login page says **"Cannot reach the API"** | You started without `-f docker-compose.tls.yml` while `SECURE_SSL=1`. Run Step 6 again with both files ([12.31](#1231-docker-login-page-says-cannot-reach-the-api-curl-shows-301--location-https)). |
| `502 Bad Gateway` | The backend is still starting. Wait one minute and refresh ([12.29](#1229-docker-browser-shows-502-bad-gateway)). |
| `Bind for 0.0.0.0:443 failed: port is already allocated` (or `:80`) | Another program uses the port (Step 3). Stop it, then run Step 6 again. |
| `curl: (35) ... SSL connect error` right after starting | The website container is still starting. Wait a few seconds and retry. |
| Browser shows `NET::ERR_CERT_COMMON_NAME_INVALID` or warns on every visit from another PC | The address you typed is not in the certificate. Re-create it with that name or IP (Step 5), then `up -d --force-recreate`. |
| Browser refuses `http://localhost` pages after you used HTTPS | HSTS is remembered by the browser. See "Good to know" in [Section 13.1](#131-https-with-docker-method-a--verified-setup). |
| Worker keeps restarting, log says `Redis transport requires redis-py versions 6.1.0 or later` | An old copy of `backend/requirements.txt` without the `kombu==5.4.2` line. Add the line and rebuild ([Section 18](#18-fixes-made-to-the-application-this-version), fix 9). |
| `exec /app/docker-entrypoint.sh: no such file or directory` | An editor or zip tool converted line endings. See [12.22](#1222-docker-exec-appdocker-entrypointsh-no-such-file-or-directory). |
| Old users cannot log in | The database is new and empty. Use Step 8 (create an admin or restore a backup). |

---

## 1. What is in this project

The application has several parts that work together:

| Part | What it is (plain words) | Technology | Address when running |
|---|---|---|---|
| **Frontend** | The web pages you see and click in your browser | React 18 | Method A: `http://localhost:8080` · Method B: `http://localhost:3000` |
| **Backend (API)** | The "brain" — checks logins, saves and reads data | Python 3 + Django 5.2 LTS | `http://127.0.0.1:8000` |
| **Database** | Where all audits, users and answers are stored | **PostgreSQL** (the only supported database) | Port `5432` |
| **Redis** | A fast helper memory used for caching and for the job queue | Redis 7 | Port `6379` |
| **Worker** | A background helper that builds PDF/Excel reports | Celery | No address (runs quietly) |
| **Beat** | A background clock that triggers the nightly backup | Celery Beat | No address |

**Key facts verified from the code:**

- PostgreSQL is **required**. There is no SQLite option.
- Redis is **optional for basic use** (the app falls back to the database if Redis is missing). PDF/Excel reports are normally built by a background **Worker** (started automatically by Docker). **If no Worker is running, the backend now builds the report itself**, so reports still work (see [Section 4.3](#43-reports-redis-and-the-worker)).
- No sample data is required. The first administrator is created with one command. The question banks are loaded by an Admin inside the app (Excel templates are included — see [Section 8.3](#83-load-a-question-bank-first-time-only)).
- There is **no separate API documentation website** (no Swagger/Redoc). A simple health-check address exists: `/api/health/`.
- The frontend has **no environment variables of its own** that carry secrets. All secrets and settings live in **one file**: `backend/.env`.
- The project uses **no** payment, cloud-storage, social-login or other third-party API integrations. Only optional e-mail (SMTP) is external.

### Folder map

```
<project folder>/                   <- the folder you extracted (its name may differ)
├── README.md                       <- this guide
├── docker-compose.yml              <- starts everything with Docker (Method A)
├── docker-compose.tls.yml          <- optional: adds HTTPS to the Docker setup
├── certs/                          <- HTTPS certificate (server.crt + private server.key); created by you, see Section 0/13
├── docker-compose.release.yml      <- advanced: ready-made images for releases
├── *.xlsx                          <- question-bank templates you import inside the app
├── backend/                        <- the Python/Django server
│   ├── .env.example                <- template for your settings file
│   ├── requirements.txt            <- list of Python packages
│   ├── manage.py                   <- the control script for the backend
│   ├── core/settings.py            <- reads your settings
│   └── checklist/                  <- the application logic and database definitions
├── frontend/                       <- the React website
│   ├── package.json                <- list of JavaScript packages and commands
│   └── src/                        <- the website source code
├── docs/                           <- extra guides (HTTPS, e-mail, deployment, ...)
└── scripts/                        <- helper scripts (certificates, offline bundle)
```

---

## 2. Choose your setup method

| | **Method A — Docker** | **Method B — Manual** |
|---|---|---|
| Best for | Non-technical users, demos, servers | Developers who want to change code |
| You must install | Docker Desktop only | Python, Node.js, PostgreSQL (and optionally Redis) |
| Database/Redis/Worker | Started for you automatically | You install and start them yourself |
| Reports (PDF/Excel) | Work out of the box | Need Redis + Worker, or a special setting |
| App address | `http://localhost:8080` | `http://localhost:3000` |
| Internet needed during setup | Yes (downloads images) | Yes (downloads packages) |

**If you are unsure, use Method A.** It has the fewest steps and the fewest things that can go wrong.

Do **not** run both methods at the same time on one computer — they use the same ports (`5432`, `6379`, `8000`).

### Operating systems

- **Windows 10/11, macOS, and Linux** can be used for both methods.
- Windows commands in this guide are for **PowerShell** (search "PowerShell" in the Start menu). macOS/Linux commands are for **Terminal**.
- Where a command differs by operating system, both versions are shown and labelled.

### What is a "terminal"?

A terminal is a window where you type commands. You press **Enter** after each command to run it.
- **Windows:** open *PowerShell*.
- **macOS:** open *Terminal* (Applications → Utilities).
- **Linux:** open *Terminal*.

To open a terminal **inside the project folder**: in the terminal type `cd ` (with a space after it), drag the project folder onto the terminal window, and press Enter. Then run `ls` (macOS/Linux) or `dir` (Windows) — you should see `backend`, `frontend` and `docker-compose.yml` in the list.

---

## 3. Accounts and internet access you need

| Item | Mandatory? | Why | Notes |
|---|---|---|---|
| Internet connection **during installation** | **Yes** | Downloads Docker images (Method A) or Python/JavaScript packages (Method B) | After installation, the app itself does **not** need the internet (fonts are bundled, there are no CDN calls). |
| Docker account | **No** | Docker Desktop can normally be used without signing in | Check Docker's licence terms for your organisation. |
| **E-mail (SMTP) account** | Optional* | Sends "Your account has been activated" and password-reset e-mails | *If you skip it, e-mails are printed in the backend log instead (see [Section 4.4](#44-e-mail-settings)). **With `DEBUG=0` (as used for Docker) you must either configure e-mail or choose the log option**, otherwise activation e-mails fail. |
| Payment, cloud storage, social login, other APIs | **Not used** | — | The code contains no such integrations. Evidence files are stored on your own disk in `backend/media/`. |

---

## 4. Settings file (environment variables)

An **environment variable** is just a named setting, for example `DB_PASSWORD=mysecret`. This project reads all of them from **one file**: `backend/.env`.

### 4.1 Create your settings file

The project ships with a template called `backend/.env.example`. You copy it to a new file called `backend/.env` and then edit it.

**Run in:** the project folder.

macOS / Linux:
```bash
cp backend/.env.example backend/.env
```

Windows (PowerShell):
```powershell
Copy-Item backend\.env.example backend\.env
```

Now open `backend/.env` with any plain-text editor (Notepad, VS Code). The file name starts with a dot, so it may be hidden — on macOS press **Cmd+Shift+.** in Finder to show hidden files. On Windows, make sure the file is not saved as `.env.txt`.

> ⚠️ **Warning — keep `.env` private.** It will contain your database password and secret key. Never e-mail it, upload it, or commit it to Git (it is already listed in `.gitignore`).

### 4.2 Rules for editing `.env` (important!)

These rules come from the actual code (`backend/core/settings.py`), which reads the file with its own simple reader:

1. **One setting per line**, written as `NAME=value`, with **no spaces** around `=`.
2. **Never write a `#` comment at the end of a line that has a value.** Wrong: `DEBUG=1  # dev`. Right: put comments on their own line. (The reader would treat `1  # dev` as the whole value and the app would misbehave or crash.)
3. A line starting with `#` is ignored. To turn on an optional setting, delete the `#` at the start of that line (and make sure no comment text follows the value).
4. For on/off settings, **use exactly `1` or `0`**. Words like `true`, `yes`, `on` are treated as **off**.
5. If the same setting also exists in your operating system's environment, the operating-system value wins.
6. After any change, **restart the backend** (Method B) or run `docker compose --env-file backend/.env up -d` again (Method A).

### 4.3 Reports, Redis and the Worker

PDF and Excel audit reports are normally produced by a background **Worker**, which receives its jobs through **Redis**.

- **Method A (Docker):** Redis, Worker and Beat start automatically. Nothing to do.
- **Method B (manual):** you have three choices, all tested:
  1. **Do nothing special.** If no Worker answers (or Redis is stopped), the backend detects this and **creates the report itself** while you wait. This takes a few extra seconds (up to about 7 seconds more if Redis is completely down) but the report is delivered normally.
  2. **Add `CELERY_TASK_ALWAYS_EAGER=1`** to `backend/.env` to always build reports inside the backend (no Redis, no Worker, no waiting for detection).
  3. **Full setup:** install Redis and start a Worker (see [Section 6.9](#69-optional-start-redis-and-the-worker-for-reports)). Best for many users or very large audits.

> The nightly automatic backup is the one feature that still needs Beat + Worker + Redis. Manual backups (`python manage.py backup`) always work.

### 4.4 E-mail settings

- **`DEBUG=1` and no `EMAIL_HOST` set:** e-mails are **printed in the backend terminal window**. When an Admin activates a user, copy the setup link from there.
- **`DEBUG=0` and no `EMAIL_HOST` set:** the app tries to send through an SMTP server at `localhost:25`, which usually does not exist, so e-mails **fail**. Fix by **either** configuring real SMTP settings **or** adding this line to print e-mails in the log instead:
  ```
  EMAIL_BACKEND=django.core.mail.backends.console.EmailBackend
  ```
  Docker log command: `docker compose logs api`.
- Admins can also set a user's password directly on the **Edit user** form, which needs no e-mail (see `docs/ACCOUNT_ACTIVATION.md`).

### 4.5 All settings the application actually reads

All names below were checked against `backend/core/settings.py`; no other backend file reads any other variable. **Required** means the app will not work properly without a correct value.

#### Database (PostgreSQL)

| Variable | Purpose in simple words | Required? | Example / format | Where to get it |
|---|---|---|---|---|
| `DB_NAME` | Name of the database | Optional (default `ot_audit`) | `ot_audit` | You choose it when you create the database (Section 6.4). |
| `DB_USER` | Database login name | Optional (default `ot_audit`) | `ot_audit` | You choose it when you create the database user. |
| `DB_PASSWORD` | Database login password | **Required** (Docker refuses to start without it; manual setup fails with "no password supplied") | `Y0ur-Str0ng-Passw0rd` | You invent it. Use the **same** value when creating the database user. |
| `DB_HOST` | Where the database runs | Optional (default `localhost`). **Docker ignores this and uses `postgres`.** | `localhost` | Leave as is for a database on your own computer. |
| `DB_PORT` | Database port | Optional (default `5432`) | `5432` | Change only if your database uses another port. |
| `DB_SSLMODE` | Whether the database connection is encrypted | Optional (default `prefer`) | `prefer` or `require` | Use `require` for a remote/managed database. |
| `DB_CONN_MAX_AGE` | Seconds to keep database connections open | Optional (default `60`) | `60` | Leave as is. |

#### Core / security

| Variable | Purpose | Required? | Example / format | Where to get it |
|---|---|---|---|---|
| `SECRET_KEY` | Secret value used to sign sessions and (if no encryption key is set) to protect evidence files | **Required in practice.** Without it the app uses a **built-in public development key**, which is unsafe. | A long random string | Method B: `python -c "from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())"` (after step 6.3). Docker: see [Section 5.2](#52-step-2--edit-the-settings-file). |
| `DEBUG` | Development mode on (`1`) or off (`0`) | Optional (default `1`) | `1` for local manual setup, `0` for Docker/servers | You choose. |
| `ALLOWED_HOSTS` | Website addresses the server will answer to | Optional with `DEBUG=1`; **needed for any other address when `DEBUG=0`** | `localhost,127.0.0.1` or `audits.example.com` | Comma-separated, no spaces. If empty and `DEBUG=0`, only `localhost`, `127.0.0.1`, `0.0.0.0` are accepted. |
| `EVIDENCE_ENCRYPTION_KEY` | Key that encrypts uploaded evidence files and 2FA secrets | Optional but **strongly recommended**. If empty, a key is derived from `SECRET_KEY` — **changing `SECRET_KEY` later would make evidence unreadable.** | Base64 text of 32 random bytes | `python -c "import os,base64;print(base64.b64encode(os.urandom(32)).decode())"` (or Section 5.2 alternatives). **Back it up** with your data. |
| `SECURE_SSL` | Turn on HTTPS-only protections (secure cookies, redirect, HSTS) | Optional (default `0`) | `0` or `1` | Set `1` **only** when the site is really served over HTTPS (Sections 13/15). With `1` and plain HTTP, logins and pages will not work. |
| `DEV_HTTPS` | Local HTTPS development mode | Optional (default `0`) | `1` | Only with `npm run dev:https` (Section 13). With `1`, open `https://`, not `http://`. |
| `DEV_EXTRA_ORIGINS` | Extra website origins to trust in development | Optional | `https://my-pc.local:3000` | Comma-separated. Only used when `DEBUG=1`. |
| `LOG_LEVEL` | How detailed the log is | Optional (default `INFO`) | `INFO`, `DEBUG`, `WARNING` | — |

#### Redis, cache and background jobs

| Variable | Purpose | Required? | Example | Where to get it |
|---|---|---|---|---|
| `REDIS_URL` | Address of Redis for caching | Optional (if missing/unreachable the app serves from the database). **Docker overrides it.** | `redis://127.0.0.1:6379/1` | Leave as is when Redis runs on your own computer. |
| `REDIS_PASSWORD` | Redis password | Optional | `change-me` | Only if your Redis requires one. |
| `CACHE_ENABLED` | Turn caching on/off | Optional (default `1`) | `1` or `0` | Set `0` if you run without Redis. |
| `CACHE_KEY_PREFIX` | Name tag for cache entries | Optional (default `otcg`) | `otcg` | — |
| `CACHE_DEFAULT_TTL` | Default cache lifetime (seconds) | Optional (default `300`) | `300` | — |
| `CACHE_TTL_STANDARDS`, `CACHE_TTL_REQUIREMENTS`, `CACHE_TTL_CHECKLISTS`, `CACHE_TTL_ASSESSMENT`, `CACHE_TTL_DASHBOARD`, `CACHE_TTL_JITTER` | Fine-tuning of cache lifetimes | Optional | `1800` | Leave as is. |
| `REDIS_CONNECT_TIMEOUT`, `REDIS_SOCKET_TIMEOUT`, `REDIS_MAX_CONNECTIONS`, `REDIS_RETRY_ATTEMPTS` | Fine-tuning of Redis connections | Optional | `2` | Leave as is. |
| `CACHE_LOG_LEVEL`, `CELERY_LOG_LEVEL` | Log detail for cache / background jobs | Optional | `INFO` | — |
| `CELERY_BROKER_URL` | Where background-job messages are sent | **Required for the Worker** (Docker sets it for you). Empty = jobs cannot be queued. | `redis://127.0.0.1:6379/2` | Same Redis server, database number 2. |
| `CELERY_RESULT_BACKEND` | Where job results are kept briefly | **Required for the Worker** (Docker sets it) | `redis://127.0.0.1:6379/3` | Same Redis, database number 3. |
| `CELERY_TASK_ALWAYS_EAGER` | Run jobs immediately inside the backend (no Worker) | Optional (default `0`) | `1` | See Section 4.3. |
| `CELERY_CONCURRENCY`, `CELERY_PREFETCH`, `CELERY_MAX_TASKS_PER_CHILD`, `CELERY_SOFT_TIME_LIMIT`, `CELERY_TIME_LIMIT`, `CELERY_VISIBILITY_TIMEOUT`, `CELERY_RESULT_EXPIRES` | Worker tuning | Optional | `2`, `1`, `100`, `540`, `600`, `3600`, `3600` | Leave as is. |

#### E-mail

| Variable | Purpose | Required? | Example | Where to get it |
|---|---|---|---|---|
| `EMAIL_BACKEND` | Send real mail (SMTP) or print it in the log (console) | Optional (defaults: see Section 4.4) | `django.core.mail.backends.smtp.EmailBackend` or `django.core.mail.backends.console.EmailBackend` | You choose. |
| `EMAIL_HOST` | Mail server name | Needed for real e-mail | `smtp.gmail.com` | Your e-mail provider / IT department. |
| `EMAIL_PORT` | Mail server port | Needed for real e-mail (default `25`) | `587` | Provider. |
| `EMAIL_USE_TLS` | Encrypted connection (STARTTLS) | Optional (default `0`) | `1` | Provider (port 587 usually `1`). |
| `EMAIL_USE_SSL` | Encrypted connection (implicit SSL) | Optional (default `0`) | `1` | Provider (port 465 usually `1`, then `EMAIL_USE_TLS=0`). |
| `EMAIL_HOST_USER` | Mail account name | Needed if your server requires login | `icat@example.com` | Provider. |
| `EMAIL_HOST_PASSWORD` | Mail account password | Needed if your server requires login | *(your password / app password)* | Provider. For Gmail you need a 16-character **App Password**. |
| `DEFAULT_FROM_EMAIL` | "From" address on e-mails | Optional (default `ICAT <noreply@localhost>`) | `ICAT <noreply@example.com>` | You choose. |
| `EMAIL_TIMEOUT` | Seconds to wait for the mail server | Optional (default `10`) | `10` | — |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USE_TLS`, `SMTP_USE_SSL`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL` | Alternative names for the `EMAIL_*` settings above (`EMAIL_*` wins if both are set) | Optional | — | — |
| `APP_BASE_URL` | The web address people type in their browser. It is placed inside e-mailed links. | Optional, but **must be correct if e-mailed links should work**. Default: `http://localhost:3000` (or `https://localhost:3000` if `DEV_HTTPS=1`) | `http://localhost:8080` (Docker), `https://audits.example.com` (production) | The address your users really use. `FRONTEND_URL` is an accepted old name. **For Docker set `APP_BASE_URL=http://localhost:8080`** — the default points to port 3000, which Docker does not use. |
| `APP_NAME` | Name shown in e-mails | Optional (default `ICAT`) | `ICAT` | — |
| `ACCOUNT_SETUP_TOKEN_TTL_HOURS` | How long the account-setup link works | Optional (default `48`) | `48` | — |
| `SETUP_EMAIL_COOLDOWN_SECONDS` | Minimum gap between two setup e-mails to the same person | Optional (default `60`) | `60` | — |

#### Files, reports and backups

| Variable | Purpose | Required? | Example | Where to get it |
|---|---|---|---|---|
| `REPORT_SUBDIR` | Folder name (inside `backend/media`) for reports | Optional (default `reports`) | `reports` | — |
| `IMPORT_SUBDIR` | Folder name for temporary import files | Optional (default `imports`) | `imports` | — |
| `REPORT_RETENTION_DAYS` | Days generated reports are kept | Optional (default `30`) | `30` | — |
| `BACKUP_ENABLED` | Turn the nightly backup on/off | Optional (default `1`) | `1` | The nightly backup only runs while Beat + Worker + Redis are running (always true in Docker). |
| `BACKUP_CRON` | When the nightly backup runs | Optional (default `30 2 * * *` = 02:30 daily) | `30 2 * * *` | Must have exactly 5 fields; otherwise backups are silently disabled with a log warning. **Write it on its own line with no `#` after it.** |
| `BACKUP_KEEP_COUNT` | How many backups to keep | Optional (default `7`) | `7` | — |
| `BACKUP_DIR` | Where backups are saved | Optional (empty = `backend/backups`) | `D:\icat-backups` | — |

#### Rate limits for sign-in, password reset and registration (all optional)

Format is **`attempts/seconds`**: when that many events happen inside the window the caller is blocked for that many seconds (HTTP 429). Defaults are sensible; raise them only if many users share one IP address.

| Variable | Purpose | Required? | Default / example | Where to get it |
|---|---|---|---|---|
| `AUTH_RATE_LOGIN_PER_IP` | Failed sign-ins per client IP | Optional | `20/600` | You choose. |
| `AUTH_RATE_FORGOT_PER_IP` | "Forgot password" requests per client IP | Optional | `10/900` | You choose. |
| `AUTH_RATE_FORGOT_PER_MAIL` | "Forgot password" requests per e-mail address | Optional | `5/3600` | You choose. |
| `AUTH_RATE_RESET_PER_IP` | Reset-code redemptions per client IP | Optional | `10/900` | You choose. |
| `AUTH_RATE_REGISTER_PER_IP` | Self-registrations per client IP | Optional | `10/3600` | You choose. |
| `TRUSTED_PROXY_COUNT` | How many reverse proxies in front of the backend add to `X-Forwarded-For` (nginx in Docker = 1). The client IP used for the limits is taken from the right-hand end so it cannot be forged. | Optional | `1` | Set `2` if another proxy/load balancer sits in front of nginx. |

The per-user-name limit follows the account-lockout setting (5 failures, 30 minutes by default) on the **Security Policy** page.

#### Frontend-only variables (optional, development only — none are secrets)

| Variable | Purpose | Required? | Example | Where to get it |
|---|---|---|---|---|
| `API_PROXY_TARGET` | Backend address the development website forwards to | Optional (default `http://127.0.0.1:8000`) | `http://127.0.0.1:9000` | Only if your backend runs on another port. Set in the terminal before `npm start`. |
| `PORT` | Port of the development website | Optional (default `3000`) | `3001` | **If you change it, a developer must also add the new origin to `CORS_ALLOWED_ORIGINS` in `backend/core/settings.py`.** |
| `SSL_CRT_FILE`, `SSL_KEY_FILE`, `HTTPS_LAN` | Own certificate / network mode for `npm run dev:https` | Optional | — | See Section 13. |

> **Frontend exposure:** the frontend code uses **no** `REACT_APP_*` variables, so nothing secret can leak into the website code. **Every** variable in the tables above (except the last table) belongs on the server side only (`backend/.env`). Never put secrets into anything under `frontend/`.

### 4.6 How to check that your settings are loaded

After the backend is set up (Method B), from the `backend` folder with the virtual environment active:

```bash
python manage.py check
```
Expected: `System check identified no issues (0 silenced).`

To see e-mail settings as the app understands them:
```bash
python manage.py email_check
```
It prints `EMAIL_BACKEND`, `EMAIL_HOST`, `FROM`, `FRONTEND_URL` (this shows your `APP_BASE_URL`) and so on.

For Docker: `docker compose exec api python manage.py check` and `docker compose exec api python manage.py email_check`.

---

## 5. Method A — Docker (recommended for beginners)

**Docker** is a program that runs ready-made "containers" (little isolated mini-computers). Here it runs the database, Redis, backend, Worker, Beat and website for you with one command. You do **not** need Python, Node.js or PostgreSQL on your computer.

Docker starts these containers (from `docker-compose.yml`): `postgres` (PostgreSQL 16), `redis` (Redis 7), `api` (backend), `worker`, `beat`, and `frontend` (website served by nginx).

### 5.1 Step 1 — Install Docker Desktop

1. Go to <https://www.docker.com/products/docker-desktop/> and download Docker Desktop for your system.
   - **Windows:** keep the default option "Use WSL 2" during setup. Restart the computer if asked.
   - **macOS:** choose the version matching your chip (Apple silicon or Intel).
   - **Linux:** follow Docker's instructions for your distribution and also install the "Compose plugin".
2. **Start Docker Desktop** and wait until it says it is running.
3. Check it works. In a terminal run:
   ```bash
   docker --version
   docker compose version
   ```
   **Expected:** two lines with version numbers.
   - If you see **"command not found" / "not recognized"**: Docker is not installed or not started; close and reopen the terminal after installing.
   - If `docker compose version` fails but `docker-compose --version` works, you have the older tool: use `docker-compose` (with a hyphen) wherever this guide says `docker compose`.

**What to do next:** open a terminal in the project folder (Section 2) and continue.

### 5.2 Step 2 — Edit the settings file

1. Create `backend/.env` from the template (Section 4.1).
2. Open `backend/.env` and change these lines (they already exist in the file):

| Line to change | Change it to | Why |
|---|---|---|
| `DB_PASSWORD=change-me` | `DB_PASSWORD=` followed by your own strong password (letters and numbers; **avoid** spaces and the characters `#` `"` `'` `$`) | The database password. Docker will not start without it. |
| `SECRET_KEY=change-me-to-a-long-random-string` | `SECRET_KEY=` followed by long random text (at least 50 characters, no spaces) | Protects sessions. See below to generate one. |
| `DEBUG=1` | `DEBUG=0` | Production-like mode (hides detailed error pages). |
| `EVIDENCE_ENCRYPTION_KEY=` | `EVIDENCE_ENCRYPTION_KEY=` followed by a generated key (see below) | Encrypts uploaded evidence. Strongly recommended. |

3. Add these lines at the **bottom** of the file (each on its own line, **no comments at the end of the lines**):
   ```
   APP_BASE_URL=http://localhost:8080
   ALLOWED_HOSTS=localhost,127.0.0.1
   EMAIL_BACKEND=django.core.mail.backends.console.EmailBackend
   ```
   - `APP_BASE_URL` makes e-mailed links point to the Docker website address.
   - `ALLOWED_HOSTS` lists the addresses the server accepts.
   - The `EMAIL_BACKEND` line makes e-mails appear in the log (Section 4.4). Replace it with real SMTP settings later if you want real e-mail.

**How to generate random values without Python installed:**

- **macOS / Linux (Terminal):**
  ```bash
  openssl rand -base64 48        # use as SECRET_KEY
  openssl rand -base64 32        # use as EVIDENCE_ENCRYPTION_KEY
  ```
- **Windows (PowerShell):**
  ```powershell
  # SECRET_KEY (letters and numbers only):
  -join ((48..57)+(65..90)+(97..122) | Get-Random -Count 60 | ForEach-Object {[char]$_})
  # EVIDENCE_ENCRYPTION_KEY (base64 of 32 random bytes):
  [Convert]::ToBase64String((1..32 | ForEach-Object {Get-Random -Maximum 256}))
  ```
  *(Fine for a local install. For a serious production deployment use the Python commands in Section 4.5 or your organisation's secret generator.)*

> ⚠️ **Back up `EVIDENCE_ENCRYPTION_KEY` and `SECRET_KEY`.** Store them in a password manager. Without the encryption key, uploaded evidence **cannot be read again**.

**How to check:** open `backend/.env` again and confirm: no line has a `#` after a value, `DEBUG=0`, and `DB_PASSWORD` is not `change-me`.

### 5.3 Step 3 — Build and start everything

**Run in:** the project folder (where `docker-compose.yml` is).

```bash
docker compose --env-file backend/.env up -d --build
```

- `--env-file backend/.env` tells Docker to read your database password from the settings file (**required** — without it Docker stops with `set DB_PASSWORD in backend/.env`).
- `up -d` starts everything in the background. `--build` builds the backend and website images.

**What you will see:** many lines of download/build progress. The **first run can take several minutes**. At the end you should see `Started` / `Running` for `postgres`, `redis`, `api`, `worker`, `beat`, `frontend`.

**The backend automatically** waits for the database, creates/updates all tables (`migrate`), collects static files and creates user profiles (`sync_roles`). You do **not** run migrations by hand in Docker.

**If it fails:** see [Troubleshooting](#12-troubleshooting) — the most common causes are Docker not running, a missing `--env-file`, or ports `5432` / `8000` / `8080` already in use.

### 5.4 Step 4 — Check that everything is running

```bash
docker compose ps
```
**Expected:** six services: `postgres` and `redis` show `healthy`; `api`, `worker`, `beat`, `frontend` show `running` (or `Up`). **If any shows `Restarting` or `Exited`, read its log (see below) before continuing.**

Wait about 30 seconds after the first start, then check each important service. **All three checks must look right:**

1. **Backend (API):**
   ```bash
   docker compose logs api
   ```
   Expected: `Waiting for PostgreSQL ...`, lines such as `Applying checklist.0030_remove_61_standard... OK`, and `Listening at: http://0.0.0.0:8000`.
2. **Worker (builds reports):**
   ```bash
   docker compose logs worker
   ```
   Expected: a Celery banner and a line ending in `celery@... ready.` **If you instead see `Listening at: http://0.0.0.0:8000` or `Booting worker`, you are using an old copy of the project — update it and rebuild (Section 18).**
3. **Beat (scheduler):**
   ```bash
   docker compose logs beat
   ```
   Expected: `beat: Starting...`.

Then open <http://127.0.0.1:8000/api/health/> — it should show `"status": "ok"`.

### 5.5 Step 5 — Create the first administrator

You need this before you can log in. **Run once**, in the project folder:

```bash
docker compose exec api python manage.py createsuperuser
```

You are asked for:
- **Username** — your choice (e.g. `admin`).
- **Email address** — your e-mail (can be left empty by pressing Enter).
- **Password** (typed invisibly; you will not see characters) — **at least 12 characters**, not too common, not only digits, not similar to your username. Type it twice.

**Expected:** `Superuser created successfully.` A superuser automatically gets the **Admin** role.

### 5.6 Step 6 — Open the application

Open your browser (Chrome, Edge, Firefox, Safari) and go to:

**<http://localhost:8080>**

You should see the **login page** with a **CAPTCHA** image. Continue with [Section 8](#8-opening-the-application-and-first-login).

---

## 6. Method B — Manual setup (no Docker)

Use this only if you want to run the parts yourself (for example to change code). You will keep **two** terminal windows open (backend and frontend), plus optional ones for the Worker.

### 6.1 Step 1 — Install the required software

| Software | Version | Mandatory? | Why | How to install | How to verify |
|---|---|---|---|---|---|
| **Python** | 3.10 – 3.13 (tested with 3.12; the Docker image uses 3.11) | **Yes** | Runs the backend | Download from <https://www.python.org/downloads/>. **Windows: tick "Add python.exe to PATH" on the first installer screen.** macOS: python.org installer or `brew install python`. Debian/Ubuntu: `sudo apt install python3 python3-venv python3-pip` | Windows: `python --version` · macOS/Linux: `python3 --version` → `Python 3.x.x` |
| **Node.js** (includes npm) | 18 or newer (tested with 22) | **Yes** | Runs and builds the website | Download the **LTS** installer from <https://nodejs.org/> | `node --version` → `v18` or higher; `npm --version` → a number |
| **PostgreSQL** | 13 or newer (Docker setup uses 16) | **Yes** | The database | Windows/macOS: installer from <https://www.postgresql.org/download/> (remember the password you set for the `postgres` user; keep port `5432`). macOS alternative: `brew install postgresql@16`. Debian/Ubuntu: `sudo apt install postgresql postgresql-contrib` | `psql --version` → `psql (PostgreSQL) 1x.x`. On Windows, if `psql` is not found use *SQL Shell (psql)* from the Start menu. |
| **Redis** | 7 recommended | **Optional** (see Section 4.3) | Cache + report queue | Linux: `sudo apt install redis-server`. macOS: `brew install redis`. **Windows: no official installer — easiest is to run Redis with Docker, or use WSL.** | `redis-cli ping` → `PONG` |

> **Windows note:** if `python` is "not recognized" after installing, close and reopen PowerShell. If it still fails, re-run the Python installer and tick **Add python.exe to PATH**.
>
> On macOS/Linux use `python3` and `pip3` if `python`/`pip` are not found. Inside the virtual environment (Step 6.3) plain `python` and `pip` always work.

### 6.2 Step 2 — Create your settings file

1. If you have a `.zip` file: right-click → **Extract All** (Windows) / double-click (macOS). Open a terminal in the extracted project folder (Section 2).
2. Create `backend/.env` (Section 4.1).
3. Open `backend/.env` and set these existing lines:

```
DB_NAME=ot_audit
DB_USER=ot_audit
DB_PASSWORD=choose-your-own-strong-password
DB_HOST=localhost
DB_PORT=5432
SECRET_KEY=a-long-random-text-you-invent-at-least-50-characters
DEBUG=1
```
Everything else in the template can stay as it is. **Remember the `DB_PASSWORD` — you use it again in Step 6.4.**

Optional: if you will **not** run Redis/Worker, add these lines at the bottom (each on its own line):
```
CELERY_TASK_ALWAYS_EAGER=1
CACHE_ENABLED=0
```

### 6.3 Step 3 — Install the backend packages

A **virtual environment** ("venv") is a private folder for this project's Python packages so they do not mix with other software.

**Run in:** the project folder first (the `cd backend` is part of the commands).

macOS / Linux:
```bash
cd backend
python3 -m venv venv
source venv/bin/activate
pip install --upgrade pip
pip install -r requirements.txt
```

Windows (PowerShell):
```powershell
cd backend
python -m venv venv
venv\Scripts\Activate.ps1
pip install --upgrade pip
pip install -r requirements.txt
```
*(If PowerShell says "running scripts is disabled", run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`, answer `Y`, and try again. Or use `venv\Scripts\activate.bat` in the normal Command Prompt.)*

**Expected:** after activation your prompt starts with `(venv)`. The install ends with `Successfully installed Django-5.2.18 ...`.

**How to check** (verified command):
```bash
python manage.py check
```
→ `System check identified no issues (0 silenced).`

> You must **activate the virtual environment in every new terminal** that runs backend commands (`source venv/bin/activate` or `venv\Scripts\Activate.ps1`, from the `backend` folder).

### 6.4 Step 4 — Create the database and database user

> ⚠️ This creates a **new** database. It does not delete anything. If a database named `ot_audit` already exists, `CREATE DATABASE` reports an error and leaves it untouched.

Replace `your-strong-password` with **exactly** the `DB_PASSWORD` from your `.env`.

**Linux** (any terminal):
```bash
sudo -u postgres psql -c "CREATE USER ot_audit WITH PASSWORD 'your-strong-password';"
sudo -u postgres psql -c "CREATE DATABASE ot_audit OWNER ot_audit;"
```

**macOS (Homebrew)**:
```bash
psql postgres -c "CREATE USER ot_audit WITH PASSWORD 'your-strong-password';"
psql postgres -c "CREATE DATABASE ot_audit OWNER ot_audit;"
```

**Windows / macOS (installer version)** — open *SQL Shell (psql)* from the Start menu, press Enter to accept the defaults (server, database, port, user `postgres`), type the `postgres` password you chose during installation, then paste these two lines:
```sql
CREATE USER ot_audit WITH PASSWORD 'your-strong-password';
CREATE DATABASE ot_audit OWNER ot_audit;
```

**Expected:** `CREATE ROLE` and `CREATE DATABASE`.

If you changed `DB_NAME`/`DB_USER` in `.env`, use those names instead of `ot_audit`.

**Verify the connection** (this is exactly how the app connects):
```bash
psql "host=localhost port=5432 dbname=ot_audit user=ot_audit password=your-strong-password" -c "\conninfo"
```
**Expected:** a line like `You are connected to database "ot_audit" as user "ot_audit" ...`.

The database must be **running** whenever you use the application.

### 6.5 Step 5 — Create the database tables (migrations)

**Run in:** the `backend` folder, virtual environment active.

```bash
python manage.py migrate
```
**Expected:** many lines such as `Applying checklist.0001_... OK`, ending with `Applying checklist.0030_remove_61_standard... OK`. The migrations also add the settings row automatically.

> ⚠️ Do **not** run `makemigrations`. All migrations are already included.

Then:
```bash
python manage.py sync_roles
```
**Expected:** `Done. Created 0 profile(s), upgraded 0 superuser(s) to admin.` (Safe to repeat.)

**If it fails:** see Troubleshooting 12.8–12.12.

### 6.6 Step 6 — Create the first administrator

**Run in:** the `backend` folder, virtual environment active. Run once.

```bash
python manage.py createsuperuser
```
Choose a username, e-mail (optional) and a password of **at least 12 characters** (Section 5.5 explains the prompts). Expected: `Superuser created successfully.`

### 6.7 Step 7 — Start the backend (Terminal 1)

**Run in:** the `backend` folder, virtual environment active.

```bash
python manage.py runserver 127.0.0.1:8000
```
**Expected:**
```
System check identified no issues (0 silenced).
Starting development server at http://127.0.0.1:8000/
```
**Keep this window open.** Check it in your browser: <http://127.0.0.1:8000/api/health/> should show `{"status":"ok"}`. (Anonymous visitors only ever see this minimal answer; a signed-in **Admin** also sees the database/cache breakdown — see Section 10.)

### 6.8 Step 8 — Install the website packages and start it (Terminal 2)

Open a **second** terminal in the project folder.

**First time only — install packages** (takes a few minutes):
```bash
cd frontend
npm install
```
**Expected:** ends with a line like `added NNN packages`. Yellow `npm WARN` lines are normal; red `npm ERR!` lines are not.

> `npm ci` (instead of `npm install`) installs exactly the versions in `package-lock.json` and is what the Docker build uses. Both work.

**Start the website (every time):**
```bash
npm start
```
**Expected:** after a short wait: `Compiled successfully!` and a message that the app can be viewed at `http://localhost:3000`. Your browser may open automatically. **Keep this window open.**

The website automatically forwards `/api` requests to the backend at `http://127.0.0.1:8000`, so the **backend must already be running** (Step 6.7).

### 6.9 (Optional) Start Redis and the Worker for reports

Skip this section if you set `CELERY_TASK_ALWAYS_EAGER=1` in Step 6.2.

1. **Start Redis** (before the Worker): Linux `sudo systemctl start redis-server`; macOS `brew services start redis`; Windows: use Docker (`docker run -d --name icat-redis -p 127.0.0.1:6379:6379 redis:7-alpine`) or WSL. Check: `redis-cli ping` → `PONG`.
2. **Start the Worker (Terminal 3).** Run in the `backend` folder, virtual environment active:
   ```bash
   celery -A core worker -l info -Q default,reports,imports,maintenance
   ```
   **Expected:** a banner ending with a line containing `ready.` Keep it open. *(On Windows the Celery worker may need the extra option `--pool=solo` — unverified.)*
3. **Optional — nightly backups (Terminal 4):**
   ```bash
   celery -A core beat -l info
   ```

---

## 7. Complete command reference

### 7.1 First-time installation commands

| # | Command | Run in folder | What it does | Required? | How often |
|---|---|---|---|---|---|
| **Method A (Docker)** | | | | | |
| A1 | `docker compose --env-file backend/.env up -d --build` | project folder | Downloads, builds and starts everything. Creates tables automatically. | Required | Once (and after updates) |
| A2 | `docker compose exec api python manage.py createsuperuser` | project folder | Creates the first Admin user. | Required | Once |
| **Method B (manual)** | | | | | |
| B1 | `python3 -m venv venv` (Windows: `python -m venv venv`) | `backend` | Creates the private Python environment. | Required | Once |
| B2 | `source venv/bin/activate` (Windows: `venv\Scripts\Activate.ps1`) | `backend` | Switches the terminal to that environment. | Required | **Every new terminal** |
| B3 | `pip install --upgrade pip` | `backend` (venv active) | Updates the Python installer. | Optional | Once |
| B4 | `pip install -r requirements.txt` | `backend` (venv active) | Installs backend packages. | Required | Once (and after updates) |
| B5 | *(create database + user, Section 6.4)* | any | Creates the empty database. | Required | Once |
| B6 | `python manage.py migrate` | `backend` (venv active) | Creates/updates database tables. | Required | Once, and after every update |
| B7 | `python manage.py sync_roles` | `backend` (venv active) | Makes sure every user has a role; superusers become Admin. | Recommended | Safe to repeat |
| B8 | `python manage.py createsuperuser` | `backend` (venv active) | Creates the first Admin user. | Required | Once |
| B9 | `npm install` (or `npm ci`) | `frontend` | Installs website packages. | Required | Once (and after updates) |

### 7.2 Commands for every later start

| Method | Command | Folder | Notes |
|---|---|---|---|
| A | `docker compose --env-file backend/.env up -d` | project folder | Docker Desktop must be running. Add `--build` only after updating the project. |
| B – Terminal 1 | activate venv, then `python manage.py runserver 127.0.0.1:8000` | `backend` | PostgreSQL must be running. |
| B – Terminal 2 | `npm start` | `frontend` | After the backend is up. |
| B – Terminal 3 (optional) | `celery -A core worker -l info -Q default,reports,imports,maintenance` | `backend` (venv active) | Only for reports without eager mode. Redis must be running. |
| B – Terminal 4 (optional) | `celery -A core beat -l info` | `backend` (venv active) | Only for scheduled nightly backups. |

### 7.3 Database commands

| Command | Folder | Purpose |
|---|---|---|
| `python manage.py migrate` | `backend` | Apply all schema changes (safe to repeat). |
| `python manage.py sync_roles` | `backend` | Repair user roles (safe to repeat). |
| `python manage.py backup` | `backend` | Make a full backup (database + files) in `backend/backups/`. See Section 16. |
| `python manage.py restore backups/<folder-name>` | `backend` | **Dry run** of a restore: checks the backup, changes nothing. Adding `--confirm` really restores (**⚠️ replaces current data — read `docs/DEPLOYMENT.md` §5 first**). |
| `docker compose exec api python manage.py <command>` | project folder | Runs any of the above inside Docker (`migrate` already runs automatically at every start). |

There is **no sample-data command**. Question banks are imported inside the app (Section 8.3).

### 7.4 Development / helper commands

| Command | Folder | Purpose |
|---|---|---|
| `python manage.py check` | `backend` | Checks configuration. Safe. |
| `python manage.py email_check` | `backend` | Shows e-mail settings and tests the mail-server connection. Add `--to you@example.com --send` to send a real test message. |
| `python manage.py cache_check` | `backend` | Tests the Redis cache. |
| `npm run build` | `frontend` | Creates the production website in `frontend/build/` (verified to work). |
| `npm run dev:https` / `npm run dev:https:lan` / `npm run https:setup` | `frontend` | Local HTTPS (Section 13). |

### 7.5 Production commands

See [Section 15](#15-production-notes).

### 7.6 Tests and troubleshooting commands

| Command | Folder | Purpose |
|---|---|---|
| `npm test` | `frontend` | Runs the website's automated tests. **Verified: 7 test files, 34 tests passed.** |
| `python manage.py test checklist` | `backend` | Runs the backend's automated tests. Needs PostgreSQL and a database user allowed to create databases (`ALTER USER ot_audit CREATEDB;` run as the `postgres` user). **Verified: 171 tests passed.** |
| `docker compose ps` | project folder | Shows container status. |
| `docker compose logs -f api worker` | project folder | Shows live backend/worker logs (Ctrl+C to leave). |

---

## 8. Opening the application and first login

### 8.1 Addresses

| What | Method A (Docker) | Method B (manual) |
|---|---|---|
| **The application (use this)** | <http://localhost:8080> | <http://localhost:3000> |
| Backend / API | `http://127.0.0.1:8000` (this computer only) | `http://127.0.0.1:8000` |
| Health check | <http://127.0.0.1:8000/api/health/> | <http://127.0.0.1:8000/api/health/> |
| Django admin site (advanced; superusers) | `http://127.0.0.1:8000/admin/` | `http://127.0.0.1:8000/admin/` |

Always use the address in the first row. Use `localhost`, not your computer's name, unless you followed Section 13/15.

### 8.2 Log in

1. Open the application address. You see the login page.
2. Type your **username** (or e-mail), your **password**, and the characters shown in the **CAPTCHA** picture.
3. Sign in. You arrive at the **Dashboard**.

Useful pages: `/guide` (Audit Guide with a tour), `/users` (User Management), `/companies`, `/audits`, `/security-policy`, `/activity`.

### 8.3 Load a question bank (first time only)

The database starts without question banks (no licensed standard text is shipped). Three Excel templates are in the project folder:

- `IEC-62443_OT-Audit-Questionnaire_import.xlsx`
- `IEC_62443-2-1_AuditQuestions_import_2-1.xlsx`
- `IEC-62443-3-3_SL_template.xlsx`

As an **Admin**, import them from the checklist-type pages (`/type-builder`, then open a standard and use its import function). The in-app **Audit Guide** (`/guide`) explains the workflow. *(The import screens were not exercised while writing this guide — unverified.)*

### 8.4 Add other users

1. **Self-registration:** a person fills in the registration form; the account is **Pending** until an Admin clicks **Activate account** in **User Management**. The person then gets an e-mail with a one-time link to choose a password (Section 4.4 if e-mails go to the log). Details: `docs/ACCOUNT_ACTIVATION.md`.
2. **Admin creates the user** in User Management and sets a role.

Roles: **Admin** (everything), **Auditor** (create/edit own audits), **Viewer** (read only).

---

## 9. Pre-launch checklist

Tick each item before opening the browser.

### Method A (Docker)

- [ ] Docker Desktop is running — verify: `docker --version` and `docker compose version` print versions.
- [ ] `backend/.env` exists — verify: Windows `dir backend\.env`; macOS/Linux `ls -a backend` shows `.env`.
- [ ] `DB_PASSWORD` and `SECRET_KEY` changed from the template values — open the file.
- [ ] `DEBUG=0`, `APP_BASE_URL=http://localhost:8080` set; no `#` after any value — open the file.
- [ ] Ports `8080`, `8000`, `5432`, `6379` are free (no other copy of the app, no local PostgreSQL/Redis) — Windows `netstat -ano | findstr ":8080 :8000 :5432 :6379"`; macOS/Linux `lsof -i :8080 -i :8000 -i :5432 -i :6379`. Empty output = free.
- [ ] Containers are running — `docker compose ps`.
- [ ] Backend log has no errors — `docker compose logs api` shows `Listening at: http://0.0.0.0:8000`.
- [ ] An Admin user exists — you completed Section 5.5.
- [ ] <http://localhost:8080> shows the login page with a CAPTCHA.

### Method B (manual)

- [ ] Python 3.10–3.13 installed — `python --version` (or `python3 --version`).
- [ ] Node.js 18+ installed — `node --version`.
- [ ] PostgreSQL 13+ installed **and running** — the `psql "host=localhost ..."` test in Section 6.4 works.
- [ ] `backend/.env` exists with correct `DB_*` values and no `#` after values.
- [ ] Virtual environment active — prompt shows `(venv)`.
- [ ] Backend packages installed — `pip list` shows Django 5.2.18.
- [ ] `python manage.py check` reports no issues.
- [ ] `python manage.py migrate` finished without errors (re-running prints `No migrations to apply.`).
- [ ] An Admin user exists (Section 6.6).
- [ ] Ports `3000` and `8000` are free.
- [ ] Backend terminal shows `Starting development server at http://127.0.0.1:8000/`.
- [ ] Frontend terminal shows `Compiled successfully!`.
- [ ] (If you want reports) Redis + Worker running, **or** `CELERY_TASK_ALWAYS_EAGER=1` set.
- [ ] <http://localhost:3000> shows the login page with a CAPTCHA.

---

## 10. Testing and verification

Distinguish these four levels. **Starting successfully does not prove the application is error-free.**

### Level 1 — The application starts
- Docker: `docker compose ps` shows all services running.
- Manual: both terminals show their "ready" messages.
- Backend alive: <http://127.0.0.1:8000/api/health/> returns `{"status":"ok"}` (HTTP 200). HTTP 503 with `{"status":"unavailable"}` = the **database is not reachable**. For security the anonymous answer contains nothing else. To see the detail, sign in as an **Admin** in the same browser and open the address again: you then also get `database` and `cache` (`"status":"degraded"` = database fine, Redis not — acceptable).

### Level 2 — Basic functionality works
1. The login page shows a **CAPTCHA picture** (proves the website reaches the backend).
2. You can log in with your Admin user and the Dashboard loads.
3. Add a **company**; create an **audit** from an imported question bank, answer a question, refresh the page — the answer is still there (proves database saving).
4. **Attach an evidence file** to an audit and download it again (proves file storage and encryption).
5. Open an audit summary and export a **PDF** → a file downloads (proves Redis + Worker, or eager mode). If it fails with "Could not queue task", see 12.17.
6. The **Security Policy** page opens (Admin).
7. Activate a test user and look for the activation e-mail in the log or inbox (proves e-mail settings).

### Level 3 — Automated tests pass
- Frontend: `npm test` in `frontend` → **verified: `Tests: 34 passed, 34 total`**. Console warnings about `act(...)` can appear; they are not failures.
- Frontend production build: `npm run build` → **verified**: ends with `The build folder is ready to be deployed.`
- Backend: `python manage.py test checklist` in `backend` (PostgreSQL running; the database user needs `CREATEDB`) → **verified: `Ran 171 tests ... OK`**.

### Level 4 — Ready for production
Not proven by the above. Complete [Section 15](#15-production-notes) and the "What must be verified in your environment" list in `docs/DEPLOYMENT.md` §7 (security testing, uptime, performance and database-volume encryption cannot be proven from the code alone).

---

## 11. Stopping and restarting

### Method A (Docker)
> **HTTPS mode:** add `-f docker-compose.yml -f docker-compose.tls.yml` after `--env-file backend/.env` in every command below (see [Section 0.5](#05-everyday-commands-in-https-mode)).

| Goal | Command (run in project folder) | Effect on data |
|---|---|---|
| Stop, keep everything | `docker compose stop` | Nothing is deleted. |
| Start again | `docker compose --env-file backend/.env up -d` | Resumes with all data. |
| Stop and remove containers | `docker compose down` | **Data is kept** (it lives in the `postgres-data` volume and in `backend/media`). |
| ⚠️ Remove containers **and the database** | `docker compose down -v` | **DELETES the database permanently. Never run this unless you intend to erase all audits and users.** |

### Method B (manual)
1. In each terminal window press **Ctrl + C** (frontend, backend, Worker, Beat).
2. Restart later with the commands in Section 7.2 — **no reinstallation needed**. PostgreSQL (and Redis) keep running in the background unless you stop them.

After receiving an updated project version, run again: `pip install -r requirements.txt` and `python manage.py migrate` and `npm install` (Method B), or `docker compose --env-file backend/.env up -d --build` (Method A).

---

## 12. Troubleshooting

Format: **Problem → Possible reason → Solution → How to verify.**

### 12.1 "command not recognized" / "command not found" (`python`, `node`, `npm`, `psql`, `docker`)
- **Possible reason:** the program is not installed, the terminal was opened before installation, or it is not on the PATH.
- **Solution:** 1) Install it (Section 6.1 / 5.1). 2) **Close and reopen** the terminal. 3) On macOS/Linux try `python3` instead of `python`. 4) Windows: re-run the Python installer and tick "Add python.exe to PATH". For `psql` on Windows use *SQL Shell (psql)*.
- **Verify:** `python --version`, `node --version`, `docker --version` print versions.

### 12.2 Wrong software version
- **Possible reason:** Python older than 3.10 or Node older than 18.
- **Solution:** install a current version from the official site; reopen the terminal.
- **Verify:** version commands show Python 3.10–3.13 and Node ≥ 18.

### 12.3 `pip install -r requirements.txt` fails
- **Possible reason:** no internet, an old Python, or the virtual environment is not active.
- **Solution:** 1) Check the prompt shows `(venv)`. 2) `pip install --upgrade pip`. 3) Retry. 4) Behind a company proxy, ask IT for the proxy settings.
- **Verify:** `pip list` shows `Django 5.2.18`; `python manage.py check` passes.

### 12.4 `npm install` fails or hangs
- **Possible reason:** no internet, an old Node, or a half-finished earlier install.
- **Solution:** 1) `node --version` must be ≥ 18. 2) In the `frontend` folder delete the `node_modules` folder (safe — it only holds downloaded packages) and run `npm install` again.
- **Verify:** `npm test` runs.

### 12.5 Missing `.env` file
- **Problem:** Docker says `env file ... backend/.env not found`, or the backend says `fe_sendauth: no password supplied`.
- **Possible reason:** you did not create `backend/.env`, or it is named `.env.txt` (Windows hides extensions).
- **Solution:** Section 4.1. On Windows run `dir backend` and check the name is exactly `.env`.
- **Verify:** `python manage.py check` / `docker compose --env-file backend/.env config` run without that error.

### 12.6 Docker: `set DB_PASSWORD in backend/.env`
- **Possible reason:** `--env-file backend/.env` is missing, or `DB_PASSWORD` is empty.
- **Solution:** run `docker compose --env-file backend/.env up -d --build` and make sure `DB_PASSWORD=...` has a value.
- **Verify:** `docker compose ps` lists the containers.

### 12.7 Port already in use
- **Problem:** `address already in use`, `port is already allocated`, `Bind for ...:8080 failed`, or "Something is already running on port 3000".
- **Possible reason:** another program (or a second copy of this app, or a local PostgreSQL on `5432` / Redis on `6379` when using Docker) uses the port.
- **Solution:** 1) Find the program: Windows `netstat -ano | findstr :5432`; macOS/Linux `lsof -i :5432`. 2) Stop it (for a local PostgreSQL: Windows *Services* → stop "postgresql-x64-…"; Linux `sudo systemctl stop postgresql`). 3) Start the app again. Do not run Method A and Method B at the same time.
- **Verify:** the check command shows nothing on that port before you start; the app then starts.

### 12.8 Database connection refused (`connection refused ... port 5432`)
- **Possible reason:** PostgreSQL is not running (Method B) or Docker has not finished starting it.
- **Solution:** Method B: Linux `sudo systemctl start postgresql`; macOS `brew services start postgresql@16`; Windows *Services* → start "postgresql-x64-…". Method A: wait 30 seconds, then `docker compose ps` and `docker compose logs postgres`.
- **Verify:** the `psql "host=localhost ..."` test works; `/api/health/` returns `{"status":"ok"}` (HTTP 503 means the database is still unreachable; sign in as Admin to see the database detail).

### 12.9 `password authentication failed for user "ot_audit"` / `no password supplied`
- **Possible reason:** `DB_PASSWORD` in `.env` differs from the database user's password, or is empty.
- **Solution (Method B, Linux):** `sudo -u postgres psql -c "ALTER USER ot_audit WITH PASSWORD 'new-password';"`, put the same password in `.env`, restart the backend. **Docker:** the database password is fixed the *first time* the database volume is created; changing `DB_PASSWORD` later does **not** change it. Set it back to the original value, or (⚠️ only if you have no data to keep) remove the volume with `docker compose down -v` and start again.
- **Verify:** `python manage.py migrate` prints `No migrations to apply.`

### 12.10 `database "ot_audit" does not exist` / `relation ... does not exist`
- **Possible reason:** the database was not created (Section 6.4) or `migrate` was not run.
- **Solution:** create the database, then `python manage.py migrate`.
- **Verify:** `migrate` ends without errors.

### 12.11 `peer authentication failed` (Linux)
- **Possible reason:** `DB_HOST` is empty or a socket path, so PostgreSQL checks your Linux user name.
- **Solution:** set `DB_HOST=localhost` in `.env` and restart the backend.
- **Verify:** the `psql "host=localhost ..."` test works.

### 12.12 Migration fails
- **Possible reason:** wrong database permissions or a half-created database.
- **Solution:** read the last error lines. Make sure `ot_audit` is the **owner** of the database (`CREATE DATABASE ot_audit OWNER ot_audit;`). Do **not** run `makemigrations`. **Do not delete or reset a database that contains data** without a backup (Section 16).
- **Verify:** `python manage.py migrate` ends with `OK` lines or `No migrations to apply.`

### 12.13 Blank page, or login page says "CAPTCHA unavailable" / "Cannot reach the API"
- **Possible reason:** the backend is not running, not migrated, or the wrong address is open.
- **Solution:** 1) Method B: is Terminal 1 (backend) running without errors? 2) Open <http://127.0.0.1:8000/api/captcha/> — it should show JSON with an `image`. A message "Could not generate a CAPTCHA: ... does not exist" means run `migrate`. 3) A message `Cannot reach the backend at http://127.0.0.1:8000` means start the backend first. 4) Use the right address (`8080` Docker, `3000` manual). 5) Hard-refresh (Ctrl+F5 / Cmd+Shift+R). 6) Press F12 → *Console* to see errors.
- **Verify:** the login page shows a CAPTCHA picture.

### 12.14 `DisallowedHost` / HTTP 400 in Docker
- **Possible reason:** you opened the site through an address not in `ALLOWED_HOSTS` (for example an IP or computer name) while `DEBUG=0`.
- **Solution:** add it to `ALLOWED_HOSTS` in `.env` (comma-separated, no spaces), then `docker compose --env-file backend/.env up -d`.
- **Verify:** the page loads on that address.

### 12.15 Login fails / "session expired" / CSRF error / "Too many failed sign-in attempts"
- **"Invalid username or password."** is deliberately the **same message for every kind of failure** (wrong password, unknown user, pending / rejected / disabled account) so that nobody can use the login page to find out which user names exist. To learn the real reason, an Admin looks in **Activity → Authentication events** (it records "Bad password", "Unknown user", "Disabled account", "Attempt on a pending registration", …) or in **User Management**.
- **"Too many failed sign-in attempts. Please wait N minute(s)":** a temporary block. It applies after 5 failed attempts for the same user name (default 30 minutes, set on the Security Policy page) **and** after 20 failed attempts from the same computer/network within 10 minutes. It is the same for existing and non-existing user names. Wait for the time shown; a successful sign-in or password reset clears the user-name block. Behind a company proxy many people share one IP address — an Admin can raise the limit with `AUTH_RATE_LOGIN_PER_IP` (Section 4.5).
- **"CSRF token missing / mismatch. Reload the page":** the page has no valid security cookie. Press Ctrl+Shift+R; if it persists clear the cookies for the site. Logging in from a different web address than the one the page was loaded from (for example a different port) is refused on purpose.
- **"CAPTCHA already used":** every CAPTCHA picture works exactly once. The page fetches a new one after every attempt; if you see this after pressing Enter twice, just type the new picture.
- **Other possible reasons:** old cookies; `DEV_HTTPS=1` / `SECURE_SSL=1` in `.env` while using plain `http://`; the account is still **Pending** (an Admin must activate it).
- **Solution:** 1) Retype the CAPTCHA. 2) If blocked, wait. 3) Clear cookies for `localhost`. 4) Remove `DEV_HTTPS=1` / `SECURE_SSL=1` if you use `http://`, and restart. 5) Ask an Admin to check your account status.
- **Verify:** login succeeds and the Dashboard appears.

### 12.16 Cannot create the superuser password
- **Possible reason:** password rules — at least 12 characters, not too common, not only digits, not similar to the username.
- **Solution:** choose a longer, unique password.
- **Verify:** `Superuser created successfully.`

### 12.17 Report (PDF/Excel) fails, spins for a long time, or shows an error
- **Possible reason:** the report could not be created. Since the fix described in Section 18, the message on the screen is the **real reason** (earlier versions wrongly always said "Cannot reach the API"). If no Worker is running the backend builds the report itself, so a failure now means something else is wrong, such as the audit data, disk space or folder permissions.
- **Solution:** 1) Read the red message under the export button. 2) Check the backend log (Method B: Terminal 1; Docker: `docker compose logs api worker`) for the line starting `job failed` or `task ... failed`. 3) Make sure the folder `backend/media/reports` can be written to. 4) Still failing? Open **Jobs** in the app (or <http://127.0.0.1:8000/api/jobs/> while logged in) and read the `error_message` of the failed job. 5) Optional: start Redis + Worker (Section 6.9) or set `CELERY_TASK_ALWAYS_EAGER=1`.
- **Verify:** exporting a report downloads a `.pdf` (starts with `%PDF`) or `.xlsx` file.

### 12.17a "Server error (500)" when activating a user, or "setup email could NOT be sent"
- **Server error (500):** this was a real bug in earlier copies of the project (see Section 18). Make sure you use this updated version; in Docker run `docker compose --env-file backend/.env up -d --build`.
- **"... was activated, but the setup email could NOT be sent (...)":** the user **is** activated; only the e-mail failed. Common texts: `Connection refused` (no mail server at `EMAIL_HOST:EMAIL_PORT`), `Authentication failed / 535` (wrong `EMAIL_HOST_USER`/`EMAIL_HOST_PASSWORD`; Gmail needs an App Password), `timed out` (wrong port/firewall).
- **Solution:** fix the `EMAIL_*` values (Section 4.5) or use the console option (Section 4.4), restart the backend, run `python manage.py email_check --to you@example.com --send`, then click **Resend setup email** for the user.
- **Verify:** `email_check` prints `OK — connected` and the message arrives (or the link appears in the log).

### 12.18 E-mail not received / "Setup email failed"
- **Possible reason:** no SMTP configured, wrong SMTP login, or e-mails are being printed in the log.
- **Solution:** 1) Look in the backend terminal / `docker compose logs api` — with the console backend the e-mail text and link are printed there. 2) For real e-mail, set the `EMAIL_*` values (Section 4.5) and test with `python manage.py email_check --to you@example.com --send`. 3) In User Management use **Resend setup email**. 4) Make sure `APP_BASE_URL` is the address users really open (Docker: `http://localhost:8080`).
- **Verify:** the e-mail arrives, or the link appears in the log, and the link opens the "choose password" page.

### 12.19 Website cannot talk to backend / CORS error in the browser console
- **Possible reason:** the site was opened on a port other than 3000 (Method B), or the backend is down.
- **Solution:** use `http://localhost:3000`. If you must use another port, a developer must add it to `CORS_ALLOWED_ORIGINS` in `backend/core/settings.py`. Docker does not have this problem (nginx serves the site and the API on the same address).
- **Verify:** the CAPTCHA loads.

### 12.20 Build errors (`npm run build` or Docker build)
- **Possible reason:** old Node, damaged `node_modules`, no internet.
- **Solution:** Node ≥ 18; delete `frontend/node_modules`; `npm ci`; re-run. Docker: `docker compose --env-file backend/.env build --no-cache frontend`.
- **Verify:** the build prints `The build folder is ready to be deployed.`

### 12.21 Permission problems
- **Windows:** blocked PowerShell scripts → see the note in Section 6.3. **Linux/macOS:** do not use `sudo` for `pip`/`npm` inside the project. If `backend/media` or `backend/backups` was created by Docker with another owner and the manual backend cannot write to it, ask IT to fix the folder ownership. **Docker on Linux:** "permission denied" talking to Docker → add your user to the `docker` group or ask IT.
- **Verify:** the failing command now succeeds.

### 12.22 Docker: `exec /app/docker-entrypoint.sh: no such file or directory`
- **Possible reason:** Windows line endings in a script. The project already handles this (`.gitattributes` and a fix inside the Dockerfile).
- **Solution:** rebuild without cache: `docker compose --env-file backend/.env build --no-cache api`, then start again.
- **Verify:** `docker compose logs api` shows gunicorn starting.

### 12.23 Application crashes at startup with a traceback
- **Solution:** read the **last** line of the error. `ValueError: invalid literal for int()` → a setting that should be a number contains text or a trailing `# comment` (Section 4.2). `ModuleNotFoundError` / `No module named ...` → packages not installed or the virtual environment is not active. Keep the last 20 lines of the error when asking for help.

### 12.24 Evidence cannot be opened ("decryption failed" / hash mismatch)
- **Possible reason:** `EVIDENCE_ENCRYPTION_KEY` (or `SECRET_KEY`, if the key was empty) changed or was lost.
- **Solution:** restore the original value from your secure backup. Encrypted evidence cannot be recovered without it.

### 12.25 Docker: `Cannot connect to the Docker daemon` / `error during connect` / `docker: command not found`
- **Possible reason:** Docker Desktop is not running or still starting (it can take a minute); on Windows, virtualisation or WSL 2 is not enabled.
- **Solution:** start Docker Desktop and wait until it says it is running. Windows: open PowerShell as administrator and run `wsl --install`, restart, and make sure "Virtualization" is enabled in the BIOS/UEFI. Linux: `sudo systemctl start docker`.
- **Verify:** `docker info` prints information without an error.

### 12.26 Docker: build fails while downloading (`failed to resolve`, `TLS handshake timeout`, `npm ERR! network`, `Could not connect to ...`)
- **Possible reason:** no internet, a company proxy/firewall, or Docker Hub / package servers temporarily unreachable. The first build downloads base images, Python packages and JavaScript packages.
- **Solution:** check that a normal website opens; retry the same command (downloads resume); behind a company proxy configure it in Docker Desktop → Settings → Resources → Proxies; if your IT blocks `registry-1.docker.io`, `pypi.org`, `files.pythonhosted.org` or `registry.npmjs.org`, ask them to allow these.
- **Verify:** `docker compose --env-file backend/.env up -d --build` finishes without red errors.

### 12.27 Docker: reports never finish / the `worker` log shows gunicorn instead of Celery
- **Also:** if the `worker` keeps restarting and its log ends with `kombu.exceptions.VersionMismatch: Redis transport requires redis-py versions 6.1.0 or later`, your `backend/requirements.txt` lacks the `kombu==5.4.2` line (fix 9 in Section 18). Add it below `celery==5.4.0` and rebuild.
- **Possible reason:** an old copy of the project in which the worker container started the web server instead of Celery (fixed, see Section 18).
- **Solution:** update to this version of the project and rebuild: `docker compose --env-file backend/.env up -d --build`. Then run `docker compose logs worker` and look for `celery@... ready.`
- **Verify:** exporting a PDF downloads a file; `docker compose logs worker` shows `report generated`.

### 12.28 Docker: "Permission denied" when uploading evidence, exporting reports, or making backups
- **Possible reason:** on Linux, Docker creates the host folders `backend/media` and `backend/backups` owned by `root`, which the app (running as an unprivileged user) cannot write to. This version fixes the ownership automatically when the container starts.
- **Solution:** update and rebuild (`docker compose --env-file backend/.env up -d --build`). If it still happens (for example the folder is on a network drive that refuses ownership changes), run on the host: `sudo chown -R 1000:1000 backend/media backend/backups` (Linux/macOS) or make sure the folders are not read-only (Windows).
- **Verify:** upload a small evidence file and download it again.

### 12.29 Docker: browser shows `502 Bad Gateway`
- **Possible reason:** the backend container is still starting (first start applies the database migrations, about 30–60 seconds), has stopped, or has crashed.
- **Solution:** wait one minute and refresh; run `docker compose ps` and `docker compose logs api`. This version re-finds the backend automatically if it is restarted, so a manual `docker compose restart frontend` should not be necessary.
- **Verify:** <http://127.0.0.1:8000/api/health/> responds and the login page shows a CAPTCHA.

### 12.30 Docker: a container keeps restarting
- **Solution:** `docker compose logs --tail 50 api` (or `worker`, `beat`, `postgres`) and read the **last error**. Typical causes: wrong or missing `backend/.env` value (Section 4.2), `DB_PASSWORD` changed after the database was first created (see 12.9), or a port already in use (12.7).

### 12.31 Docker: login page says "Cannot reach the API", `curl` shows `301 ... Location: https://...`
- **Possible reason:** `SECURE_SSL=1` is set in `backend/.env` but you are using plain `http://localhost:8080`. The backend then redirects every request to `https://`, which the plain-HTTP website does not serve (the nginx log fills with unreadable `\x16\x03\x01...` lines — those are browsers attempting HTTPS on an HTTP port). The same happens if you start the HTTPS setup but later run `up` **without** `-f docker-compose.tls.yml`.
- **Solution:** either set `SECURE_SSL=0` and run `docker compose --env-file backend/.env up -d --force-recreate api worker beat` and open `http://localhost:8080`, **or** use HTTPS properly (Section 13.1). Then hard-refresh the browser (Ctrl+Shift+R) or use a private window, because browsers remember 301 redirects.
- **Verify:** `curl -i http://127.0.0.1:8000/api/health/` answers `200 OK` (plain setup), or `curl -k https://localhost/api/health/` answers `200` (HTTPS setup).

### 12.32 "Forgot password": no code appears on screen / the code e-mail does not arrive
- **By design the reset code is never shown on the page or returned by the server.** It is e-mailed only to the address registered on the account, and the page says "If that email address is registered, a reset code has been sent" for **every** address (so it cannot be used to find out who has an account).
- **Possible reasons:** the address is not the one registered; the mail went to spam; e-mail is not configured (Section 4.4); too many requests (limits: 10 per 15 minutes per computer, 5 per hour per address).
- **Solution:** 1) Check spam. 2) Make sure `backend/.env` has working `EMAIL_*` settings and test with `python manage.py email_check --to you@example.com --send` (Docker: `docker compose --env-file backend/.env exec api python manage.py email_check --to you@example.com --send`). 3) **Development / no mail server** (`EMAIL_BACKEND=django.core.mail.backends.console.EmailBackend`, or `DEBUG=1` with no `EMAIL_HOST`): the e-mail, including the code after `Code:`, is printed in the backend terminal (Docker: `docker compose --env-file backend/.env logs api`). 4) An Admin can always set a new password for a user in **User Management → Edit**.
- **Verify:** after entering the code and a new password the page says the password was reset and you can sign in.

---

## 13. Optional: secure HTTPS

Not needed to try the app. Plain `http://localhost` is fine on your own computer. Use HTTPS when other people connect over a network, or when you want the browser's lock icon.

### 13.1 HTTPS with Docker (Method A) — verified setup

The project ships a ready HTTPS override (`docker-compose.tls.yml`). The website then listens on **port 443 (TLS 1.3 only)**, plain `http` on port 80 is redirected to `https`, cookies become *Secure*, and HSTS is sent.

> **Port 80 and 443 must be free on your computer** (no Apache/nginx/IIS running). Check: `sudo ss -ltnp | grep -E ':80 |:443 '` (Linux), `netstat -ano | findstr ":443"` (Windows). Empty = free.

**Step 1 — Create a certificate.** Run in the **project folder**. Choose **one**:

- **Option 1 (recommended on your own computer): `mkcert`** — browsers trust it, no warning page. Install it first (`sudo apt install mkcert libnss3-tools` on Ubuntu/Debian, `brew install mkcert nss` on macOS, `choco install mkcert` on Windows), then:
  ```bash
  mkcert -install
  mkdir -p certs
  mkcert -cert-file certs/server.crt -key-file certs/server.key localhost 127.0.0.1 ::1
  ```
  *(mkcert itself was not run while writing this guide — unverified; the files it creates have exactly the names the setup expects.)*
- **Option 2: self-signed with the project's script** (needs `openssl`; Windows: use WSL or Git Bash). The browser will show a "not secure / certificate warning" page once, which you accept:
  ```bash
  sh scripts/make-selfsigned-cert.sh localhost
  ```
  The argument is the **host name** people will type (default `icat.local`). The certificate always also covers `localhost` and `127.0.0.1`. *(Verified: creates `certs/server.crt` + `certs/server.key`.)*
  **Windows Git Bash:** run it as `MSYS_NO_PATHCONV=1 sh scripts/make-selfsigned-cert.sh localhost`. Without that prefix Git Bash turns `/CN=...` into a Windows path and `openssl` fails. *(Verified on Windows 11.)*
- **Option 3: no OpenSSL installed. Let Docker run it** (works in plain PowerShell; you can also add a server name and IP address). See [Section 0.3, Step 5](#03-on-the-new-computer) for the exact command. *(Verified on Windows 11.)*

Check: `ls certs` shows `server.crt` and `server.key`. **Never share or commit `certs/server.key`.**

**Step 2 — Edit `backend/.env`.** Change these (see Section 4.5):

| Setting | Value |
|---|---|
| `SECURE_SSL` | `1` |
| `DEBUG` | `0` |
| `APP_BASE_URL` | `https://localhost` (or `https://your-host-name`) |
| `ALLOWED_HOSTS` | `localhost,127.0.0.1` (add your host name if used) |

**Step 3 — Start with both compose files** (from the project folder):
```bash
docker compose --env-file backend/.env -f docker-compose.yml -f docker-compose.tls.yml up -d --build --force-recreate
```
> **From now on, put both `-f` files in every `up` command.** Without the TLS file the website falls back to plain HTTP and, with `SECURE_SSL=1`, shows "Cannot reach the API". To avoid typing it, add this to `~/.bashrc` and use `icat up -d`, `icat ps`, `icat logs api`:
> ```bash
> alias icat='docker compose --env-file backend/.env -f docker-compose.yml -f docker-compose.tls.yml'
> ```

**Step 4 — Check it works.**
```bash
curl -k https://localhost/api/health/
```
Expected: JSON containing `"status":"ok"`. (`-k` accepts a self-signed certificate; with mkcert you can leave it out.) Then open **<https://localhost>** in the browser (no port number). The login page with a CAPTCHA appears.
- Visiting `http://localhost` (port 80) redirects to `https://localhost/` automatically.
- **`http://127.0.0.1:8000` no longer works directly** (it redirects to https, which that port does not serve). That is expected — always test through `https://localhost`.

**Step 5 — Create the admin user** (once, if you have not yet):
```bash
docker compose --env-file backend/.env exec api python manage.py createsuperuser
```

**What was verified (test machine, real nginx + the project's TLS config and certificate script):** port 80 redirects to https; TLS 1.2 is refused and TLS 1.3 works; cookies carry the `Secure` flag; the HSTS header is sent; the app, login route and CAPTCHA load; the live event stream is not buffered; a question bank imported; a 6 MB evidence file uploaded and downloaded identical; PDF and Excel reports were produced by the Celery worker. **Since then also verified (Windows 11, Docker Desktop 29.8):** a real Docker build of the TLS override with all six containers, and the login page in Chrome over `https://localhost`. **Still not verified:** `mkcert`.

**Good to know**
- **HSTS is remembered by the browser** for one year. After visiting `https://localhost`, that browser may refuse plain `http://localhost` pages. To undo in Chrome/Edge: open `chrome://net-internals/#hsts`, type `localhost` under *Delete domain security policies*, press Delete.
- **Other computers on your network:** use a host name (or mkcert with that name/IP), put it in `ALLOWED_HOSTS` and `APP_BASE_URL`, and open the firewall for port 443. The project's self-signed script puts the name you give it into the certificate as a DNS name, so for a bare IP address use `mkcert` with that IP instead.
- **Going back to plain HTTP:** set `SECURE_SSL=0`, `APP_BASE_URL=http://localhost:8080`, then run the normal command **without** the TLS file: `docker compose --env-file backend/.env -f docker-compose.yml up -d --force-recreate`.

### 13.2 Local HTTPS for development (Method B)

Needs the free tool **mkcert**. Steps are in `docs/LOCAL_HTTPS.md`. In short: add `DEV_HTTPS=1` to `backend/.env`, restart the backend, then in `frontend` run `npm run https:setup` once and `npm run dev:https`, and open <https://localhost:3000>. To let other devices on your network connect: `npm run dev:https:lan` (read the firewall and certificate-trust steps in that document first). *(Unverified here — needs mkcert and a browser.)* With `DEV_HTTPS=1` you **must** open `https://…`; with `http://` login will fail. Do not combine this with `SECURE_SSL=1`.

---

## 14. Security notes

- **Development mode is not for networks.** `DEBUG=1`, `npm start` (the React dev server) and `python manage.py runserver` are for **your own computer only**. They show developer information (source maps with file paths, framework banners, detailed errors), accept any host name, and `npm start` is not a hardened web server. A penetration test of exactly such a setup produced most of the low-risk findings fixed in Section 18. For anything other people can reach, use the Docker setup (`DEBUG=0`, nginx, production build without source maps), ideally with HTTPS (Section 13).
- **Run the backend on the loopback address.** Manual setup: `python manage.py runserver 127.0.0.1:8000` (never `0.0.0.0`). Docker already publishes the API port on `127.0.0.1` only; users reach it through nginx.
- **Sign-in hardening (built in):** identical error text for every failed sign-in, temporary blocks per user name and per IP, a CAPTCHA that works only once, a CSRF token required on the login request, and cookies marked `Secure` whenever the page is served over HTTPS.
- **Password reset:** the reset code is sent only to the registered e-mail address, stored hashed, valid 30 minutes and once; it is never shown on screen or returned by the server.
- **Health address:** `/api/health/` shows anonymous callers only `{"status":"ok"}`; the detail is for signed-in Admins.
- **Never share or commit `backend/.env`**, `certs/`, `frontend/.cert/`, `*.pem`, `*.key`. They are in `.gitignore`.
- **Change every `change-me` value** before real use. The fallback `SECRET_KEY` used when none is set is public knowledge.
- Use **different passwords** for the database and for application users. Application passwords need at least 12 characters (enforced) and expire after 90 days by default (Admin-adjustable).
- Passwords are stored hashed (Argon2). E-mailed account links are single-use and expire after 48 hours by default.
- Optional **two-factor authentication** (TOTP) can be enabled per user in the app.
- Accounts lock after 5 failed sign-ins; sessions time out after 30 idle minutes (both Admin-adjustable on the Security Policy page); there is a 12-hour absolute session cap.
- In the Docker files the database and Redis ports are bound to `127.0.0.1`, so they are **not** reachable from other computers. Keep it that way. (The website port `8080` is open to your network.)
- `DEBUG=1` shows detailed error pages and trusts any host name — **only for your own computer**.
- **Encrypt the disk** that holds the database and backups (the app does not do this; see `docs/DEPLOYMENT.md` §3).
- LAN mode of the development server exposes it to your whole network — use only on trusted private networks.

---

## 15. Production notes

The Docker setup (Method A) is the basis for a server. Before real use:

1. **`backend/.env`:** `DEBUG=0`; long random `SECRET_KEY`; `EVIDENCE_ENCRYPTION_KEY` set and backed up; `ALLOWED_HOSTS=your.domain`; `APP_BASE_URL=https://your.domain`; real SMTP settings; strong `DB_PASSWORD`; `SECURE_SSL=1` **only** when HTTPS is active.
2. **HTTPS (TLS 1.3 only):** follow Section 13.1 (certificate, `SECURE_SSL=1`, both compose files). For a real server use a certificate from your organisation's CA or Let's Encrypt instead of a self-signed one: place it at `certs/server.crt` and `certs/server.key`.
3. If Redis could ever be reachable beyond the server, set `REDIS_PASSWORD` / `rediss://` (see `backend/REDIS.md`).
4. Set up **backups** (Section 16) and disk encryption.
5. Pre-built images for locked-down/offline sites: `docker-compose.release.yml` and `scripts/build-offline-bundle.sh` (see `docs/DEPLOYMENT.md`).
6. Complete the checks in `docs/DEPLOYMENT.md` §7.

---

## 16. Backups

- **Automatic:** Docker runs a nightly backup at 02:30 (Beat + Worker). Results appear in `backend/backups/` on the host; the Security Policy page shows success statistics.
- **Manual (Docker):** `docker compose exec api python manage.py backup`, then look in `backend/backups/`.
- **Manual (Method B):** `python manage.py backup` in `backend` (uses `pg_dump` if available, otherwise a JSON fallback).
- **Also back up** `EVIDENCE_ENCRYPTION_KEY` and `SECRET_KEY` separately and securely.
- **Restore** is a dry run unless `--confirm` is added, and **replaces current data** — follow `docs/DEPLOYMENT.md` §5 and ask a technical person.

**More documents:** `docs/ACCOUNT_ACTIVATION.md`, `docs/LOCAL_HTTPS.md`, `docs/DEPLOYMENT.md`, `docs/IN_APP_HELP.md`, `docs/ML_SL_METHOD.md`, `docs/REQUIREMENTS_TRACEABILITY.md`, `backend/CELERY.md`, `backend/REDIS.md`, and the original developer README `docs/DEVELOPER_NOTES.md` (includes the API endpoint list and role table).

---

## 17. What was and was not verified

**Verified by actually running it (Linux, Python 3.12, Node 22, PostgreSQL 16, Redis 7):**

- Backend packages install; `python manage.py check` passes; `migrate` and `sync_roles` run on a fresh PostgreSQL database.
- Backend test suite: **171 tests pass**. Frontend: **34 tests pass**; `npm ci` and `npm run build` succeed.
- Import of the shipped IEC 62443-2-1 question bank (8 phases, 87 questions), creating an audit, saving answers.
- **Evidence:** upload, list, download (bytes identical to the original), version history; the file on disk is encrypted.
- **Reports:** PDF and Excel were generated (a) through a running Worker, (b) with Redis running but no Worker, (c) with Redis stopped, and (d) for an empty audit. Counts in the PDF (compliant/partial/non-compliant/N/A) matched the answers entered, and the evidence file appeared in the Excel *Evidence* sheet. A genuinely failing job ends as `FAILED` with its reason.
- **E-mail (with `DEBUG=0`):** activation e-mail delivered over real SMTP to a local test mail server, the link opened the setup check, the user chose a password, a second use of the link was rejected, the password-reset e-mail was delivered, and `email_check --send` reported success. With no mail server configured, activation returns 200 with a clear "could NOT be sent" message.
- Every environment variable in Section 4.5 comes from the source code.

**Verified later on Windows 11 + Docker Desktop 29.8 (November 2026):** `docker compose ... up --build` builds all images and starts all six containers; the HTTPS override (`docker-compose.tls.yml`) serves `https://localhost` with TLS 1.3 only, redirects port 80 and sends HSTS; the Celery worker reports `ready` (after fix 9 in Section 18); the login page renders in Chrome in light and dark mode. The steps in [Section 0](#0-quick-start-run-with-https-on-a-new-computer-moving-the-folder-as-a-zip) come from that run, except backup/restore.

**Still NOT verified (not possible in the test environment):**

- **Building the Docker images** and starting real containers. The test machine could install and start the Docker engine but could not reach Docker Hub, so no image could be downloaded or built. Instead, the Docker setup was verified in these parts (see Section 18): `docker compose config` validated all three compose files; the real `docker-entrypoint.sh` was run as root exactly like the three containers (api, worker, beat) against a fresh PostgreSQL, with root-owned `media`/`backups` folders; the real `nginx.conf` plus the production React build was run in front of it with a Docker-style DNS resolver; and the frontend was built with Node 18 and the Python packages were checked for Python 3.11 (the versions the images use). **Your very first `docker compose ... up --build` is therefore the first real build — use Section 5.4 and Section 12.25–12.30 if anything differs.**
- A **real e-mail provider** (Gmail, Office 365, etc.). Only a local SMTP server was used; your provider's credentials and firewall rules are yours to confirm with `email_check`.
- Using the application **in a browser** (screens, clicking, downloads in the browser). The API behind every screen was tested, the screens themselves were not.
- The Worker on **Windows**, local/LAN HTTPS (mkcert), the TLS Docker override, backup/restore, and the Excel import screens in the browser.
- The exact wording of on-screen messages may differ slightly.

**Inconsistencies found in the project (documented):**

- The original README called the project folder `checklist-portal/`; the real folder name differs. Use whatever your folder is called.
- `backend/.env.example` has `APP_BASE_URL` commented out; its default (`http://localhost:3000`) is wrong for Docker (port 8080), so this guide tells Docker users to set it.
- `backend/.env.example` contains uncommented Redis URLs pointing to `127.0.0.1`; Docker overrides them automatically.
- The `.env` reader does not support end-of-line comments, but some commented examples in `.env.example` show them (e.g. `ACCOUNT_SETUP_TOKEN_TTL_HOURS=48 # ...`). Remove the trailing comment if you enable such a line.
- The original README says backend tests can run on SQLite via another settings module; no such module exists, so PostgreSQL is needed.
- `backend/checklist/management/commands/backup.py` refers to a `DOCKER_DEPLOY.md` file that is not in the project.
- The Docker files use `version: "3.8"`, which newer Docker Compose versions ignore with a harmless warning.

---

## 18. Fixes made to the application (this version)

These problems were found by running the application on a real PostgreSQL database and fixed with the smallest possible changes. Each has an automated test.

| # | Symptom you would see | Cause | Fix (file) |
|---|---|---|---|
| 1 | **"Server error (500)"** when activating a pending user; no e-mail ever sent | PostgreSQL does not allow locking a row together with a joined, possibly empty table (`FOR UPDATE cannot be applied to the nullable side of an outer join`) | `backend/checklist/auth_views.py` line 525: `select_for_update(of=('self',))` |
| 2 | **"Cannot reach the API. Start the backend…"** when exporting a PDF/Excel although the backend was running | With no Worker running the report job stayed "queued"; after about 2 minutes the page raised its own timeout error, and the error handler wrongly displayed every such error as a network failure | `frontend/src/api/axios.js`: errors created by the app itself now show their own message. `backend/checklist/jobs.py`: if no Worker answers, the backend builds the report itself instead of leaving it queued |
| 3 | **PDF export fails** for an audit that has no phases/questions yet | The "Risk Heatmap" table was created with zero rows, which the PDF library rejects | `backend/checklist/reporting.py`: shows "No phases are defined for this audit yet." |
| 4 | **Docker: reports and all background jobs never run** ("Cannot reach the API" / endless waiting) | The image's `ENTRYPOINT` ignored the `command:` of the `worker` and `beat` services, so **those two containers started a second web server instead of Celery** (and all three containers raced to run migrations) | `backend/docker-entrypoint.sh`: runs the given command for worker/beat; only the API container migrates |
| 5 | **Docker on Linux: "Permission denied"** for evidence uploads, reports and backups | `./backend/media` and `./backend/backups` are created as `root` by Docker, but the app ran as an unprivileged user | `backend/docker-entrypoint.sh` fixes ownership, then drops root (`setpriv`); `backend/Dockerfile` updated |
| 6 | **Docker: live notifications/session events stall** | nginx buffered the live event stream (`/api/events/`) | `frontend/nginx.conf` and `nginx.tls.conf`: unbuffered location for `/api/events/` |
| 7 | **Docker: `502 Bad Gateway` after the backend container is rebuilt or restarted** | nginx remembered the old IP address of the `api` container | `frontend/nginx.conf` and `nginx.tls.conf`: Docker DNS resolver, re-checked every 10 s; the browser's `Host` port is also preserved |
| 8 | Docker start order | `worker` and `beat` could start before the API had created the database tables | `docker-compose.yml` and `docker-compose.release.yml`: `worker` and `beat` wait for `api` to start |
| 9 | **Docker: `worker` keeps restarting**; log ends with `Redis transport requires redis-py versions 6.1.0 or later. You have 5.0.8` | `kombu` (the Celery messaging library) was not pinned, so a fresh build installed kombu 5.7, which needs a newer `redis` package than the pinned `redis==5.0.8` | `backend/requirements.txt`: added `kombu==5.4.2` (compatible with `celery==5.4.0` and `redis==5.0.8`) |
| 10 | Shield logo appears dark/empty on the phone-size login page | Every logo used the same SVG gradient id; when the hidden desktop copy was declared first, the visible copy pointed at a gradient that is not rendered | `frontend/src/components/Logo.jsx`: unique gradient id per logo (`useId`) |

New tests: `backend/checklist/tests_jobs_fallback.py` (reports without a Worker, failed jobs recorded) and `frontend/src/api/axios-errors.test.js`.

**How the Docker fixes were checked** (Docker Hub was not reachable from the test machine, so images could not be built): the project's own `docker-entrypoint.sh` was started three times as `root` with the same commands compose uses (api: no arguments; worker: `celery -A core worker …`; beat: `celery -A core beat …`) on a fresh PostgreSQL with root-owned `media` and `backups` folders, and the project's own `nginx.conf` plus the production React build was run in front. Through nginx, as a browser would: the app and a client-side route loaded, health and CAPTCHA responded, the live event stream delivered data immediately, a question bank was imported, an audit created, a 6 MB evidence file uploaded and downloaded byte-identical, and **PDF and Excel reports were built by the real Celery worker process** (and not by the backend's own fallback). All processes ran as the unprivileged user. For comparison, the **original** entrypoint given the worker's command started `migrate` + `gunicorn` and no Celery at all.

**If you already run the old version:** replace the project files, then restart. Docker users must rebuild: `docker compose --env-file backend/.env up -d --build` (your database and uploaded evidence are kept). No database change is needed.

---

## 19. Security test (VAPT) remediation — October 2026

An external penetration test of an earlier copy of this application (VAPT_Report_IEC.pdf) reported 18 observations. Each one was **re-tested against the code first**; the real ones were fixed. The full write-up — what was confirmed, what was not, evidence before/after, files changed — is in **`docs/VAPT_Remediation_Report.docx`**. Summary:

| Area | Result |
|---|---|
| Password-reset code returned to anyone who knew an e-mail address (account takeover) | **Confirmed, fixed.** The code goes only to the registered e-mail, is stored hashed, and is never returned. |
| Login errors revealed which users exist, their status and remaining attempts | **Confirmed, fixed.** One identical message for every failure; temporary blocks behave identically for real and unknown names. |
| No rate limiting; CAPTCHA reusable; login CSRF | **Confirmed, fixed.** Per-IP and per-user limits (HTTP 429), single-use CAPTCHA, CSRF token required on login. |
| `/api/health/` details; `Secure` cookie flag; extra fields in login response | **Confirmed, fixed.** |
| Source maps, `X-Powered-By: Express`, no CSP, dev-server assets | **Valid for `npm start` and for the default production build (source maps).** Production build now ships no source maps; dev server hardened. **Do not expose `npm start`/`DEBUG=1` servers on a network.** |
| HSTS `max-age=1800`; exposed backend port | **Not produced by this project** (it sends 31536000; Docker publishes the API on 127.0.0.1 only) — check the test environment. |
| Viewer sees Admin/Auditor URLs | **Not an authorization flaw:** 139 route/method calls as Viewer were all refused by the backend. A regression test now checks this. |

**Also updated in the same change (not in the VAPT report, found while validating):**
- Python packages: Django 4.2.7 (end of life, 85 known advisories), DRF 3.14.0 and cryptography 47.0.0 were replaced by **Django 5.2.18 LTS, DRF 3.18.3, cryptography 50.0.2** (all pinned in `backend/requirements.txt`; `pip-audit` reports no known vulnerabilities). All 171 backend tests and the end-to-end checks pass on the new versions.
- Frontend: **jsPDF 2.x → 4.2.1** (critical/high advisories; only basic text/rectangle calls are used). Still open and documented in the report: `xlsx` 0.18.5 (the fixed release is not published on npm) and `react-router-dom` 6.x (fix is the v7 major upgrade), plus build-tool advisories in `react-scripts` that never reach the browser.

**What changes for you after updating**
- Docker: `docker compose --env-file backend/.env up -d --build` (migration `0029` runs automatically).
- A reset code requested before the update stops working; request a new one. Reset codes are never shown on screen: they arrive by e-mail (development with the console mail backend: printed in the backend log).
- Anything that calls `/api/login/` outside the web page (scripts, scanners) must first call `GET /api/csrf/` and then send JSON with the `X-CSRFToken` header, and a fresh CAPTCHA for every attempt.
- `/api/health/` returns only `{"status":"ok"}` to anonymous callers.
- Optional new settings: Section 4.5, "Rate limits".
