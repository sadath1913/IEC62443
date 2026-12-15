// Static IEC 62443-3-2 definitions — used as fallback when DB is empty

export const CHECKLIST_TYPES = [
  {
    id: '12345-3',
    label: 'ABC 12345-3',
    subtypes: [
      { id: '12345-3-1', label: '12345-3-1' },
      { id: '12345-3-2', label: '12345-3-2' },
      { id: '12345-3-3', label: '12345-3-3' },
    ],
  },
  {
    id: '12345-4',
    label: 'ABC 12345-4',
    subtypes: [
      { id: '12345-4-1', label: '12345-4-1' },
    ],
  },
];

// field_types array drives which answer widgets appear per question:
//   'compliance'  → Yes / Partial / No / N/A pills
//   'radio'       → custom radio list (needs options[])
//   'checkbox'    → custom checkbox list (needs options[])
//   'text'        → single-line text input
//   'textarea'    → multi-line observation / evidence textarea
//   'file'        → file attachment uploader

export const PHASES = [
  {
    id: 1,
    label: 'Project Scoping & Asset Inventory',
    questions: [
      {
        id: 'q1_1', ref: '1.1', title: 'Scope Definition',
        text: 'Has the IACS scope been formally defined, documented, and agreed upon by all relevant stakeholders, including OT/IT boundaries?',
        field_types: ['compliance', 'textarea'], options: [],
        placeholder: 'Reference to scope document, sign-off records…',
      },
      {
        id: 'q1_2', ref: '1.2', title: 'Asset Inventory',
        text: 'Is a complete and up-to-date inventory of IACS assets (hardware, software, firmware, communication links) maintained?',
        field_types: ['compliance', 'textarea', 'file'], options: [],
        placeholder: 'Asset register reference, version, last updated…',
      },
      {
        id: 'q1_3', ref: '1.3', title: 'System Architecture Documentation',
        text: 'Are network topology diagrams and system architecture documents available and current, reflecting the actual installed configuration?',
        field_types: ['compliance', 'textarea', 'file'], options: [],
        placeholder: 'Diagram reference, revision date…',
      },
    ],
  },
  {
    id: 2,
    label: 'Threat & Hazard Identification',
    questions: [
      {
        id: 'q2_1', ref: '2.1', title: 'Threat Catalogue',
        text: 'Has a structured threat catalogue been developed referencing recognised sources (e.g. MITRE ATT&CK for ICS, IEC 62443-3-2 Annex)?',
        field_types: ['compliance', 'textarea'], options: [],
        placeholder: 'Catalogue reference, date, source frameworks used…',
      },
      {
        id: 'q2_2', ref: '2.2', title: 'Hazard & Consequence Analysis',
        text: 'Have potential hazards and their safety, environmental, and operational consequences been identified and documented for each threat scenario?',
        field_types: ['compliance', 'textarea'], options: [],
        placeholder: 'HAZOP/consequence analysis reference…',
      },
      {
        id: 'q2_3', ref: '2.3', title: 'Threat Actor Profiling',
        text: 'Have threat actors (insiders, nation-states, hacktivists, etc.) and their capabilities, motivations, and likely attack vectors been assessed?',
        field_types: ['compliance', 'textarea'], options: [],
        placeholder: 'Threat intelligence sources, actor profiles used…',
      },
    ],
  },
  {
    id: 3,
    label: 'Risk Assessment Methodology',
    questions: [
      {
        id: 'q3_1', ref: '3.1', title: 'Methodology Selection',
        text: 'Has a recognised risk assessment methodology (e.g. IEC 62443-3-2, NIST SP 800-82, ISA-62443) been formally selected and documented?',
        field_types: ['compliance', 'textarea'], options: [],
        placeholder: 'Methodology document reference…',
      },
      {
        id: 'q3_2', ref: '3.2', title: 'Likelihood & Consequence Criteria',
        text: 'Are likelihood and consequence rating scales defined, agreed, and consistently applied across all risk assessments?',
        field_types: ['compliance', 'textarea'], options: [],
        placeholder: 'Risk matrix, criteria document reference…',
      },
      {
        id: 'q3_3', ref: '3.3', title: 'Risk Acceptance Criteria',
        text: 'Have risk acceptance thresholds been formally defined and approved by asset owner management?',
        field_types: ['compliance', 'textarea'], options: [],
        placeholder: 'Risk acceptance policy, approval records…',
      },
    ],
  },
  {
    id: 4,
    label: 'Zone & Conduit Segmentation',
    questions: [
      {
        id: 'q4_1', ref: '4.1', title: 'Zone Definition',
        text: 'Have security zones been defined based on asset criticality, function, and required Security Level, consistent with IEC 62443-3-2 §5?',
        field_types: ['compliance', 'textarea'], options: [],
        placeholder: 'Zone definition document, zone diagram reference…',
      },
      {
        id: 'q4_2', ref: '4.2', title: 'Conduit Identification',
        text: 'Have all conduits (communication paths between zones) been identified, documented, and assessed for risk?',
        field_types: ['compliance', 'textarea'], options: [],
        placeholder: 'Conduit register, data flow diagram reference…',
      },
      {
        id: 'q4_3', ref: '4.3', title: 'DMZ & Air-Gap Controls',
        text: 'Where IT/OT interfaces exist, has a DMZ or compensating control been implemented and validated?',
        field_types: ['compliance', 'textarea'], options: [],
        placeholder: 'Network architecture evidence, firewall rule review…',
      },
    ],
  },
  {
    id: 5,
    label: 'Security Level Assignment (SL-T)',
    questions: [
      {
        id: 'q5_1', ref: '5.1', title: 'Target SL Determination',
        text: 'Has a Target Security Level (SL-T) been assigned to each zone and conduit using the IEC 62443-3-2 methodology?',
        field_types: ['compliance', 'textarea'], options: [],
        placeholder: 'SL-T assignment table, rationale document…',
      },
      {
        id: 'q5_2', ref: '5.2', title: 'SL-C vs SL-T Gap Analysis',
        text: 'Has a gap analysis been performed comparing Capability Security Level (SL-C) of deployed products against the SL-T for each zone?',
        field_types: ['compliance', 'textarea', 'file'], options: [],
        placeholder: 'Gap analysis report, product SL-C certificates…',
      },
      {
        id: 'q5_3', ref: '5.3', title: 'Compensating Controls for Gaps',
        text: 'Where SL-C falls below SL-T, have compensating controls been identified, implemented, and verified?',
        field_types: ['compliance', 'textarea'], options: [],
        placeholder: 'Compensating control register, verification evidence…',
      },
    ],
  },
  {
    id: 6,
    label: 'Risk Treatment & Countermeasures',
    questions: [
      {
        id: 'q6_1', ref: '6.1', title: 'Treatment Plan',
        text: 'Has a formal risk treatment plan been produced for all risks exceeding the acceptance threshold, with owners and due dates assigned?',
        field_types: ['compliance', 'textarea'], options: [],
        placeholder: 'Risk treatment plan document, issue tracker reference…',
      },
      {
        id: 'q6_2', ref: '6.2', title: 'Countermeasure Validation',
        text: 'Have implemented countermeasures been tested or reviewed to confirm they reduce risk to an acceptable level?',
        field_types: ['compliance', 'textarea', 'file'], options: [],
        placeholder: 'Test records, penetration test reports, review evidence…',
      },
      {
        id: 'q6_3', ref: '6.3', title: 'Residual Risk Acceptance',
        text: 'Has residual risk been formally accepted by an accountable risk owner after treatment?',
        field_types: ['compliance', 'textarea'], options: [],
        placeholder: 'Risk acceptance register, escalation records…',
      },
    ],
  },
  {
    id: 7,
    label: 'Review, Approval & Documentation',
    questions: [
      {
        id: 'q7_1', ref: '7.1', title: 'Independent Review',
        text: 'Has the risk assessment undergone an independent peer review validating assumptions, threat models, and risk ratings?',
        field_types: ['compliance', 'text', 'textarea'], options: [],
        placeholder: 'Reviewer name, organisation, date of review…',
      },
      {
        id: 'q7_2', ref: '7.2', title: 'Management Approval',
        text: 'Has asset owner management formally approved the risk assessment findings and SL-T decisions?',
        field_types: ['compliance', 'text', 'textarea'], options: [],
        placeholder: 'Approver name, title, sign-off date…',
      },
      {
        id: 'q7_3', ref: '7.3', title: 'Final Report',
        text: 'Has a final Risk Assessment Report been compiled (zones, conduits, SL-T, requirements) and archived for audit and compliance?',
        field_types: ['compliance', 'textarea', 'file'], options: [],
        placeholder: 'Report ID, version, archive location…',
      },
    ],
  },
  {
    id: 8,
    label: 'Ongoing Maintenance & Re-assessment',
    questions: [
      {
        id: 'q8_1', ref: '8.1', title: 'Change Monitoring',
        text: 'Is there a documented process to track IACS changes and trigger re-assessments when significant changes occur?',
        field_types: ['compliance', 'textarea'], options: [],
        placeholder: 'Change management procedure reference…',
      },
      {
        id: 'q8_2', ref: '8.2', title: 'Periodic Re-assessment',
        text: 'Are scheduled periodic re-assessments conducted, with threat models updated to reflect new attack techniques?',
        field_types: ['compliance', 'radio', 'textarea'],
        options: [
          { label: 'Every 6 months',            value: '6mo'  },
          { label: 'Annually',                   value: '1yr'  },
          { label: 'Every 2 years',              value: '2yr'  },
          { label: 'As required by regulation',  value: 'reg'  },
          { label: 'Ad hoc only',                value: 'adhoc'},
        ],
        placeholder: 'Re-assessment schedule, last assessment date…',
      },
      {
        id: 'q8_3', ref: '8.3', title: 'Incident-Driven Re-assessment',
        text: 'Is there a formal process to re-evaluate risk and update controls following any cybersecurity incident?',
        field_types: ['compliance', 'textarea'], options: [],
        placeholder: 'Incident response plan reference…',
      },
      {
        id: 'q8_4', ref: '8.4', title: 'Continuous Improvement',
        text: 'Are lessons learned incorporated into future assessments, and is alignment maintained with updates to IEC 62443 and related standards?',
        field_types: ['compliance', 'textarea'], options: [],
        placeholder: 'Lessons learned register, standard revision tracking…',
      },
    ],
  },
];
