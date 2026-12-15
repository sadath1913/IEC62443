# Account activation and first-password setup

Nobody ever receives a password by e-mail, and administrators never see one. A new account is activated like this:

1. **Register** — the user submits the registration form. The account is created *inactive*, status **Pending**, with an unusable password.
   Signing in (by username *or* e-mail) is refused until an administrator acts.
2. **Activate** — in **User Management** an administrator clicks **Activate account** (or switches a pending user to Active in Edit). Only Admins can do this.
   The account becomes active and approved; its role is the one chosen.
3. **E-mail** — a message "Your Account Has Been Activated" is sent to the **registered** address with a button/link
   `https://<APP_BASE_URL>/setup-account#token=…`.
   * The token is 256-bit random, **stored only as a SHA-256 hash**, single-use and valid for `ACCOUNT_SETUP_TOKEN_TTL_HOURS` (default 48).
   * It lives in the URL *fragment*, so it is not sent in requests, access logs or Referer headers; the page removes it from the address bar immediately.
4. **Choose a password** — the setup page checks the link, enforces the password policy (≥ 12 characters, 3 of 4 character classes, no personal data, no reuse),
   stores only the password hash, and burns the link. A wrong/weak password does **not** use up the link.
5. **Sign in** with the username or the e-mail address and the new password.

## When something goes wrong
| Situation | What happens |
|---|---|
| E-mail cannot be delivered | The admin sees a red message with the reason; the account stays *Approved — Setup email failed*. Fix SMTP, then click **Resend setup email**. |
| User lost / ignored the e-mail, or the link expired | **Resend setup email** issues a new link and invalidates all older ones. |
| Double-click / repeated resend | One e-mail per `SETUP_EMAIL_COOLDOWN_SECONDS` (60 s) per user (HTTP 429 with the remaining seconds); a second *Activate* on an approved account is refused (409). |
| Link opened twice / expired / for a disabled account | Rejected with a generic message; no information about the account is revealed. |
| Brute force | The setup endpoints allow 20 requests / 10 min / IP. |
| Admin uses the user *Edit* form and types a password for the user | That is the existing admin-set-password feature: the account is approved without a setup e-mail. |

## Configuration (`backend/.env`)
| Variable | Meaning |
|---|---|
| `APP_BASE_URL` | Public address recipients open, e.g. `https://192.168.1.20:3000` (LAN) or your domain. Used for all e-mailed links. **Must not be localhost** unless everyone uses the same computer — the admin screen warns if it is, or if it is not https. (`FRONTEND_URL` is an alias.) |
| `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USE_TLS`/`EMAIL_USE_SSL`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, `DEFAULT_FROM_EMAIL` | SMTP relay. `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL` are accepted aliases. |
| `ACCOUNT_SETUP_TOKEN_TTL_HOURS`, `SETUP_EMAIL_COOLDOWN_SECONDS`, `APP_NAME` | Link lifetime, resend throttle, name in the e-mail. |

If no SMTP host is configured in development, mail is printed to the Django console instead (the admin screen then reports "sent", because the dev backend accepted it).
Check real delivery with `python manage.py email_check --to you@example.com --send`.
Passwords, tokens and SMTP credentials are never written to the logs.
