# Deployment, security hardening and operations

## 1. On-premise / air-gapped (BR-09, NFR-18)
* No runtime internet access is needed: fonts are bundled, there are no CDN calls (CSP forbids external origins).
* On a connected machine: `./scripts/build-offline-bundle.sh` → `icat-offline-bundle.tgz` (all images + compose files + docs).
* On the isolated host: `tar xzf icat-offline-bundle.tgz && cd icat-bundle && ./load-and-start.sh`, then `docker-compose up -d`.

## 2. TLS 1.3 (NFR-12)
```
./scripts/make-selfsigned-cert.sh icat.example.local     # or put your CA cert in certs/server.crt + server.key
# backend/.env:  SECURE_SSL=1
docker-compose -f docker-compose.yml -f docker-compose.tls.yml up -d --build
```
nginx accepts **TLS 1.3 only**, sends HSTS and the CSP/security headers in `frontend/security-headers.conf`.

## 3. Encryption at rest (NFR-12)
| Data | Control |
|---|---|
| Evidence files, MFA secrets | AES-256-GCM in the application (`checklist/crypto.py`). Set `EVIDENCE_ENCRYPTION_KEY` (base64 of 32 bytes) and **back it up with the data** — backups contain encrypted evidence. |
| PostgreSQL data volume | Infrastructure control — enable disk/volume encryption (LUKS, encrypted LVM, cloud-volume encryption) or PostgreSQL TDE. Not done by the app. |
| Backups | Same: store `backups/` on an encrypted volume. |

## 4. Integrity (NFR-13)
SHA-256 is computed at upload and verified on every download. A mismatch (or failed decryption) blocks the download (HTTP 409), marks the file `HASH MISMATCH`, and writes an `evidence.integrity` entry to the audit trail.

## 5. Backup & restore (NFR-15)
* Nightly backup is scheduled by Celery Beat (`BACKUP_CRON`); every run is recorded (`BackupRun`). The Security Policy page shows the rolling 30-day success rate against the 99.9 % target.
* Manual: `python manage.py backup`. Restore: `python manage.py restore backups/icat-backup-<stamp>` (dry-run, verifies SHA-256s) then `--confirm`.
* Restore into an environment that has the same `SECRET_KEY` / `EVIDENCE_ENCRYPTION_KEY`.

## 6. Accounts (NFR-08, NFR-10)
* Passwords: ≥ 12 characters, 3 of 4 character classes, no personal data, last 10 not reusable, 90-day expiry (Admin-adjustable).
* Optional TOTP two-factor authentication per user (lock icon in the navbar). Admins can reset a user's 2FA from User Management.

## 7. What must be verified in *your* environment
VAPT / SAST clearance (NFR-08/09/11), uptime ≥ 99.5 % (NFR-14), page-load < 2 s on your hardware (NFR-05), and DB-volume encryption (NFR-12) cannot be proven from source code alone.
