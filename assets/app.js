/* PH Electrical Permit & PEC Load Pack — UI wiring. No network; state in localStorage. */
(function () {
  "use strict";
  var E = window.PECEngine, D = window.PECData;
  var KEY = "msme752:pack";
  var corruptLocked = false;

  function deepCopyConductors() {
    return D.CONDUCTORS.map(function (c) {
      return { size: c.size, mm2: c.mm2, amp: { 60: c.amp[60], 75: c.amp[75], 90: c.amp[90] }, r: c.r, x: c.x };
    });
  }
  function freshState() {
    return {
      v: 1, project: "", panelname: "",
      volts: "230", phase: "1", tempcol: "60", ambient: "1.0", mainCont: false, verified: false,
      conductors: deepCopyConductors(),
      circuits: [],
      engineer: { name: "", grade: "", prc: "", ptr: "", valid: "" },
      docs: D.DOCS.map(function (l) { return { label: l, prepared: false, attached: false }; }),
      status: { stage: D.STAGES[0], log: [] }
    };
  }

  var state = freshState();
  var nextId = 1;

  function load() {
    var raw;
    try { raw = localStorage.getItem(KEY); } catch (e) { return; }
    if (!raw) return;
    var parsed;
    try { parsed = JSON.parse(raw); } catch (e) { parsed = null; }
    // Refuse a damaged or shape-wrong save; do not overwrite it (trap #23).
    if (!parsed || typeof parsed !== "object" || parsed.v !== 1 || !Array.isArray(parsed.circuits)) {
      corruptLocked = true;
      var n = document.getElementById("corrupt"); if (n) n.hidden = false;
      return;
    }
    state = parsed;
    if (!state.conductors || !state.conductors.length) state.conductors = deepCopyConductors();
    if (!state.docs) state.docs = freshState().docs;
    if (!state.status) state.status = { stage: D.STAGES[0], log: [] };
    if (!state.engineer) state.engineer = freshState().engineer;
    for (var i = 0; i < state.circuits.length; i++) {
      if (state.circuits[i].id >= nextId) nextId = state.circuits[i].id + 1;
    }
  }
  function save() {
    if (corruptLocked) return; // never clobber a damaged save until the user starts fresh
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* storage full / blocked */ }
  }

  var $ = function (id) { return document.getElementById(id); };

  /* ---- tabs -------------------------------------------------------------------------- */
  var tabs = document.querySelectorAll(".tab");
  var views = { panel: $("view-panel"), docs: $("view-docs"), status: $("view-status") };
  for (var ti = 0; ti < tabs.length; ti++) {
    tabs[ti].addEventListener("click", (function (btn) {
      return function () {
        for (var k = 0; k < tabs.length; k++) tabs[k].setAttribute("aria-selected", tabs[k] === btn ? "true" : "false");
        var name = btn.getAttribute("data-tab");
        for (var v in views) if (views.hasOwnProperty(v)) views[v].hidden = v !== name;
      };
    })(tabs[ti]));
  }

  /* ---- project & system fields ------------------------------------------------------ */
  function bindText(id, path) {
    var node = $(id); if (!node) return;
    node.value = get(path);
    node.addEventListener("input", function () { set(path, node.value); afterSystemChange(id); });
  }
  function get(path) { var o = state, p = path.split("."); for (var i = 0; i < p.length; i++) o = o[p[i]]; return o == null ? "" : o; }
  function set(path, val) { var o = state, p = path.split("."); for (var i = 0; i < p.length - 1; i++) o = o[p[i]]; o[p[p.length - 1]] = val; }

  function afterSystemChange(id) {
    // A changed voltage/phase/temp/ambient invalidates every derived result — recompute,
    // never leave a stale sizing on screen (trap #21). Results are derived, not stored.
    refreshResults(); save();
  }

  ["project", "panelname", "volts", "ambient"].forEach(function (id) {
    bindText(id, id === "volts" ? "volts" : id === "ambient" ? "ambient" : id);
  });
  $("phase").value = state.phase;
  $("phase").addEventListener("change", function () { state.phase = this.value; refreshResults(); save(); });
  $("tempcol").value = state.tempcol;
  $("tempcol").addEventListener("change", function () { state.tempcol = this.value; updateTempHint(); refreshResults(); save(); });
  $("main-cont").checked = !!state.mainCont;
  $("main-cont").addEventListener("change", function () { state.mainCont = this.checked; refreshResults(); save(); });
  $("verified").checked = !!state.verified;
  $("verified").addEventListener("change", function () { state.verified = this.checked; refreshResults(); save(); });

  function updateTempHint() {
    var h = $("temphint");
    h.textContent = state.tempcol === "90"
      ? "90 °C is for derating only — terminals are usually rated 60 or 75 °C. Confirm before sizing on this column."
      : "Size on the column that matches your equipment terminal rating (usually 60 or 75 °C).";
  }

  /* ---- editable conductor table ----------------------------------------------------- */
  function renderCondTable() {
    var body = $("cond-body"); body.textContent = "";
    state.conductors.forEach(function (c, idx) {
      var tr = document.createElement("tr");
      cell(tr, c.size, false);
      cell(tr, c.mm2, false);
      numCell(tr, idx, "amp60"); numCell(tr, idx, "amp75"); numCell(tr, idx, "amp90");
      numCell(tr, idx, "r"); numCell(tr, idx, "x");
      body.appendChild(tr);
    });
    function cell(tr, text, num) {
      var td = document.createElement("td"); if (num) td.className = "num"; td.textContent = text; tr.appendChild(td);
    }
  }
  function condValue(idx, field) {
    var c = state.conductors[idx];
    if (field === "r") return c.r;
    if (field === "x") return c.x == null ? "" : c.x;
    return c.amp[field.slice(3)];
  }
  function numCell(tr, idx, field) {
    var td = document.createElement("td"); td.className = "num"; td.setAttribute("contenteditable", "true");
    td.setAttribute("inputmode", "decimal");
    var val = condValue(idx, field);
    td.textContent = val === "" ? "—" : String(val);
    td.addEventListener("blur", function () {
      var raw = td.textContent.trim();
      if (field === "x" && (raw === "" || raw === "—")) { state.conductors[idx].x = null; td.textContent = "—"; refreshResults(); save(); return; }
      var n = E.parseNum(raw);
      if (!isFinite(n) || n < 0) { td.textContent = val === "" ? "—" : String(val); return; } // reject, restore
      if (field === "r") state.conductors[idx].r = n;
      else if (field === "x") state.conductors[idx].x = n;
      else state.conductors[idx].amp[field.slice(3)] = n;
      refreshResults(); save();
    });
    tr.appendChild(td);
  }
  $("reset-tables").addEventListener("click", function () {
    state.conductors = deepCopyConductors(); renderCondTable(); refreshResults(); save();
  });

  /* ---- circuits --------------------------------------------------------------------- */
  function renderCircuits() {
    var wrap = $("circuits"); wrap.textContent = "";
    $("circuits-empty").hidden = state.circuits.length > 0;
    state.circuits.forEach(function (c, i) { wrap.appendChild(circuitCard(c, i)); });
    refreshResults();
  }
  function field(label, hint) {
    var f = document.createElement("div"); f.className = "field";
    var l = document.createElement("label"); l.textContent = label;
    if (hint) { var h = document.createElement("span"); h.className = "hint"; h.textContent = " " + hint; l.appendChild(h); }
    f.appendChild(l); return f;
  }
  function textInput(value, ph, inputmode) {
    var box = document.createElement("div"); box.className = "inp";
    var inp = document.createElement("input"); inp.type = "text"; inp.value = value == null ? "" : value;
    if (ph) inp.placeholder = ph; if (inputmode) inp.inputMode = inputmode;
    box.appendChild(inp); return { box: box, inp: inp };
  }
  function circuitCard(c, index) {
    var card = document.createElement("div"); card.className = "circuit";
    var head = document.createElement("div"); head.className = "chead";
    var num = document.createElement("span"); num.className = "cnum"; num.textContent = "Circuit " + (index + 1);
    var rm = document.createElement("button"); rm.type = "button"; rm.className = "cx"; rm.textContent = "Remove";
    rm.addEventListener("click", function () {
      state.circuits = state.circuits.filter(function (x) { return x.id !== c.id; }); renderCircuits(); save();
    });
    head.appendChild(num); head.appendChild(rm); card.appendChild(head);

    var grid = document.createElement("div"); grid.className = "cgrid";
    var fDesc = field("Description"); var desc = textInput(c.desc, "e.g. Kitchen outlets");
    fDesc.appendChild(desc.box); desc.inp.addEventListener("input", function () { c.desc = desc.inp.value; save(); });

    var fVa = field("Connected load", "VA"); var va = textInput(c.va, "e.g. 2300", "decimal");
    fVa.appendChild(va.box); va.inp.addEventListener("input", function () { c.va = va.inp.value; refreshResults(); save(); });

    var fDf = field("Demand factor", "%"); var df = textInput(c.demandFactor, "100", "decimal");
    fDf.appendChild(df.box); df.inp.addEventListener("input", function () { c.demandFactor = df.inp.value; refreshResults(); save(); });

    var fLen = field("Run length", "m"); var len = textInput(c.length, "e.g. 25", "decimal");
    fLen.appendChild(len.box); len.inp.addEventListener("input", function () { c.length = len.inp.value; refreshResults(); save(); });

    grid.appendChild(fDesc); grid.appendChild(fVa); grid.appendChild(fDf); grid.appendChild(fLen);

    var grid2 = document.createElement("div"); grid2.className = "cgrid";
    var fPf = field("Power factor", "0–1"); var pf = textInput(c.pf, "e.g. 0.9", "decimal");
    fPf.appendChild(pf.box); pf.inp.addEventListener("input", function () { c.pf = pf.inp.value; refreshResults(); save(); });
    var fCont = document.createElement("div"); fCont.className = "field checkline";
    var cl = document.createElement("label"); var cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = !!c.continuous;
    cb.addEventListener("change", function () { c.continuous = cb.checked; refreshResults(); save(); });
    cl.appendChild(cb); cl.appendChild(document.createTextNode(" Continuous load (3 h or more) — size at 125%"));
    fCont.appendChild(cl);
    grid2.appendChild(fPf); grid2.appendChild(fCont);
    card.appendChild(grid); card.appendChild(grid2);

    var result = document.createElement("div"); result.className = "cresult"; result.setAttribute("data-result", c.id);
    card.appendChild(result);
    return card;
  }

  $("add-circuit").addEventListener("click", function () {
    state.circuits.push({ id: nextId++, desc: "", va: "", continuous: false, demandFactor: "100", length: "", pf: "" });
    renderCircuits(); save();
  });

  /* ---- results (derived live, never stored) ----------------------------------------- */
  function sysOpts() {
    return {
      volts: E.parseNum(state.volts), phase: Number(state.phase),
      conductors: state.conductors, breakers: D.BREAKERS, smallCap: D.SMALL_CAP,
      tempCol: Number(state.tempcol), ambientFactor: E.parseNum(state.ambient)
    };
  }
  function rc(cls, key, val, sub) {
    var d = document.createElement("div"); d.className = "rc" + (cls ? " " + cls : "");
    var k = document.createElement("span"); k.className = "rk"; k.textContent = key;
    var v = document.createElement("span"); v.className = "rv"; v.textContent = val;
    d.appendChild(k); d.appendChild(v);
    if (sub) { var s = document.createElement("span"); s.className = "rsub"; s.textContent = sub; d.appendChild(s); }
    return d;
  }
  function refreshResults() {
    var sys = sysOpts();
    var draft = !state.verified;
    state.circuits.forEach(function (c) {
      var box = document.querySelector('[data-result="' + c.id + '"]'); if (!box) return;
      box.textContent = "";
      var va = E.parseNum(c.va);
      if (!isFinite(va)) { box.appendChild(errLine("Enter the connected load in VA to size this circuit.")); return; }
      if (!isFinite(sys.volts) || sys.volts <= 0) { box.appendChild(errLine("Enter a valid system voltage.")); return; }
      if (!isFinite(sys.ambientFactor) || sys.ambientFactor <= 0) { box.appendChild(errLine("Ambient correction factor must be a positive number.")); return; }
      var len = c.length === "" || c.length == null ? null : E.parseNum(c.length);
      var pf = c.pf === "" || c.pf == null ? 1 : E.parseNum(c.pf);
      var r = E.sizeCircuit({
        va: va, volts: sys.volts, phase: sys.phase, continuous: !!c.continuous,
        conductors: sys.conductors, breakers: sys.breakers, smallCap: sys.smallCap,
        tempCol: sys.tempCol, ambientFactor: sys.ambientFactor,
        lengthM: len != null && isFinite(len) ? len : null, pf: isFinite(pf) ? pf : 1
      });
      if (r.error === "exceeds-table") { box.appendChild(errLine("Load exceeds the largest conductor in the table — check the load, or add a larger conductor.")); return; }
      if (r.error === "exceeds-breaker") { box.appendChild(errLine("Load exceeds the largest standard breaker — this is a feeder-scale load; size it as a service.")); return; }
      if (r.error) { box.appendChild(errLine("Check the inputs for this circuit.")); return; }

      var tag = draft ? " (DRAFT)" : "";
      box.appendChild(rc("", "Design current", round(r.designCurrent.sizing, 1) + " A",
        "operating " + round(r.designCurrent.operating, 1) + " A"));
      box.appendChild(rc("", "Conductor" + tag, r.conductor.size,
        r.conductor.mm2 + " mm² · " + round(r.correctedAmpacity, 0) + " A at " + state.tempcol + "°C"));
      box.appendChild(rc("", "Breaker" + tag, r.breaker + " A",
        r.smallCapApplied ? "small-conductor cap" : r.nextSizeUp ? "240.4(B) next size up" : "protects conductor"));
      if (r.voltageDrop) {
        var vd = r.voltageDrop; var limit = D.VD_LIMITS.branch;
        var over = vd.percent > limit;
        box.appendChild(rc(over ? "bad" : "ok-rc", "Voltage drop", round(vd.percent, 2) + " %",
          round(vd.volts, 1) + " V · limit " + limit + "% (recommended)"));
        if (!vd.reactanceKnown) box.appendChild(flagLine("Voltage drop excludes conductor reactance (not set in the table) — the real drop is higher. Add X Ω/km from PEC Chapter 9 for long or large feeders."));
        if (over) box.appendChild(flagLine("Over the recommended " + limit + "% branch limit — increase the conductor size or shorten the run."));
      } else {
        box.appendChild(rc("warn-rc", "Voltage drop", "—", "enter run length to compute"));
      }
    });
    renderTotals(sys, draft);
    renderStamp();
  }
  function errLine(msg) { var d = document.createElement("div"); d.className = "rerr"; d.textContent = "⚠ " + msg; return d; }
  function flagLine(msg) { var d = document.createElement("div"); d.className = "cflag"; d.textContent = "⚠ " + msg; return d; }
  function round(x, dp) { var m = Math.pow(10, dp); return Math.round(x * m) / m; }

  function renderTotals(sys, draft) {
    var rows = state.circuits.map(function (c) { return { va: E.parseNum(c.va), demandFactor: E.parseNum(c.demandFactor) }; })
      .filter(function (r) { return isFinite(r.va); });
    var t = E.panelTotals(rows);
    $("t-connected").textContent = fmtVA(t.connectedVA);
    $("t-demand").textContent = fmtVA(t.demandVA);
    $("t-maincur-l").textContent = state.mainCont ? "Main design current (×1.25 continuous)" : "Main design current";
    var warn = $("t-warn"); var msgs = [];
    if (!isFinite(sys.volts) || sys.volts <= 0) {
      ["t-maincur", "t-maincond", "t-mainbrk"].forEach(function (id) { $(id).textContent = "—"; });
      warn.hidden = true; return;
    }
    var mainRes = E.sizeCircuit({
      va: t.demandVA, volts: sys.volts, phase: sys.phase, continuous: !!state.mainCont,
      conductors: sys.conductors, breakers: sys.breakers, smallCap: sys.smallCap,
      tempCol: sys.tempCol, ambientFactor: isFinite(sys.ambientFactor) && sys.ambientFactor > 0 ? sys.ambientFactor : 1
    });
    var tag = draft ? " (DRAFT)" : "";
    $("t-maincur").textContent = mainRes.designCurrent ? round(mainRes.designCurrent.sizing, 1) + " A" : "—";
    if (mainRes.error) {
      $("t-maincond").textContent = "—"; $("t-mainbrk").textContent = "—";
      if (mainRes.error === "exceeds-table") msgs.push("Main load exceeds the conductor table — size the service separately.");
      if (mainRes.error === "exceeds-breaker") msgs.push("Main load exceeds the largest standard breaker — size the service separately.");
    } else {
      $("t-maincond").textContent = mainRes.conductor.size + " (" + mainRes.conductor.mm2 + " mm²)" + tag;
      $("t-mainbrk").textContent = mainRes.breaker + " A" + tag;
    }
    if (t.demandVA < t.connectedVA - 1e-6) msgs.push("Demand load is below connected load: demand factors under 100% are applied. Make sure each factor is allowed by the PEC for that load.");
    warn.hidden = msgs.length === 0;
    warn.textContent = msgs.join(" ");
  }
  function fmtVA(va) { if (!isFinite(va)) return "—"; return round(va, 0).toLocaleString("en-PH") + " VA"; }

  function renderStamp() {
    var s = $("stamp"); var edition = D.EDITION;
    if (state.verified) {
      s.className = "stamp verified";
      s.textContent = "VERIFIED by the operator against " + edition + (state.engineer && state.engineer.name ? " · signing: " + state.engineer.name : "") + ".";
    } else {
      s.className = "stamp";
      s.textContent = "DRAFT — " + edition + ". Seed tables not yet verified against the code. Every conductor and breaker above is marked (DRAFT) until a licensed engineer confirms the tables.";
    }
    $("edition-pill").textContent = edition;
  }

  /* ---- documents -------------------------------------------------------------------- */
  function renderDocs() {
    var list = $("doclist"); list.textContent = "";
    state.docs.forEach(function (d, i) {
      var row = document.createElement("div"); row.className = "doc";
      var lab = document.createElement("span"); lab.className = "dlabel"; lab.textContent = d.label;
      var checks = document.createElement("div"); checks.className = "dchecks";
      checks.appendChild(check("Prepared", d.prepared, function (v) { d.prepared = v; save(); updateDocCount(); }));
      checks.appendChild(check("Attached to set", d.attached, function (v) { d.attached = v; save(); updateDocCount(); }));
      var rm = document.createElement("button"); rm.type = "button"; rm.className = "drm"; rm.textContent = "remove";
      rm.addEventListener("click", function () { state.docs.splice(i, 1); renderDocs(); save(); });
      row.appendChild(lab); row.appendChild(checks); row.appendChild(rm);
      list.appendChild(row);
    });
    updateDocCount();
    bindEngineer();
  }
  function check(label, val, on) {
    var l = document.createElement("label"); var c = document.createElement("input"); c.type = "checkbox"; c.checked = !!val;
    c.addEventListener("change", function () { on(c.checked); });
    l.appendChild(c); l.appendChild(document.createTextNode(" " + label)); return l;
  }
  function updateDocCount() {
    var att = state.docs.filter(function (d) { return d.attached; }).length;
    $("doc-count").textContent = att + " / " + state.docs.length + " attached";
  }
  var engineerBound = false;
  function bindEngineer() {
    if (engineerBound) return; engineerBound = true;
    [["eng-name", "name"], ["eng-prc", "prc"], ["eng-ptr", "ptr"], ["eng-valid", "valid"]].forEach(function (p) {
      var n = $(p[0]); n.value = state.engineer[p[1]] || "";
      n.addEventListener("input", function () { state.engineer[p[1]] = n.value; save(); renderStamp(); });
    });
    var g = $("eng-grade"); g.value = state.engineer.grade || "";
    g.addEventListener("change", function () { state.engineer.grade = g.value; save(); });
  }
  $("doc-add").addEventListener("click", function () {
    var inp = $("doc-new"); var v = inp.value.trim(); if (!v) return;
    state.docs.push({ label: v, prepared: false, attached: false }); inp.value = ""; renderDocs(); save();
  });

  /* ---- status tracker (append-only, time stamped at entry) -------------------------- */
  function renderStatus() {
    var sel = $("stage"); sel.textContent = "";
    D.STAGES.forEach(function (st) {
      var o = document.createElement("option"); o.value = st; o.textContent = st; sel.appendChild(o);
    });
    sel.value = state.status.stage || D.STAGES[0];
    var body = $("status-body"); body.textContent = "";
    var log = state.status.log || [];
    $("status-empty").hidden = log.length > 0;
    log.slice().reverse().forEach(function (e) {
      var tr = document.createElement("tr");
      td(tr, e.at); td(tr, e.stage); td(tr, e.note || "");
      body.appendChild(tr);
    });
    function td(tr, text) { var c = document.createElement("td"); c.textContent = text; tr.appendChild(c); }
  }
  $("status-add").addEventListener("click", function () {
    var stage = $("stage").value;
    if (D.STAGES.indexOf(stage) === -1) return; // reject an unknown selection (trap #12 defence)
    var note = $("status-note").value.trim();
    var at = new Date(); // capture the recording time at the moment of entry (trap #21)
    var stamp = at.getFullYear() + "-" + pad(at.getMonth() + 1) + "-" + pad(at.getDate()) + " " + pad(at.getHours()) + ":" + pad(at.getMinutes());
    state.status.log.push({ at: stamp, stage: stage, note: note });
    state.status.stage = stage;
    $("status-note").value = "";
    renderStatus(); save();
  });
  function pad(n) { return n < 10 ? "0" + n : "" + n; }

  /* ---- buttons ---------------------------------------------------------------------- */
  $("print").addEventListener("click", function () { window.print(); });
  $("newpack").addEventListener("click", function () {
    if (!window.confirm("Clear this pack and start a new one? This cannot be undone.")) return;
    corruptLocked = false; var c = $("corrupt"); if (c) c.hidden = true;
    state = freshState(); nextId = 1; syncInputs(); renderAll(); save();
  });

  function syncInputs() {
    $("project").value = state.project; $("panelname").value = state.panelname;
    $("volts").value = state.volts; $("ambient").value = state.ambient;
    $("phase").value = state.phase; $("tempcol").value = state.tempcol;
    $("main-cont").checked = !!state.mainCont; $("verified").checked = !!state.verified;
    engineerBound = false;
  }
  function renderAll() {
    updateTempHint(); renderCondTable(); renderCircuits(); renderDocs(); renderStatus(); renderStamp();
  }

  /* ---- boot ------------------------------------------------------------------------- */
  load();
  syncInputs();
  renderAll();
})();
