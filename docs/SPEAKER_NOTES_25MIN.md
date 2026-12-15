# ICAT: IEC 62443 Audit & Checklist Tool — 25-Minute Session Notes

**Shape of the session:** whole-application overview, with the **Dashboard** explained item by item, and **Conduct Audit** shown using **IEC 62443-2-4** (module: *Solution Staffing*, four questions). Q&A comes after the 25 minutes.

Text in *italics* is a cue to you, not something to read aloud. **[Skip if late]** marks what you can drop.

| # | Section | Min | Clock (start → end) |
|---|---|---|---|
| 1 | Opening: the problem and what ICAT does | 2 | 0:00 → 2:00 |
| 2 | **Dashboard, item by item** | 4.5 | 2:00 → 6:30 |
| 3 | Users and roles | 1.5 | 6:30 → 8:00 |
| 4 | **Conduct Audit with IEC 62443-2-4** | 9.5 | 8:00 → 17:30 |
| 5 | After the answers: scoring, findings, zones, reports | 3 | 17:30 → 20:30 |
| 6 | Type Builder and question banks | 1.5 | 20:30 → 22:00 |
| 7 | Security | 2 | 22:00 → 24:00 |
| 8 | Close | 1 | 24:00 → 25:00 |

Practise once with sample data loaded. Sections 2 and 4 are live demos. Sections 3 and 5–7 can be spoken over the same screens.

---

## 1. Opening: the problem and what ICAT does (2 min)

**Say:**
- "IEC 62443 audits usually live in spreadsheets: one workbook per site, evidence in shared folders, findings in e-mail. Nothing links an answer to its evidence, and consolidating across sites is manual."
- "ICAT puts the whole audit in one place: question banks, answers, evidence, findings, remediation, reports and a full audit trail."
- "Today I'll show the application end to end, then go deep on one standard, **IEC 62443-2-4**, and one module of it."
- "Two standards are loaded in this installation: **2-1** (for asset owners) and **2-4** (for service providers). I'll use 2-4."

**Three takeaways:** it is **structured** (the standard is data, not code), **traceable** (every action and evidence version is logged), **secured** (external penetration test, findings fixed).

---

## 2. The Dashboard, item by item (4.5 min)

*Show the Dashboard, logged in as Admin. Move top to bottom. Spend about 20 seconds per item.*

**Header and top bar**
- **"Overview / Dashboard" title and date:** the landing page after login. The date is today's date.
- **Navbar, top right (user chip):** shows who is logged in, with initials, role and an online dot. The padlock opens account security (two-factor setup). The arrow logs out.
- **Light/dark theme toggle:** per-user display preference.
- **Consolidated report (Excel / PDF)** *(Admin and Auditor only)*: one compliance report across all facilities currently shown. It respects the filters.
- **Customise dashboard:** each user can hide or show sections. The choice is remembered in the browser.

**Filters row**
- Filter by **Standard, Site, System, Owner, Audit cycle, Business unit**. Every card and table below recalculates. **Clear filters** resets them.

**Key figures** (five cards)
- **Overall compliance score** (blue card): the average compliance across the audits in view. Yes = 1, Partially = 0.5, No = 0, N/A excluded.
- **Total Audits:** all audits you can see.
- **In Progress:** started, not finalised.
- **Completed:** finalised audits.
- **Logged in as:** your name and role.

**Findings & remediation** (three clickable cards, each opens the Tracker)
- **Open findings:** gaps found and not yet closed.
- **Overdue remediation:** corrective actions past their due date. The number turns red when it matters.
- **Archived audits:** finished audits locked as read-only records.

**Improvement across audit cycles**
- Bar chart per facility and standard, comparing compliance cycle over cycle, with the change in points (▲ better, ▼ worse). It needs at least two audits of the same facility and standard in different cycles. *"This is how you show a client they improved from 2025 to 2026."*

**Compliance status breakdown**
- A table you can regroup by **Standard, Site, System, Owner, Audit cycle or Business unit**. Columns: Audits, Completed, Average compliance, Non-compliant answers, Open findings, Critical/High findings, Overdue actions. *"Pick 'Site' and you immediately see which plant is weakest."*

**Administration** *(Admin only)*
- Four counters: **Audits (all), Companies, Users, Jobs running** (background reports and imports in progress).

**Maturity (ML-enabled audits)** and **Security Level (SL audits)** *[Skip if late]*
- Appear only when an audit uses them. Maturity cards show the weakest-link ML (0–4) and how many requirements are below target. SL cards show the lowest achieved level per zone and a **Meets SL-T / Below SL-T** badge.

**Main cards**
- **Audit Guide:** a 10-step in-app guide for new users.
- **Conduct Audit** *(Admin and Auditor)*: start a new audit. *This is where we go next.*
- **View Audits:** browse and search audits.
- **Company-wise Audit List:** pick a company, see all its audits.

**Admin cards** *(Admin only)*
- **Create Checklist / Edit Checklist:** the Type Builder.
- **User Management:** create users, roles, approvals.
- **Activity Log:** who did what and when, plus login history.
- **Security Policy:** password expiry, lockout, timeouts, backup status.

*A Viewer sees the same page without the create, export and admin items, with a blue "read-only" banner. This leads straight into roles.*

---

## 3. Users and roles (1.5 min)

**Say:**
- "Three roles: **Admin** (users, standards, policy, log), **Auditor** (runs audits, uploads evidence, records findings), **Client / Viewer** (read-only)."
- "Roles are enforced **on the server**, not only by hiding menus. In the security test we replayed 139 route and method combinations as a Viewer and every one was refused."
- "Access can also be granted per audit. Users register, an Admin approves, and the user sets their own password from an activation e-mail. There is always at least one active Admin."

*Show: User Management, the pending-approval list. [Skip if late: keep to the three roles in one sentence.]*

---

## 4. Conduct Audit with IEC 62443-2-4 (9.5 min)

### 4a. What IEC 62443-2-4 is (2 min)
**Say:**
- "IEC 62443 is the family of standards for security of industrial automation and control systems (IACS). Different parts address different people."
- "**2-1** is for the **asset owner**: the plant operator's own security programme. **2-4** is for the **service provider**: the integrator or maintenance company that designs, installs and supports the automation solution. If you are an asset owner buying from an integrator, 2-4 is how you check that the integrator is doing security properly."
- "2-4 is organised into **modules** (in the file, the *Summary/Function*). Our bank has 14: Solution staffing, Assurance, Solution hardening, Network security, Data protection, Wireless, SIS, Configuration management, Remote access, Event management, Account management, Malware protection, Patch management, and Backup / restore."
- "Each module holds numbered **requirements**, for example **SP.01.01**. Each has a **Basic Requirement (BR)**, and some have **Requirement Enhancements (RE)** that raise the bar, for example for subcontractors."
- "In ICAT, 2-4 is a *type group → subtype → phases (modules) → requirements → questions*. Our 2-4 bank has about 238 questions. You can audit one module or the whole standard."

### 4b. Start the audit (1.5 min) *(live)*
1. Dashboard → **Conduct Audit**.
2. Select the **company** (or create one). *Companies hold sites, assets and zones.*
3. Select the standard: **IEC 62443-2-4**.
4. Enter title and date. Site, system, business unit and audit cycle are optional tags that feed the dashboard filters.
5. **Start.** *"The audit takes a copy of the question bank, so later edits to the template never change a finished audit."*

### 4c. The module: Solution staffing (1.5 min)
**Say:**
- "Solution staffing is about **the people**. Before a service provider touches an automation solution, can it show that the right people are assigned, informed, vetted and accountable?"
- "It has seven requirements, SP.01.01 to SP.01.07, and 35 questions with their enhancements. In short: inform the asset owner and assign personnel; know the owner's security requirements; protect the owner's data; vet personnel; assign security contacts and leads; and tell the owner when new people need access."
- "I'll show four questions from SP.01.01."

### 4d. Four questions from SP.01.01 (4 min) *(live: open the Solution staffing phase)*

*For each: read the question, say what the auditor wants to see, show the answer buttons and evidence upload.*

| # | Question (SP.01.01, Basic Requirement) | What it means | Evidence to ask for |
|---|---|---|---|
| 1 | "Does the service provider have a documented process to inform asset owners and assign personnel to automation solutions?" | There is a written procedure for telling the customer who is working on their system and who is assigned. | **Process documentation** |
| 2 | "Does the personnel assignment process include a verification step to ensure assigned individuals are adequately informed?" | Someone checks that a person has been briefed before being put on the job. | **Verification records** |
| 3 | "Does personnel training content for automation solutions cover IEC 62443-2-4 topics?" | Staff are trained on the security requirements, not only technical skills. | **Training materials** |
| 4 | "Do service provider personnel formally accept responsibility for adhering to the security aspects they've been informed about?" | Staff sign up to the rules. It is not just assumed. | **Signed acknowledgements** |

**Show while answering these:**
- **Answer buttons:** Yes, Partially, No, N/A. *"Partially is honest and useful, for example a process exists but verification is informal."* N/A needs a justification.
- **Guidance text** under each question says what a good answer looks like.
- **Comments box:** the auditor's reasoning.
- **Evidence upload:** attach the file. Re-uploading the same name creates a **new version**, and the old one stays. Open the history (🕓) to show who uploaded what and when. One file can be **mapped to several questions** without duplicating it. Files are **encrypted at rest**.
- *Illustrative example: Q1 Yes with the procedure attached; Q2 Partially (verification is verbal, no record); Q3 Yes; Q4 No. That produces a finding.*

**Key line:** "Everything I just did is recorded in the audit trail with who, what and when."

### 4e. Why the evidence column matters (0.5 min)
- "In the standard's logic, a documented process is the baseline. A signed record or a training log shows it actually happens. That is why each question names its evidence."

---

## 5. After the answers: scoring, findings, zones, reports (3 min)

**Scoring**
- **Compliance %:** Yes 1, Partially 0.5, No 0, N/A excluded, weighted per question. The UI, PDF and Excel all come from one calculation, so the numbers cannot disagree.
- **Maturity (ML 0–4)**, optional, suited to process standards such as 2-4: set by the assessor per requirement and **evidence-gated** (a procedure alone cannot support ML3). The headline is the **lowest** ML across requirements, like certificate wording.
- **Security Level (SL)**, optional, for technical standards: a vector over seven Foundational Requirements per **zone or conduit**, with target (SL-T), achieved (SL-A) and the blocking requirements listed.
- *"They measure different things, so they are kept separate."*

**Findings and remediation**
- Findings are generated from non-compliant answers, with **severity**, **status** and linked **remediation actions** (owner, due date). The cross-audit **Tracker** lists all open actions. Our "No" on Q4 becomes a finding here.

**Reports** *(show the Audit Summary)*
- Overall result, module-wise findings and gaps. Print, or export to **PDF** or **Excel**. Reports run as background jobs. **Finalise** the audit, then **Archive** it as a read-only record.

---

## 6. Type Builder and question banks (1.5 min)

**Say:**
- "Standards are **data, not code**. Admins import a bank from Excel, or build one in the Type Builder: *type → subtype → phases → requirements → questions*."
- "Per question you choose features such as evidence upload, maturity level and security level."
- "When a new edition of a standard appears, you import a new bank. No software release."

*Show: Create/Edit Checklist, the import screen. [Skip if late.]*

---

## 7. Security (2 min)

- **Sign-in:** strong password policy, optional **two-factor authentication**, **lockout** after repeated failures, **idle-session timeout** with a warning, CAPTCHA, and generic error messages.
- **Data:** evidence is **encrypted at rest**; the activity log is append-only and Admin-only; roles are enforced on the server.
- **Operations:** the Security Policy screen shows **nightly backup status**; backup and restore are built in.
- **Testing:** an **external penetration test** found 18 observations. We re-checked each, fixed the real ones, and added regression tests.
- *Be upfront: a few dependency advisories remain open and are documented. [Skip if late: keep to the first three bullets.]*

---

## 8. Close (1 min)

**Say:** "ICAT replaces spreadsheet audits with a structured, evidence-linked, traceable workflow. We saw the dashboard, how an audit is run against **IEC 62443-2-4** through the *Solution staffing* module, how answers become scores, findings and reports, and how it is secured. Happy to take questions, and to go deeper on any module."

---

## Likely questions

| Question | Answer |
|---|---|
| Does it certify us against IEC 62443? | No. It supports the assessment and records evidence. Certification is by an accredited body. |
| Who owns the question content? | You do. Banks come from your Excel files, and the standard's text is licensed separately. The guidance text is written for this tool, so check it against your licensed copy. |
| Can an auditor change evidence afterwards? | Not silently. Re-uploads are new versions, old versions are kept, and every change is logged. |
| What happens to a finished audit? | Archive it: it becomes read-only and cannot be deleted. |
| Can it run in an air-gapped plant? | Yes. Dependencies are self-hosted, and an offline bundle script is provided. |
| Is the tool itself IEC 62443 compliant? | Do not claim that. It implements aligned controls (authentication, lockout, logging, encryption). A formal assessment of the tool has not been done. |

## Before you present

- [ ] Start the stack. Log in as Admin, and have a Viewer account ready to show the read-only dashboard.
- [ ] Load sample data so the dashboard cards, trend chart and breakdown table are not empty. The trend chart needs two audits of the same facility and standard in different cycles.
- [ ] Create a 2-4 audit with the **Solution staffing** phase ready. Pre-fill answers for a second, finished audit to show the summary, findings and report.
- [ ] Have one evidence file ready to upload, and upload a second version for the history view.
- [ ] Pre-generate one PDF report as a fallback in case the worker is slow.
- [ ] Remove any real client data from the demo.
- [ ] Time one full run-through. Aim to finish at 24 minutes.
