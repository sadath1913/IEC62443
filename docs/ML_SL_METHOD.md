# ML / SL assessment method (ICAT Phase 1: ML)

Maturity Level (ML) and Security Level (SL) are **different dimensions
measuring different things** — never merged.

| | Maturity Level (ML) — Phase 1 | Security Level (SL) — Phase 2 (planned) |
|---|---|---|
| Measures | How well established a **process** is | Strength of **technical** protection |
| Source parts | 2-4, 2-1:2024 cl. 4.2, 4-1 | 3-2 (SL-T), 3-3 (SL-C system), 4-2 (SL-C component) |
| Unit | **Per requirement** (BR/RE or SPE requirement) | **Per zone/conduit, vector over FR1–FR7** |
| Scale | 1–4 + 0 = not addressed | 0–4 |

## ML scale (whole numbers only)

- **ML0** — requirement not addressed.
- **ML1 Initial** — performed ad hoc, undocumented.
- **ML2 Managed** — written, approved, issued procedures + trained personnel
  (execution not assessed).
- **ML3 Defined/Practiced** — documented process actually practiced, shown
  repeatable over time.
- **ML4 Improving** — metrics show effectiveness/improvement and the process
  is improved as a result.

A process between two levels is the lower one. Each requirement is scored
independently (a strong neighbour never lifts it); point-in-time as-is
state; partial scope scores the weakest part.

## Evidence-led gating

- ML≥2 needs a current **procedure** evidence on any question of the
  requirement; ML≥3 additionally an **operating record** (logs, completed
  checklists, dated approvals); ML≥4 additionally a **metric / analysis /
  improvement** artefact.
- Evidence counts via the primary `question_key` **and**
  `EvidenceQuestionMapping`, current versions only.
- A procedure filed against an ML3 claim is the classic downgrade reason.
- The gate can be bypassed only with a written `override_reason`, and only
  by an **admin or the audit owner**; the override is logged and surfaced
  as a warning in reports.

## Targets

Per-requirement `ml_target` (1–4), falling back to the audit-wide
`Checklist.ml_target_default`. Targets come from risk goals, not one
uniform number. Missing targets raise a (non-blocking) warning.

## N/A

Excluded from scores and aggregates; the exclusion is listed in reports
(N/A rows, `na` counts).

## Aggregation (no single average)

- Per phase and total: **mean (1 dp), min, counts at each level,
  assessed/applicable/na, % at-or-above target**.
- Headline for 2-4-style standards: **overall ML = lowest ML across all
  applicable requirements** (mirrors certificate wording), shown only once
  every applicable requirement is assessed, else
  "Incomplete (x of y assessed)".
- 2-1-style standards: no single programme number — per-SPE mean/min/
  distribution and "% at or above target".
- `gaps[]` sorted by largest gap (requirement, achieved, target, gap);
  `warnings[]` for ML≥2 with a `No` answer, overridden gates, missing targets.
- ML is **assessor-set**, never auto-derived. The API shows a
  **suggested** ML (0 if all No/unanswered; 1 if any Yes/Partial; capped by
  the highest satisfied gate) — display only.

## Compliance %

Unchanged: Yes=1.0 / Partially=0.5 / No=0 / unanswered=0 / N/A excluded,
weighted by `weightage`. ML never feeds into `compliance_pct`.

## SL (Phase 2 — not implemented yet)

SL-T / SL-A (/ SL-C) are each a **7-value vector (0–4)** over FR1 IAC,
FR2 UC, FR3 SI, FR4 DC, FR5 RDF, FR6 TRE, FR7 RA, assigned per
zone/conduit. SL-A per FR = highest *s* such that every SR/RE with minimum
applicable SL ≤ *s* is fully met (Yes; Partially/unanswered = not met; N/A
excluded). Gap = SL-T − SL-A per FR. The SR/RE → minimum-SL table comes
from the licensed 3-3/4-2 standards via import columns, never hard-coded.
2-4 RE(n) numbers are **not** an SL mapping — 2-4 gets ML only.

## Sources (verify against the licensed standards)

- IEC 62443-2-1:2024 cl. 4.2 maturity definitions and per-requirement
  scoring (vendor summary: governancedocs.com/iec-62443-maturity-levels)
- IEC 62443-2-4:2023 maturity model
  methodology (aebok.net; IEC webstore previews)
- exida / GE / SEL IEC 62443-2-4 certificates (certified ML requires every
  functional area ≥ ML2)
- SL-T/SL-A/SL-C and FR1–FR7 vectors (presencis.com, itemis.com,
  arXiv 1603.03710); SL-C as minimum across CR/RE groups (Microchip
  62443-4-2 guide)
