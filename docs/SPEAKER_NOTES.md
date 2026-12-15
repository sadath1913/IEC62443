# ICAT — IEC 62443 Audit & Checklist Tool: Speaker Notes

Target length: about 35–40 minutes plus Q&A (the demo is the flexible part). Each section has a suggested time, what to say, and what to show. Text in *italics* is a cue to you, not something to read aloud.

---

## 1. Opening — the problem (2 min)

**Say:**
- "IEC 62443 audits are usually run in spreadsheets: one workbook per site, evidence in shared folders, findings in email. Nothing links an answer to its evidence, nobody can see who changed what, and consolidating across sites is manual."
- "ICAT is a web application that puts the whole audit lifecycle in one place: question banks, answers, evidence, findings, remediation, reports, and a complete audit trail."
- "Three things I want you to take away: it is **structured** (the standard is modelled in data, not hard-coded), **traceable** (every action and every evidence version is recorded), and **secured** (it has been through an external penetration test and the findings were fixed)."

---

## 2. What the application does, in one slide (2 min)

**Say:** "End to end, an audit goes through six steps."
1. **Set up:** companies, sites/assets, zones and conduits.
2. **Choose a standard:** a checklist type such as 2-1, 2-4, 3-3 or 4-1, loaded from an Excel question bank.
3. **Run the audit:** answer each question Yes / Partially / No / N/A and attach evidence.
4. **Assess:** compliance %, and optionally Maturity Level (ML) and Security Level (SL).
5. **Act:** findings and remediation actions with owners.
6. **Report:** PDF/Excel reports, a consolidated cross-audit report, and archive as a read-only record.

*Show: Dashboard as the visual for this slide.*

---

## 3. Users and roles (3 min)

**Say:**
- Three roles: **Admin**, **Auditor**, **Viewer**.
  - **Admin:** users, companies, question-bank/type builder, security policy, activity log, backups.
  - **Auditor:** creates and runs audits, uploads evidence, records findings.
  - **Viewer:** read-only access to audits they are permitted to see.
- Roles are enforced **on the server**, not only by hiding menus. During the security test we replayed 139 route/method combinations as a Viewer and the backend refused all of them. That is now a regression test.
- Per-audit permissions: access can also be granted per audit, so an auditor only sees the engagements they are assigned to.
- Onboarding: users self-register, an Admin approves, and the user receives an activation e-mail to set their own password. Admins can also set one directly if e-mail is not available.
- There is always at least one Admin: the system refuses to delete, disable or demote the last active one.

*Show: User Management page, the pending-approval list.*

---

## 4. Walkthrough of an audit (10–12 min, live demo)

**Suggested demo path.** Practise this once beforehand with sample data loaded.

1. **Login** (30 s). Point out the CAPTCHA, the single generic error message, and optional two-factor sign-in. "We'll come back to why in the security section."
2. **Dashboard** (1 min). Role-aware overview: audits in progress, compliance, open findings, recent activity. First-time users get an optional guided tour (Help → Take the tour).
3. **Company and assets** (1 min). Companies hold sites, assets and zones. Zones and conduits matter later for Security Level.
4. **Start an audit** (1 min). Select company → select standard (type/subtype) → audit details. The audit copies the question bank, so later template edits don't silently change a finished audit.
5. **Questions page** (3 min). This is the core screen.
   - Questions are grouped by phase and requirement.
   - Answer Yes / Partially / No / N/A. N/A requires a justification.
   - Attach **evidence**. Re-uploading the same file name creates a **new version**; old versions are kept. Open the history (🕓) to show who uploaded what and when.
   - **Map one evidence file to several questions** without duplicating it.
   - Evidence files are **encrypted at rest**.
6. **Audit summary** (1 min). Compliance score, progress per phase, gaps.
7. **Findings and remediation** (2 min). Generate findings from non-compliant answers, edit them, add remediation actions with owner and due date. A cross-audit **Tracker** shows all open actions.
8. **Report** (1 min). Generate the PDF/Excel report. It runs as a **background job**, so the UI stays responsive on large audits. Download from the jobs list.
9. **Archive** (30 s). Finalising requires the scope to link at least one requirement; archiving makes the audit a read-only historical record.

**Key line while demoing:** "Everything I just did is in the audit trail, with who, what and when."

---

## 5. How scoring works (4 min)

**Compliance %**
- Yes = 1.0, Partially = 0.5, No = 0, unanswered = 0, N/A excluded.
- Weighted by each question's weightage.
- One calculation feeds the UI, PDF and Excel. They are built from a single report-data function, so the numbers cannot disagree between formats.

**Maturity Level (ML), optional per standard, aimed at process standards (2-1, 2-4, 4-1)**
- Scale 0–4: Not addressed · Initial · Managed · Defined/Practiced · Improving.
- Set by the **assessor** per requirement. It is not auto-derived.
- **Evidence-gated:** ML2 needs a procedure, ML3 adds an operating record, ML4 adds a metric or improvement artefact. A procedure filed against an ML3 claim is the classic downgrade reason.
- The gate can be overridden only by an Admin or the audit owner, with a written reason, and the override is flagged in the report.
- Aggregation is not a single average. For 2-4-style standards the headline is the **lowest** ML across applicable requirements, mirroring certificate wording.
- ML never feeds compliance %. They measure different things.

**Security Level (SL), optional, aimed at technical standards (3-2, 3-3, 4-2)**
- A vector over the seven Foundational Requirements (IAC, UC, SI, DC, RDF, TRE, RA), values 0–4, per **zone or conduit**.
- SL-T is the target, SL-A is the achieved level. For each FR, SL-A is the highest level *s* where every requirement with minimum SL ≤ *s* is fully met.
- Gap = SL-T − SL-A. The report lists the **blocking requirements**, so the gap is actionable.
- The requirement-to-minimum-SL table comes from the Excel import (from your licensed standard), never hard-coded.

*If asked why two scales:* "ML measures how well a process is established. SL measures the strength of technical protection. Merging them would mislead."

---

## 6. Question banks and the type builder (3 min)

**Say:**
- Standards are **data, not code**. Admins import a question bank from Excel (three templates ship with the project: 2-1 audit questions, the OT audit questionnaire, and a 3-3 SL template) or build one in the **Type Builder**.
- Structure: Type group → Subtype → Phases → Requirements → Questions.
- Per-standard feature toggles: evidence upload, evidence versioning, ML, SL. Turn on only what the engagement needs.
- Large imports run as background jobs.
- Benefit: when a new edition of a standard appears, you import a new bank. No software release.

*Show: Type Builder, the import screen.*

---

## 7. Security (5 min)

*This section matters most to a professional audience. Slow down.*

**Authentication**
- Passwords hashed with **Argon2id** (bcrypt fallback), with a configurable password policy and password history.
- **Optional two-factor authentication**, with Admin reset.
- **Account lockout** after 5 failed attempts. Lockout duration is Admin-configurable.
- **Sliding idle timeout** (default 30 minutes), with an on-screen warning before it expires.
- Real-time forced logout when an account is disabled or its password is reset.

**Application**
- CSRF protection, HTTP-only and Secure session cookies, HSTS, rate limiting on unauthenticated endpoints (HTTP 429), single-use CAPTCHA.
- Evidence encrypted at rest with a key held outside the database.
- Append-only audit activity log and authentication log (Admin-only).

**External penetration test (VAPT)**
- An external test of an earlier version reported 18 observations. We **re-tested every one against the code** before acting.
- **Confirmed and fixed:** password-reset code returned to anyone who knew an e-mail address (account takeover); login messages revealing which users exist; no rate limiting; reusable CAPTCHA; login CSRF; health endpoint detail.
- **Not confirmed:** "Viewer can access Admin pages" was a UI visibility issue, not an authorization flaw. The backend refused every call.
- **Also done:** upgraded Django 4.2 (end of life) to 5.2 LTS, DRF and cryptography to current versions. `pip-audit` reports no known vulnerabilities. jsPDF upgraded.
- **Be upfront about what is open:** `xlsx` 0.18.5 (the fixed release isn't on npm), `react-router-dom` v6 (fix needs the v7 major upgrade), and build-tool advisories that don't reach the browser. These are documented in the remediation report.
- Deployment caution: never expose the dev server (`npm start`) or `DEBUG=1` on a network.

---

## 8. Architecture and deployment (4 min)

**Say:** "It's a conventional, maintainable stack."

| Layer | Technology |
|---|---|
| Frontend | React 18, React Router, Tailwind CSS, axios; dark/light theme |
| API | Django 5.2 + Django REST Framework, served by gunicorn |
| Database | PostgreSQL (the only supported database) |
| Cache / broker | Redis |
| Background work | Celery worker + beat (reports, imports, recalculation, evidence processing, backups, notifications) |
| Real-time | Server-sent events for account notices |
| Reporting | ReportLab (PDF), openpyxl (Excel) |

- **Docker Compose** brings up six containers: postgres, redis, api, worker, beat, frontend (nginx).
- A TLS override adds HTTPS with TLS 1.2 refused and HSTS. A self-signed certificate script is included for internal use.
- **Offline bundle script**: useful for air-gapped OT environments, which is where many of these audits happen.
- **Backup and restore** are built-in management commands (`backup`, `restore`), with backup status visible to Admins.
- Health endpoint for monitoring.
- ~13,000 lines of backend Python, with a backend test suite (171 tests at the last full run) and frontend tests covering the help system and key pages.

*Show a simple diagram: Browser → nginx (TLS) → Django API → PostgreSQL / Redis ← Celery worker.*

---

## 9. Quality and traceability (2 min)

- `docs/REQUIREMENTS_TRACEABILITY.md` maps requirements to implementation and tests.
- In-app help is **tested against the server**: a test fails if the level names, evidence gate or FR names in the help text drift from the scoring code.
- Documentation set: deployment guide, local HTTPS guide, account activation, ML/SL method, developer notes, and the VAPT remediation report.

---

## 10. Limitations and roadmap (2 min)

*Say these before someone asks. It builds trust.*
- Question-bank content and the SL/ML plain-language guidance are **summaries written for this tool, not text from IEC 62443**. They should be checked against your licensed copy before use in client reports. The SR/RE minimum-SL table must come from your licensed standard through import.
- Known open dependency advisories (see Section 7).
- The ML/SL assessment features are off by default and enabled per standard. *(Before presenting, confirm which standards you have enabled them for in your demo data. The code comments describe ML/SL as both "retired" and "re-enabled" in different places, and the ML/SL method document still says SL is "Phase 2, not implemented". Check the live behaviour and describe it as you see it.)*
- Default deployment uses a self-signed certificate. Production should use a CA-issued one.
- Candidates for next steps: SSO/SAML integration, e-mail notification for due remediation actions, trend dashboards across audits. *(Replace with your real roadmap.)*

---

## 11. Close (1 min)

**Say:** "To summarise: ICAT replaces spreadsheet audits with a structured, evidence-linked, fully traceable workflow. It scores compliance consistently, supports process maturity and technical security levels without confusing them, produces reports from one source of truth, and has been hardened against an external security test. I'd welcome questions, and I can go deeper on any section."

---

## Likely questions and suggested answers

| Question | Answer |
|---|---|
| Does it certify us against IEC 62443? | No. It supports the assessment and records the evidence. Certification is done by an accredited body. |
| Who owns the question content? | You do. Banks are imported from your Excel files. The standards text is licensed separately. |
| Can an auditor alter evidence after the fact? | Not silently. Re-uploads create new versions, old versions are preserved, and every change is logged with user and time. |
| What happens to a finished audit? | Archive it: it becomes read-only and cannot be modified or deleted. |
| Can it run in an air-gapped plant network? | Yes. All dependencies are self-hosted. An offline bundle script is provided. E-mail is optional (setup links can be copied from the log, or Admins can set passwords directly). |
| How do we back it up? | `manage.py backup` and `restore` commands; backups include data and are visible in the Admin status page. Evidence is encrypted, so keep `EVIDENCE_ENCRYPTION_KEY` safe. Without it, evidence cannot be decrypted. |
| What if two people edit the same audit? | Permissions are per audit and changes are recorded in the revision history and activity log. *(If pressed on simultaneous edits, say you will confirm the exact conflict behaviour.)* |
| How was it security tested? | External VAPT, 18 observations, each re-verified, real ones fixed, dependency upgrades, regression tests added. Details are in the remediation report. |
| Is the tool itself IEC 62443 compliant? | Do not claim this. Say that it implements controls aligned with common secure-development practice (authentication, lockout, audit logging, encryption), and that a formal assessment of the tool itself has not been done. |

---

## Pre-presentation checklist

- [ ] Start the stack and confirm all six containers are healthy.
- [ ] Create an Admin, an Auditor and a Viewer account for the demo (the Viewer shows role enforcement).
- [ ] Import one question bank and complete about 70% of an audit, so the summary and findings pages have content.
- [ ] Upload evidence, then re-upload to create a second version for the history demo.
- [ ] Pre-generate one PDF report as a fallback in case the worker is slow.
- [ ] Turn on ML and/or SL for the demo standard if you plan to show them.
- [ ] Keep `docs/VAPT_Remediation_Report.docx` open or printed for security questions.
- [ ] Remove or replace anything in the demo data that is real client information.
