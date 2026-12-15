/**
 * guidance.js — single source of truth for every help surface in ICAT
 * (level guide modal, tooltips, Audit Guide page, walkthrough, worked examples).
 *
 * The level NAMES, the SL scale and the evidence gate mirror the backend
 * (checklist/maturity.py, checklist/security_levels.py). A backend test
 * (tests_guidance.py) fails if ML_NAMES / ML_GATES drift from the server.
 * Everything else here is explanatory text: it describes how the app works, it
 * is not a substitute for the licensed IEC 62443 documents.
 */

// Machine-readable mirrors of backend constants (kept as strict JSON on ONE line for the consistency test).
export const ML_NAMES = {"0":"Not addressed","1":"Initial","2":"Managed","3":"Defined/Practiced","4":"Improving"};
export const ML_GATES = {"2":["procedure"],"3":["procedure","record"],"4":["procedure","record","metric"]};
export const SL_RANGE = {"min":0,"max":4};

export const EVIDENCE_KINDS = {
  procedure: { label: 'Procedure / policy / training', help: 'Written, approved documents: policies, procedures, standards, training material and attendance.' },
  record:    { label: 'Operating record',               help: 'Proof the process actually runs: logs, completed checklists, tickets, dated approvals, meeting minutes.' },
  metric:    { label: 'Metric / analysis / improvement', help: 'Measurements and what was done with them: KPI reports, trend analysis, review outcomes, changes made as a result.' },
};

/* ───────────────────────────── Maturity Level ───────────────────────────── */
export const ML_INTRO = {
  short: 'Maturity Level (ML) says how well a PROCESS is established — how consistently and systematically the organisation carries out a control. It is scored per requirement, from evidence.',
  long: [
    'Think of it as “how dependable is the way this is done?” — not “how strong is the technology?” (that is Security Level).',
    'Each requirement is scored on its own. A strong requirement next to it never lifts a weak one.',
    'ML describes the situation today (as-is). If a process sits between two levels, record the lower one.',
    'Choose the level the evidence supports. Opinion alone is not enough — the app checks that the right kind of evidence is attached before it lets you claim ML2, ML3 or ML4.',
  ],
};

export const ML_LEVELS = [
  { level: 0, name: 'Not addressed',
    meaning: 'The requirement is not dealt with at all, or there is nothing to show for it.',
    demonstrate: 'Nothing is expected — this level records a gap.',
    evidence: ['No document, record or credible interview answer exists.'],
    evidenceKind: null,
    example: 'Nobody can say who is responsible for reviewing firewall rules, and there is no rule review record anywhere.',
    selectWhen: 'Choose ML0 when you looked for evidence and found none, or the practice does not exist.',
    blockers: 'To reach ML1 the activity must at least be performed, even informally.' },
  { level: 1, name: 'Initial',
    meaning: 'The activity is carried out, but ad hoc: it depends on individuals and is not written down.',
    demonstrate: 'Staff can describe what they do and show it works at least some of the time.',
    evidence: ['Interview or demonstration', 'Isolated examples (an email, a screenshot)'],
    evidenceKind: null,
    example: 'The network engineer reviews firewall rules “when he has time” and can show last month’s change — but there is no procedure or schedule.',
    selectWhen: 'Choose ML1 when the practice exists but is undocumented, informal or person-dependent.',
    blockers: 'To reach ML2 there must be a written, approved procedure (or policy) and trained staff.' },
  { level: 2, name: 'Managed',
    meaning: 'The process is written down, approved and issued, and the people involved have been trained. Whether it is really followed is not yet assessed.',
    demonstrate: 'A current, approved procedure exists and staff know about it.',
    evidence: ['Approved policy / procedure with owner and version', 'Training material or attendance records'],
    evidenceKind: 'procedure',
    example: 'A “Firewall Rule Review” procedure, version 2.1, approved by the OT security manager, with the annual training roster.',
    selectWhen: 'Choose ML2 when the documentation is in place but you have not (or could not) confirm that it is followed in practice.',
    blockers: 'To reach ML3 you need operating records proving the procedure is actually followed, repeatedly.' },
  { level: 3, name: 'Defined/Practiced',
    meaning: 'The documented process is actually carried out, repeatably, and you can prove it with records over time.',
    demonstrate: 'Records show the procedure being followed on schedule and by the right people.',
    evidence: ['Procedure (as for ML2)', 'Operating records: logs, completed checklists, tickets, dated approvals, minutes'],
    evidenceKind: 'record',
    example: 'The last four quarterly firewall rule reviews are signed off in the change system; the sample of changes you checked follows the procedure.',
    selectWhen: 'Choose ML3 when you sampled records and they match the procedure across more than one cycle.',
    blockers: 'To reach ML4 the organisation must measure how well the process works and improve it from those measurements.' },
  { level: 4, name: 'Improving',
    meaning: 'The process is measured, the results are analysed, and the process is improved because of them.',
    demonstrate: 'Metrics exist, are reviewed, and led to documented improvements.',
    evidence: ['Procedure and operating records (as for ML3)', 'Metrics / KPI reports, trend analysis, management review, changes made as a result'],
    evidenceKind: 'metric',
    example: 'Review reports track rules removed per cycle and exceptions older than 90 days; after a trend showed rising exceptions the review frequency and the approval step were changed.',
    selectWhen: 'Choose ML4 only when you can point to both the measurements and the improvement they triggered.',
    blockers: 'This is the top level. Keep the evidence current — maturity is a point-in-time judgement.' },
];

export const ML_SELECTION_STEPS = [
  'Read the requirement and what it expects.',
  'Collect evidence: documents, records, interviews, demonstrations.',
  'Attach it to the requirement and mark its type (Procedure / Operating record / Metric).',
  'Start at ML1 and move up one level at a time — stop at the first level the evidence does not support.',
  'Write the rationale in your own words (it is required) and, if the target is higher, the gap becomes visible on the summary.',
];

/* ───────────────────────────── Security Level ───────────────────────────── */
export const SL_INTRO = {
  short: 'Security Level (SL) describes how strongly the TECHNICAL protection of a zone or conduit resists attack. It is set per zone/conduit as a vector of seven values (FR1–FR7), each 0–4.',
  long: [
    'SL-T (target) is the level the risk assessment says the zone needs. You record it per zone.',
    'SL-A (achieved) is calculated by ICAT from your answers to the technical requirements — you do not type it in.',
    'SL-C (capability) is what a product or system is declared able to deliver (optional, for comparison).',
    'The gap is SL-T minus SL-A for each FR. A positive gap is a shortfall; the blocking requirements are listed so you know what to fix.',
    'A higher maturity does not automatically mean a higher security level: ML is about the process, SL about the technical protection.',
  ],
  howCalculated: 'For each FR, level n is achieved when every requirement that applies from level n downwards is fully met (Yes). Partially, No or unanswered count as not met; N/A is excluded. SL-A is the highest level reached without a break, and never higher than the highest level defined by the requirements loaded for that FR.',
};

export const SL_LEVELS = [
  { level: 0, name: 'No specific protection / not assessed',
    meaning: 'No target or no protection is claimed for this foundational requirement.',
    threat: 'Not defined',
    selectWhen: 'Use 0 (or leave the FR blank) only where the risk assessment says no protection is required, or the FR is out of scope.',
    evidence: ['Risk assessment showing the FR is out of scope'],
    consider: 'Blank means “no target set” and is not scored; 0 is an explicit decision — document why.' },
  { level: 1, name: 'SL 1',
    meaning: 'Protection against casual or coincidental violation (mistakes, accidents, unintentional misuse).',
    threat: 'Casual / coincidental',
    selectWhen: 'Low-consequence zones where the realistic risk is accidental misuse.',
    evidence: ['Configuration showing basic controls are enabled', 'Procedures that prevent common operator mistakes'],
    consider: 'Does not stop a determined person.' },
  { level: 2, name: 'SL 2',
    meaning: 'Protection against intentional violation using simple means, few resources, general skills and low motivation.',
    threat: 'Intentional — simple means',
    selectWhen: 'Typical for many production zones facing opportunistic attackers.',
    evidence: ['Configurations and settings exports', 'Access / audit logs', 'Test or scan results'],
    consider: 'Often the starting baseline when a risk assessment has not asked for more.' },
  { level: 3, name: 'SL 3',
    meaning: 'Protection against intentional violation using sophisticated means, moderate resources, control-system-specific skills and moderate motivation.',
    threat: 'Intentional — sophisticated means',
    selectWhen: 'Zones whose compromise has serious safety, environmental or major business impact.',
    evidence: ['Hardened-configuration evidence', 'Penetration test or technical verification results', 'Monitoring and alert records'],
    consider: 'Needs stronger, independently verifiable controls; plan time and cost accordingly.' },
  { level: 4, name: 'SL 4',
    meaning: 'Protection against intentional violation using sophisticated means, extended resources, control-system-specific skills and high motivation.',
    threat: 'Intentional — extended resources',
    selectWhen: 'The most critical zones, usually decided by regulators or a formal risk assessment.',
    evidence: ['Independent assessment or certification', 'Continuous monitoring evidence'],
    consider: 'Rarely needed; very demanding to achieve and keep.' },
];

export const FRS = [
  { code: 'FR1', abbr: 'IAC', name: 'Identification and authentication control', asks: 'Are people, devices and software who they claim to be?', example: 'Unique accounts, strong passwords or MFA, no shared logins.' },
  { code: 'FR2', abbr: 'UC',  name: 'Use control',                               asks: 'Can each identified user do only what they are allowed to?', example: 'Role-based permissions, least privilege, session locking.' },
  { code: 'FR3', abbr: 'SI',  name: 'System integrity',                          asks: 'Is the system protected from unauthorised change?', example: 'Patch management, malware protection, integrity checking.' },
  { code: 'FR4', abbr: 'DC',  name: 'Data confidentiality',                      asks: 'Is information protected from disclosure?', example: 'Encryption in transit and at rest, protected backups.' },
  { code: 'FR5', abbr: 'RDF', name: 'Restricted data flow',                      asks: 'Is traffic limited to what is necessary between zones?', example: 'Firewall rules between zones, segmentation, conduit controls.' },
  { code: 'FR6', abbr: 'TRE', name: 'Timely response to events',                 asks: 'Are security events noticed and acted on quickly?', example: 'Log monitoring, alerting, incident response.' },
  { code: 'FR7', abbr: 'RA',  name: 'Resource availability',                     asks: 'Does the system keep working under stress or attack?', example: 'Redundancy, DoS protection, tested recovery.' },
];

/* ───────────────────────────── ML versus SL ───────────────────────────── */
export const ML_VS_SL = [
  { aspect: 'What it measures', ml: 'How well a process is established and followed.', sl: 'How strong the technical protection is against attack.' },
  { aspect: 'Applies to', ml: 'Each requirement (policy / procedure / activity).', sl: 'Each zone or conduit, as a vector over FR1–FR7.' },
  { aspect: 'Scale', ml: '0–4 (0 = not addressed).', sl: '0–4 per foundational requirement.' },
  { aspect: 'Who sets it', ml: 'The auditor, from evidence (rationale required).', sl: 'SL-T: set per zone from the risk assessment. SL-A: calculated from the answers.' },
  { aspect: 'Typical evidence', ml: 'Procedures, operating records, metrics.', sl: 'Configurations, logs, scan / test results, architecture.' },
  { aspect: 'Effect on compliance %', ml: 'None — never feeds the compliance score.', sl: 'None — reported separately as SL-T vs SL-A.' },
  { aspect: 'Do they influence each other?', ml: 'No. A mature process can still protect weakly, and a strong technical control can be run ad hoc.', sl: 'No. They are reported side by side so the gap in each is visible.' },
];

/* ───────────────────────────── Evidence ───────────────────────────── */
export const EVIDENCE_EXAMPLES = [
  ['Documented policies and procedures', 'Policy v3.0 approved 2026-01-12 by the CISO; owner and review date shown.'],
  ['Approved records', 'Signed change-approval forms; risk acceptance memos.'],
  ['System configurations', 'Exported firewall rule base; screenshot of password policy settings.'],
  ['Audit logs', 'Authentication log extract showing failed-login lockouts.'],
  ['Interview results', 'Notes from the shift supervisor on how access is revoked when staff leave (date, who, what).'],
  ['Operational records', 'Completed backup checklists for the last six months.'],
  ['Monitoring reports', 'Monthly SIEM alert summary with follow-up actions.'],
  ['Periodic reviews', 'Minutes of the quarterly access-rights review.'],
  ['Demonstrations', 'Auditor watches an engineer restore a configuration backup on a test controller.'],
];
export const EVIDENCE_NOTE = 'What counts as appropriate evidence depends on the requirement and the methodology. These are examples to prompt your thinking, not a mandatory list. Every file you upload is hashed (SHA-256) and encrypted so its integrity can be shown later.';

/* ───────────────────────────── Worked examples (illustrative) ───────────────────────────── */
export const WORKED_EXAMPLES = [
  { id: 'patch', title: 'Patch management process (Maturity Level)',
    requirement: 'The service provider maintains a documented process to evaluate and apply security patches to the control system.',
    evidence: ['Patch Management Procedure v1.4, approved and issued (Procedure)', 'Ticket export: 14 patches evaluated in the last 12 months, 11 with signed approvals (Operating record)', 'No metrics or trend reporting found'],
    selected: 'ML3 — Defined/Practiced',
    why: 'An approved procedure exists (ML2 evidence) and sampled tickets show it being followed across the year (ML3 evidence). There are no measurements and no improvements driven by them, so ML4 is not supported.',
    gaps: ['3 of 14 sampled patches have no approval record', 'No metric on patch lead time'],
    next: 'Raise a finding (severity Medium) for the missing approvals; recommend tracking patch lead time to work towards ML4.' },
  { id: 'remote', title: 'Remote access to the control network (Security Level)',
    requirement: 'FR1 — Identification and authentication control, zone “DMZ-Remote Access”.',
    evidence: ['Risk assessment sets SL-T for FR1 = 2 (recorded on the zone)', 'VPN configuration export: unique accounts, MFA enabled', 'Authentication log: no shared accounts in the last 90 days', 'Requirement answers: all SL 1 and SL 2 requirements for FR1 = Yes; one SL 3 requirement = Partially'],
    selected: 'SL-T 2 (set by you) · SL-A 2 (calculated by ICAT)',
    why: 'Every requirement that applies at SL 1 and SL 2 is fully met, so SL-A reaches 2. The SL 3 requirement is only partly met, so it stops there. SL-A (2) meets SL-T (2): no gap.',
    gaps: ['None against the target. The SL 3 requirement is listed as the next blocker should the target be raised.'],
    next: 'Record the result in the audit; no remediation is needed for this FR. If the business later asks for SL 3, the blocking requirement is already identified.' },
  { id: 'both', title: 'Same control, two different questions (ML vs SL)',
    requirement: 'Firewall rules between the corporate network and the plant network.',
    evidence: ['Rule base export shows default-deny and documented exceptions (technical → SL)', 'No procedure for reviewing rules; reviews happen informally (process → ML)'],
    selected: 'ML1 — Initial   ·   FR5 (RDF) SL-A 2',
    why: 'The technical protection is reasonably strong (high SL-A for FR5), but the review process is ad hoc and undocumented (ML1). They are independent results.',
    gaps: ['No written, approved rule-review procedure'],
    next: 'Finding: “Firewall rule review is not documented”. Remediation: write and approve a procedure (moves ML1 → ML2), then keep review records (→ ML3).' },
];
export const EXAMPLES_DISCLAIMER = 'Illustrative scenarios only. They are not official requirements of IEC 62443 or of ICAT, and your own requirements, evidence and risk assessment decide the real selection.';

/* ───────────────────────────── Audit guide (10 steps) ───────────────────────────── */
// supported: true = the app has this feature today. `where` says how to reach it.
export const AUDIT_STEPS = [
  { n: 1, id: 'start', title: 'Start an audit', supported: true, link: { to: '/audit/new', label: 'Conduct an audit' },
    summary: 'Pick the company, the IEC 62443 standard(s) to assess, and give the audit a title and date.',
    details: ['Open the Dashboard and choose “Conduct Audit”.', 'Select the company (or create one), then the standard(s) — for example 2-1 or 2-4.', 'For standards that assess Security Level you also choose or create the zone/conduit; each zone becomes its own checklist inside the same audit.', 'Fill in title and date. Site, system, business unit and audit cycle are optional tags that make dashboards and reports easier to filter.'],
    tip: 'Use the same audit-cycle label (for example 2026-H2) for every audit in a cycle so the dashboard can show improvement over time.' },
  { n: 2, id: 'scope', title: 'Understand the scope', supported: true, link: { to: '/audits', label: 'Open Audits' },
    summary: 'Know what is in scope before answering anything.',
    details: ['The audit page shows the standard (IEC 62443 part), the tags and the number of requirements.', 'An audit can only be finalised when it is linked to at least one requirement.', 'For Security Level, check the zone and its SL-T vector (Audits by company → Zones) — that is the target you are assessing against.', 'Agree with the client which sites, systems and documents are included, and who will answer questions.'],
    tip: 'Write down anything explicitly out of scope in the audit remarks.' },
  { n: 3, id: 'criteria', title: 'Review the assessment criteria', supported: true, link: null,
    summary: 'Read each requirement and its guidance before you judge it.',
    details: ['Open the audit checklist. Requirements are grouped by function area (phase) — use the tabs at the top.', 'Each question shows what is expected and what evidence is requested. Points and numeric scores are not shown while you answer; scoring is still calculated for the summary and reports.', 'Answer Yes, Partial, No or N/A. N/A needs a written justification — the answer is not saved until you give one.', 'Use the search box and the answer / evidence filters (Unanswered, Missing evidence…) to focus your work.'],
    tip: 'Answers are saved automatically a moment after you change them; the save status is shown at the top. “Save Draft” saves immediately.' },
  { n: 4, id: 'evidence', title: 'Collect evidence', supported: true, link: null,
    summary: 'Gather and attach what proves each answer.',
    details: ['Upload files against the requirement, give them a title and short description, and choose the type: Procedure, Operating record or Metric (or leave it Unspecified — untyped files do not count towards the maturity evidence gate).', 'One file can support several requirements: use “Link existing evidence” to reuse it, with an optional note on why it applies. Files in Section Attachments are shared by every question in that section.', 'Replacing a file keeps the earlier versions; the 🕓 button shows every version, who changed it and when. Each upload is hashed (SHA-256) and stored encrypted; the hash is re-checked on every download.', 'Record interviews and observations in the observations box with date and participants.'],
    tip: 'The type you choose matters: it decides which maturity levels the app will let you claim.' },
  { n: 5, id: 'maturity', title: 'Select the Maturity Level', supported: true, link: null,
    summary: 'For each requirement, choose the level the evidence supports.',
    details: ['Open the maturity box directly under its requirement (standards with ML enabled).', 'Start at ML1 and move up one level at a time until the evidence stops supporting the next level.', 'ML2 needs a Procedure, ML3 adds an Operating record, ML4 adds a Metric. The box tells you what is missing.', 'Write the rationale (required) and, if known, the target level (otherwise the audit default is used) and where the decision came from (client input, interview, document review, site observation…).', 'Only an admin or the audit owner can bypass the evidence gate, and only with a written override reason; overrides are logged and flagged in reports.', 'Use the “ⓘ Level guide” button for full descriptions and examples.'],
    tip: 'If you are unsure between two levels, choose the lower one and note what would raise it.' },
  { n: 6, id: 'security', title: 'Set and review the Security Level', supported: true, link: { to: '/audits/by-company', label: 'Open zones' },
    summary: 'Record the target per zone; ICAT calculates what was achieved.',
    details: ['SL-T: on the zone, set a target (0–4) for each FR1–FR7 from the risk assessment (optionally the declared capability, SL-C).', 'SL-A: answer each technical requirement honestly (Yes / Partially / No / N/A). ICAT works out the achieved level per FR — you do not type SL-A.', 'Optionally record a per-requirement Target SL decision and its source in the maturity box.', 'Check the Security Level panel on the summary: gap = SL-T − SL-A, and the blocking requirements show what to fix.'],
    tip: 'Partially counts as not met for Security Level — the next level is only reached when every requirement is fully met.' },
  { n: 7, id: 'findings', title: 'Record findings and observations', supported: true, link: null,
    summary: 'Turn gaps into findings with a severity and a recommendation.',
    details: ['Open Findings & Remediation for the audit.', 'Add a finding (severity is required), link it to a requirement, and write the observation, comment and recommendation.', '“Generate from No answers” creates draft findings for every requirement answered No — review and adjust each.', 'A finding set to Not applicable needs a justification.'],
    tip: 'Describe the gap and the evidence you looked at, not the person responsible.' },
  { n: 8, id: 'review', title: 'Review before finalising', supported: true, link: null,
    summary: 'Check that nothing is missing.',
    details: ['Filter for Unanswered and for Missing evidence.', 'Make sure every N/A has a justification and every ML has a rationale.', 'Check warnings in the maturity boxes (for example an ML2 claim with a No answer).', 'When satisfied, choose “Submit Audit” to mark it complete. A complete audit can then be archived (read-only).'],
    tip: 'The summary page shows overall progress so you can see how much is left.' },
  { n: 9, id: 'results', title: 'Review results and reports', supported: true, link: null,
    summary: 'Understand the numbers and export them.',
    details: ['The audit Summary shows compliance %, progress, per-area results, the Maturity panel (distribution, weakest link, gaps against target) and the Security Level panel (SL-T vs SL-A per FR).', 'Compliance %, Maturity and Security Level are three separate results — none changes another.', 'Download a PDF or Excel report for one audit, or a consolidated report across facilities from the Dashboard.', 'The Dashboard compares standards, sites, systems, owners and audit cycles.'],
    tip: 'Quote the weakest-link maturity together with the gaps — a single number hides detail.' },
  { n: 10, id: 'actions', title: 'Plan corrective actions', supported: true, link: { to: '/tracker', label: 'Open the tracker' },
    summary: 'Assign an owner and a date to every fix and follow it to closure.',
    details: ['On each finding add remediation actions with an owner (a user or a name), a due date and a status.', 'Close an action with a closure note; a finding closes only when all of its actions are closed.', 'The Tracker lists findings and actions across audits, with overdue items highlighted.', 'At the next audit cycle, compare results on the Dashboard to see the improvement.'],
    tip: 'Clients with a Viewer role can follow these actions for the audits shared with them.' },
];
export const NOT_YET_SUPPORTED = [
  'Automatic emails or reminders for overdue actions (use the Tracker’s Overdue filter today).',
  'Importing evidence directly from other tools.',
];

/* ───────────────────────────── First-time walkthrough ───────────────────────────── */
export const TOUR_STEPS = [
  { title: 'Welcome to ICAT', body: 'ICAT helps you assess an organisation against IEC 62443, keep the evidence, record findings and follow the fixes. This 1-minute tour shows where things are. You can skip it and replay it any time from the help (?) button.' },
  { title: 'Find your way around', body: 'The Dashboard offers Conduct Audit, View Audits and Company-wise views; the top bar adds Search, the Findings tracker and this Guide. Admins also see user, standards and security settings.' },
  { title: 'Start an audit', body: 'Choose “Conduct Audit” on the Dashboard: pick the company, the standard(s) and, for Security Level, the zone. You then answer each requirement and attach evidence.' },
  { title: 'Maturity Level in one minute', body: 'Maturity Level (ML 0–4) says how well a process is established. Pick the highest level your evidence supports; the app checks that the right kind of evidence (procedure, record, metric) is attached.' },
  { title: 'Security Level in one minute', body: 'Security Level (SL 0–4) says how strong the technical protection of a zone is, for each of seven foundational requirements. You set the target (SL-T); ICAT calculates what was achieved (SL-A) and shows the gap.' },
  { title: 'Results and next steps', body: 'The audit Summary shows compliance, maturity and security results, and lets you export reports. Record findings, assign actions, and follow them in the Tracker. The full Audit Guide is one click away.' },
];

/* ───────────────────────────── Glossary / short help ───────────────────────────── */
export const GLOSSARY = [
  ['Audit / assessment', 'One evaluation of a company against a chosen standard.'],
  ['Requirement', 'A single thing the standard asks for (for example SP.01.01). Maturity is scored per requirement.'],
  ['BR / RE', 'Base Requirement / Requirement Enhancement — an extra, stronger step added to a base requirement.'],
  ['Foundational Requirement (FR)', 'One of seven security themes (FR1–FR7) used for Security Level.'],
  ['Zone / conduit', 'A group of assets with the same security needs (zone), or the communication path between zones (conduit).'],
  ['SL-T / SL-A / SL-C', 'Target / Achieved / Capability Security Level.'],
  ['Evidence', 'Anything that proves an answer: documents, records, logs, configurations, interview notes.'],
  ['Finding', 'A recorded gap or weakness, with a severity and recommendation.'],
  ['Remediation action', 'A task to fix a finding, with an owner, a due date and a status.'],
  ['Archive', 'Locks a completed audit as a read-only record that cannot be edited or deleted.'],
];

export const HELP = {
  ml: { title: 'Maturity Level (ML)', body: ML_INTRO.short, more: '/guide#maturity-levels' },
  sl: { title: 'Security Level (SL)', body: SL_INTRO.short, more: '/guide#security-levels' },
  slTarget: { title: 'Target Security Level', body: 'Your decision for the level this requirement should reach, with where it came from (for example client input). The calculated SL-A is shown on the summary; the per-zone SL-T vector is set on the zone.', more: '/guide#step-6' },
  decisionSource: { title: 'Decision based on', body: 'Say where the information behind this decision came from — client input, interview, document review or your own judgement — so a reviewer can follow your reasoning.', more: '/guide#step-5' },
  rationale: { title: 'Rationale', body: 'In one or two sentences, explain why the evidence supports this level and what stops a higher one. This is what a reviewer reads first.', more: '/guide#step-5' },
  evidenceType: { title: 'Evidence type', body: 'Procedure = approved document. Operating record = proof it runs (logs, completed forms). Metric = measurements and improvements. The type decides which maturity levels you can claim.', more: '/guide#step-4' },
  naJustification: { title: 'Why a justification?', body: 'Not Applicable removes a requirement from the score, so the reason must be recorded. Explain why it does not apply (for example “no wireless networks in this plant”).', more: '/guide#step-3' },
  complianceScore: { title: 'Compliance %', body: 'Share of answered requirements met: Yes counts 1, Partially 0.5, No 0; N/A is left out. It is separate from Maturity and Security Level.', more: '/guide#step-9' },
  gap: { title: 'Gap', body: 'Target minus achieved. A positive number is a shortfall. The blocking requirements show what to fix.', more: '/guide#security-levels' },
  weakestLink: { title: 'Weakest link', body: 'The overall maturity is the lowest level among all applicable requirements, because the weakest requirement limits the whole programme.', more: '/guide#maturity-levels' },
  tags: { title: 'Tags (optional)', body: 'Site, system, business unit and audit cycle let you filter dashboards, search and reports. Use the same wording each time.', more: '/guide#step-1' },
};
