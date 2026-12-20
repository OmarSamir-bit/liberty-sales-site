// ============================================================
// LIBERTY CRM — executive report
// Team totals for senior management. No individual names: the
// report answers "how is the business doing", not "who did what".
// ============================================================

import { getManagerData, managerMetricDefs } from "./data.js";
import {
  $, $$, esc, toast, openModal, closeModal, note, clearNote, setButton,
} from "./ui.js";
import { lineChart, monthLabel, delta } from "./charts.js";

const DEFS = managerMetricDefs();
const KEYS = ["requests", "meetings", "deals", "orientations", "eoi"];

const state = {
  metrics: new Set(KEYS),
  trend: true,
  summary: true,
  recsOn: false,
  style: "light",
};

const MONTH_NAMES = ["January","February","March","April","May","June",
                     "July","August","September","October","November","December"];

/* Two palettes for one identity. Ink on cream for anything that will be
   printed or forwarded; the app's own green when it stays on screen. */
const THEME = {
  light: {
    page:"#F6F2E8", panel:"#FFFFFF", ink:"#132018", soft:"#5B6A60",
    faint:"#8A968E", rule:"#DCD4C4", gold:"#9A7B32", band:"#0A2016",
    series:["#9A7B32","#3F7A52","#4A7A8C","#B08C3A","#C0A050"],
  },
  dark: {
    page:"#050F0A", panel:"#0A2016", ink:"#F2EEE4", soft:"rgba(242,238,228,.64)",
    faint:"rgba(242,238,228,.40)", rule:"rgba(255,255,255,.10)", gold:"#C9A961", band:"#0A2016",
    series:["#C9A961","#86BC94","#8CB0BD","#D9B36C","#E0C88A"],
  },
};

/* ── open ──────────────────────────────────────────────── */
export function openReport(analysisSnapshot, analysisFilters){
  clearNote("rNote");
  setButton($("rPdf"), "idle", "PDF");

  /* Start from whatever the manager is already looking at. */
  $("rYear").value  = analysisFilters?.year  || "all";
  $("rMonth").value = analysisFilters?.month || "all";

  const years = [...new Set((analysisSnapshot?.months || []).map(m => m.split("-")[0]))].sort((a,b) => b - a);
  $("rYear").innerHTML = `<option value="all">All Years</option>` +
    years.map(y => `<option value="${y}"${String(analysisFilters?.year) === y ? " selected" : ""}>${y}</option>`).join("");

  paintMetrics();
  openModal("reportScrim");
}

function paintMetrics(){
  $("rMetrics").innerHTML = KEYS.map(k => `
    <div class="r-metric${state.metrics.has(k) ? " on" : ""}" data-k="${k}" role="checkbox"
         tabindex="0" aria-checked="${state.metrics.has(k)}">
      <span class="box"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5"><polyline points="20 6 9 17 4 12"/></svg></span>
      <span>${DEFS[k].label}</span>
    </div>`).join("");
}

/* ── build ─────────────────────────────────────────────── */
async function buildReport(){
  const f = {
    year: $("rYear").value,
    month: $("rMonth").value,
    quarter: "all",
    status: "all",
    person: "all",
  };

  const data = await getManagerData(f);
  const chosen = KEYS.filter(k => state.metrics.has(k));
  if (!chosen.length) throw new Error("Pick at least one figure to include.");

  const t = THEME[state.style];
  const periodText =
    f.year === "all" ? "All periods"
    : f.month === "all" ? `Year ${f.year}`
    : `${MONTH_NAMES[Number(f.month) - 1]} ${f.year}`;

  const rows = chosen.map(k => {
    const now = data.totals[k] || 0;
    const before = data.previous ? data.previous[k] : null;
    const d = before === null || before === undefined ? null : delta(now, before);
    return { key:k, label:DEFS[k].label, now, before, d };
  });

  const chart = state.trend && data.months.length
    ? lineChart({
        months: data.months,
        width: 980, height: 200,
        axisInk: state.style === "light" ? "#6F7C73" : null,
        series: chosen.map((k, i) => ({
          key:k, label:DEFS[k].label,
          color: t.series[i % t.series.length],
          values: data.monthly.map(m => m[k] || 0),
        })),
      })
    : "";

  const recs = state.recsOn ? readRecs() : [];

  return html({ t, periodText, rows, chart, data, chosen, recs });
}

/* ── recommendations ───────────────────────────────────
   A numbered row each, because a plain textarea gives no sense of how
   many there are or how they will read on the page. Enter opens the
   next one, so a list can be written without reaching for the mouse. */
function readRecs(){
  return [...document.querySelectorAll("#rRecList input")]
    .map(i => i.value.trim()).filter(Boolean);
}

function renumberRecs(){
  [...document.querySelectorAll("#rRecList .rec-row")].forEach((row, i) => {
    row.querySelector(".n").textContent = i + 1;
    row.querySelector("input").placeholder =
      i === 0 ? "What should the team do next?" : "Another recommendation…";
  });
}

function addRecRow(focus = false, after = null){
  const row = document.createElement("div");
  row.className = "rec-row";
  row.innerHTML = `
    <span class="n"></span>
    <input type="text" autocomplete="off">
    <button type="button" class="del" aria-label="Remove">
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4">
        <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
      </svg>
    </button>`;

  const input = row.querySelector("input");
  input.addEventListener("keydown", e => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (!input.value.trim()) return;
      const next = row.nextElementSibling;
      if (next && !next.querySelector("input").value.trim()) next.querySelector("input").focus();
      else addRecRow(true, row);
    }
    if (e.key === "Backspace" && !input.value &&
        document.querySelectorAll("#rRecList .rec-row").length > 1) {
      e.preventDefault();
      const prev = row.previousElementSibling;
      row.remove();
      renumberRecs();
      prev?.querySelector("input")?.focus();
    }
  });

  row.querySelector(".del").onclick = () => {
    if (document.querySelectorAll("#rRecList .rec-row").length === 1) {
      input.value = "";
      input.focus();
      return;
    }
    row.remove();
    renumberRecs();
  };

  after ? after.after(row) : $("rRecList").appendChild(row);
  renumberRecs();
  if (focus) input.focus();
  return row;
}

/* ── the document ──────────────────────────────────────── */
function html({ t, periodText, rows, chart, data, chosen, recs }){
  const now = new Date();
  const issued = now.toLocaleDateString("en-GB", { day:"numeric", month:"short", year:"numeric" });
  const ref = `LD-${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}${String(now.getDate()).padStart(2,"0")}`;

  const conv = data.totals.requests > 0
    ? +((data.totals.deals / data.totals.requests) * 100).toFixed(1) : 0;

  const headline = rows.find(r => r.key === "deals" && r.now > 0)
                || rows.find(r => r.key === "requests") || rows[0];
  const rest = rows.filter(r => r !== headline);

  const arrow = d => d.dir === "up" ? "▲" : d.dir === "down" ? "▼" : "—";

  const summary = state.summary ? buildSummary(rows, data, conv, periodText) : "";

  /* The monthly breakdown fills the left column and is the thing a
     manager actually reads next to a trend line: the numbers behind it. */
  const monthTable = (() => {
    if (!data.months.length) return "";
    const shown = data.monthly.slice(-4);          // four months keeps it to one sheet
    const keys = chosen.slice(0, 4);
    return `<table class="mo">
      <thead><tr><th>Month</th>${keys.map(k =>
        `<th class="r">${DEFS[k].label.replace("Done ","")}</th>`).join("")}</tr></thead>
      <tbody>${shown.map(m => `<tr>
        <td>${monthLabel(m.month)}</td>
        ${keys.map(k => `<td class="r">${m[k] || 0}</td>`).join("")}
      </tr>`).join("")}</tbody>
    </table>`;
  })();

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<title>Liberty Developments — Performance Report — ${esc(periodText)}</title>
<style>
  /* ── the page ───────────────────────────────────────────
     Designed to A4 as a single sheet: a masthead, then two columns of
     content that fill the page. Nothing is stretched to fit. */
  @page{ size:A4 portrait; margin:0; }
  *{box-sizing:border-box}
  html,body{margin:0;padding:0;background:${t.page}}
  body{
    color:${t.ink};
    font-family:"Manrope","Segoe UI",Arial,sans-serif;
    font-size:9pt;line-height:1.5;
    -webkit-print-color-adjust:exact;print-color-adjust:exact;
  }
  .page{
    width:210mm;height:297mm;max-height:297mm;margin:0 auto;background:${t.page};
    display:flex;flex-direction:column;overflow:hidden;
  }
  @media screen{
    body{background:#DDD6C7;padding:24px 0}
    .page{box-shadow:0 16px 54px rgba(0,0,0,.22)}
  }

  /* ── masthead ── */
  .top{
    background:${t.band};color:#fff;padding:12mm 16mm 9mm;position:relative;overflow:hidden;flex:none;
  }
  .top::after{
    content:'';position:absolute;right:-26mm;top:-34mm;width:78mm;height:78mm;
    border:1px solid rgba(201,169,97,.15);border-radius:50%;
  }
  .brandline{display:flex;align-items:flex-end;justify-content:space-between;position:relative}
  .brand .m{font-size:20pt;line-height:1;letter-spacing:-.6px}
  .brand .s{font-size:5.5pt;font-weight:700;letter-spacing:4.4px;text-transform:uppercase;color:#C9A961;margin-top:5px}
  .stamp{text-align:right;font-size:6.5pt;color:rgba(255,255,255,.5);letter-spacing:1.4px;line-height:1.8}
  .stamp b{color:#C9A961;font-weight:700}
  .title{margin-top:8mm;position:relative}
  .title h1{font-size:15pt;font-weight:400;margin:0;letter-spacing:-.2px;color:#fff}
  .title .p{font-size:8.5pt;color:rgba(255,255,255,.58);margin-top:2mm;letter-spacing:.3px}
  .goldrule{height:2px;background:linear-gradient(90deg,#8B7645,#C9A961 40%,#E6D3A3 60%,#8B7645);flex:none}

  /* ── body ── */
  .wrap{flex:1;min-height:0;padding:8mm 16mm 6mm;display:flex;flex-direction:column}
  .cols{display:flex;gap:10mm;flex:1}
  .col-l{width:56%}
  .col-r{width:44%}

  h2{
    font-size:7pt;font-weight:700;letter-spacing:2.6px;text-transform:uppercase;
    color:${t.gold};margin:0 0 3mm;padding-bottom:2mm;border-bottom:1px solid ${t.rule};
    position:relative;
  }
  h2::after{content:'';position:absolute;left:0;bottom:-1px;width:11mm;height:1px;background:${t.gold}}
  h2 .no{color:${t.faint};margin-right:3mm;font-weight:700}
  .block{margin-bottom:6mm}
  p{margin:0 0 2.5mm;color:${t.soft};font-size:9pt}

  /* headline */
  .hl{display:flex;align-items:flex-end;gap:6mm;margin-bottom:4mm}
  .hl .n{font-size:34pt;line-height:.86;letter-spacing:-2px;color:${t.ink}}
  .hl .side{padding-bottom:1.5mm}
  .hl .lab{font-size:6.5pt;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:${t.faint}}
  .hl .cmp{font-size:9.5pt;font-weight:700;margin-top:1.5mm}
  .hl .cmp.up{color:#2F6B43}.hl .cmp.down{color:#9E4436}.hl .cmp.flat{color:${t.faint}}
  .hl .cmp small{display:block;font-size:7pt;font-weight:400;color:${t.faint};margin-top:.8mm;letter-spacing:.2px}

  /* figures */
  table.figs{width:100%;border-collapse:collapse;table-layout:fixed}
  table.figs td{border-top:1px solid ${t.rule};padding:3mm 2mm 3mm 0;vertical-align:top}
  table.figs .n{font-size:13pt;line-height:1;color:${t.ink};letter-spacing:-.4px}
  table.figs .l{font-size:5.8pt;font-weight:700;letter-spacing:1.3px;text-transform:uppercase;color:${t.faint};margin-top:1.8mm}
  table.figs .c{font-size:6.5pt;font-weight:700;margin-top:1mm}
  table.figs .c.up{color:#2F6B43}table.figs .c.down{color:#9E4436}table.figs .c.flat{color:${t.faint}}


  /* monthly breakdown */
  table.mo{width:100%;border-collapse:collapse}
  table.mo th{
    font-size:5.8pt;font-weight:700;letter-spacing:1.3px;text-transform:uppercase;
    color:${t.faint};text-align:left;padding:0 2mm 2mm 0;border-bottom:1px solid ${t.rule};
  }
  table.mo th.r,table.mo td.r{text-align:right;padding-right:0}
  table.mo td{font-size:8.5pt;color:${t.soft};padding:2mm 2mm 2mm 0;border-bottom:1px solid ${t.rule}}
  table.mo tbody tr:last-child td{border-bottom:none}
  table.mo td.r{color:${t.ink};font-variant-numeric:tabular-nums}

  /* recommendations */
  ol.recs{margin:0;padding:0;list-style:none;counter-reset:rec}
  ol.recs li{counter-increment:rec;position:relative;padding:0 0 3mm 9mm;font-size:8.5pt;color:${t.ink}}
  ol.recs li::before{
    content:counter(rec,decimal-leading-zero);position:absolute;left:0;top:.3mm;
    font-size:7pt;font-weight:700;color:${t.gold};letter-spacing:.4px;
  }

  /* chart band across the foot of the page */
  .band-chart{margin-top:auto;padding-top:5mm}
  .chart-frame{width:100%;height:38mm;overflow:hidden}
  .chart{width:100%;height:100%;display:block}
  .chart path{stroke-dasharray:none!important;stroke-dashoffset:0!important;animation:none!important}
  .chart circle,.chart rect{animation:none!important}
  .keys{margin-top:2.5mm}
  .key{display:inline-block;margin-right:6mm;font-size:7pt;color:${t.soft}}
  .key i{display:inline-block;width:7px;height:7px;margin-right:1.6mm;vertical-align:-1px}

  /* ── foot ── */
  .foot{
    flex:none;padding:4mm 16mm 6mm;border-top:1px solid ${t.rule};
    display:flex;align-items:flex-end;justify-content:space-between;gap:8mm;
  }
  .foot .n{font-size:6.5pt;color:${t.faint};line-height:1.7;max-width:110mm}
  .foot .t{font-size:5.5pt;letter-spacing:2.4px;text-transform:uppercase;color:${t.faint};white-space:nowrap}
  .foot .t b{color:${t.gold};font-weight:700}
</style></head>
<body><div class="page">

  <div class="goldrule"></div>
  <div class="top">
    <div class="brandline">
      <div class="brand">
        <div class="m">liberty</div>
        <div class="s">Developments</div>
      </div>
      <div class="stamp">
        <b>${esc(ref)}</b><br>
        ${issued}<br>
        Senior Management
      </div>
    </div>
    <div class="title">
      <h1>Sales &amp; Client Performance</h1>
      <div class="p">${esc(periodText)} &nbsp;·&nbsp; team totals, no individual attribution</div>
    </div>
  </div>

  <div class="wrap">
    <div class="cols">

      <div class="col-l">
        <div class="block">
          <h2><span class="no">01</span>Headline</h2>
          <div class="hl">
            <div class="n">${headline.now}</div>
            <div class="side">
              <div class="lab">${esc(headline.label)}</div>
              <div class="cmp ${headline.d ? headline.d.dir : "flat"}">
                ${headline.d
                  ? `${arrow(headline.d)} ${headline.d.text.replace("-","")}<small>against ${headline.before} in the previous period</small>`
                  : `${conv}%<small>of requests reached a close</small>`}
              </div>
            </div>
          </div>
          ${rest.length ? `<table class="figs"><tr>${rest.slice(0,4).map(r => `
            <td>
              <div class="n">${r.now}</div>
              <div class="l">${esc(r.label)}</div>
              ${r.d ? `<div class="c ${r.d.dir}">${arrow(r.d)} ${r.d.text.replace("-","")}</div>` : ""}
            </td>`).join("")}</tr></table>` : ""}
        </div>

        ${summary ? `<div class="block">
          <h2><span class="no">02</span>Summary</h2>
          ${summary}
        </div>` : ""}

        ${monthTable ? `<div class="block">
          <h2><span class="no">${summary ? "03" : "02"}</span>Recent months</h2>
          ${monthTable}
        </div>` : ""}
      </div>

      <div class="col-r">
        ${recs.length ? `<div class="block">
          <h2><span class="no">${String(2 + (summary?1:0) + (monthTable?1:0)).padStart(2,"0")}</span>Recommendations</h2>
          <ol class="recs">${recs.map(r => `<li>${esc(r)}</li>`).join("")}</ol>
        </div>` : ""}
      </div>

    </div>

    ${chart ? `<div class="band-chart">
      <h2><span class="no">${String(2 + (summary?1:0) + (monthTable?1:0) + (recs.length?1:0)).padStart(2,"0")}</span>Activity over time</h2>
      <div class="chart-frame">${chart}</div>
      <div class="keys">${chosen.map((k, i) =>
        `<span class="key"><i style="background:${t.series[i % t.series.length]}"></i>${DEFS[k].label}</span>`
      ).join("")}</div>
    </div>` : ""}
  </div>

  <div class="foot">
    <div class="n">Figures are team totals for the period stated and exclude individual attribution. Prepared from the Liberty CRM on ${issued}.</div>
    <div class="t"><b>Since 1978</b> · Timeless · Confident · Intentional</div>
  </div>

</div></body></html>`;
}

/** A short paragraph stating what the numbers say, so the page isn't only figures. */
function buildSummary(rows, data, conv, periodText){
  const parts = [];
  const req = rows.find(r => r.key === "requests");
  const deal = rows.find(r => r.key === "deals");

  if (req) {
    parts.push(`The team recorded <b>${req.now}</b> request${req.now === 1 ? "" : "s"} during ${esc(periodText.toLowerCase())}`
      + (req.d ? `, ${req.d.dir === "up" ? "up" : req.d.dir === "down" ? "down" : "level"} ${req.d.text.replace("-","")} on the previous period.` : "."));
  }
  if (deal && req) {
    parts.push(`<b>${deal.now}</b> deal${deal.now === 1 ? "" : "s"} closed, a conversion rate of <b>${conv}%</b> from request to close.`);
  }
  if (data.months.length > 1) {
    const first = data.monthly[0], last = data.monthly[data.monthly.length - 1];
    const dir = (last.requests || 0) >= (first.requests || 0) ? "risen" : "eased";
    parts.push(`Monthly activity has ${dir} across the ${data.months.length} months covered, from ${monthLabel(data.months[0])} to ${monthLabel(data.months[data.months.length - 1])}.`);
  }
  if (!parts.length) return "";
  return `<p class="lead">${parts.join(" ")}</p>`;
}

/* ── output ────────────────────────────────────────────── */
/* PDF goes through the browser's own print dialogue: it renders the
   page exactly as styled and every machine already has it, with no
   library to ship or keep current. */
function toPdf(doc){
  const w = window.open("", "_blank");
  if (!w) return { ok:false, error:"Your browser blocked the report window. Allow pop-ups for this site and try again." };
  w.document.write(doc);
  w.document.close();
  w.onload = () => setTimeout(() => { w.focus(); w.print(); }, 350);
  return { ok:true };
}

/* Word opens an HTML document saved as .doc and keeps the layout. */
function toWord(doc){
  const withMeta = doc.replace("<head>",
    `<head><meta name="ProgId" content="Word.Document">
     <meta name="Generator" content="Liberty CRM">`);
  const blob = new Blob(["\ufeff", withMeta], { type:"application/msword" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Liberty Performance Report — ${new Date().toISOString().slice(0,10)}.doc`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return { ok:true };
}

/* ── wiring ────────────────────────────────────────────── */
export function initReport(){
  $("rMetrics").onclick = e => {
    const el = e.target.closest(".r-metric");
    if (!el) return;
    const k = el.dataset.k;
    state.metrics.has(k) ? state.metrics.delete(k) : state.metrics.add(k);
    paintMetrics();
  };
  $("rMetrics").onkeydown = e => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const el = e.target.closest(".r-metric");
    if (!el) return;
    e.preventDefault();
    el.click();
  };

  const toggle = (id, key, onChange) => {
    $(id).onclick = () => {
      state[key] = !state[key];
      $(id).classList.toggle("on", state[key]);
      onChange?.();
    };
  };
  toggle("rTrend", "trend");
  toggle("rSummary", "summary");
  toggle("rRecToggle", "recsOn", () => {
    $("rRecWrap").style.display = state.recsOn ? "" : "none";
    if (state.recsOn) {
      if (!$("rRecList").children.length) addRecRow();
      setTimeout(() => $("#rRecList input")?.focus?.()
        || document.querySelector("#rRecList input")?.focus(), 90);
    }
  });
  $("rRecAdd").onclick = () => addRecRow(true);

  $$(".r-opt").forEach(b => {
    b.onclick = () => {
      state.style = b.dataset.style;
      $$(".r-opt").forEach(o => o.classList.toggle("on", o === b));
    };
  });

  const run = async (btn, label, fn) => {
    clearNote("rNote");
    setButton(btn, "loading", "Preparing…");
    try {
      const doc = await buildReport();
      const res = fn(doc);
      if (!res.ok) { setButton(btn, "idle", label); return note("rNote", res.error); }
      setButton(btn, "success", "Ready");
      setTimeout(() => {
        setButton(btn, "idle", label);
        closeModal("reportScrim");
        toast("Report generated.", "good");
      }, 700);
    } catch (err) {
      setButton(btn, "idle", label);
      note("rNote", err.message || "Couldn't build the report. Please try again.");
    }
  };

  $("rPdf").onclick  = () => run($("rPdf"), "PDF", toPdf);
  $("rWord").onclick = () => run($("rWord"), "Word", toWord);
}
