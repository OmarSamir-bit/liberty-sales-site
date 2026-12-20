// ============================================================
// LIBERTY CRM — Excel export
// Writes a real multi-sheet workbook, not a CSV with an .xlsx name.
// SpreadsheetML keeps sheets, headers and number types intact, and
// opens natively in Excel, Numbers and Google Sheets.
// ============================================================

import { esc } from "./ui.js";

const XML_ESC = s => String(s ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/** A cell, typed so Excel sorts and sums it correctly. */
function cell(v, style){
  const st = style ? ` ss:StyleID="${style}"` : "";
  if (v === null || v === undefined || v === "") return `<Cell${st}/>`;
  if (typeof v === "number" && Number.isFinite(v)) {
    return `<Cell${st}><Data ss:Type="Number">${v}</Data></Cell>`;
  }
  return `<Cell${st}><Data ss:Type="String">${XML_ESC(v)}</Data></Cell>`;
}

function sheet(name, columns, rows){
  const widths = columns.map(c =>
    `<Column ss:Width="${c.width || 90}"/>`).join("");
  const head = `<Row ss:StyleID="head">${columns.map(c => cell(c.label)).join("")}</Row>`;
  const body = rows.map(r =>
    `<Row>${columns.map(c => cell(r[c.key], c.style)).join("")}</Row>`).join("");

  /* Sheet names can't carry : \\ / ? * [ ] or exceed 31 characters. */
  const safe = XML_ESC(String(name).replace(/[:\\\/?*\[\]]/g, " ").slice(0, 31));
  return `<Worksheet ss:Name="${safe}">
    <Table>${widths}${head}${body}</Table>
    <WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel">
      <FreezePanes/><FrozenNoSplit/>
      <SplitHorizontal>1</SplitHorizontal><TopRowBottomPane>1</TopRowBottomPane>
      <ActivePane>2</ActivePane>
    </WorksheetOptions>
  </Worksheet>`;
}

export function buildWorkbook(sheets){
  return `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
          xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="Default"><Font ss:FontName="Calibri" ss:Size="11"/></Style>
    <Style ss:ID="head">
      <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1" ss:Color="#FFFFFF"/>
      <Interior ss:Color="#0A2016" ss:Pattern="Solid"/>
      <Alignment ss:Vertical="Center"/>
    </Style>
    <Style ss:ID="pct"><NumberFormat ss:Format="0.0&quot;%&quot;"/></Style>
    <Style ss:ID="date"><NumberFormat ss:Format="dd mmm yyyy"/></Style>
  </Styles>
  ${sheets.map(s => sheet(s.name, s.columns, s.rows)).join("")}
</Workbook>`;
}

export function downloadWorkbook(xml, filename){
  const blob = new Blob(["\ufeff", xml], { type:"application/vnd.ms-excel" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/** Everything the Analysis view is showing, as four sheets. */
export function exportAnalysis(snap, filters, defs, metricKeys){
  const period = describePeriod(filters);

  const people = {
    name: "By Person",
    columns: [
      { key:"name",        label:"Sales Person", width:140 },
      { key:"requests",    label:"Requests" },
      { key:"meetings",    label:"Meetings" },
      { key:"deals",       label:"Done Deals" },
      { key:"orientations",label:"Orientations" },
      { key:"eoi",         label:"EOI" },
      { key:"companies",   label:"Companies" },
      { key:"conversion",  label:"Conversion %", style:"pct" },
      { key:"share",       label:"Share of Score %", style:"pct" },
      { key:"score",       label:"Score" },
    ],
    rows: snap.people || [],
  };

  const companies = {
    name: "By Company",
    columns: [
      { key:"name",        label:"Company", width:170 },
      { key:"requests",    label:"Requests" },
      { key:"meetings",    label:"Meetings" },
      { key:"deals",       label:"Done Deals" },
      { key:"orientations",label:"Orientations" },
      { key:"eoi",         label:"EOI" },
      { key:"contributors",label:"Worked by" },
      { key:"score",       label:"Score" },
    ],
    rows: snap.companies_detail || [],
  };

  const monthly = {
    name: "By Month",
    columns: [
      { key:"month", label:"Month", width:90 },
      ...metricKeys.map(k => ({ key:k, label:defs[k].label })),
    ],
    rows: snap.monthly || [],
  };

  /* The raw entries matter: this is the sheet someone pivots. */
  const nameOf = {};
  (snap.roster || []).forEach(p => { nameOf[p.id] = p.name; });
  const entries = {
    name: "Entries",
    columns: [
      { key:"date",   label:"Date", width:100 },
      { key:"person", label:"Sales Person", width:140 },
      { key:"type",   label:"Type", width:110 },
    ],
    rows: (snap.timeline || []).map(e => ({
      date: new Date(e.date).toISOString().slice(0, 10),
      person: nameOf[e.owner] || "Unknown",
      type: defs[e.key]?.label || e.key,
    })).sort((a, b) => a.date < b.date ? 1 : -1),
  };

  const summary = {
    name: "Summary",
    columns: [
      { key:"metric", label:"Metric", width:170 },
      { key:"value",  label:"Value" },
    ],
    rows: [
      { metric:"Period",        value: period },
      { metric:"Generated",     value: new Date().toISOString().slice(0, 10) },
      { metric:"Basis",         value:"Team totals" },
      { metric:"",              value:"" },
      ...metricKeys.map(k => ({ metric: defs[k].label, value: snap.totals?.[k] ?? 0 })),
      { metric:"Team Score",    value: snap.totals?.score ?? 0 },
      { metric:"Companies",     value: (snap.companies_detail || []).length },
      { metric:"Sales People",  value: (snap.people || []).length },
    ],
  };

  const xml = buildWorkbook([summary, people, companies, monthly, entries]);
  const stamp = new Date().toISOString().slice(0, 10);
  downloadWorkbook(xml, `Liberty Analysis — ${period} — ${stamp}.xls`);
  return { sheets: 5, rows: entries.rows.length };
}

function describePeriod(f){
  const MONTHS = ["January","February","March","April","May","June",
                  "July","August","September","October","November","December"];
  if (!f || f.year === "all") return "All periods";
  if (f.month && f.month !== "all") return `${MONTHS[Number(f.month) - 1]} ${f.year}`;
  if (f.quarter && f.quarter !== "all") return `Q${f.quarter} ${f.year}`;
  return `Year ${f.year}`;
}
