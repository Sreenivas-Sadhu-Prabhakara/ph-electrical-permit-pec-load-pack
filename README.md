# PH Electrical Permit & PEC Load Pack

A free, offline, single-page tool that helps a Philippine electrician or electrical
contractor prepare an LGU electrical permit submission: a **PEC 2017 load schedule and
panel-board schedule** (conductor and breaker sizing, voltage drop), the **permit document
set**, and a record of the **signing engineer** and the **LGU approval status**. Part of
the **Open MSME** family of free tools for micro and small businesses in India and the
Philippines.

Everything runs in your browser. No data leaves the device; there are no network calls and
no account.

## What it does

- **Panel load schedule** — add each branch circuit with its connected load (VA), phase,
  continuous flag, demand factor, run length and power factor. For every circuit the tool
  computes the design current, the minimum conductor (from the ampacity table at the
  temperature column you pick, corrected for ambient), the overcurrent device, and the
  voltage drop against the recommended limit.
- **Panel totals** — connected load, demand load (after your demand factors), main design
  current, main conductor and main breaker.
- **Permit document set** — a typical, editable checklist of LGU requirements, plus the
  signing engineer's details (name, grade, PRC licence, PTR).
- **Approval tracker** — an append-only, time-stamped record of where your application
  stands. Entries cannot be edited or deleted; add a new one to correct a mistake.

## Who it's for

Electricians and electrical contractors in the Philippines who prepare electrical-permit
submissions and want a fast, consistent load schedule and a place to track the paperwork.
It does **not** replace the licensed Professional/Registered Electrical Engineer who must
check, sign and seal the plans.

## The rules it implements

Every figure in the tool is **seed data you must verify** against your own copy of the code,
and the tool marks every result DRAFT until you confirm the tables. The PEC is not freely
published online, so the seed values are based on the NEC 2017, which PEC Part 1, 2017 is
built from; confirm the PEC table and section numbers against your copy.

| Rule in the tool | Named source | Confidence / note | Source checked |
|---|---|---|---|
| Edition label "PEC Part 1, 2017 Edition" | Philippine Electrical Code Part 1, 2017 Edition; RA 7920 | Still described as current as of May 2026; no newer edition found. Editable. | [filipinoengineer.com, May 2026](https://filipinoengineer.com/blog/2026/05/expected-major-changes-in-the-upcoming-philippine-electrical-code-part-1-based-on-nec-2023.html) (via entry `law_check`, verified 2026-12-22) |
| Conductor ampacity table (60/75/90 °C, copper) | NEC 2017 Table 310.16; PEC Table 3.10.1.16 (verify) | Seed = NEC values; PEC metric (mm²) table may differ. Editable. | [open-exam-prep.com PEC1 study guide](https://open-exam-prep.com/study-guides/ph-prc-electrical-engineering/pec1-safety-sizing-protection/conductor-sizing-ampacity-voltage-drop), accessed 2026-12-29 |
| Ambient correction factor | PEC Table 3.10.2(B)(2)(a) (verify) | Entered by you; 1.0 = 30 °C. | [studocu PEC tables](https://www.studocu.com/ph/document/pangasinan-state-university/electrical-engineering/tables-and-code-on-philippine-electrical-code/87738801), accessed 2026-12-29 |
| 125% continuous-load factor | PEC Art. 2.10 (NEC 210.19/215.2 basis) | Applied where you mark a load continuous. | [open-exam-prep.com overcurrent/branch guide](https://open-exam-prep.com/study-guides/ph-prc-electrical-engineering/pec1-safety-sizing-protection/overcurrent-protection-branch-feeder-design), accessed 2026-12-29 |
| Standard overcurrent ratings (15 A–6000 A) | PEC Sec. 2.40.1.6 (verify); NEC 240.6(A) | Non-standard ratings also permitted by the code. | [studocu PEC for RME](https://www.studocu.com/ph/document/bicol-university/electrical-engineering/philippine-electrical-code-for-rme/31355402), accessed 2026-12-29 |
| Small-conductor OCPD caps (14/12/10 AWG → 15/20/30 A) | PEC small-conductor rule (NEC 240.4(D) basis) | Enforced by the sizing engine. | [open-exam-prep.com overcurrent/branch guide](https://open-exam-prep.com/study-guides/ph-prc-electrical-engineering/pec1-safety-sizing-protection/overcurrent-protection-branch-feeder-design), accessed 2026-12-29 |
| "Next standard size up" allowance (≤ 800 A) | NEC 240.4(B) basis | Used only when the corrected ampacity is not itself a standard rating. | [eepower NEC voltage-drop/OCPD articles](https://eepower.com/technical-articles/national-electrical-code-basics-computing-voltage-drop-in-branch-circuits-and-feeders-part-1/), accessed 2026-12-29 |
| Voltage-drop limits (3% branch, 3% feeder, 5% total) | PEC Art. 2.10.2.2 and 2.15.1.2 (verify) | **Recommended** informational notes, not mandatory. Editable. | [open-exam-prep.com conductor sizing/VD guide](https://open-exam-prep.com/study-guides/ph-prc-electrical-engineering/pec1-safety-sizing-protection/conductor-sizing-ampacity-voltage-drop), accessed 2026-12-29 |
| Demand factors (reference notes only) | PEC Art. 2.20 (dwelling) | Not auto-applied; you enter a factor per circuit. | [open-exam-prep.com conductor sizing/VD guide](https://open-exam-prep.com/study-guides/ph-prc-electrical-engineering/pec1-safety-sizing-protection/conductor-sizing-ampacity-voltage-drop), accessed 2026-12-29 |
| Signing engineer requirement | RA 7920 (Electrical Engineering Law) | Tool records the licence; it does not verify it. | entry `regulation` field |

All of these live in one file, `assets/pec-data.js`, and are editable from the app's
"Edit the PEC reference tables" panel.

## How the sizing works

For each circuit: design current = `VA ÷ V` (1-phase) or `VA ÷ (√3 × V)` (3-phase); the
sizing current adds 25% for a continuous load. The conductor is the smallest whose ampacity
(temperature column × ambient factor) carries the sizing current. The breaker is the
smallest standard rating that serves the load, held so it never exceeds the conductor's
ampacity (with the small-conductor caps and the single next-size-up allowance). Voltage drop
is `k × I × L × (R·cosθ + X·sinθ)`; the seed tables carry **no reactance**, so each drop is
marked resistance-only and understates the real drop on long or large runs.

Numbers are parsed with explicit comma handling: `1,500` and `1,00,000` are accepted;
`1,5` or a decimal comma is refused rather than silently misread.

## Install and run

It is a static page — no build, no dependencies, no network. Serve the folder:

```sh
python3 -m http.server 8752
```

Then open <http://localhost:8752/>, or open `index.html` directly. Tests:

```sh
node --test
```

## Scope and accuracy — what it does NOT do

- It is **not a compliance certificate** and does not make a submission compliant, approved
  or sealed. A licensed PEE/REE must check and sign the final load schedule and plans
  (RA 7920).
- Seed ampacities, breaker ratings and voltage-drop limits are **based on NEC 2017** and are
  **not verified against the published PEC**; the PEC metric (mm²) table may differ. Verify
  and edit them before you rely on a result.
- Voltage drop is **resistance-only** unless you add reactance (X Ω/km) to the table; it
  therefore understates the drop on long or large feeders.
- It does **not** model conduit fill, grounding/bonding sizing, short-circuit/AIC ratings,
  derating for more than three current-carrying conductors, motor-specific sizing, or the
  exact prescribed LGU permit form layout. The document checklist is typical, not official.
- The approval tracker is **your own record**, not confirmation from the LGU.
- All data stays in this browser on this device. Only someone with access to this device
  and browser profile can read it. Clearing browser data erases it.

MIT licensed.
