
"""
ICAT Assistant - Predefined Knowledge Base
Source: frontend/src/content/guidance.js and frontend/src/pages/Guide.jsx

This file contains only predefined assistant content.
Question matching and response selection are handled by assistant_logic.py.

The content explains ICAT application guidance. It is not a replacement
for the licensed IEC 62443 standards.
"""

# ============================================================
# FALLBACK RESPONSE
# ============================================================

ASSISTANT_FALLBACK = {
    "answer": (
        "I couldn't confidently identify what you're asking. "
        "I can help with audit creation, checklist assessment, evidence, "
        "Maturity Level, Security Level, findings, reports and corrective actions."
    ),
    "steps": [
        "Try asking your question using a different phrase.",
        "You can also choose one of the suggested questions.",
        "For detailed instructions, open the Audit Guide."
    ],
    "navigation": {
        "label": "Open Audit Guide",
        "route": "/guide"
    }
}


# ============================================================
# ASSISTANT KNOWLEDGE BASE
# ============================================================

ASSISTANT_INTENTS = [

    # --------------------------------------------------------
    # 1. APPLICATION OVERVIEW
    # --------------------------------------------------------

    {
        "id": "icat_overview",
        "category": "Getting Started",

        "questions": [
            "What is ICAT?",
            "What does ICAT do?",
            "What is this application used for?",
            "Explain this application",
            "What is the purpose of this platform?",
            "What can I do in ICAT?",
            "How does the audit application work?",
            "Give me an overview of the application",
            "What features are available in ICAT?"
        ],

        "keywords": [
            "icat", "application purpose", "platform purpose",
            "application overview", "features", "audit platform",
            "cybersecurity assessment", "iec assessment",
            "what does this tool do"
        ],

        "answer": (
            "ICAT helps assess an organisation against IEC 62443. "
            "It supports audit creation, requirement assessment, evidence "
            "collection, Maturity Level assessment, Security Level assessment, "
            "findings, corrective actions and reporting."
        ),

        "steps": [
            "Create an audit for a company and select the applicable IEC 62443 standard.",
            "Review the requirements and record the assessment answers.",
            "Attach evidence to support the assessment.",
            "Assess Maturity Level where enabled.",
            "Review Security Level results where applicable.",
            "Record findings and assign corrective actions.",
            "Review the audit summary and generate reports."
        ],

        "navigation": {
            "label": "Open Audit Guide",
            "route": "/guide"
        }
    },


    # --------------------------------------------------------
    # 2. FIRST-TIME WALKTHROUGH
    # --------------------------------------------------------

    {
        "id": "application_walkthrough",
        "category": "Getting Started",

        "questions": [
            "How do I use this application?",
            "Show me the application walkthrough",
            "How does the application work step by step?",
            "I am new to ICAT, where should I start?",
            "Explain the first-time tour",
            "How can I replay the walkthrough?",
            "Where can I find the application tour?"
        ],

        "keywords": [
            "walkthrough", "first time", "new user",
            "getting started", "application tour",
            "replay tour", "help button",
            "how to use application"
        ],

        "answer": (
            "The ICAT walkthrough introduces the Dashboard, navigation, "
            "audit creation, Maturity Level, Security Level, results and "
            "corrective actions. You can skip the tour and replay it later "
            "using the help (?) button."
        ),

        "steps": [
            "Start with the Dashboard.",
            "Use Conduct Audit to create an assessment.",
            "Use View Audits and company-wise views to access audit records.",
            "Review Maturity Level and Security Level guidance.",
            "Review results and export reports.",
            "Use Findings and the Tracker to follow corrective actions.",
            "Open the Audit Guide whenever you need detailed instructions."
        ],

        "navigation": {
            "label": "Open Audit Guide",
            "route": "/guide"
        }
    },


    # --------------------------------------------------------
    # 3. START AN AUDIT
    # --------------------------------------------------------

    {
        "id": "start_audit",
        "category": "Audit Management",

        "questions": [
            "How do I start a new audit?",
            "How can I conduct an audit?",
            "How do I create an audit?",
            "Where do I begin an assessment?",
            "How do I initiate an IEC 62443 audit?",
            "How do I select a company for an audit?",
            "How do I choose the IEC standard?",
            "How do I create an audit for a company?",
            "What are the steps to conduct an audit?",
            "How can I start an assessment?"
        ],

        "keywords": [
            "start audit", "new audit", "create audit",
            "conduct audit", "initiate assessment",
            "select company", "choose standard",
            "audit title", "audit date", "audit creation",
            "company assessment"
        ],

        "answer": (
            "Start an audit from the Dashboard using Conduct Audit. "
            "Select the company and the IEC 62443 standard or standards. "
            "For standards that assess Security Level, select or create "
            "the applicable zone or conduit. Then enter the audit title "
            "and date."
        ),

        "steps": [
            "Open the Dashboard.",
            "Select Conduct Audit.",
            "Select an existing company or create one.",
            "Choose the applicable IEC 62443 standard or standards, such as 2-1 or 2-4.",
            "For Security Level assessments, select or create the zone or conduit.",
            "Enter the audit title and date.",
            "Optionally add site, system, business unit and audit-cycle tags."
        ],

        "tip": (
            "Use the same audit-cycle label, such as 2026-H2, "
            "for every audit belonging to the same cycle."
        ),

        "navigation": {
            "label": "Conduct an Audit",
            "route": "/audit/new"
        }
    },


    # --------------------------------------------------------
    # 4. AUDIT SCOPE
    # --------------------------------------------------------

    {
        "id": "audit_scope",
        "category": "Audit Management",

        "questions": [
            "What is audit scope?",
            "How do I define audit scope?",
            "What should I check before starting an audit?",
            "How do I understand the scope of an assessment?",
            "What is included in an audit?",
            "What should be out of scope?",
            "Where can I see the audit standard and requirements?",
            "How do I check the zone target?"
        ],

        "keywords": [
            "audit scope", "scope of audit", "in scope",
            "out of scope", "audit standard",
            "requirement count", "zone target",
            "sl-t vector", "audit remarks",
            "included systems", "audit participants"
        ],

        "answer": (
            "Before answering requirements, understand which sites, systems "
            "and documents are included in the assessment and who will "
            "provide information. The audit page displays the standard, "
            "tags and requirement count. An audit can only be finalised "
            "when it is linked to at least one requirement."
        ),

        "steps": [
            "Open the audit record.",
            "Review the IEC 62443 standard, tags and requirement count.",
            "Agree with the client which sites, systems and documents are included.",
            "Identify the people who will provide assessment information.",
            "For Security Level, review the zone and its SL-T vector under Audits by company → Zones.",
            "Record explicitly excluded items in the audit remarks."
        ],

        "navigation": {
            "label": "View Audits",
            "route": "/audits"
        }
    },


    # --------------------------------------------------------
    # 5. VIEW AUDITS
    # --------------------------------------------------------

    {
        "id": "view_audits",
        "category": "Audit Management",

        "questions": [
            "How can I see conducted audits?",
            "Where can I view completed audits?",
            "How do I check previous audits?",
            "Show me the audit history",
            "Where are all my audits listed?",
            "How do I open an existing audit?",
            "How can I view all audits?",
            "Where can I see audit records?",
            "How do I access old assessments?"
        ],

        "keywords": [
            "view audits", "conducted audits",
            "completed audits", "previous audits",
            "audit history", "existing audit",
            "audit list", "past assessments",
            "old audits", "audit records"
        ],

        "answer": (
            "You can access available audit records from the View Audits page. "
            "Use the available search and filters to locate the required audit."
        ),

        "steps": [
            "Open the application sidebar or Dashboard navigation.",
            "Select View Audits.",
            "Search or filter the audit list.",
            "Open the required audit record."
        ],

        "navigation": {
            "label": "View Audits",
            "route": "/audits"
        }
    },


    # --------------------------------------------------------
    # 6. COMPANY-WISE AUDITS
    # --------------------------------------------------------

    {
        "id": "company_wise_audits",
        "category": "Audit Management",

        "questions": [
            "How do I view company-wise audits?",
            "Where can I see audits for a particular company?",
            "How can I check all audits of one company?",
            "How do I find a company's audit history?",
            "How can I view company assessments?",
            "Where are company-wise audit records?"
        ],

        "keywords": [
            "company wise audits", "company audits",
            "company audit history", "audits by company",
            "particular company", "company assessments",
            "company audit records"
        ],

        "answer": (
            "Use the company-wise audit view to locate audit records "
            "associated with a particular company."
        ),

        "steps": [
            "Open the sidebar or Dashboard.",
            "Select the company-wise audit view.",
            "Find the required company.",
            "Review the audits associated with that company.",
            "Open an audit to review its details."
        ],

        "navigation": {
            "label": "Company-wise Audits",
            "route": "/audits/by-company"
        }
    },


    # --------------------------------------------------------
    # 7. REVIEW CHECKLIST REQUIREMENTS
    # --------------------------------------------------------

    {
        "id": "review_requirements",
        "category": "Checklist Assessment",

        "questions": [
            "How do I review checklist questions?",
            "Where are requirements displayed?",
            "How are checklist requirements organised?",
            "What do the phase tabs mean?",
            "How do I understand a requirement before answering?",
            "Are points shown while answering?",
            "How do I navigate between requirement groups?",
            "What should I read before answering a question?"
        ],

        "keywords": [
            "checklist", "requirements", "questions",
            "phase tabs", "function area", "assessment criteria",
            "points", "numeric scores", "requirement guidance",
            "checklist navigation", "requirement groups"
        ],

        "answer": (
            "Open the audit checklist and review each requirement's "
            "expectation and requested evidence before making an assessment. "
            "Requirements are grouped by function area or phase and can "
            "be accessed using the tabs."
        ),

        "steps": [
            "Open the selected audit checklist.",
            "Use the function-area or phase tabs to move between groups.",
            "Read the requirement and its guidance.",
            "Review the requested evidence.",
            "Select the appropriate assessment answer.",
            "Use search and answer/evidence filters to focus your work."
        ],

        "tip": (
            "Points and numeric scores are not displayed while answering, "
            "but scoring is calculated for summaries and reports."
        ),

        "navigation": {
            "label": "Open Audit Guide",
            "route": "/guide#steps"
        }
    },


    # --------------------------------------------------------
    # 8. ANSWER OPTIONS
    # --------------------------------------------------------

    {
        "id": "answer_options",
        "category": "Checklist Assessment",

        "questions": [
            "What do Yes Partial No and N/A mean?",
            "What are the checklist answer options?",
            "How should I answer a requirement?",
            "When should I select Partially?",
            "When should I select No?",
            "When should I select N/A?",
            "What happens if I choose Not Applicable?",
            "Can I leave a requirement unanswered?",
            "How do I justify an N/A answer?"
        ],

        "keywords": [
            "yes", "partially", "partial", "no",
            "n/a", "not applicable", "answer options",
            "requirement answer", "na justification",
            "answer meaning", "checklist response"
        ],

        "answer": (
            "The checklist answer options are Yes, Partially, No and N/A. "
            "N/A requires a written justification. The answer is not saved "
            "until the justification is provided."
        ),

        "steps": [
            "Read the requirement and its expected outcome.",
            "Select Yes, Partially, No or N/A based on the assessment evidence.",
            "If you select N/A, explain why the requirement does not apply.",
            "Check the save status after changing the answer."
        ],

        "tip": (
            "N/A is excluded from the compliance calculation, "
            "so the justification is important."
        ),

        "navigation": {
            "label": "Read Assessment Guide",
            "route": "/guide#steps"
        }
    },


    # --------------------------------------------------------
    # 9. SAVE ANSWERS
    # --------------------------------------------------------

    {
        "id": "save_answers",
        "category": "Checklist Assessment",

        "questions": [
            "Are checklist answers saved automatically?",
            "How do I save my audit answers?",
            "What does Save Draft do?",
            "How can I check whether my answer is saved?",
            "Why is my answer not saved?",
            "How long does autosave take?",
            "Does the application save answers automatically?"
        ],

        "keywords": [
            "autosave", "auto save", "save answers",
            "save draft", "save status", "not saved",
            "saving", "checklist save", "automatic saving"
        ],

        "answer": (
            "According to the Guide, answers are saved automatically a short "
            "time after you change them. The save status is displayed at the "
            "top. Save Draft saves immediately. An N/A answer is not saved "
            "until its written justification is provided."
        ),

        "steps": [
            "Change the requirement answer.",
            "Wait briefly for automatic saving.",
            "Check the save status displayed at the top.",
            "Use Save Draft when you want to save immediately.",
            "If the answer is N/A, provide its justification first."
        ],

        "navigation": {
            "label": "View Audits",
            "route": "/audits"
        }
    },


    # --------------------------------------------------------
    # 10. CHECKLIST SEARCH AND FILTERS
    # --------------------------------------------------------

    {
        "id": "checklist_filters",
        "category": "Checklist Assessment",

        "questions": [
            "How do I find unanswered questions?",
            "How do I filter missing evidence?",
            "Where is the checklist search?",
            "How can I focus on incomplete requirements?",
            "What filters are available in the checklist?",
            "How do I find requirements without evidence?",
            "How can I search for a requirement?"
        ],

        "keywords": [
            "unanswered", "missing evidence", "filter",
            "search box", "checklist search",
            "incomplete requirements", "answer filter",
            "evidence filter", "find requirement"
        ],

        "answer": (
            "The checklist provides a search box and answer/evidence filters, "
            "including Unanswered and Missing evidence. Use these filters "
            "to focus on requirements that still need attention."
        ),

        "steps": [
            "Open the audit checklist.",
            "Enter a term in the search box to find a requirement.",
            "Use the Unanswered filter to locate unanswered requirements.",
            "Use the Missing evidence filter to locate requirements without supporting files."
        ],

        "navigation": {
            "label": "View Audits",
            "route": "/audits"
        }
    },


    # --------------------------------------------------------
    # 11. UPLOAD EVIDENCE
    # --------------------------------------------------------

    {
        "id": "evidence_upload",
        "category": "Evidence Management",

        "questions": [
            "How do I upload evidence?",
            "How can I attach a document to a requirement?",
            "How do I add supporting files?",
            "Where do I upload audit evidence?",
            "Can I add evidence against each question?",
            "How do I attach proof for a checklist answer?",
            "How can I add a file to a requirement?",
            "How do I provide supporting documentation?"
        ],

        "keywords": [
            "upload evidence", "attach evidence",
            "add evidence", "supporting document",
            "upload file", "evidence attachment",
            "requirement evidence", "proof document",
            "add supporting file"
        ],

        "answer": (
            "Evidence is attached to the relevant requirement so that "
            "the auditor can support the assessment decision with "
            "documented proof."
        ),

        "steps": [
            "Open the relevant audit checklist requirement.",
            "Locate its evidence section.",
            "Choose the option to add or upload evidence.",
            "Select the supporting file.",
            "Provide a title and short description.",
            "Choose the evidence type where applicable.",
            "Confirm that the evidence appears against the correct requirement."
        ],

        "navigation": {
            "label": "Open Evidence Guide",
            "route": "/guide#evidence"
        }
    },


    # --------------------------------------------------------
    # 12. EVIDENCE TYPES
    # --------------------------------------------------------

    {
        "id": "evidence_types",
        "category": "Evidence Management",

        "questions": [
            "What types of evidence are available?",
            "What evidence categories can I select?",
            "What is Procedure evidence?",
            "What is an Operating record?",
            "What is Metric evidence?",
            "Which evidence types are used for maturity?",
            "What is the difference between procedure record and metric?",
            "What does unspecified evidence mean?"
        ],

        "keywords": [
            "evidence types", "procedure", "operating record",
            "metric", "evidence category", "evidence classification",
            "procedure evidence", "metric evidence",
            "unspecified evidence"
        ],

        "answer": (
            "ICAT uses three evidence categories for Maturity Level: "
            "Procedure / policy / training, Operating record, and "
            "Metric / analysis / improvement. Files may also be left "
            "Unspecified, but untyped files do not count towards the "
            "maturity evidence gate."
        ),

        "steps": [
            "Procedure: approved written documents such as policies, procedures, standards and training material.",
            "Operating record: proof that the process actually runs, such as logs, completed checklists, tickets and dated approvals.",
            "Metric: measurements and what was done with them, such as KPI reports, trend analysis and improvements.",
            "Choose the category that accurately describes the uploaded evidence.",
            "Use Unspecified only when the evidence does not fit a defined category."
        ],

        "navigation": {
            "label": "Open Evidence Guide",
            "route": "/guide#evidence"
        }
    },


    # --------------------------------------------------------
    # 13. EVIDENCE EXAMPLES
    # --------------------------------------------------------

    {
        "id": "evidence_examples",
        "category": "Evidence Management",

        "questions": [
            "What are examples of audit evidence?",
            "What documents can I upload as evidence?",
            "Can logs be evidence?",
            "Are interviews accepted as evidence?",
            "Are demonstrations accepted as evidence?",
            "Give examples of supporting evidence",
            "What can be used as proof for a requirement?",
            "Can firewall configurations be evidence?",
            "Can SIEM reports be evidence?"
        ],

        "keywords": [
            "evidence examples", "sample evidence",
            "documents", "configuration export",
            "firewall rules", "audit logs", "interview",
            "backup checklist", "siem report",
            "demonstration", "monitoring reports",
            "approved records"
        ],

        "answer": (
            "The Guide gives examples including documented policies and "
            "procedures, approved records, system configurations, audit logs, "
            "interview results, operational records, monitoring reports, "
            "periodic review minutes and demonstrations. The appropriate "
            "evidence depends on the requirement and methodology. "
            "These examples are not a mandatory list."
        ),

        "steps": [
            "Documented policies and procedures: approved policies with owner, version and review details.",
            "Approved records: signed change-approval forms and risk acceptance memos.",
            "System configurations: exported firewall rule bases and password-policy settings.",
            "Audit logs: authentication logs showing failed-login lockouts.",
            "Interview results: dated notes identifying participants and what was discussed.",
            "Operational records: completed backup checklists.",
            "Monitoring reports: monthly SIEM alert summaries with follow-up actions.",
            "Periodic reviews: minutes of quarterly access-rights reviews.",
            "Demonstrations: an auditor observes an engineer restoring a configuration backup on a test controller."
        ],

        "tip": (
            "What counts as appropriate evidence depends on the requirement "
            "and the assessment methodology."
        ),

        "navigation": {
            "label": "Open Evidence Guide",
            "route": "/guide#evidence"
        }
    },


    # --------------------------------------------------------
    # 14. REUSE AND SECTION ATTACHMENTS
    # --------------------------------------------------------

    {
        "id": "reuse_evidence",
        "category": "Evidence Management",

        "questions": [
            "Can one evidence file be used for multiple requirements?",
            "How do I reuse existing evidence?",
            "What is Link existing evidence?",
            "What are Section Attachments?",
            "Can I attach the same file to multiple questions?",
            "How do I link an uploaded file to another requirement?"
        ],

        "keywords": [
            "reuse evidence", "link existing evidence",
            "multiple requirements", "same file",
            "section attachments", "shared evidence",
            "evidence reuse"
        ],

        "answer": (
            "One file can support several requirements. Use Link existing "
            "evidence to reuse an uploaded file, with an optional note "
            "explaining why it applies. Files in Section Attachments are "
            "shared by every question in that section."
        ),

        "steps": [
            "Open the requirement where you want to reuse evidence.",
            "Choose Link existing evidence.",
            "Select the previously uploaded file.",
            "Add an optional note explaining why it applies to this requirement.",
            "For section-wide evidence, use Section Attachments."
        ],

        "navigation": {
            "label": "Open Evidence Guide",
            "route": "/guide#evidence"
        }
    },


    # --------------------------------------------------------
    # 15. EVIDENCE VERSIONS AND SECURITY
    # --------------------------------------------------------

    {
        "id": "evidence_security",
        "category": "Evidence Management",

        "questions": [
            "How is uploaded evidence protected?",
            "Are uploaded files encrypted?",
            "Does ICAT calculate a file hash?",
            "What is SHA-256 evidence hashing?",
            "How does the application protect evidence files?",
            "Can I see previous evidence versions?",
            "What happens when I replace an evidence file?",
            "How do I check who changed an evidence file?",
            "How is file integrity verified?"
        ],

        "keywords": [
            "evidence encryption", "file encryption",
            "sha256", "hash", "file integrity",
            "evidence protection", "uploaded file security",
            "file version", "previous versions",
            "version history", "download verification"
        ],

        "answer": (
            "The Guide states that each evidence upload is hashed using "
            "SHA-256 and stored encrypted. The hash is re-checked on every "
            "download. Replacing a file keeps earlier versions. The "
            "version-history button shows who changed a file and when."
        ),

        "steps": [
            "Upload the evidence file through the requirement's evidence section.",
            "When replacing a file, the earlier version is retained.",
            "Use the history button to review previous versions.",
            "Check who changed the file and when."
        ],

        "navigation": {
            "label": "Open Evidence Guide",
            "route": "/guide#evidence"
        }
    },


    # --------------------------------------------------------
    # 16. INTERVIEW AND OBSERVATION NOTES
    # --------------------------------------------------------

    {
        "id": "audit_observations",
        "category": "Evidence Management",

        "questions": [
            "Where do I record interview observations?",
            "How do I add audit observations?",
            "What should I write in the observations box?",
            "Should I record interview dates and participants?",
            "Where can I add observation notes?",
            "How do I document an auditor demonstration?"
        ],

        "keywords": [
            "observations", "interview notes",
            "observation box", "audit notes",
            "participants", "interview date",
            "demonstration notes"
        ],

        "answer": (
            "Record interviews and observations in the observations box. "
            "Include the date and participants so that a reviewer can "
            "understand when the observation took place and who was involved."
        ),

        "steps": [
            "Open the relevant audit requirement.",
            "Locate the observations box.",
            "Record the interview or observation details.",
            "Include the date and participants.",
            "Keep the notes relevant to the requirement being assessed."
        ],

        "navigation": {
            "label": "Open Evidence Guide",
            "route": "/guide#evidence"
        }
    },


    # --------------------------------------------------------
    # 17. MATURITY LEVEL INTRODUCTION
    # --------------------------------------------------------

    {
        "id": "maturity_definition",
        "category": "Maturity Level",

        "questions": [
            "What is Maturity Level?",
            "Explain ML",
            "What does maturity measure?",
            "What is process maturity in ICAT?",
            "Is Maturity Level about technology strength?",
            "How is ML assessed?",
            "Why do we need Maturity Level?",
            "What does ML indicate?"
        ],

        "keywords": [
            "maturity level", "maturity", "ml",
            "process maturity", "established process",
            "process consistency", "ml score",
            "maturity assessment"
        ],

        "answer": (
            "Maturity Level (ML) describes how well a process is established "
            "and how consistently and systematically the organisation "
            "carries out a control. It is scored per requirement using "
            "evidence. It describes the current situation, not the strength "
            "of technical protection."
        ),

        "steps": [
            "Assess each requirement independently.",
            "Collect supporting documents, records, interviews and demonstrations.",
            "Choose the level supported by the evidence.",
            "If the evidence falls between two levels, record the lower level.",
            "Provide a rationale explaining the decision."
        ],

        "tip": (
            "A strong requirement does not increase the maturity score "
            "of another weak requirement."
        ),

        "navigation": {
            "label": "Open Maturity Level Guide",
            "route": "/guide#maturity-levels"
        }
    },


    # --------------------------------------------------------
    # 18. MATURITY LEVELS 0-4
    # --------------------------------------------------------

    {
        "id": "maturity_levels",
        "category": "Maturity Level",

        "questions": [
            "What are ML0 ML1 ML2 ML3 and ML4?",
            "Explain all maturity levels",
            "What is ML0?",
            "What is ML1 Initial?",
            "What is ML2 Managed?",
            "What is ML3 Defined Practiced?",
            "What is ML4 Improving?",
            "What does each maturity score mean?",
            "What is the difference between ML1 and ML2?",
            "What is the difference between ML2 and ML3?",
            "What is the difference between ML3 and ML4?",
            "What does ML3 mean?",
            "What does ML4 mean?"
        ],

        "keywords": [
            "ml0", "ml1", "ml2", "ml3", "ml4",
            "not addressed", "initial", "managed",
            "defined practiced", "improving",
            "maturity scale", "maturity levels"
        ],

        "answer": (
            "ICAT uses five Maturity Levels, from ML0 to ML4. "
            "Each level represents a different degree of process establishment."
        ),

        "steps": [
            "ML0 — Not addressed: the requirement is not dealt with, or there is nothing to show for it.",
            "ML1 — Initial: the activity happens informally or ad hoc and depends on individuals.",
            "ML2 — Managed: the process is written down, approved and issued, and involved people have been trained.",
            "ML3 — Defined/Practiced: the documented process is carried out repeatedly and records prove it.",
            "ML4 — Improving: the process is measured, results are analysed and improvements are made because of those measurements."
        ],

        "navigation": {
            "label": "Open Maturity Level Guide",
            "route": "/guide#maturity-levels"
        }
    },


    # --------------------------------------------------------
    # 19. MATURITY EVIDENCE GATES
    # --------------------------------------------------------

    {
        "id": "maturity_evidence_gate",
        "category": "Maturity Level",

        "questions": [
            "What evidence is required for ML2?",
            "What is needed to reach ML3?",
            "What is needed for ML4?",
            "Which evidence type unlocks each maturity level?",
            "Why can't I select a higher ML?",
            "What is the maturity evidence gate?",
            "Why is my maturity level blocked?",
            "What evidence do I need to move from ML2 to ML3?",
            "What evidence do I need to move from ML3 to ML4?"
        ],

        "keywords": [
            "maturity evidence gate", "ml2 procedure",
            "ml3 record", "ml4 metric", "missing evidence",
            "evidence required for maturity", "blocked maturity",
            "cannot select ml", "procedure record metric"
        ],

        "answer": (
            "The maturity evidence gate requires a Procedure for ML2, "
            "a Procedure plus Operating record for ML3, and a Procedure "
            "plus Operating record plus Metric for ML4. The maturity box "
            "indicates which evidence is missing."
        ),

        "steps": [
            "ML0 records a gap where the activity does not exist or there is no evidence.",
            "ML1 requires the activity to be demonstrated, even if informal.",
            "ML2 requires Procedure evidence.",
            "ML3 requires Procedure and Operating record evidence.",
            "ML4 requires Procedure, Operating record and Metric evidence.",
            "Unspecified evidence does not count towards the maturity evidence gate."
        ],

        "navigation": {
            "label": "Open Maturity Level Guide",
            "route": "/guide#maturity-levels"
        }
    },


    # --------------------------------------------------------
    # 20. SELECT MATURITY LEVEL
    # --------------------------------------------------------

    {
        "id": "select_maturity",
        "category": "Maturity Level",

        "questions": [
            "How do I select a Maturity Level?",
            "How should an auditor assess ML?",
            "How do I score maturity for a requirement?",
            "What is the maturity selection process?",
            "How do I write an ML rationale?",
            "What should I consider before selecting ML?",
            "How do I choose the correct maturity level?"
        ],

        "keywords": [
            "select maturity", "choose ml", "assess ml",
            "score maturity", "maturity rationale",
            "target level", "decision source",
            "maturity selection"
        ],

        "answer": (
            "Select the Maturity Level requirement by requirement. Start "
            "at ML1 and move up one level at a time, stopping at the first "
            "level the evidence does not support. A rationale is required."
        ),

        "steps": [
            "Read the requirement and what it expects.",
            "Collect evidence such as documents, records, interviews and demonstrations.",
            "Attach evidence to the requirement and mark its type.",
            "Start at ML1 and move up one level at a time.",
            "Stop at the first level that the evidence does not support.",
            "Write the rationale in your own words.",
            "If known, record the target level and where the decision came from."
        ],

        "tip": (
            "Only an admin or the audit owner can bypass the evidence gate, "
            "and only with a written override reason. Overrides are logged "
            "and flagged in reports."
        ),

        "navigation": {
            "label": "Open Maturity Level Guide",
            "route": "/guide#maturity-levels"
        }
    },


    # --------------------------------------------------------
    # 21. MATURITY RATIONALE
    # --------------------------------------------------------

    {
        "id": "maturity_rationale",
        "category": "Maturity Level",

        "questions": [
            "What is an ML rationale?",
            "Why is rationale required?",
            "What should I write in the maturity rationale?",
            "How do I justify a maturity score?",
            "What should a good maturity explanation contain?",
            "What does rationale mean in the maturity box?"
        ],

        "keywords": [
            "rationale", "maturity explanation",
            "justify maturity", "ml justification",
            "reason for maturity", "maturity decision",
            "why selected level"
        ],

        "answer": (
            "A rationale explains why the available evidence supports the "
            "selected Maturity Level and what prevents a higher level. "
            "It is required and is one of the first things a reviewer reads."
        ),

        "steps": [
            "State the evidence you reviewed.",
            "Explain how it supports the selected maturity level.",
            "Identify what evidence or practice is missing for the next level.",
            "Keep the explanation specific to the requirement."
        ],

        "navigation": {
            "label": "Open Maturity Level Guide",
            "route": "/guide#maturity-levels"
        }
    },


    # --------------------------------------------------------
    # 22. OVERALL MATURITY / WEAKEST LINK
    # --------------------------------------------------------

    {
        "id": "maturity_weakest_link",
        "category": "Maturity Level",

        "questions": [
            "What is weakest link maturity?",
            "How is overall maturity determined?",
            "Why does the lowest ML matter?",
            "What does weakest link mean in the summary?",
            "How is the overall maturity level calculated?",
            "Why is my overall maturity low?"
        ],

        "keywords": [
            "weakest link", "lowest maturity",
            "overall maturity", "minimum ml",
            "weakest requirement", "maturity distribution",
            "maturity gaps"
        ],

        "answer": (
            "The Guide defines overall weakest-link maturity as the lowest "
            "level among all applicable requirements. The weakest "
            "requirement limits the overall programme. The summary also "
            "shows maturity distribution and gaps against target."
        ),

        "steps": [
            "Review the maturity results for applicable requirements.",
            "Identify the lowest maturity level.",
            "Open the requirement or requirements at that level.",
            "Review the evidence gaps preventing a higher level."
        ],

        "navigation": {
            "label": "Open Maturity Level Guide",
            "route": "/guide#maturity-levels"
        }
    },


    # --------------------------------------------------------
    # 23. SECURITY LEVEL INTRODUCTION
    # --------------------------------------------------------

    {
        "id": "security_level_definition",
        "category": "Security Level",

        "questions": [
            "What is Security Level?",
            "Explain SL",
            "What does Security Level measure?",
            "Is SL about process maturity?",
            "How is technical protection assessed?",
            "Why do we need Security Level?",
            "What does SL indicate?",
            "What is the purpose of SL assessment?"
        ],

        "keywords": [
            "security level", "sl",
            "technical protection", "zone security",
            "conduit security", "resist attack",
            "security assessment", "security score"
        ],

        "answer": (
            "Security Level (SL) describes how strongly the technical "
            "protection of a zone or conduit resists attack. It is "
            "represented by seven values, one for each Foundational "
            "Requirement FR1–FR7, each ranging from 0 to 4."
        ),

        "steps": [
            "Set the target Security Level (SL-T) per zone using the risk assessment.",
            "Answer the applicable technical requirements.",
            "ICAT calculates the achieved Security Level (SL-A) for each Foundational Requirement.",
            "Compare SL-T and SL-A to identify gaps."
        ],

        "navigation": {
            "label": "Open Security Level Guide",
            "route": "/guide#security-levels"
        }
    },


    # --------------------------------------------------------
    # 24. SL-T, SL-A AND SL-C
    # --------------------------------------------------------

    {
        "id": "sl_terms",
        "category": "Security Level",

        "questions": [
            "What is SL-T?",
            "What is SL-A?",
            "What is SL-C?",
            "What is the difference between target achieved and capability security level?",
            "Who sets the target SL?",
            "Can I enter SL-A manually?",
            "How is achieved Security Level calculated?",
            "What does target Security Level mean?",
            "What does capability Security Level mean?"
        ],

        "keywords": [
            "sl-t", "slt", "sl-a", "sla", "sl-c", "slc",
            "target security level", "achieved security level",
            "capability security level", "security target",
            "calculated sl"
        ],

        "answer": (
            "SL-T is the target level set for a zone based on the risk "
            "assessment. SL-A is calculated by ICAT from the technical "
            "requirement answers; you do not type it in. SL-C is the "
            "declared capability of a product or system and is optional "
            "for comparison."
        ),

        "steps": [
            "Set SL-T for each FR1–FR7 on the zone based on the risk assessment.",
            "Optionally record SL-C when a product or system has a declared capability.",
            "Answer the technical requirements honestly.",
            "Review the calculated SL-A on the audit summary."
        ],

        "navigation": {
            "label": "Open Security Level Guide",
            "route": "/guide#security-levels"
        }
    },


    # --------------------------------------------------------
    # 25. SECURITY LEVELS 0-4
    # --------------------------------------------------------

    {
        "id": "sl_levels",
        "category": "Security Level",

        "questions": [
            "What are SL0 SL1 SL2 SL3 and SL4?",
            "Explain Security Levels 0 to 4",
            "What is SL0?",
            "What is SL1?",
            "What is SL2?",
            "What is SL3?",
            "What is SL4?",
            "What threat does SL1 address?",
            "What does SL2 protect against?",
            "What is the difference between SL2 and SL3?",
            "What is the difference between SL3 and SL4?"
        ],

        "keywords": [
            "sl0", "sl1", "sl2", "sl3", "sl4",
            "casual violation", "coincidental",
            "simple means", "sophisticated means",
            "extended resources", "security level scale",
            "security threat level"
        ],

        "answer": (
            "Security Levels range from 0 to 4 and represent increasing "
            "protection expectations against different attacker capabilities."
        ),

        "steps": [
            "SL0 — No specific protection / not assessed. Use 0 or leave the FR blank only where the risk assessment says no protection is required or the FR is out of scope.",
            "SL1 — Protection against casual or coincidental violation, such as mistakes, accidents and unintentional misuse.",
            "SL2 — Protection against intentional violation using simple means, few resources, general skills and low motivation.",
            "SL3 — Protection against intentional violation using sophisticated means, moderate resources, control-system-specific skills and moderate motivation.",
            "SL4 — Protection against intentional violation using sophisticated means, extended resources, control-system-specific skills and high motivation."
        ],

        "navigation": {
            "label": "Open Security Level Guide",
            "route": "/guide#security-levels"
        }
    },


    # --------------------------------------------------------
    # 26. SET TARGET SECURITY LEVEL
    # --------------------------------------------------------

    {
        "id": "set_sl_target",
        "category": "Security Level",

        "questions": [
            "How do I set SL-T?",
            "Where do I enter the target Security Level?",
            "How do I set a Security Level for a zone?",
            "How do I set targets for FR1 to FR7?",
            "Who decides the target Security Level?",
            "Where is the SL-T vector?",
            "How do I record target SL?"
        ],

        "keywords": [
            "set sl-t", "set slt", "target sl",
            "target security level", "zone target",
            "fr1 fr7 target", "sl-t vector",
            "risk assessment target", "zone security target"
        ],

        "answer": (
            "SL-T is recorded on the zone. Set a target from 0 to 4 "
            "for each Foundational Requirement FR1–FR7 based on the "
            "risk assessment. SL-C may optionally be recorded."
        ),

        "steps": [
            "Open Audits by company.",
            "Navigate to the relevant zone.",
            "Set the target for each FR1–FR7.",
            "Use the risk assessment to justify the target.",
            "Optionally record the declared capability SL-C.",
            "Review the target against the achieved level in the audit summary."
        ],

        "navigation": {
            "label": "Open Company-wise Audits",
            "route": "/audits/by-company"
        }
    },


    # --------------------------------------------------------
    # 27. HOW SL-A IS CALCULATED
    # --------------------------------------------------------

    {
        "id": "sl_calculation",
        "category": "Security Level",

        "questions": [
            "How is SL-A calculated?",
            "How does ICAT calculate achieved Security Level?",
            "How is Security Level calculated?",
            "Does Partially count for Security Level?",
            "What happens if one requirement is No?",
            "How does N/A affect SL-A?",
            "Can I manually enter achieved SL?",
            "How do requirements affect the achieved level?"
        ],

        "keywords": [
            "sl-a calculation", "calculate sl-a",
            "security level calculation", "achieved sl",
            "partially not met", "unanswered requirement",
            "n/a security level", "highest level reached",
            "blocking requirement"
        ],

        "answer": (
            "For each Foundational Requirement, level n is achieved only "
            "when every applicable requirement from level n downwards "
            "is fully met with Yes. Partially, No and unanswered count "
            "as not met; N/A is excluded. SL-A is the highest level "
            "reached without a break and cannot exceed the highest level "
            "defined by the loaded requirements for that FR."
        ),

        "steps": [
            "Answer each applicable technical requirement.",
            "Yes counts as fully met.",
            "Partially, No and unanswered count as not met.",
            "N/A is excluded from the calculation.",
            "ICAT checks the requirements at each level from the bottom upward.",
            "The highest level reached without a break becomes SL-A."
        ],

        "tip": (
            "Partially counts as not met for Security Level. "
            "Every applicable requirement at a level and below must be Yes."
        ),

        "navigation": {
            "label": "Open Security Level Guide",
            "route": "/guide#security-levels"
        }
    },


    # --------------------------------------------------------
    # 28. SECURITY LEVEL GAP
    # --------------------------------------------------------

    {
        "id": "security_level_gap",
        "category": "Security Level",

        "questions": [
            "What is the Security Level gap?",
            "How is the SL gap calculated?",
            "What does SL-T minus SL-A mean?",
            "How do I identify Security Level shortfalls?",
            "What are blocking requirements?",
            "How do I know what to fix to achieve the target SL?"
        ],

        "keywords": [
            "security level gap", "sl gap",
            "sl-t minus sl-a", "shortfall",
            "blocking requirements", "security gap",
            "target versus achieved", "sl difference"
        ],

        "answer": (
            "The Security Level gap is calculated as SL-T minus SL-A "
            "for each Foundational Requirement. A positive gap indicates "
            "a shortfall. The application lists blocking requirements "
            "to show what needs attention."
        ),

        "steps": [
            "Open the audit summary.",
            "Locate the Security Level panel.",
            "Compare SL-T and SL-A for each FR.",
            "Review the gap for each FR.",
            "Open the blocking requirements to understand what needs to be fixed."
        ],

        "navigation": {
            "label": "View Audits",
            "route": "/audits"
        }
    },


    # --------------------------------------------------------
    # 29. FOUNDATIONAL REQUIREMENTS
    # --------------------------------------------------------

    {
        "id": "foundational_requirements",
        "category": "Security Level",

        "questions": [
            "What are the seven Foundational Requirements?",
            "Explain FR1 to FR7",
            "What is FR1?",
            "What is FR2?",
            "What is FR3?",
            "What is FR4?",
            "What is FR5?",
            "What is FR6?",
            "What is FR7?",
            "What does IAC mean?",
            "What does Restricted Data Flow mean?",
            "What does Resource Availability mean?"
        ],

        "keywords": [
            "foundational requirements", "fr1", "fr2", "fr3",
            "fr4", "fr5", "fr6", "fr7",
            "iac", "uc", "si", "dc", "rdf", "tre", "ra",
            "identification authentication", "use control",
            "system integrity", "data confidentiality",
            "restricted data flow", "timely response",
            "resource availability"
        ],

        "answer": (
            "The seven Foundational Requirements are the security themes "
            "used for Security Level assessment. Each FR represents a "
            "different area of technical protection."
        ),

        "steps": [
            "FR1 — Identification and authentication control (IAC): verifies that people, devices and software are who they claim to be. Examples include unique accounts, strong passwords and MFA.",
            "FR2 — Use control (UC): ensures each identified user can do only what they are permitted to do. Examples include role-based permissions, least privilege and session locking.",
            "FR3 — System integrity (SI): protects the system from unauthorised changes. Examples include patch management, malware protection and integrity checking.",
            "FR4 — Data confidentiality (DC): protects information from disclosure. Examples include encryption in transit and at rest, and protected backups.",
            "FR5 — Restricted data flow (RDF): limits traffic to what is necessary between zones. Examples include firewall rules, segmentation and conduit controls.",
            "FR6 — Timely response to events (TRE): ensures security events are noticed and acted on quickly. Examples include log monitoring, alerting and incident response.",
            "FR7 — Resource availability (RA): helps systems continue working under stress or attack. Examples include redundancy, DoS protection and tested recovery."
        ],

        "navigation": {
            "label": "Open Security Level Guide",
            "route": "/guide#security-levels"
        }
    },


    # --------------------------------------------------------
    # 30. MATURITY LEVEL VS SECURITY LEVEL
    # --------------------------------------------------------

    {
        "id": "ml_vs_sl",
        "category": "Maturity and Security Levels",

        "questions": [
            "What is the difference between ML and SL?",
            "Maturity Level vs Security Level",
            "How are ML and SL different?",
            "Does higher maturity mean higher security?",
            "Can an organisation have ML1 and SL3?",
            "Do ML and SL affect each other?",
            "Which one measures process and which measures technology?",
            "Are compliance maturity and security level the same?"
        ],

        "keywords": [
            "ml vs sl", "maturity versus security",
            "difference between ml and sl",
            "process maturity", "technical protection",
            "independent scores", "ml sl comparison",
            "does maturity affect security"
        ],

        "answer": (
            "Maturity Level measures how well a process is established "
            "and followed. Security Level measures the strength of "
            "technical protection against attack. They are independent "
            "results and do not influence each other."
        ),

        "steps": [
            "ML applies to each requirement and is assessed by the auditor using evidence.",
            "SL applies to each zone or conduit as a vector across FR1–FR7.",
            "ML ranges from 0 to 4 and uses procedures, operating records and metrics as evidence.",
            "SL ranges from 0 to 4 per FR; SL-T is set from the risk assessment and SL-A is calculated from answers.",
            "Neither ML nor SL changes the compliance percentage.",
            "Review both results separately to understand process maturity and technical protection."
        ],

        "tip": (
            "A mature process can still protect weakly, and a strong technical "
            "control can be operated through an informal process."
        ),

        "navigation": {
            "label": "Open ML vs SL Guide",
            "route": "/guide#compare"
        }
    },


    # --------------------------------------------------------
    # 31. COMPLIANCE PERCENTAGE
    # --------------------------------------------------------

    {
        "id": "compliance_calculation",
        "category": "Audit Results",

        "questions": [
            "How is compliance percentage calculated?",
            "How does ICAT calculate compliance?",
            "What is the compliance score?",
            "Does Partially count in compliance?",
            "Does N/A affect compliance percentage?",
            "What score is given for Yes Partially and No?",
            "Why is my compliance percentage low?",
            "Is compliance percentage the same as maturity?"
        ],

        "keywords": [
            "compliance percentage", "compliance %",
            "compliance score", "calculation",
            "yes score", "partial score", "no score",
            "n/a excluded", "compliance formula"
        ],

        "answer": (
            "The Guide defines compliance percentage as the share of "
            "answered requirements met. Yes counts as 1, Partially "
            "counts as 0.5 and No counts as 0. N/A is excluded."
        ),

        "steps": [
            "Review the answered requirements.",
            "Yes contributes 1.",
            "Partially contributes 0.5.",
            "No contributes 0.",
            "N/A is excluded from the calculation.",
            "The resulting compliance percentage is displayed separately from Maturity and Security Level."
        ],

        "tip": (
            "Compliance percentage, Maturity Level and Security Level "
            "are three separate results. None changes another."
        ),

        "navigation": {
            "label": "Open Audit Guide",
            "route": "/guide#steps"
        }
    },


    # --------------------------------------------------------
    # 32. WORKED EXAMPLE: PATCH MANAGEMENT
    # --------------------------------------------------------

    {
        "id": "example_patch_management",
        "category": "Worked Examples",

        "questions": [
            "Show me an ML example",
            "Give an example of patch management maturity",
            "How is ML3 selected in patch management?",
            "Explain the patch management worked example",
            "What is an example of procedure and operating record evidence?",
            "How do I assess a patch management process?"
        ],

        "keywords": [
            "patch management example", "ml worked example",
            "patch procedure", "patch tickets",
            "patch approval", "ml3 example",
            "maturity example"
        ],

        "answer": (
            "The Guide gives a patch-management example where an approved "
            "procedure and sampled operating records support ML3. "
            "No metrics or trend reporting were found, so ML4 is not supported."
        ),

        "steps": [
            "The requirement concerns maintaining a documented process to evaluate and apply security patches.",
            "Evidence includes Patch Management Procedure v1.4, approved and issued.",
            "Ticket records show 14 patches evaluated during the last 12 months, with 11 signed approvals.",
            "The selected level is ML3 — Defined/Practiced.",
            "Three of the 14 sampled patches have no approval record.",
            "No metric on patch lead time was found.",
            "The illustrative next action is to raise a Medium-severity finding for missing approvals and recommend tracking patch lead time."
        ],

        "tip": (
            "This is an illustrative scenario, not an official IEC 62443 "
            "requirement. The actual evidence and assessment decide the level."
        ),

        "navigation": {
            "label": "Open Worked Examples",
            "route": "/guide#examples"
        }
    },


    # --------------------------------------------------------
    # 33. WORKED EXAMPLE: REMOTE ACCESS
    # --------------------------------------------------------

    {
        "id": "example_remote_access",
        "category": "Worked Examples",

        "questions": [
            "Show me an SL example",
            "Give an example of remote access Security Level",
            "How is SL2 achieved?",
            "Explain the remote access worked example",
            "How do Yes and Partially affect SL-A?",
            "Give an example of SL-T 2 and SL-A 2"
        ],

        "keywords": [
            "remote access example", "sl worked example",
            "vpn example", "mfa example",
            "sl-t 2", "sl-a 2", "remote access security",
            "sl2 example"
        ],

        "answer": (
            "The Guide gives an example for FR1 in the DMZ-Remote Access "
            "zone. The risk assessment sets SL-T to 2. VPN configuration "
            "shows unique accounts and MFA, and authentication logs show "
            "no shared accounts in the last 90 days. All applicable SL1 "
            "and SL2 requirements are Yes, while one SL3 requirement is "
            "Partially. Therefore SL-A is 2 and there is no gap against SL-T."
        ),

        "steps": [
            "The zone is DMZ-Remote Access.",
            "The risk assessment sets SL-T for FR1 to 2.",
            "VPN configuration shows unique accounts and MFA enabled.",
            "Authentication logs show no shared accounts in the last 90 days.",
            "All applicable SL1 and SL2 requirements are Yes.",
            "One SL3 requirement is Partially.",
            "ICAT calculates SL-A as 2.",
            "SL-A meets SL-T, so there is no gap."
        ],

        "navigation": {
            "label": "Open Worked Examples",
            "route": "/guide#examples"
        }
    },


    # --------------------------------------------------------
    # 34. WORKED EXAMPLE: SAME CONTROL, ML VS SL
    # --------------------------------------------------------

    {
        "id": "example_ml_sl_firewall",
        "category": "Worked Examples",

        "questions": [
            "Can the same control have different ML and SL?",
            "Give an example where ML is low but SL is high",
            "Explain the firewall ML versus SL example",
            "Can a firewall have ML1 and SL2?",
            "How can technical security be strong but process maturity weak?"
        ],

        "keywords": [
            "firewall example", "ml1 sl2",
            "same control", "ml sl example",
            "firewall rules", "weak process",
            "strong technical protection"
        ],

        "answer": (
            "The Guide explains that firewall rules can have reasonably "
            "strong technical protection while the process for reviewing "
            "those rules remains informal. The example selects ML1 and "
            "FR5 SL-A 2, showing that Maturity and Security Level are independent."
        ),

        "steps": [
            "The firewall rule base shows default-deny and documented exceptions.",
            "This technical evidence supports FR5 (Restricted Data Flow) SL-A 2.",
            "There is no written procedure for reviewing firewall rules.",
            "Reviews happen informally, so process maturity is ML1.",
            "An illustrative finding is that firewall rule review is not documented.",
            "The recommended improvement is to write and approve a procedure, then maintain review records."
        ],

        "navigation": {
            "label": "Open Worked Examples",
            "route": "/guide#examples"
        }
    },


    # --------------------------------------------------------
    # 35. FINDINGS
    # --------------------------------------------------------

    {
        "id": "record_findings",
        "category": "Findings and Remediation",

        "questions": [
            "How do I create a finding?",
            "How do I record an audit finding?",
            "Where can I add findings?",
            "How do I document a gap?",
            "What information should a finding contain?",
            "How do I link a finding to a requirement?",
            "How do I record observations and recommendations?"
        ],

        "keywords": [
            "create finding", "add finding",
            "record finding", "audit finding",
            "document gap", "finding severity",
            "finding recommendation", "finding observation",
            "link requirement"
        ],

        "answer": (
            "Findings record gaps or weaknesses identified during an audit. "
            "The Guide instructs auditors to add a finding with a required "
            "severity, link it to a requirement, and document the observation, "
            "comment and recommendation."
        ),

        "steps": [
            "Open Findings & Remediation for the audit.",
            "Choose the option to add a finding.",
            "Select the required severity.",
            "Link the finding to the relevant requirement.",
            "Write the observation, comment and recommendation.",
            "Review and save the finding."
        ],

        "tip": (
            "Describe the gap and the evidence you examined, "
            "not the person responsible."
        ),

        "navigation": {
            "label": "View Audits",
            "route": "/audits"
        }
    },


    # --------------------------------------------------------
    # 36. GENERATE FINDINGS FROM NO ANSWERS
    # --------------------------------------------------------

    {
        "id": "generate_findings",
        "category": "Findings and Remediation",

        "questions": [
            "Can I generate findings automatically?",
            "What does Generate from No answers do?",
            "How do I create findings from No responses?",
            "Can ICAT create draft findings?",
            "How do I generate findings from checklist answers?"
        ],

        "keywords": [
            "generate findings", "generate from no answers",
            "no answers", "automatic findings",
            "draft findings", "finding generation",
            "no response finding"
        ],

        "answer": (
            "The Guide states that Generate from No answers creates draft "
            "findings for every requirement answered No. The auditor should "
            "review and adjust each draft before relying on it."
        ),

        "steps": [
            "Open Findings & Remediation for the audit.",
            "Choose Generate from No answers.",
            "Review the generated draft findings.",
            "Adjust the observation, severity and recommendation as needed.",
            "Save the findings after review."
        ],

        "navigation": {
            "label": "View Audits",
            "route": "/audits"
        }
    },


    # --------------------------------------------------------
    # 37. FINDING NOT APPLICABLE
    # --------------------------------------------------------

    {
        "id": "finding_not_applicable",
        "category": "Findings and Remediation",

        "questions": [
            "Can a finding be marked Not applicable?",
            "Why does a finding need N/A justification?",
            "How do I mark a finding as not applicable?",
            "What happens when a finding is not applicable?"
        ],

        "keywords": [
            "finding not applicable", "finding n/a",
            "finding justification", "na finding",
            "not applicable finding"
        ],

        "answer": (
            "A finding set to Not applicable needs a justification. "
            "Explain why the finding does not apply."
        ),

        "steps": [
            "Open the relevant finding.",
            "Select Not applicable where appropriate.",
            "Provide the required justification.",
            "Save the finding."
        ],

        "navigation": {
            "label": "View Audits",
            "route": "/audits"
        }
    },


    # --------------------------------------------------------
    # 38. REVIEW BEFORE FINALISING
    # --------------------------------------------------------

    {
        "id": "review_before_finalising",
        "category": "Audit Management",

        "questions": [
            "What should I check before submitting an audit?",
            "How do I review an audit before finalising?",
            "What are the audit completion checks?",
            "How do I know whether my audit is ready?",
            "What should I verify before Submit Audit?",
            "Can I submit an audit with unanswered requirements?"
        ],

        "keywords": [
            "before finalising", "finalise audit",
            "submit audit", "audit completion",
            "completion checks", "unanswered",
            "missing evidence", "na justification",
            "maturity rationale", "audit warnings"
        ],

        "answer": (
            "Before finalising, review unanswered requirements and missing "
            "evidence. Confirm that every N/A has a justification and every "
            "Maturity Level has a rationale. Review maturity warnings and "
            "submit the audit when the assessment is ready."
        ),

        "steps": [
            "Filter for Unanswered requirements.",
            "Filter for Missing evidence.",
            "Confirm every N/A answer has a justification.",
            "Confirm every Maturity Level has a rationale.",
            "Review warnings in the maturity boxes.",
            "Choose Submit Audit when satisfied.",
            "A completed audit can then be archived as a read-only record."
        ],

        "navigation": {
            "label": "View Audits",
            "route": "/audits"
        }
    },


    # --------------------------------------------------------
    # 39. AUDIT ARCHIVING
    # --------------------------------------------------------

    {
        "id": "archive_audit",
        "category": "Audit Management",

        "questions": [
            "What happens after submitting an audit?",
            "Can I archive a completed audit?",
            "What does Archive Audit mean?",
            "Can an archived audit be edited?",
            "Can an archived audit be deleted?",
            "What is a read-only audit?"
        ],

        "keywords": [
            "archive audit", "archived audit",
            "read only", "completed audit",
            "after submission", "lock audit",
            "edit archived audit", "delete archived audit"
        ],

        "answer": (
            "A completed audit can be archived. The Guide describes an "
            "archived audit as a read-only record that cannot be edited or deleted."
        ),

        "steps": [
            "Complete the audit assessment.",
            "Review the results and missing information.",
            "Choose Submit Audit to mark it complete.",
            "Archive the completed audit when appropriate.",
            "Use the archived record for future reference."
        ],

        "navigation": {
            "label": "View Audits",
            "route": "/audits"
        }
    },


    # --------------------------------------------------------
    # 40. AUDIT SUMMARY AND RESULTS
    # --------------------------------------------------------

    {
        "id": "audit_summary",
        "category": "Audit Results",

        "questions": [
            "Where can I see audit results?",
            "What is displayed on the audit summary?",
            "How do I review the audit summary?",
            "Where can I see compliance progress?",
            "Where can I see maturity distribution?",
            "Where can I compare SL-T and SL-A?",
            "How do I understand audit results?"
        ],

        "keywords": [
            "audit summary", "audit results",
            "compliance progress", "per area results",
            "maturity distribution", "weakest link",
            "security level panel", "sl-t sl-a",
            "audit progress"
        ],

        "answer": (
            "The audit Summary shows compliance percentage, progress, "
            "per-area results, the Maturity panel and the Security Level "
            "panel. The Maturity panel includes distribution, weakest "
            "link and gaps against target. The Security Level panel "
            "compares SL-T and SL-A per Foundational Requirement."
        ),

        "steps": [
            "Open the relevant audit.",
            "Navigate to its Summary.",
            "Review compliance percentage and progress.",
            "Review per-area results.",
            "Review maturity distribution, weakest link and target gaps.",
            "Review SL-T versus SL-A for each FR where Security Level applies."
        ],

        "navigation": {
            "label": "View Audits",
            "route": "/audits"
        }
    },


    # --------------------------------------------------------
    # 41. REPORTS
    # --------------------------------------------------------

    {
        "id": "export_reports",
        "category": "Reports",

        "questions": [
            "How do I generate an audit report?",
            "How can I download a report?",
            "Can I export a PDF report?",
            "Can I download an Excel report?",
            "How do I generate a consolidated report?",
            "Can I generate a report for one audit?",
            "Where can I get the audit report?",
            "How do I export reports across facilities?"
        ],

        "keywords": [
            "generate report", "download report",
            "export report", "pdf report",
            "excel report", "consolidated report",
            "audit report", "facility report",
            "report generation"
        ],

        "answer": (
            "The Guide states that you can download a PDF or Excel report "
            "for one audit, or a consolidated report across facilities "
            "from the Dashboard."
        ),

        "steps": [
            "Open the Dashboard or the relevant audit.",
            "For an individual audit, open its results and report options.",
            "Choose the available PDF or Excel report format.",
            "For a consolidated report across facilities, use the Dashboard report option."
        ],

        "navigation": {
            "label": "Open Dashboard",
            "route": "/"
        }
    },


    # --------------------------------------------------------
    # 42. DASHBOARD
    # --------------------------------------------------------

    {
        "id": "dashboard",
        "category": "Dashboard",

        "questions": [
            "What is shown on the Dashboard?",
            "How do I use the Dashboard?",
            "What can I compare on the Dashboard?",
            "Can I compare different audit cycles?",
            "Can I compare standards and sites?",
            "Where can I see audit trends?"
        ],

        "keywords": [
            "dashboard", "dashboard overview",
            "compare standards", "sites", "systems",
            "owners", "audit cycles", "audit comparison",
            "dashboard results", "audit trends"
        ],

        "answer": (
            "The Dashboard provides access to Conduct Audit, View Audits "
            "and company-wise views. It compares standards, sites, systems, "
            "owners and audit cycles."
        ),

        "steps": [
            "Open the Dashboard.",
            "Use Conduct Audit to start an assessment.",
            "Use View Audits to access audit records.",
            "Use company-wise views to review company assessments.",
            "Review the available comparisons across standards, sites, systems, owners and cycles."
        ],

        "navigation": {
            "label": "Open Dashboard",
            "route": "/"
        }
    },


    # --------------------------------------------------------
    # 43. CORRECTIVE ACTIONS
    # --------------------------------------------------------

    {
        "id": "corrective_actions",
        "category": "Findings and Remediation",

        "questions": [
            "How do I plan corrective actions?",
            "How do I assign an action to a user?",
            "How do I add remediation actions?",
            "How do I assign an owner and due date?",
            "How do I track a corrective action?",
            "How do I close a remediation action?",
            "What happens when all actions are closed?"
        ],

        "keywords": [
            "corrective action", "remediation action",
            "assign owner", "due date", "action status",
            "closure note", "close action",
            "finding closure", "remediation tracking"
        ],

        "answer": (
            "Add remediation actions to findings with an owner, due date "
            "and status. Close an action with a closure note. A finding "
            "closes only when all of its actions are closed."
        ),

        "steps": [
            "Open the finding.",
            "Add a remediation action.",
            "Assign an owner, either a user or a name.",
            "Set the due date.",
            "Update the action status as work progresses.",
            "Add a closure note when closing the action.",
            "The finding closes only when all associated actions are closed."
        ],

        "navigation": {
            "label": "Open Tracker",
            "route": "/tracker"
        }
    },


    # --------------------------------------------------------
    # 44. TRACKER
    # --------------------------------------------------------

    {
        "id": "tracker",
        "category": "Findings and Remediation",

        "questions": [
            "What is the Tracker?",
            "Where can I track findings?",
            "How do I see remediation progress?",
            "How can I find overdue actions?",
            "Where are all findings and actions listed?",
            "How do I monitor corrective actions across audits?"
        ],

        "keywords": [
            "tracker", "findings tracker",
            "remediation tracker", "overdue",
            "overdue actions", "action tracking",
            "cross audit findings", "action progress"
        ],

        "answer": (
            "The Tracker lists findings and remediation actions across "
            "audits. Overdue items are highlighted so they can be followed up."
        ),

        "steps": [
            "Open the Tracker.",
            "Review findings and remediation actions across audits.",
            "Use the Overdue filter to identify overdue items.",
            "Review the owner, due date and status.",
            "Follow up on actions until they are closed."
        ],

        "tip": (
            "Clients with a Viewer role can follow these actions "
            "for audits shared with them."
        ),

        "navigation": {
            "label": "Open Tracker",
            "route": "/tracker"
        }
    },


    # --------------------------------------------------------
    # 45. NEXT AUDIT CYCLE
    # --------------------------------------------------------

    {
        "id": "next_audit_cycle",
        "category": "Audit Management",

        "questions": [
            "How do I compare audit cycles?",
            "How do I track improvement in the next audit?",
            "Can I compare results from previous audits?",
            "How can I monitor improvement over time?",
            "What is an audit cycle tag?"
        ],

        "keywords": [
            "next audit cycle", "audit cycle",
            "compare results", "improvement over time",
            "previous cycle", "cycle comparison",
            "audit improvement"
        ],

        "answer": (
            "Use consistent audit-cycle tags so that audits belonging "
            "to the same cycle can be compared. At the next audit cycle, "
            "compare results on the Dashboard to review improvement."
        ),

        "steps": [
            "Use a consistent audit-cycle label when creating audits.",
            "Complete the current audit and record corrective actions.",
            "Conduct the next audit cycle.",
            "Compare results on the Dashboard to see improvement."
        ],

        "navigation": {
            "label": "Open Dashboard",
            "route": "/"
        }
    },


    # --------------------------------------------------------
    # 46. NOT YET SUPPORTED FEATURES
    # --------------------------------------------------------

    {
        "id": "unsupported_features",
        "category": "Application Help",

        "questions": [
            "Does ICAT send automatic reminders?",
            "Can the application email overdue action reminders?",
            "Can I import evidence directly from other tools?",
            "Can ICAT automatically import evidence?",
            "What features are not supported yet?",
            "Does ICAT support automated emails?",
            "Can I receive overdue notifications?"
        ],

        "keywords": [
            "automatic emails", "email reminders",
            "overdue reminders", "notifications",
            "import evidence", "external tools",
            "unsupported features", "not supported",
            "automated reminders"
        ],

        "answer": (
            "The Guide currently lists two features as not yet supported: "
            "automatic emails or reminders for overdue actions, and importing "
            "evidence directly from other tools."
        ),

        "steps": [
            "For overdue actions, use the Tracker's Overdue filter.",
            "For evidence from other tools, use the currently available evidence upload process."
        ],

        "navigation": {
            "label": "Open Tracker",
            "route": "/tracker"
        }
    },


    # --------------------------------------------------------
    # 47. GLOSSARY
    # --------------------------------------------------------

    {
        "id": "glossary",
        "category": "Application Help",

        "questions": [
            "What is a requirement?",
            "What is a BR and RE?",
            "What is a Foundational Requirement?",
            "What is a zone?",
            "What is a conduit?",
            "What does SL-T SL-A and SL-C mean?",
            "What is evidence?",
            "What is a finding?",
            "What is a remediation action?",
            "What does archive mean?",
            "Explain the audit terminology",
            "What do the terms in ICAT mean?"
        ],

        "keywords": [
            "glossary", "terminology", "br", "re",
            "base requirement", "requirement enhancement",
            "foundational requirement", "zone", "conduit",
            "evidence definition", "finding definition",
            "remediation definition", "archive definition"
        ],

        "answer": (
            "Here are the key terms used in ICAT and the Audit Guide."
        ),

        "steps": [
            "Audit / assessment: one evaluation of a company against a chosen standard.",
            "Requirement: a single thing the standard asks for, for example SP.01.01. Maturity is scored per requirement.",
            "BR / RE: Base Requirement / Requirement Enhancement — an extra, stronger step added to a base requirement.",
            "Foundational Requirement (FR): one of seven security themes, FR1–FR7, used for Security Level.",
            "Zone / conduit: a group of assets with the same security needs is a zone; a communication path between zones is a conduit.",
            "SL-T / SL-A / SL-C: Target / Achieved / Capability Security Level.",
            "Evidence: anything that proves an answer, including documents, records, logs, configurations and interview notes.",
            "Finding: a recorded gap or weakness with a severity and recommendation.",
            "Remediation action: a task to fix a finding, with an owner, due date and status.",
            "Archive: locks a completed audit as a read-only record that cannot be edited or deleted."
        ],

        "navigation": {
            "label": "Open Audit Guide",
            "route": "/guide#glossary"
        }
    },


    # --------------------------------------------------------
    # 48. HELP TOOLTIP: TARGET SL
    # --------------------------------------------------------

    {
        "id": "help_sl_target",
        "category": "Application Help",

        "questions": [
            "What is Target Security Level?",
            "What does target SL mean?",
            "What is the target SL decision?",
            "Where does the target level come from?"
        ],

        "keywords": [
            "target sl", "sl target",
            "target security level", "sl decision",
            "risk assessment target"
        ],

        "answer": (
            "The target Security Level is the decision for the level a "
            "requirement or zone should reach, together with where the "
            "decision came from. The calculated SL-A is shown on the "
            "summary, while the per-zone SL-T vector is set on the zone."
        ),

        "steps": [
            "Use the risk assessment to determine the target.",
            "Set the per-zone SL-T vector.",
            "Record the decision source where applicable.",
            "Compare the target with the achieved level on the summary."
        ],

        "navigation": {
            "label": "Open Security Level Guide",
            "route": "/guide#security-levels"
        }
    },


    # --------------------------------------------------------
    # 49. HELP TOOLTIP: DECISION SOURCE
    # --------------------------------------------------------

    {
        "id": "help_decision_source",
        "category": "Application Help",

        "questions": [
            "What is decision source?",
            "What should I select under Decision based on?",
            "What does decision based on mean?",
            "Where did the maturity decision come from?"
        ],

        "keywords": [
            "decision source", "decision based on",
            "client input", "interview source",
            "document review", "site observation"
        ],

        "answer": (
            "Decision source records where the information behind the "
            "decision came from. Examples include client input, interview, "
            "document review or site observation. This helps a reviewer "
            "follow the reasoning."
        ),

        "steps": [
            "Identify the source used for the decision.",
            "Select or record the applicable source.",
            "Make sure the source is consistent with the evidence reviewed."
        ],

        "navigation": {
            "label": "Open Maturity Level Guide",
            "route": "/guide#maturity-levels"
        }
    },


    # --------------------------------------------------------
    # 50. HELP TOOLTIP: RATIONALE
    # --------------------------------------------------------

    {
        "id": "help_rationale",
        "category": "Application Help",

        "questions": [
            "What is rationale?",
            "Why do I need to enter a rationale?",
            "What should I write in rationale?",
            "Explain the rationale field"
        ],

        "keywords": [
            "rationale field", "why rationale",
            "rationale meaning", "maturity rationale",
            "explain selected level"
        ],

        "answer": (
            "Rationale means explaining in one or two sentences why the "
            "evidence supports the selected level and what prevents a "
            "higher level. It is what a reviewer reads first."
        ),

        "steps": [
            "Mention the evidence reviewed.",
            "Explain why it supports the selected level.",
            "Mention what is missing for a higher level."
        ],

        "navigation": {
            "label": "Open Maturity Level Guide",
            "route": "/guide#maturity-levels"
        }
    },


    # --------------------------------------------------------
    # 51. HELP TOOLTIP: NA JUSTIFICATION
    # --------------------------------------------------------

    {
        "id": "help_na_justification",
        "category": "Application Help",

        "questions": [
            "Why is N/A justification required?",
            "Why do I need to explain Not Applicable?",
            "What should I write for N/A?",
            "What is an example of N/A justification?"
        ],

        "keywords": [
            "na justification", "n/a reason",
            "not applicable reason", "why justification",
            "na explanation"
        ],

        "answer": (
            "Not Applicable removes a requirement from the score, so the "
            "reason must be recorded. Explain why the requirement does "
            "not apply. For example, there may be no wireless networks "
            "in the plant."
        ),

        "steps": [
            "Select N/A only when the requirement genuinely does not apply.",
            "Enter a clear reason.",
            "Explain the scope or condition that makes it inapplicable.",
            "Save the answer after providing the justification."
        ],

        "navigation": {
            "label": "Open Audit Guide",
            "route": "/guide#steps"
        }
    },


    # --------------------------------------------------------
    # 52. HELP TOOLTIP: GAP
    # --------------------------------------------------------

    {
        "id": "help_gap",
        "category": "Application Help",

        "questions": [
            "What does gap mean?",
            "What is the Security Level gap?",
            "What does a positive gap indicate?",
            "How do I understand the gap value?"
        ],

        "keywords": [
            "gap meaning", "security gap",
            "positive gap", "target minus achieved",
            "sl gap meaning", "shortfall meaning"
        ],

        "answer": (
            "A gap is calculated as target minus achieved. A positive "
            "number indicates a shortfall. The blocking requirements "
            "show what needs to be fixed."
        ),

        "steps": [
            "Compare the target and achieved values.",
            "Calculate target minus achieved.",
            "Review positive gaps.",
            "Inspect the blocking requirements to identify what needs attention."
        ],

        "navigation": {
            "label": "Open Security Level Guide",
            "route": "/guide#security-levels"
        }
    },


    # --------------------------------------------------------
    # 53. HELP TOOLTIP: TAGS
    # --------------------------------------------------------

    {
        "id": "help_tags",
        "category": "Application Help",

        "questions": [
            "What are audit tags?",
            "Why do we need site and system tags?",
            "What is an audit cycle tag?",
            "Are tags mandatory?",
            "What are optional audit tags?"
        ],

        "keywords": [
            "tags", "site tag", "system tag",
            "business unit", "audit cycle",
            "optional tags", "dashboard filters"
        ],

        "answer": (
            "Site, system, business unit and audit-cycle tags are optional. "
            "They help filter dashboards, search and reports. Use consistent "
            "wording each time."
        ),

        "steps": [
            "Add the relevant site, system, business unit or audit-cycle tag when creating an audit.",
            "Use consistent names across related audits.",
            "Use the tags to filter dashboards, search and reports."
        ],

        "navigation": {
            "label": "Conduct an Audit",
            "route": "/audit/new"
        }
    },


    # --------------------------------------------------------
    # 54. VIEWER ROLE
    # --------------------------------------------------------

    {
        "id": "viewer_role",
        "category": "Application Help",

        "questions": [
            "Can a Viewer see remediation actions?",
            "What can a Viewer do in the Tracker?",
            "Can clients follow corrective actions?",
            "Can a Viewer access shared audit actions?"
        ],

        "keywords": [
            "viewer", "viewer role",
            "client viewer", "shared audits",
            "view remediation", "follow actions"
        ],

        "answer": (
            "The Guide states that clients with a Viewer role can follow "
            "remediation actions for audits shared with them."
        ),

        "steps": [
            "Make sure the audit is shared with the Viewer.",
            "The Viewer can follow the available actions for that shared audit.",
            "Use the Tracker to review the actions."
        ],

        "navigation": {
            "label": "Open Tracker",
            "route": "/tracker"
        }
    }

]


# ============================================================
# SUGGESTED QUESTIONS FOR THE CHATBOT
# ============================================================

SUGGESTED_QUESTIONS = [
    {
        "category": "Getting Started",
        "question": "How do I conduct a new audit?",
        "intent": "start_audit"
    },
    {
        "category": "Audit Management",
        "question": "How can I view conducted audits?",
        "intent": "view_audits"
    },
    {
        "category": "Checklist",
        "question": "What do Yes, Partially, No and N/A mean?",
        "intent": "answer_options"
    },
    {
        "category": "Evidence",
        "question": "How do I upload evidence?",
        "intent": "evidence_upload"
    },
    {
        "category": "Maturity Level",
        "question": "Explain ML0 to ML4",
        "intent": "maturity_levels"
    },
    {
        "category": "Security Level",
        "question": "What is the difference between SL-T and SL-A?",
        "intent": "sl_terms"
    },
    {
        "category": "Findings",
        "question": "How do I create findings?",
        "intent": "record_findings"
    },
    {
        "category": "Reports",
        "question": "How do I download an audit report?",
        "intent": "export_reports"
    },
    {
        "category": "Remediation",
        "question": "How do I track corrective actions?",
        "intent": "tracker"
    },
    {
        "category": "Help",
        "question": "What is the difference between ML and SL?",
        "intent": "ml_vs_sl"
    }
]


# ============================================================
# CATEGORY LIST
# ============================================================

ASSISTANT_CATEGORIES = [
    "Getting Started",
    "Audit Management",
    "Checklist Assessment",
    "Evidence Management",
    "Maturity Level",
    "Security Level",
    "Maturity and Security Levels",
    "Worked Examples",
    "Findings and Remediation",
    "Audit Results",
    "Reports",
    "Dashboard",
    "Application Help"
]


# ============================================================
# KNOWLEDGE BASE LOOKUP
# ============================================================

def get_intent_by_id(intent_id):
    """Return one predefined intent using its unique ID."""

    for intent in ASSISTANT_INTENTS:
        if intent["id"] == intent_id:
            return intent

    return None


def get_suggested_questions(limit=6):
    """Return suggested questions for the chatbot opening screen."""

    return SUGGESTED_QUESTIONS[:limit]


def get_all_categories():
    """Return all available assistant categories."""

    return ASSISTANT_CATEGORIES
