# Running ICAT locally over HTTPS (development)

> **Scope:** this is for *local development* on `https://localhost:3000`.
> It is **not** a production deployment. For production TLS see `docs/DEPLOYMENT.md`
> (`docker-compose.tls.yml`, TLS 1.3, real certificate, `SECURE_SSL=1`).

## How it works
```
Browser ──TLS 1.3──▶ React dev server  https://localhost:3000   (mkcert certificate)
                         │  /api  /media   (src/setupProxy.js, loopback only)
                         ▼
                     Django runserver  http://127.0.0.1:8000     (no TLS needed on loopback)
```
The browser only ever talks to the HTTPS dev server, so there is **no mixed content, no CORS preflight**, and the
session/CSRF cookies are `Secure` + same-origin. The live-update channel (`/api/events/`) is Server-Sent Events over the
same HTTPS connection (no WebSockets are used).

## Prerequisites (all platforms)
Node.js ≥ 18, Python ≥ 3.10, PostgreSQL + Redis (see README §1–2), and **mkcert**:

| OS | Install mkcert |
|---|---|
| Windows | `winget install FiloSottile.mkcert` (or `choco install mkcert` / `scoop install mkcert`) |
| macOS | `brew install mkcert nss` |
| Linux | Debian/Ubuntu: `sudo apt install libnss3-tools mkcert` · Fedora: `sudo dnf install nss-tools mkcert` · Arch: `sudo pacman -S nss mkcert` — or a binary from https://github.com/FiloSottile/mkcert/releases |

## Steps
```bash
# 1) Backend (terminal 1) — enable Secure cookies + https origins for dev
cd backend
#   in backend/.env add:  DEV_HTTPS=1
python manage.py migrate
python manage.py runserver 127.0.0.1:8000

# 2) Frontend (terminal 2)
cd frontend
npm install
npm run https:setup      # one-time: installs the mkcert CA into your OS/browser trust stores, creates frontend/.cert/*.pem
npm run dev:https        # → https://localhost:3000
```
`npm run dev:https` runs the certificate setup automatically if `.cert/` is missing. Open **https://localhost:3000**.
Plain HTTP (`npm start`, `http://localhost:3000`) still works if you remove `DEV_HTTPS=1`.

## Verify the certificate is trusted
* The browser shows the padlock with **no warning** (do not click through a warning — that means the CA is not installed).
* `mkcert -CAROOT` prints where the local CA lives; `npm run https:setup -- --force` regenerates the certificate.
* Command line check (no `-k`): `curl -I https://localhost:3000` → `HTTP/1.1 200 OK`.
* **Firefox** (Linux/Windows) uses its own store: install `nss`/`certutil` *before* `mkcert -install`, then restart Firefox.
* **Never commit** `frontend/.cert/`, `*.pem`, `*.key` (already in `.gitignore`).

## Access from other devices on your network (LAN)
```bash
cd frontend
npm run dev:https:lan
```
This (1) finds this computer's LAN IPv4 address(es), (2) makes sure the certificate lists them — regenerating it with mkcert if
your IP changed, (3) binds the dev server to all interfaces, and (4) prints the URLs:
```
  This computer :  https://localhost:3000
  Local network :  https://192.168.1.20:3000
```
**A certificate for `localhost` is not valid for `https://192.168.1.20`** — that is why the IP must be inside the certificate's
Subject Alternative Names (the script does this; `openssl x509 -in frontend/.cert/localhost.pem -noout -ext subjectAltName` shows them).
If your Wi-Fi gives you a new IP, simply run `npm run dev:https:lan` again.

Only the React dev server is reachable from the network. **Django stays on `127.0.0.1:8000`** (the dev server proxies `/api` to it),
so the backend and its debug pages are never exposed. In `backend/.env` set `DEV_HTTPS=1` and
`APP_BASE_URL=https://192.168.1.20:3000` so e-mailed links work on the other devices.

### Firewall — open port 3000 for your private network only
| OS | Command (run as admin) |
|---|---|
| Windows | `netsh advfirewall firewall add rule name="ICAT dev HTTPS" dir=in action=allow protocol=TCP localport=3000 profile=private remoteip=localsubnet` — remove later with `netsh advfirewall firewall delete rule name="ICAT dev HTTPS"` |
| macOS | Allow incoming connections for *node* when prompted (System Settings → Network → Firewall), or add it under Firewall → Options |
| Linux (ufw) | `sudo ufw allow from 192.168.1.0/24 to any port 3000 proto tcp` (use your subnet) |
| Linux (firewalld) | `sudo firewall-cmd --zone=home --add-port=3000/tcp` |

Do not use LAN mode on public Wi-Fi, and stop the server (Ctrl+C) when you are done.

### Make other devices trust the certificate
Trusting the CA on your development computer does **not** make other devices trust it. Copy **only** `frontend/.cert/rootCA.pem`
(the public CA certificate — never the `rootCA-key.pem` that mkcert keeps in `mkcert -CAROOT`) to each device you own, using USB, AirDrop or a
cable-free method you trust, then:

| Device | Steps |
|---|---|
| Windows | Double-click `rootCA.pem` → Install Certificate → Local Machine → *Trusted Root Certification Authorities* (or `certutil -addstore -f ROOT rootCA.pem` in an admin terminal). Restart the browser. |
| macOS | Open the file in Keychain Access → add to *System* → double-click it → Trust → *Always Trust*. |
| Linux | Debian/Ubuntu: copy to `/usr/local/share/ca-certificates/mkcert-rootCA.crt`, run `sudo update-ca-certificates`. Firefox/Chrome (NSS): `certutil -d sql:$HOME/.pki/nssdb -A -t "C,," -n mkcert -i rootCA.pem`. |
| iOS / iPadOS | Send the file to the device and open it → *Settings → Profile Downloaded → Install*. Then **Settings → General → About → Certificate Trust Settings →** enable full trust for the mkcert root. |
| Android | *Settings → Security → Encryption & credentials → Install a certificate → CA certificate*, pick `rootCA.pem`. Chrome trusts user-installed CAs; Firefox for Android needs *Settings → About Firefox* ×5 → *Use third party CA certificates*. |

If a device cannot install a CA (for example a managed phone), do not bypass the warning: use a certificate from a CA that device already
trusts (your organisation's CA, or a real domain name with a public certificate) and pass it with `SSL_CRT_FILE` / `SSL_KEY_FILE`.
Delete the mkcert root from devices when you finish testing. Remember: anyone who obtains `rootCA-key.pem` can mint certificates
your devices will trust — keep it private.

## Troubleshooting
| Symptom | Cause / fix |
|---|---|
| `mkcert is not installed` | Install it (table above), reopen the terminal, re-run `npm run https:setup`. |
| Browser: *NET::ERR_CERT_AUTHORITY_INVALID* | The mkcert CA is not trusted: run `mkcert -install` in an **admin** terminal, restart the browser. |
| `Invalid options object … allowedHosts[0]` | Fixed: the dev proxy now lives in `src/setupProxy.js` (the old `"proxy"` field crashed CRA 5 on machines with no LAN IP). |
| 502 *Cannot reach the backend at http://127.0.0.1:8000* | Start Django first (step 1), or set `API_PROXY_TARGET`. |
| Login loop / "CSRF token" error | Make sure you open **https**://localhost:3000 (not http) when `DEV_HTTPS=1`, and clear old cookies for localhost. |
| `ECONNREFUSED ::1:8000` | Fixed: the proxy targets `127.0.0.1` explicitly (Node ≥ 17 resolves `localhost` to IPv6 first). |
| Other device: *name mismatch / not secure* | The certificate does not list the IP you typed. Run `npm run dev:https:lan` (it regenerates for your current IP) and use exactly the printed URL. |
| Other device cannot connect | Firewall (see above), different Wi-Fi/VLAN or *client isolation* on the router, or the dev server was started without `:lan`. |
| Docker: `exec /app/docker-entrypoint.sh: no such file` | CRLF line endings from a Windows checkout — fixed via `.gitattributes` + a `sed` in the Dockerfile. |
| Port 3000 busy | `PORT=3001 npm run dev:https` (add the new origin to `CORS_ALLOWED_ORIGINS` in `settings.py` if you change the port). |

## Local development vs production
| | Local dev (this document) | Production |
|---|---|---|
| Certificate | mkcert, trusted only on your machine | CA-issued, or your enterprise CA |
| TLS terminates at | React dev server | nginx (`docker-compose.tls.yml`, TLS 1.3 only) |
| Django flags | `DEV_HTTPS=1` (Secure cookies, https origins) | `SECURE_SSL=1` (+ redirect, HSTS), `DEBUG=0`, real `ALLOWED_HOSTS` |
