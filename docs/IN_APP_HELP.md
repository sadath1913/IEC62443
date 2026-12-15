# In-app help: where it lives and how to change it

| What users see | Where it is defined |
|---|---|
| Maturity Level 0–4 (meaning, evidence, examples, when to choose, what blocks the next level) | `frontend/src/content/guidance.js` → `ML_LEVELS` |
| Security Level 0–4, FR1–FR7, how SL-A is calculated | `SL_LEVELS`, `FRS`, `SL_INTRO` |
| Maturity vs Security Level comparison | `ML_VS_SL` |
| The 10-step Audit Guide (`/guide`) | `AUDIT_STEPS` (rendered by `pages/Guide.jsx`) |
| Worked examples (labelled illustrative) | `WORKED_EXAMPLES` |
| First-time walkthrough (once per user, skippable, replay via the **?** button) | `TOUR_STEPS` + `components/TourHost.jsx` |
| ⓘ tooltips (mouse, keyboard, touch) | `HELP` + `components/HelpTip.jsx` |
| Level guide pop-up (ⓘ → "Level guide") | `components/LevelGuide.jsx` |
| Audit progress checklist on the summary page | `components/AuditProgress.jsx` (computed from real audit data) |

## Keeping the help truthful
`backend/checklist/tests_guidance.py` fails if the level names, the evidence gate (ML2 procedure → ML3 + record → ML4 + metric),
the SL range or the FR names in `guidance.js` stop matching the server (`maturity.py`, `security_levels.py`).
Frontend tests (`npm test`) check that every ML/SL level and all 10 steps are complete, every "read more" link targets a real guide
section, and the tooltip, level-guide dialog, tour and progress checklist behave correctly (keyboard Escape, aria state, once-only tour).

## What the help does NOT change
Scoring, level definitions, the evidence gate, SL-A calculation and reports are untouched — this is explanatory UI only.
Only the text in `guidance.js` needs editing to change the wording; keep the strict-JSON `ML_NAMES` / `ML_GATES` / `SL_RANGE` lines in sync with the server.

## Please verify
The Security Level descriptions (SL 1–4 threat wording) and the worked examples are plain-language summaries written for this
application, not text from IEC 62443. Check them against your licensed copy of IEC 62443-3-3 / 4-2 and your methodology before relying on them in client reports.
