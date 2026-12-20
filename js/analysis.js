// ============================================================
// LIBERTY CRM — Analysis (managers only)
// The same measures as the Executive view, but across everyone,
// broken down by person and by month.
// ============================================================

import { getManagerData, managerMetricDefs } from "./data.js";
import {
  $, $$, esc, initials, toast, countUp, loadingStart, loadingStop,
  skeletonMetrics, skeletonTable, skeletonRows, paint, emptyState,
} from "./ui.js";
import {
  lineChart, columnChart, legend, delta, SERIES_COLORS, attachChartCursor,
} from "./charts.js";
import {
  bucketize, bucketLabel, bucketTitle, crumbs, NEXT_GRAIN,
} from "./timegrain.js";
import { exportAnalysis } from "./excel.js";
import { enhanceSelect } from "./dropdown.js";

const DEFS = managerMetricDefs();
const KEYS = ["requests", "meetings", "deals", "orientations", "eoi"];

let snap = null;
let measure = "requests";      // which measure the column chart shows

/* Where the person has drilled to. Empty means the widest view; each
   entry narrows the window by one level. */
let path = [];                 // [{ grain, key }]
let grain = "month";           // the level currently drawn
let firstPaint = true;
let prevTotals = null;

const filters = { year:"all", quarter:"all", month:"all", status:"all", person:"all" };

const ICON = {
  requests:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>',
  deals:'<polyline points="20 6 9 17 4 12"/>',
  meetings:'<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/>',
  orientations:'<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  eoi:'<path d="M12 2l2.4 7.4H22l-6 4.6 2.3 7.4L12 17l-6.3 4.4L8 14 2 9.4h7.6z"/>',
  score:'<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>',
};

const ARROW = {
  up:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="18 15 12 9 6 15"/></svg>',
  down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="6 9 12 15 18 9"/></svg>',
  flat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><line x1="5" y1="12" x2="19" y2="12"/></svg>',
};

export function currentSnapshot(){ return snap; }
export function currentFilters(){ return { ...filters }; }

/* ── metrics ───────────────────────────────────────────── */
function renderKpis(){
  const t = snap.totals, p = snap.previous;
  const cards = [
    { k:"requests",     v:t.requests,     l:"Total Requests" },
    { k:"deals",        v:t.deals,        l:"Done Deals" },
    { k:"meetings",     v:t.meetings,     l:"Meetings" },
    { k:"orientations", v:t.orientations, l:"Orientations" },
    { k:"eoi",          v:t.eoi,          l:"Total EOI" },
    { k:"score",        v:t.score,        l:"Team Score" },
  ];

  $("aKpis").className = "kpis stagger";
  $("aKpis").innerHTML = cards.map((c, i) => {
    /* A comparison only exists when the filter defines a period. With
       "All Years" there is no previous period to measure against. */
    const before = p ? p[c.k] : null;
    const d = (before === null || before === undefined) ? null : delta(c.v, before);
    /* Without a selected period there is no comparison to draw, so the
       supporting line names the period instead of inventing a trend. */
    return `
    <div class="kpi${i < 2 ? " lead" : ""}">
      <span class="frame" aria-hidden="true"><i class="tl"></i><i class="tr"></i><i class="bl"></i><i class="br"></i></span>
      <div class="ico"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">${ICON[c.k]}</svg></div>
      <div class="val" id="av${i}">0</div>
      <div class="rule"></div>
      <div class="lbl">${c.l}</div>
      ${d
        ? `<div class="sub"><span class="dlt ${d.dir}">${ARROW[d.dir]}${d.text}</span>vs previous period</div>`
        : `<div class="sub">Pick a year or month to compare</div>`}
    </div>`;
  }).join("");
  cards.forEach((c, i) => countUp($("av" + i), c.v || 0));
}

/* ── time grain ────────────────────────────────────────── */
/* The widest view is months. Drilling into a month shows its days;
   from days there is nowhere further to go. */
function currentScope(){
  return path.length ? path[path.length - 1] : null;
}

function grainFor(){
  const scope = currentScope();
  if (!scope) return "month";
  return NEXT_GRAIN[scope.grain] || "day";
}

function renderCrumbs(){
  const trail = crumbs(path);
  $("aCrumbs").innerHTML = trail.map((c, i) => {
    const last = i === trail.length - 1;
    return `${i ? '<span class="crumb-sep">›</span>' : ""}
      <button class="crumb${last ? " here" : ""}" data-depth="${i}"${last ? " disabled" : ""}>${esc(c.label)}</button>`;
  }).join("");

  const deeper = NEXT_GRAIN[grain];
  $("aGrainNote").textContent = deeper
    ? `Click a point to open its ${deeper === "day" ? "days" : deeper + "s"}`
    : "Day level — nothing further to open";
  $("aBack").style.display = path.length ? "" : "none";
}

function drillTo(key){
  const next = NEXT_GRAIN[grain];
  if (!next) return;                       // already at days
  path = [...path, { grain, key }];
  grain = grainFor();
  renderTrend();
  renderColumns();
  renderCrumbs();
}

function drillBack(depth = null){
  path = depth === null ? path.slice(0, -1) : path.slice(0, depth);
  grain = grainFor();
  renderTrend();
  renderColumns();
  renderCrumbs();
}

/* ── trend: one line per measure ───────────────────────── */
function renderTrend(){
  grain = grainFor();
  const scope = currentScope();
  const { keys, byKey } = bucketize(snap.timeline, grain, scope, KEYS);

  const series = KEYS.map((k, i) => ({
    key: k,
    label: DEFS[k].label,
    color: SERIES_COLORS[i],
    values: keys.map(b => byKey[b]?.[k] || 0),
  }));

  const labels = keys.map(k => bucketLabel(k, grain));
  paint($("aTrend"), lineChart({
    months: keys, labels, series,
    width: 620, height: 250, interactive: true,
  }));
  $("aTrendLegend").innerHTML = keys.length ? legend(series) : "";

  /* Wire the crosshair after the SVG is in the document. */
  const svg = $("aTrend").querySelector("svg.live");
  attachChartCursor(svg, {
    keys,
    labels: keys.map(k => bucketTitle(k, grain)),
    series,
    tip: $("chartTip"),
    onPick: key => drillTo(key),
  });
}

/* ── measure switcher above the column chart ──────────── */
function renderMeasures(){
  $("aMeasures").innerHTML = KEYS.map(k =>
    `<button type="button" data-m="${k}" class="${k === measure ? "on" : ""}">${DEFS[k].label}</button>`
  ).join("");
  $("aMeasures").onclick = e => {
    const b = e.target.closest("[data-m]");
    if (!b || b.dataset.m === measure) return;
    measure = b.dataset.m;
    renderMeasures();
    renderColumns();
  };
}

/* ── columns: one measure, split by person ─────────────── */
function renderColumns(){
  const scope = currentScope();
  const { keys, byOwner } = bucketize(snap.timeline, grain, scope, KEYS);
  const nameOf = {};
  (snap.roster || []).forEach(p => { nameOf[p.id] = p.name; });

  const people = Object.keys(byOwner).map((id, i) => ({
    name: nameOf[id] || "Unknown",
    color: SERIES_COLORS[i % SERIES_COLORS.length],
    values: keys.map(b => byOwner[id]?.[b]?.[measure] || 0),
  }));

  const labels = keys.map(k => bucketLabel(k, grain));
  paint($("aColumns"), columnChart({
    months: keys, labels, people,
    width: 620, height: 250,
  }));
  $("aColumnsLegend").innerHTML = people.length
    ? legend(people.map(p => ({ label:p.name, color:p.color }))) : "";
}

/* ── signals ───────────────────────────────────────────
   What the numbers imply. Each row names a company or a person and
   says plainly why it's here, so it can be acted on without first
   reading a table. */
const SIG_ICON = {
  stalled:    '<path d="M12 2 2 22h20z"/><line x1="12" y1="9" x2="12" y2="14"/><line x1="12" y1="18" x2="12.01" y2="18"/>',
  quiet:      '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  slowing:    '<polyline points="22 17 13.5 8.5 8.5 13.5 2 7"/><polyline points="16 17 22 17 22 11"/>',
  conversion: '<path d="M3 3v18h18"/><path d="M7 14l4-4 4 4 5-6"/>',
};
const SIG_TAG = {
  stalled:"Stalled", quiet:"Gone quiet", slowing:"Slowing", conversion:"Low conversion",
};

function renderAlerts(){
  const list = snap.alerts || [];
  $("aAlertCount").textContent = list.length;

  if (!list.length) {
    $("aAlerts").innerHTML = emptyState({
      art:"allClear", title:"Nothing needs attention",
      body:"No stalled accounts, silent companies or slowing performance in this period.",
    });
    return;
  }

  paint($("aAlerts"), list.map(a => `
    <div class="sig ${a.severity}${a.kind === "stalled" || a.kind === "quiet" ? " tap" : ""}"
         ${a.kind === "stalled" || a.kind === "quiet" ? `data-open="${esc(a.subject)}"` : ""}>
      <span class="mark">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${SIG_ICON[a.kind]}</svg>
      </span>
      <div class="body">
        <div class="who">${esc(a.subject)}</div>
        <div class="why">${esc(a.reason)}</div>
      </div>
      <span class="tagline">${SIG_TAG[a.kind] || ""}</span>
    </div>`).join(""));
}

/* ── filters ───────────────────────────────────────────── */
function populateFilters(){
  const years = [...new Set(snap.months.map(m => m.split("-")[0]))].sort((a,b) => b - a);
  $("aYear").innerHTML = `<option value="all">All Years</option>` +
    years.map(y => `<option value="${y}"${filters.year === y ? " selected" : ""}>${y}</option>`).join("");
  $("aPerson").innerHTML = `<option value="all">Everyone</option>` +
    (snap.roster || []).map(p =>
      `<option value="${esc(p.id)}"${filters.person === p.id ? " selected" : ""}>${esc(p.name)}</option>`).join("");
}

function reflectFilters(){
  const active = Object.values(filters).filter(v => v !== "all").length;
  document.querySelector("#view-analysis .filters").classList.toggle("active", active > 0);
  $("aFilterCount").classList.toggle("on", active > 0);
  $("aFilterText").textContent = `${active} filter${active === 1 ? "" : "s"} on`;
  [["aYear","year"],["aQuarter","quarter"],["aMonth","month"],["aStatus","status"],["aPerson","person"]]
    .forEach(([id, key]) => $(id).closest(".fgroup").classList.toggle("set", filters[key] !== "all"));
  refreshDropdowns();
}

/* ── load ──────────────────────────────────────────────── */
let busy = false;
export async function load(){
  if (busy) return;
  busy = true;
  loadingStart(
    firstPaint ? "Preparing the analysis" : "Updating the analysis",
    "Aggregating the team's activity"
  );
  if (firstPaint) {
    $("aKpis").className = "kpis";
    $("aKpis").innerHTML = skeletonMetrics(6);
    $("aAlerts").innerHTML = skeletonRows(4);
  }
  const started = performance.now();
  try {
    snap = await getManagerData(filters);
    path = [];                 // a new dataset invalidates where we were
    grain = "month";
    populateFilters();
    refreshDropdowns();
    renderKpis();
    renderTrend();
    renderMeasures();
    renderColumns();
    renderCrumbs();
    renderAlerts();
  } catch (e) {
    console.error(e);
    toast("Unable to load the analysis. " + (e.message || ""), "bad", {
      action: "Retry", onAction: () => load(),
    });
  } finally {
    const held = performance.now() - started;
    if (held < 320) await new Promise(r => setTimeout(r, 320 - held));
    loadingStop();
    firstPaint = false;
    busy = false;
  }
}

const DDS = {};
export function enhanceFilters(){
  DDS.aYear    = enhanceSelect("aYear");
  DDS.aQuarter = enhanceSelect("aQuarter");
  DDS.aMonth   = enhanceSelect("aMonth");
  DDS.aStatus  = enhanceSelect("aStatus");
  DDS.aPerson  = enhanceSelect("aPerson", { searchable:true, searchPlaceholder:"Search people…" });
}
function refreshDropdowns(){ Object.values(DDS).forEach(d => d?.refresh()); }

export function initAnalysis(){
  ["aYear","aQuarter","aMonth","aStatus","aPerson"].forEach(id => {
    $(id).onchange = () => {
      filters.year = $("aYear").value;
      filters.quarter = $("aQuarter").value;
      filters.month = $("aMonth").value;
      filters.status = $("aStatus").value;
      filters.person = $("aPerson").value;
      reflectFilters();
      load();
    };
  });
  $("aClear").onclick = () => {
    Object.assign(filters, { year:"all", quarter:"all", month:"all", status:"all", person:"all" });
    ["aYear","aQuarter","aMonth","aStatus","aPerson"].forEach(id => $(id).value = "all");
    reflectFilters();
    load();
    toast("Filters cleared", "info");
  };
  $("aCrumbs").onclick = e => {
    const b = e.target.closest(".crumb[data-depth]");
    if (!b || b.disabled) return;
    drillBack(Number(b.dataset.depth));
  };
  $("aBack").onclick = () => drillBack();

  $("btnExcel").onclick = () => {
    if (!snap) return toast("Nothing to export yet.", "info");
    try {
      const res = exportAnalysis(snap, filters, DEFS, KEYS);
      toast(`Exported ${res.sheets} sheets, ${res.rows} entries.`, "good");
    } catch (e) {
      console.error(e);
      toast("Couldn't build the workbook. " + (e.message || ""), "bad");
    }
  };

  $("btnAnalysisRefresh").onclick = async () => {
    const b = $("btnAnalysisRefresh");
    if (b.disabled) return;
    b.disabled = true; b.classList.add("working");
    await load();
    b.classList.remove("working"); b.disabled = false;
    toast("Analysis up to date", "good");
  };
  reflectFilters();
}
