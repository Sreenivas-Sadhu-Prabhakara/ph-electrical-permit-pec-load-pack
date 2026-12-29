"use strict";
// Core-logic tests for the PEC Load Pack. Each block defends against one way the tool could
// give a wrong or falsely reassuring answer. Run: node --test
const { test } = require("node:test");
const assert = require("node:assert/strict");
const E = require("../assets/engine.js");
const D = require("../assets/pec-data.js");

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} !~= ${b}`);

// --- parseNum: commas and locale (trap #25) -----------------------------------------
test("parseNum accepts plain and well-formed grouped numbers", () => {
  near(E.parseNum("1500"), 1500);
  near(E.parseNum("1,500"), 1500);        // international grouping
  near(E.parseNum("100,000"), 100000);
  near(E.parseNum("1,00,000"), 100000);   // Indian grouping
  near(E.parseNum("3,000.50"), 3000.5);
  near(E.parseNum("1234.5"), 1234.5);
  near(E.parseNum(-5), -5);
});
test("parseNum refuses malformed commas instead of guessing", () => {
  assert.ok(Number.isNaN(E.parseNum("1,5")));    // not a valid group -> would wrongly be 15
  assert.ok(Number.isNaN(E.parseNum("1,00,00"))); // would wrongly be 10,000
  assert.ok(Number.isNaN(E.parseNum("80,50")));   // decimal comma -> would wrongly be 8,050
  assert.ok(Number.isNaN(E.parseNum("3.5,0")));   // comma in decimals
  assert.ok(Number.isNaN(E.parseNum("")));
  assert.ok(Number.isNaN(E.parseNum("abc")));
});
test("parseNum round-trips the numbers the app writes back into inputs", () => {
  for (const v of [0, 15, 230, 3000, 3000.5, 14.434]) {
    near(E.parseNum(String(v)), v);
  }
});

// --- design current ------------------------------------------------------------------
test("designCurrent: 1-phase and 3-phase, with 125% continuous factor", () => {
  near(E.designCurrent(2300, 230, 1, false).operating, 10);
  near(E.designCurrent(2300, 230, 1, true).sizing, 12.5);
  near(E.designCurrent(10000, 400, 3, false).operating, 10000 / (Math.sqrt(3) * 400));
});
test("designCurrent rejects zero or negative voltage", () => {
  assert.equal(E.designCurrent(2300, 0, 1, false), null);
  assert.equal(E.designCurrent(-1, 230, 1, false), null);
});

// --- conductor pick (misleading way #1: undersized conductor read as adequate) -------
test("pickConductor returns the smallest conductor with enough corrected ampacity", () => {
  assert.equal(E.pickConductor(12.5, D.CONDUCTORS, 60, 1).conductor.size, "14 AWG");
  assert.equal(E.pickConductor(16, D.CONDUCTORS, 60, 1).conductor.size, "12 AWG");
});
test("pickConductor derates for ambient, forcing a larger conductor", () => {
  // 14 AWG@60C is 15A; at 0.8 ambient it carries only 12A, so a 13A sizing current upsizes.
  assert.equal(E.pickConductor(13, D.CONDUCTORS, 60, 0.8).conductor.size, "12 AWG");
});
test("pickConductor returns null when the load exceeds the table (no silent pass)", () => {
  assert.equal(E.pickConductor(2000, D.CONDUCTORS, 60, 1), null);
});

// --- circuit sizing: breaker must protect its conductor (misleading way #2) ----------
test("sizeCircuit: ordinary branch gets a breaker within conductor ampacity", () => {
  // 10A operating, continuous -> 12.5A sizing. 14 AWG@60 (15A), breaker 15A <= 15A.
  const r = E.sizeCircuit({ va: 2300, volts: 230, phase: 1, continuous: true,
    conductors: D.CONDUCTORS, breakers: D.BREAKERS, smallCap: D.SMALL_CAP, tempCol: 60, ambientFactor: 1 });
  assert.equal(r.conductor.size, "14 AWG");
  assert.equal(r.breaker, 15);
  assert.ok(r.breaker <= r.correctedAmpacity);
});
test("sizeCircuit honours the small-conductor cap (240.4(D)) by upsizing", () => {
  // 18A sizing. 14 AWG@90 has 25A ampacity but its breaker is capped at 15A (< 18A load),
  // so it cannot serve this load; the engine must upsize to 12 AWG with a 20A breaker.
  const r = E.sizeCircuit({ va: 18 * 230, volts: 230, phase: 1, continuous: false,
    conductors: D.CONDUCTORS, breakers: D.BREAKERS, smallCap: D.SMALL_CAP, tempCol: 90, ambientFactor: 1 });
  assert.equal(r.conductor.size, "12 AWG");
  assert.equal(r.breaker, 20);
  assert.ok(r.breaker <= r.correctedAmpacity, "breaker must not exceed conductor ampacity");
});
test("sizeCircuit uses the 240.4(B) next-size-up allowance correctly", () => {
  // ambient 0.9 makes 6 AWG@60 carry 49.5A (non-standard). A 49A load -> breaker 50A, the
  // next standard size above 49.5A, which 240.4(B) permits (<=800A, no small-conductor cap).
  const r = E.sizeCircuit({ va: 49 * 230, volts: 230, phase: 1, continuous: false,
    conductors: D.CONDUCTORS, breakers: D.BREAKERS, smallCap: D.SMALL_CAP, tempCol: 60, ambientFactor: 0.9 });
  assert.equal(r.conductor.size, "6 AWG");
  assert.equal(r.breaker, 50);
  assert.equal(r.nextSizeUp, true);
  near(r.correctedAmpacity, 49.5);
});
test("sizeCircuit reports an error when the load exceeds the table (loud failure)", () => {
  const r = E.sizeCircuit({ va: 2000 * 400, volts: 400, phase: 3, continuous: false,
    conductors: D.CONDUCTORS, breakers: D.BREAKERS, smallCap: D.SMALL_CAP, tempCol: 75, ambientFactor: 1 });
  assert.equal(r.error, "exceeds-table");
});

// --- voltage drop (misleading way #3: understated drop) ------------------------------
test("voltageDrop: 1-phase resistance figure matches hand calc and is flagged no-reactance", () => {
  const c = D.CONDUCTORS.find((x) => x.size === "10 AWG");
  const vd = E.voltageDrop(20, 50, 1, c, 1, 230);
  near(vd.volts, 2 * 20 * 0.05 * c.r);   // 6.554 V
  near(vd.percent, (vd.volts / 230) * 100);
  assert.equal(vd.reactanceKnown, false); // seed data has no reactance -> must be flagged
});
test("voltageDrop: 3-phase with power factor matches hand calc", () => {
  const c = D.CONDUCTORS.find((x) => x.size === "4 AWG");
  const vd = E.voltageDrop(50, 100, 3, c, 0.85, 400);
  const expected = Math.sqrt(3) * 50 * 0.1 * (c.r * 0.85); // x is null -> 0
  near(vd.volts, expected);
});

// --- panel totals (misleading way #4: connected vs demand) ---------------------------
test("panelTotals keeps connected and demand load separate", () => {
  const t = E.panelTotals([{ va: 3000, demandFactor: 100 }, { va: 2000, demandFactor: 50 }]);
  near(t.connectedVA, 5000);
  near(t.demandVA, 4000);
});

// --- data integrity ------------------------------------------------------------------
test("standard breaker list is sorted ascending (next-size logic depends on it)", () => {
  for (let i = 1; i < D.BREAKERS.length; i++) assert.ok(D.BREAKERS[i] > D.BREAKERS[i - 1]);
});
test("conductor table is ordered by ascending ampacity (smallest-first pick)", () => {
  for (let i = 1; i < D.CONDUCTORS.length; i++) {
    assert.ok(D.CONDUCTORS[i].amp[60] >= D.CONDUCTORS[i - 1].amp[60]);
  }
});
// Seed ampacities must match the source the data file and README cite (NEC 2017
// Table 310.16, copper). A wrong seed that looks authoritative can undersize a
// conductor on the 90 C column — worse than an empty cell (build-brief trap #6).
// 1 AWG@90 C was seeded as 150 A (the superseded 1996 NEC value); NEC 2017 is 145 A.
test("seed ampacities match NEC 2017 Table 310.16 copper 60/75/90 C", () => {
  const nec2017 = {
    "14 AWG": [15, 20, 25], "12 AWG": [20, 25, 30], "10 AWG": [30, 35, 40],
    "8 AWG": [40, 50, 55], "6 AWG": [55, 65, 75], "4 AWG": [70, 85, 95],
    "3 AWG": [85, 100, 110], "2 AWG": [95, 115, 130], "1 AWG": [110, 130, 145],
    "1/0 AWG": [125, 150, 170], "2/0 AWG": [145, 175, 195], "3/0 AWG": [165, 200, 225],
    "4/0 AWG": [195, 230, 260], "250 kcmil": [215, 255, 290], "300 kcmil": [240, 285, 320],
    "350 kcmil": [260, 310, 350], "400 kcmil": [280, 335, 380], "500 kcmil": [320, 380, 430]
  };
  for (const c of D.CONDUCTORS) {
    const want = nec2017[c.size];
    assert.ok(want, `unexpected conductor size ${c.size}`);
    assert.deepEqual([c.amp[60], c.amp[75], c.amp[90]], want, `ampacity for ${c.size}`);
  }
});
