/* PH Electrical Permit & PEC Load Pack — computation engine (pure, no DOM, no network).
 * All sizing is conservative: when a rule could round either way, it rounds toward the
 * safer (larger conductor / protected breaker) result. Every function is deterministic and
 * unit-tested. Nothing here asserts compliance — the signing engineer verifies and signs. */
(function (root) {
  "use strict";

  var SQRT3 = Math.sqrt(3);

  /* ---- number parsing (trap #25: commas) --------------------------------------------
   * Accept a plain number, or a comma-grouped number in Indian (1,00,000) or international
   * (100,000) grouping. Reject anything else (a decimal comma, a misplaced group) by
   * returning NaN, so the UI can refuse it loudly instead of silently reading 1,5 as 15.
   * Every value the app writes back into an input must round-trip through this parser. */
  function parseNum(raw) {
    if (typeof raw === "number") return isFinite(raw) ? raw : NaN;
    if (raw == null) return NaN;
    var s = String(raw).trim();
    if (s === "") return NaN;
    var neg = /^-/.test(s);
    s = s.replace(/^[+-]/, "");
    var dot = s.indexOf(".");
    var intPart = dot === -1 ? s : s.slice(0, dot);
    var fracPart = dot === -1 ? "" : s.slice(dot + 1);
    if (fracPart.indexOf(",") !== -1) return NaN;        // comma in the decimals -> reject
    if (dot !== -1 && !/^[0-9]+$/.test(fracPart)) return NaN;
    if (intPart.indexOf(",") !== -1) {
      // Must be well-formed grouping: lead group 1-3 digits, then either all 3-digit groups
      // (international) or all 2-digit groups with a final 3-digit group (Indian).
      var intl = /^[0-9]{1,3}(,[0-9]{3})+$/.test(intPart);
      var indian = /^[0-9]{1,2}(,[0-9]{2})*,[0-9]{3}$/.test(intPart);
      if (!intl && !indian) return NaN;
      intPart = intPart.replace(/,/g, "");
    } else if (!/^[0-9]*$/.test(intPart)) {
      return NaN;
    }
    if (intPart === "" && fracPart === "") return NaN;
    var val = parseFloat((intPart || "0") + (fracPart ? "." + fracPart : ""));
    if (!isFinite(val)) return NaN;
    return neg ? -val : val;
  }

  /* ---- design current ----------------------------------------------------------------
   * I = VA / V (1-phase) or VA / (sqrt3 * V) (3-phase line-to-line).
   * sizingCurrent applies the 125% continuous-load factor (PEC Art. 2.10) when continuous. */
  function designCurrent(va, volts, phase, continuous) {
    va = Number(va); volts = Number(volts);
    if (!(va >= 0) || !(volts > 0)) return null;
    var denom = phase === 3 ? SQRT3 * volts : volts;
    var operating = va / denom;
    return {
      operating: operating,
      sizing: operating * (continuous ? 1.25 : 1)
    };
  }

  /* ---- conductor pick ----------------------------------------------------------------
   * Smallest conductor whose corrected ampacity (table ampacity at the chosen temperature
   * column x ambient factor) is >= sizingCurrent. ambientFactor defaults to 1 (30 C). */
  function pickConductor(sizingCurrent, conductors, tempCol, ambientFactor) {
    sizingCurrent = Number(sizingCurrent);
    ambientFactor = ambientFactor > 0 ? Number(ambientFactor) : 1;
    if (!(sizingCurrent >= 0)) return null;
    for (var i = 0; i < conductors.length; i++) {
      var base = conductors[i].amp[tempCol];
      if (base == null) continue;
      var corrected = base * ambientFactor;
      if (corrected >= sizingCurrent - 1e-9) {
        return { conductor: conductors[i], baseAmpacity: base, correctedAmpacity: corrected };
      }
    }
    return null; // sizingCurrent exceeds the largest conductor in the table
  }

  function smallestStandardAtLeast(current, breakers) {
    for (var i = 0; i < breakers.length; i++) {
      if (breakers[i] >= current - 1e-9) return breakers[i];
    }
    return null; // exceeds the largest standard rating
  }

  /* ---- branch/circuit sizing ---------------------------------------------------------
   * Returns conductor + overcurrent device that together protect the circuit, or an error
   * code the UI must surface loudly (never a silent pass). Loops upsizing the conductor
   * until the standard breaker protects it, honouring:
   *   - small-conductor caps (240.4(D)): breaker <= cap for 14/12/10 AWG;
   *   - 240.4(B) next-standard-size-up allowance (only when corrected ampacity is not a
   *     standard rating, the breaker is the next standard size, and <= 800 A). */
  function sizeCircuit(opts) {
    var dc = designCurrent(opts.va, opts.volts, opts.phase, opts.continuous);
    if (!dc) return { error: "bad-input" };
    var conductors = opts.conductors, breakers = opts.breakers, smallCap = opts.smallCap || {};
    var tempCol = opts.tempCol, ambientFactor = opts.ambientFactor;

    var startIndex = 0;
    for (var guard = 0; guard < conductors.length + 1; guard++) {
      var pick = pickConductorFrom(dc.sizing, conductors, tempCol, ambientFactor, startIndex);
      if (!pick) return { error: "exceeds-table", designCurrent: dc };
      var cond = pick.conductor;
      var breaker = smallestStandardAtLeast(dc.sizing, breakers);
      if (breaker == null) return { error: "exceeds-breaker", designCurrent: dc };

      var cap = smallCap[cond.size];
      var capBound = cap != null && breaker > cap; // the cap actually reduces the breaker
      var capped = capBound ? cap : breaker;
      // If the small-conductor cap drops the breaker below the sizing current, this conductor
      // cannot be protected at the needed rating -> upsize the conductor.
      if (capped < dc.sizing - 1e-9) { startIndex = pick.index + 1; continue; }
      breaker = capped;

      var ca = pick.correctedAmpacity;
      if (breaker <= ca + 1e-9) {
        return ok(dc, pick, breaker, false, capBound);
      }
      // 240.4(B) allowance: corrected ampacity not a standard rating, breaker is the next
      // standard size above it, breaker <= 800, and no small-conductor cap applies.
      var isStd = breakers.indexOf(ca) !== -1;
      var nextAbove = smallestStandardAtLeast(ca + 1e-9, breakers);
      if (cap == null && !isStd && breaker === nextAbove && breaker <= 800) {
        return ok(dc, pick, breaker, true, false);
      }
      startIndex = pick.index + 1; // breaker would not protect this conductor -> upsize
    }
    return { error: "exceeds-table", designCurrent: dc };

    function ok(dc, pick, breaker, nextSizeUp, capped) {
      var load = opts.lengthM != null
        ? voltageDrop(dc.operating, opts.lengthM, opts.phase, pick.conductor, opts.pf, opts.volts)
        : null;
      return {
        designCurrent: dc,
        conductor: pick.conductor,
        baseAmpacity: pick.baseAmpacity,
        correctedAmpacity: pick.correctedAmpacity,
        breaker: breaker,
        nextSizeUp: nextSizeUp,
        smallCapApplied: capped,
        voltageDrop: load
      };
    }
  }

  // Like pickConductor but starting at a given index (used by the upsizing loop) and
  // returning the index so the loop can advance.
  function pickConductorFrom(sizingCurrent, conductors, tempCol, ambientFactor, start) {
    ambientFactor = ambientFactor > 0 ? Number(ambientFactor) : 1;
    for (var i = start; i < conductors.length; i++) {
      var base = conductors[i].amp[tempCol];
      if (base == null) continue;
      var corrected = base * ambientFactor;
      if (corrected >= sizingCurrent - 1e-9) {
        return { conductor: conductors[i], baseAmpacity: base, correctedAmpacity: corrected, index: i };
      }
    }
    return null;
  }

  /* ---- voltage drop ------------------------------------------------------------------
   * Vd = k * I * (L/1000) * (R*cos + X*sin), k = 2 (1-phase) or sqrt3 (3-phase).
   * Uses the operating current (not the 125% sizing current). When reactance (X) is unknown
   * the result is resistance-only and is flagged: the real drop on long/large runs is
   * HIGHER, so a resistance-only figure must never be read as a clean pass. */
  function voltageDrop(operatingCurrent, lengthM, phase, conductor, pf, volts) {
    operatingCurrent = Number(operatingCurrent); lengthM = Number(lengthM); volts = Number(volts);
    if (!(lengthM >= 0) || !(volts > 0) || !(operatingCurrent >= 0)) return null;
    pf = pf > 0 && pf <= 1 ? Number(pf) : 1;
    var k = phase === 3 ? SQRT3 : 2;
    var r = Number(conductor.r);
    var hasX = conductor.x != null && isFinite(conductor.x);
    var x = hasX ? Number(conductor.x) : 0;
    var sin = Math.sqrt(1 - pf * pf);
    var vd = k * operatingCurrent * (lengthM / 1000) * (r * pf + x * sin);
    return {
      volts: vd,
      percent: (vd / volts) * 100,
      reactanceKnown: hasX // false -> figure excludes reactance, may understate the drop
    };
  }

  /* ---- panel totals ------------------------------------------------------------------
   * connectedVA = sum of loads. demandVA = sum of load * (demandFactor%/100). Both are
   * shown; neither is hidden. The feeder/main is sized on demandVA (the larger of the two
   * is flagged so a demand factor can never silently shrink the feeder below a real load
   * without the operator seeing it). */
  function panelTotals(rows) {
    var connected = 0, demand = 0;
    for (var i = 0; i < rows.length; i++) {
      var va = Number(rows[i].va);
      if (!(va >= 0)) continue;
      var df = rows[i].demandFactor;
      df = df >= 0 ? Number(df) : 100;
      connected += va;
      demand += va * (df / 100);
    }
    return { connectedVA: connected, demandVA: demand };
  }

  var API = {
    parseNum: parseNum,
    designCurrent: designCurrent,
    pickConductor: pickConductor,
    smallestStandardAtLeast: smallestStandardAtLeast,
    sizeCircuit: sizeCircuit,
    voltageDrop: voltageDrop,
    panelTotals: panelTotals
  };

  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else root.PECEngine = API;
})(typeof self !== "undefined" ? self : this);
