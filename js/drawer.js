// ============================================================
// LIBERTY CRM — drawer content
// Builds what goes inside the side drawer: KPI breakdowns and the
// full company record with its activity timeline.
// ============================================================

import { esc, initials, pillClass, TYPE_LABEL, fmtDate, openDrawer, crest } from "./ui.js";

/* ── KPI breakdown ─────────────────────────────────────── */
/* Each metric answers "which companies make up this number, and what
   are the underlying entries?" */
const KPI_SPEC = {
  requests:     { title:"Total Requests",    match:d => d.type === "request" },
  deals:        { title:"Done Deals",        match:d => d.type === "donedeal" },
  meetings:     { title:"Meetings",          match:d => d.type === "meeting" },
  orientations: { title:"Done Orientations", match:d => d.type === "orientation" && d.status === "done" },
  eoi:          { title:"Total EOI",         match:d => d.type === "eoi" },
  companies:    { title:"Companies",         match:null },
};

export function openKpiDrawer(key, snapshot){
  const spec = KPI_SPEC[key];
  if (!spec) return;
  const rows = snapshot.fullRanking || [];
  const logos = snapshot.logos || {};

  if (key === "companies") {
    const body = `
      <p class="confirm-msg" style="margin-bottom:20px">Every company on your list, ranked by score.</p>
      ${rows.map(r => `
        <div class="drow" style="cursor:pointer" data-open="${esc(r.companyName)}">
          <div style="display:flex;align-items:center;gap:11px;min-width:0">
            ${crest(r.companyName, logos)}
            <span style="font-size:12.5px;color:var(--ink)">${esc(r.companyName)}</span>
          </div>
          <span class="v" style="color:var(--gold);font-variant-numeric:tabular-nums">${r.totalScore}</span>
        </div>`).join("")}`;
    openDrawer({ eyebrow:"Metric", title:"Companies", body });
    return;
  }

  /* Group the matching entries by company, biggest contributor first. */
  const groups = rows.map(r => ({
    company: r.companyName,
    entries: (r.requestDetails || []).filter(spec.match),
  })).filter(g => g.entries.length).sort((a, b) => b.entries.length - a.entries.length);

  const total = groups.reduce((s, g) => s + g.entries.length, 0);

  const body = groups.length ? `
    <div class="dstat">
      <div><div class="n">${total}</div><div class="k">Total</div></div>
      <div><div class="n">${groups.length}</div><div class="k">Companies</div></div>
      <div><div class="n">${groups[0].entries.length}</div><div class="k">Top count</div></div>
    </div>
    ${groups.map(g => `
      <div style="margin-bottom:20px">
        <div class="drow" style="cursor:pointer;border-bottom:1px solid var(--line-2)" data-open="${esc(g.company)}">
          <div style="display:flex;align-items:center;gap:11px;min-width:0">
            ${crest(g.company, logos)}
            <span style="font-size:12.5px;font-weight:600;color:var(--ink)">${esc(g.company)}</span>
          </div>
          <span class="count">${g.entries.length}</span>
        </div>
        ${g.entries.slice(0, 6).map(e => `
          <div style="display:flex;align-items:center;gap:11px;padding:9px 0 9px 12px;border-bottom:1px solid rgba(255,255,255,.04)">
            <span style="font-size:10.5px;color:var(--ink-4);flex:none;min-width:78px;font-variant-numeric:tabular-nums">${fmtDate(e.date)}</span>
            <span style="flex:1;min-width:0;font-size:11.5px;color:var(--ink-6);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(e.notes || "—")}</span>
            ${e.status ? `<span class="pill ${pillClass(e.status)}">${esc(e.status)}</span>` : ""}
          </div>`).join("")}
        ${g.entries.length > 6
          ? `<div style="padding:9px 0 0 12px;font-size:10.5px;color:var(--ink-3)">+ ${g.entries.length - 6} more — open the company for the full record</div>`
          : ""}
      </div>`).join("")}`
    : `<div class="empty"><div class="glyph">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="12" r="10"/></svg>
      </div><h4>Nothing recorded yet</h4><p>This metric will fill in as entries are added.</p></div>`;

  openDrawer({ eyebrow:"Metric breakdown", title:spec.title, body });
}

/* ── company detail ────────────────────────────────────── */
/* The narrative version of a company: the numbers, then the story of
   how it got there, newest first. */
export function openCompanyDrawer(detail, logos){
  const d = detail;
  const lvl = d.kpis?.activityLevel || "Unknown";
  const chipCls = lvl === "Active" ? "active" : lvl === "Moderate" ? "moderate"
                : lvl === "Inactive" ? "inactive" : "unknown";

  const entries = [...(d.requestDetails || [])]
    .sort((a, b) => new Date(b.date) - new Date(a.date));

  const timeline = entries.length ? `
    <div class="tl">
      ${entries.map(e => `
        <div class="tl-item${e.type === "donedeal" ? " gold" : ""}">
          <div class="t">${TYPE_LABEL[e.type] || e.type}${e.status ? ` <span class="pill ${pillClass(e.status)}" style="margin-left:6px">${esc(e.status)}</span>` : ""}</div>
          <div class="d">${fmtDate(e.date)}${e.team ? " · " + esc(e.team) : ""}${e.location ? " · " + esc(e.location) : ""}</div>
          ${e.notes ? `<div class="n">${esc(e.notes)}</div>` : ""}
        </div>`).join("")}
    </div>`
    : `<p style="font-size:12px;color:var(--ink-4)">No activity recorded yet.</p>`;

  const body = `
    <div style="display:flex;align-items:center;gap:15px;margin-bottom:22px">
      ${crest(d.companyName, { [d.companyName]: { logoUrl:d.logoUrl, color:d.logoColor } }, "big", "big-txt")}
      <div style="min-width:0">
        <div style="font-family:'Comfortaa',sans-serif;font-size:19px;color:#fff">${esc(d.companyName)}</div>
        <span class="chip ${chipCls}" style="margin-top:8px"><span class="d"></span>${lvl}</span>
      </div>
    </div>

    <div class="dstat">
      <div><div class="n">${d.requestsCount}</div><div class="k">Requests</div></div>
      <div><div class="n">${d.meetingCount}</div><div class="k">Meetings</div></div>
      <div><div class="n">${d.doneDealsCount}</div><div class="k">Deals</div></div>
      <div><div class="n">${d.orientationCount}</div><div class="k">Orientations</div></div>
      <div><div class="n">${d.eoiCount || 0}</div><div class="k">EOI</div></div>
      <div><div class="n" style="color:var(--gold)">${d.totalScore}</div><div class="k">Score</div></div>
    </div>

    <div class="drow"><span class="k">Key account</span><span class="v">${d.keyAccount ? esc(d.keyAccount) : "—"}</span></div>
    <div class="drow"><span class="k">Status</span><span class="v">${d.operationStatus ? `<span class="pill ${pillClass(d.operationStatus)}">${esc(d.operationStatus)}</span>` : "—"}</span></div>
    <div class="drow"><span class="k">Conversion</span><span class="v">${d.kpis?.conversionRate ?? 0}%</span></div>
    <div class="drow"><span class="k">Meeting rate</span><span class="v">${d.kpis?.meetingConversionRate ?? 0}%</span></div>
    <div class="drow"><span class="k">Last action</span><span class="v">${
      d.lastActionDaysAgo === null ? "—" : d.lastActionDaysAgo === 0 ? "Today" : d.lastActionDaysAgo + " days ago"}</span></div>
    ${d.teams?.length ? `<div class="drow"><span class="k">Teams</span><span class="v">${d.teams.map(esc).join(" · ")}</span></div>` : ""}
    ${d.notes ? `<div style="margin-top:18px"><div class="k" style="font-size:8.5px;font-weight:700;letter-spacing:.2em;text-transform:uppercase;color:var(--ink-4);margin-bottom:9px">Notes</div>
      <p style="font-size:12px;line-height:1.7;color:var(--ink-6)">${esc(d.notes)}</p></div>` : ""}

    <div class="section" style="margin:26px 0 4px"><h3>Activity timeline</h3><span class="line"></span></div>
    ${timeline}`;

  openDrawer({
    eyebrow:"Company",
    title:d.companyName,
    body,
    footer:`
      <button class="btn btn-gold" id="drawerNewEntry" style="flex:1"><span class="sweep"></span><span>New Entry</span></button>
      <button class="btn" id="drawerOpenFull">Open Full Record</button>`,
  });
}
