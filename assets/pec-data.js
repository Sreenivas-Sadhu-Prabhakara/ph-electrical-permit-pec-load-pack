/* PH Electrical Permit & PEC Load Pack — reference data (ONE file).
 *
 * SAFETY-CRITICAL. Every number below is SEED data you must verify against your own
 * copy of the Philippine Electrical Code (PEC) Part 1, 2017 Edition before relying on it.
 * The app treats all of this as user-editable and stamps every result DRAFT until the
 * signing engineer confirms the governing figures. The computation ENGINE (engine.js) is
 * the deliverable; these tables are the operator's to own, verify and replace.
 *
 * Ampacities are seeded from NEC 2017 Table 310.16 (60/75/90 C columns, copper, not more
 * than three current-carrying conductors in a raceway, 30 C ambient). PEC Part 1, 2017 is
 * explicitly based on NEC 2017, but the PEC metric (mm^2) table (cited in study material as
 * Table 3.10.1.16) can differ from the AWG values — confirm against your PEC copy. mm^2
 * figures shown are the common trade cross-reference and are APPROXIMATE.
 *
 * Resistance (ohm/km) is DC resistance of uncoated copper (NEC Ch.9 Table 8 equivalent).
 * Reactance is intentionally left blank — the app will not invent it; a blank reactance is
 * flagged so a voltage-drop result is never read as complete when it excludes reactance.
 */
(function (root) {
  "use strict";

  // Edition label printed on every schedule. Editable (law_check: edition still 2017 as of
  // the entry's check; keep swappable, a licensed engineer must verify and sign).
  var EDITION = "PEC Part 1, 2017 Edition";

  // Conductor table. ampacity keyed by termination/insulation temperature column.
  // size = AWG/kcmil (the column the seed values belong to). mm2 = approximate PH trade size.
  // r = DC resistance ohm/km (uncoated copper). x = reactance ohm/km (blank = unknown).
  var CONDUCTORS = [
    { size: "14 AWG", mm2: "2.0",  amp: { 60: 15,  75: 20,  90: 25  }, r: 8.286, x: null },
    { size: "12 AWG", mm2: "3.5",  amp: { 60: 20,  75: 25,  90: 30  }, r: 5.211, x: null },
    { size: "10 AWG", mm2: "5.5",  amp: { 60: 30,  75: 35,  90: 40  }, r: 3.277, x: null },
    { size: "8 AWG",  mm2: "8.0",  amp: { 60: 40,  75: 50,  90: 55  }, r: 2.061, x: null },
    { size: "6 AWG",  mm2: "14",   amp: { 60: 55,  75: 65,  90: 75  }, r: 1.296, x: null },
    { size: "4 AWG",  mm2: "22",   amp: { 60: 70,  75: 85,  90: 95  }, r: 0.8152, x: null },
    { size: "3 AWG",  mm2: "30",   amp: { 60: 85,  75: 100, 90: 110 }, r: 0.6470, x: null },
    { size: "2 AWG",  mm2: "38",   amp: { 60: 95,  75: 115, 90: 130 }, r: 0.5064, x: null },
    { size: "1 AWG",  mm2: "50",   amp: { 60: 110, 75: 130, 90: 150 }, r: 0.4018, x: null },
    { size: "1/0 AWG", mm2: "60",  amp: { 60: 125, 75: 150, 90: 170 }, r: 0.3186, x: null },
    { size: "2/0 AWG", mm2: "70",  amp: { 60: 145, 75: 175, 90: 195 }, r: 0.2527, x: null },
    { size: "3/0 AWG", mm2: "80",  amp: { 60: 165, 75: 200, 90: 225 }, r: 0.2004, x: null },
    { size: "4/0 AWG", mm2: "100", amp: { 60: 195, 75: 230, 90: 260 }, r: 0.1588, x: null },
    { size: "250 kcmil", mm2: "125", amp: { 60: 215, 75: 255, 90: 290 }, r: 0.1344, x: null },
    { size: "300 kcmil", mm2: "150", amp: { 60: 240, 75: 285, 90: 320 }, r: 0.1121, x: null },
    { size: "350 kcmil", mm2: "175", amp: { 60: 260, 75: 310, 90: 350 }, r: 0.0959, x: null },
    { size: "400 kcmil", mm2: "200", amp: { 60: 280, 75: 335, 90: 380 }, r: 0.0839, x: null },
    { size: "500 kcmil", mm2: "250", amp: { 60: 320, 75: 380, 90: 430 }, r: 0.0671, x: null }
  ];

  // Standard ampere ratings for fuses and inverse-time breakers (seed from NEC 240.6(A);
  // PEC lists the same set 15 A..6000 A, cited in study material as Sec. 2.40.1.6 —
  // verify the section number). Non-standard ratings are also permitted by the code.
  var BREAKERS = [15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 110, 125, 150,
    175, 200, 225, 250, 300, 350, 400, 450, 500, 600, 700, 800, 1000, 1200, 1600,
    2000, 2500, 3000, 4000, 5000, 6000];

  // Small-conductor overcurrent caps (NEC 240.4(D) equivalent): the breaker may not exceed
  // these regardless of ampacity. Keyed by conductor size string. Verify in your PEC copy.
  var SMALL_CAP = { "14 AWG": 15, "12 AWG": 20, "10 AWG": 30 };

  // Recommended voltage-drop limits (informational notes, cited as PEC Art. 2.10.2.2 and
  // 2.15.1.2 — verify). These are recommendations, not mandatory; editable in the app.
  var VD_LIMITS = { branch: 3, feeder: 3, total: 5 };

  // Common demand factors — REFERENCE ONLY, for the operator to apply by hand to a load
  // group. The engine does NOT auto-apply these; each row carries its own editable factor.
  // Figures are typical PEC Art. 2.20 dwelling values — verify against your PEC copy.
  var DEMAND_NOTES = [
    "General lighting (dwelling): first 3000 VA at 100%, next up to 120000 VA at 35% — PEC Art. 2.20 (verify).",
    "4 or more appliances on a feeder: 75% of nameplate — PEC Art. 2.20 (verify).",
    "Largest motor counted at 125%, others at 100% — PEC Art. 4.30 (verify).",
    "When unsure, leave the demand factor at 100% (sizes on connected load — conservative)."
  ];

  // Typical LGU electrical-permit document set. NOT an official checklist — requirements
  // vary by LGU. Seeded from the commonly required set; the operator confirms with the LGU.
  var DOCS = [
    "Accomplished electrical permit application form (LGU form)",
    "Electrical plans and load schedule, signed and sealed by the signing PEE/REE",
    "Electrical specifications / general notes",
    "Bill of materials",
    "Signing engineer PRC license (photocopy) and valid PTR",
    "Lot plan / location plan / vicinity map",
    "Proof of ownership or authority (TCT, tax dec, or lease/consent)",
    "Latest building permit or occupancy permit (for alterations), where required",
    "Barangay clearance, where required by the LGU"
  ];

  // Project approval stages — user-asserted status, not an official verification.
  var STAGES = ["Draft", "Submitted to LGU", "Under review", "Returned for correction", "Approved"];

  var API = {
    EDITION: EDITION,
    CONDUCTORS: CONDUCTORS,
    BREAKERS: BREAKERS,
    SMALL_CAP: SMALL_CAP,
    VD_LIMITS: VD_LIMITS,
    DEMAND_NOTES: DEMAND_NOTES,
    DOCS: DOCS,
    STAGES: STAGES
  };

  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else root.PECData = API;
})(typeof self !== "undefined" ? self : this);
