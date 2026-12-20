// ============================================================
// LIBERTY CRM — In-Depth view
// ============================================================

import {
  getCompanyDetail, getCompanyNames, getTeams,
  saveTeam, deleteTeam, removeEntry, updateEventStatus,
  uploadLogo, saveLogo, removeLogo,
} from "./data.js";
import {
  $, esc, initials, pillClass, TYPE_LABEL, fmtDate, REDUCED,
  toast, crest, openModal, closeModal, note, clearNote, busy,
  countUp, attachPicker, progressStart, progressDone,
  skeletonRows, skeletonMetrics, paint, confirmAction, emptyState, setButton,
  collapseRow, loadingStart, loadingStop, celebrateWhile, quietly,
} from "./ui.js";
import {
  googleCalendarUrl, isSchedulable, slotFor,
  markAddedToCalendar, calendarMarkState,
} from "./calendar.js";

/* Who is looking. Entries belong to the person who recorded them; the
   database refuses changes to anyone else's, so the controls simply
   aren't offered. The manager may correct anything. */
const viewer = { id: null, isManager: false, names: {} };
export function setViewer(v){ Object.assign(viewer, v || {}); }
const canChange = d => viewer.isManager || !d.ownerId || d.ownerId === viewer.id;
const authorOf = d => !d.ownerId ? ""
  : d.ownerId === viewer.id ? "You"
  : (viewer.names[d.ownerId] || "Team member");
import { removeEntryFromCalendar } from "./calendarSync.js";

let detail = null;          // the loaded company
let logos  = {};            // crest lookup, handed in from the shell
let hType  = "all";
let hStatus = "all";
let onDataChanged = () => {};

export function setLogos(map){ logos = map || {}; }
export function onChange(fn){ onDataChanged = fn; }
export function currentCompany(){ return detail?.companyName || null; }

/* ── picker ────────────────────────────────────────────── */
export function initPicker(){
  attachPicker({
    input: $("coSearch"),
    drop:  $("coDrop"),
    getItems: getCompanyNames,
    renderRow: n => `${crest(n, logos, "crest", "crest-txt")}<span>${esc(n)}</span>`,
    onPick: load,
  });
  $("btnEditLogo").onclick = () => {
    const box = $("brandEdit");
    if (!box) return;
    const opening = !box.classList.contains("open");
    box.classList.toggle("open", opening);
    $("btnEditLogo").textContent = opening ? "Close" : "Edit";
  };
  $("btnAddTeam").onclick = () => {
    if (!detail) return;
    $("teamEyebrow").textContent = detail.companyName;
    $("teamName").value = "";
    clearNote("teamNote");
    openModal("teamScrim");
  };
  $("teamSave").onclick = saveTeamFromModal;
  $("hType").onchange   = e => { hType = e.target.value; renderHistory(); };
  $("hStatus").onchange = e => { hStatus = e.target.value; renderHistory(); };
}

/* ── load ──────────────────────────────────────────────── */
export async function load(name){
  if (!name) return;
  $("coSearch").value = name;
  $("depthEmpty").style.display = "none";
  $("depthBody").style.display = "";
  loadingStart("Opening " + name, "Gathering the full record");
  $("coHead").innerHTML = `
    <div class="left">
      <span class="skel" style="width:52px;height:52px"></span>
      <div><div class="skel" style="width:170px;height:22px;margin-bottom:9px"></div>
           <div class="skel" style="width:120px;height:10px"></div></div>
    </div>
    <div class="skel" style="width:190px;height:34px"></div>`;
  $("coKpis").innerHTML = skeletonMetrics(6);
  $("histList").innerHTML = skeletonRows(5);
  $("donutWrap").innerHTML = `<div class="skel" style="width:188px;height:188px;border-radius:50%"></div>
    <div style="flex:1;min-width:190px;display:grid;grid-template-columns:1fr 1fr;gap:11px">
      ${Array.from({length:4},()=>'<div class="skel" style="height:42px"></div>').join("")}
    </div>`;
  const started = performance.now();
  try {
    detail = await getCompanyDetail(name);
    if (!detail) { toast("That company isn't in your list", "bad"); return; }
    renderHead();
    renderKpis();
    renderDonut();
    renderHistory();
    renderOrientations();
    renderTeams();
    renderBranding();
  } catch (e) {
    console.error(e);
    toast("Couldn't open that company — " + (e.message || "please retry"), "bad");
  } finally {
    const held = performance.now() - started;
    if (held < 240) await new Promise(r => setTimeout(r, 240 - held));
    loadingStop();
  }
}
export async function reload(opts = {}){
  if (!detail) return;
  await load(detail.companyName);
  if (opts.highlightNewest) {
    const first = document.querySelector("#histList .hist");
    if (first) { first.classList.add("just-added"); setTimeout(() => first.classList.remove("just-added"), 1000); }
  }
}

/* ── header ────────────────────────────────────────────── */
function renderHead(){
  const d = detail;
  const lvl = d.kpis.activityLevel;
  const cls = lvl === "Active" ? "active" : lvl === "Moderate" ? "moderate"
            : lvl === "Inactive" ? "inactive" : "unknown";
  const when = d.lastActionDaysAgo === null ? ""
    : d.lastActionDaysAgo === 0 ? " · today" : ` · ${d.lastActionDaysAgo}d ago`;

  paint($("coHead"), `
    <div class="left">
      ${crest(d.companyName, { [d.companyName]: { logoUrl:d.logoUrl, color:d.logoColor } }, "big", "big-txt")}
      <div style="min-width:0">
        <h2>${esc(d.companyName)}</h2>
        <div class="sub">${d.keyAccount ? "Key account " + esc(d.keyAccount) : "No key account recorded"}</div>
      </div>
    </div>
    <div style="display:flex;align-items:center;gap:11px;flex-wrap:wrap">
      <span class="chip ${cls}"><span class="d"></span>${lvl}${when}</span>
      <button class="btn btn-gold" id="btnEntryHere">
        <span class="sweep"></span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4">
          <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
        </svg>
        <span>New Entry</span>
      </button>
    </div>`);
  $("btnEntryHere").onclick = () => window.__openEntry?.(d.companyName);
}

/* ── KPIs ──────────────────────────────────────────────── */
const I = {
  doc:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>',
  tick:'<polyline points="20 6 9 17 4 12"/>',
  ppl:'<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>',
  clk:'<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  star:'<path d="M12 2l2.4 7.4H22l-6 4.6 2.3 7.4L12 17l-6.3 4.4L8 14 2 9.4h7.6z"/>',
  bolt:'<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>',
};
function renderKpis(){
  const d = detail;
  const cards = [
    { v:d.requestsCount,    l:"Requests",    i:I.doc },
    { v:d.doneDealsCount,   l:"Done Deals",  i:I.tick, s:`${d.kpis.conversionRate}% of requests` },
    { v:d.meetingCount,     l:"Meetings",    i:I.ppl,  s:`${d.kpis.meetingConversionRate}% meeting rate` },
    { v:d.orientationCount, l:"Orientations",i:I.clk },
    { v:d.eoiCount || 0,    l:"EOI",         i:I.star },
    { v:d.totalScore,       l:"Score",       i:I.bolt },
  ];
  $("coKpis").className = "kpis stagger";
  paint($("coKpis"), cards.map((c, k) => `
    <div class="kpi${k < 2 ? " lead" : ""}">
      <div class="ico"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">${c.i}</svg></div>
      <div class="val" id="ck${k}">0</div>
      <div class="rule"></div>
      <div class="lbl">${c.l}</div>
      ${c.s ? `<div class="sub">${c.s}</div>` : ""}
    </div>`).join(""));
  cards.forEach((c, k) => countUp($("ck" + k), c.v));
}

/* ── donut ─────────────────────────────────────────────── */
const SLICE = [
  { key:"requestsCount",    label:"Requests",     color:"#C9A961" },
  { key:"eoiCount",         label:"EOI",          color:"#8CB0BD" },
  { key:"meetingCount",     label:"Meetings",     color:"#86BC94" },
  { key:"orientationCount", label:"Orientations", color:"#D9B36C" },
  { key:"doneDealsCount",   label:"Done Deals",   color:"#E6D3A3" },
];
function renderDonut(){
  const d = detail;
  const parts = SLICE.map(s => ({ ...s, v: d[s.key] || 0 })).filter(s => s.v > 0);
  const total = parts.reduce((a, b) => a + b.v, 0);
  const wrap = $("donutWrap");

  if (!total) {
    wrap.innerHTML = `<div class="empty" style="width:100%">
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="12" cy="12" r="10"/></svg>
      <p>No activity recorded yet</p></div>`;
    return;
  }

  const R = 84, r = 54, cx = 100, cy = 100;
  let ang = -Math.PI / 2, paths = "";
  parts.forEach(p => {
    const a = (p.v / total) * Math.PI * 2;
    const pct = Math.round((p.v / total) * 100);
    const [x1,y1] = [cx + R*Math.cos(ang),     cy + R*Math.sin(ang)];
    const [x2,y2] = [cx + R*Math.cos(ang + a), cy + R*Math.sin(ang + a)];
    const [i1,j1] = [cx + r*Math.cos(ang),     cy + r*Math.sin(ang)];
    const [i2,j2] = [cx + r*Math.cos(ang + a), cy + r*Math.sin(ang + a)];
    const big = a > Math.PI ? 1 : 0;
    paths += `<path class="slice" fill="${p.color}" stroke="#08170F" stroke-width="2"
      d="M${i1.toFixed(2)},${j1.toFixed(2)} L${x1.toFixed(2)},${y1.toFixed(2)}
         A${R},${R} 0 ${big},1 ${x2.toFixed(2)},${y2.toFixed(2)}
         L${i2.toFixed(2)},${j2.toFixed(2)} A${r},${r} 0 ${big},0 ${i1.toFixed(2)},${j1.toFixed(2)}Z">
      <title>${p.label} — ${p.v} (${pct}%)</title></path>`;
    ang += a;
  });

  paint(wrap, `
    <div class="donut">
      <svg viewBox="0 0 200 200" width="188" height="188">
        ${paths}
        <text x="100" y="97" text-anchor="middle" dominant-baseline="middle"
              fill="#fff" font-size="31" font-family="Comfortaa,sans-serif">${total}</text>
        <text x="100" y="119" text-anchor="middle" fill="rgba(242,238,228,.36)"
              font-size="8" letter-spacing="2.4" font-family="Manrope,sans-serif">ENTRIES</text>
      </svg>
    </div>
    <div class="legend">
      ${parts.map(p => `
        <div class="item">
          <span class="sw" style="background:${p.color}"></span>
          <span class="nm">${p.label}</span>
          <span class="v" style="color:${p.color}">${p.v}</span>
        </div>`).join("")}
    </div>`);
}

/* ── history ───────────────────────────────────────────── */
function renderHistory(){
  const all = detail.requestDetails || [];
  let rows = all;
  if (hType !== "all")   rows = rows.filter(d => (d.type || "request") === hType);
  if (hStatus !== "all") rows = rows.filter(d => (d.status || "") === hStatus);
  rows = [...rows].reverse();

  $("hCount").textContent = `${rows.length} / ${all.length}`;

  if (!rows.length) {
    const filtered = all.length > 0;
    $("histList").innerHTML = emptyState({
      icon: filtered ? "search" : "doc",
      title: filtered ? "Nothing matches those filters" : "No entries yet",
      body: filtered ? "Try widening the type or status." : `Record the first activity for ${detail.companyName}.`,
      cta: filtered ? "Reset filters" : "Add Entry",
      ctaId: filtered ? "histReset" : "histAdd",
    });
    $("histReset")?.addEventListener("click", () => {
      hType = "all"; hStatus = "all";
      $("hType").value = "all"; $("hStatus").value = "all";
      renderHistory();
    });
    $("histAdd")?.addEventListener("click", () => window.__openEntry?.(detail.companyName));
    return;
  }

  paint($("histList"), rows.map((d, i) => {
    const t = d.type || "request";
    const tags = [];
    if (d.meetingDate)  tags.push(`<span class="tag">Met ${fmtDate(d.meetingDate)}</span>`);
    if (d.scheduleDate) {
      const slot = slotFor(d);
      const when = slot && !slot.assumedTime
        ? `${fmtDate(d.scheduleDate)}, ${slot.start.toLocaleTimeString("en-GB",{hour:"2-digit",minute:"2-digit"})}`
        : fmtDate(d.scheduleDate);
      tags.push(`<span class="tag">Due ${when}</span>`);
    }
    if (d.location)     tags.push(`<span class="tag">${esc(d.location)}</span>`);
    if (d.team)         tags.push(`<span class="tag">${esc(d.team)}</span>`);
    return `<div class="hist">
      <div class="hist-top" data-row="${i}">
        <svg class="chev" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M9 18l6-6-6-6"/></svg>
        <span class="pill type">${TYPE_LABEL[t] || t}</span>
        <span class="dt">${fmtDate(d.date)}</span>
        <span class="txt">${esc((d.notes || "—").slice(0, 70))}</span>
        ${d.status ? `<span class="pill ${pillClass(d.status)}">${esc(d.status)}</span>` : ""}
        ${authorOf(d) ? `<span class="by${d.ownerId === viewer.id ? " me" : ""}">${esc(authorOf(d))}</span>` : ""}
        ${canChange(d) ? `<span class="acts">
          <button class="icon-btn" data-edit="${esc(d.id)}" title="Edit entry" aria-label="Edit entry">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
              <path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4z"/>
            </svg>
          </button>
          <button class="icon-btn danger" data-del="${esc(d.id)}" title="Remove entry" aria-label="Remove entry">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M9 6V4h6v2"/>
            </svg>
          </button>
        </span>` : `<span class="acts locked" title="Only ${esc(authorOf(d))} or the manager can change this entry">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="5" y="11" width="14" height="10" rx="1"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>
          </svg>
        </span>`}
      </div>
      <div class="hist-body" id="hb${i}">
        ${d.notes ? `<div class="hist-note">${esc(d.notes)}</div>` : `<div style="font-size:11.5px;color:var(--ink-3)">No notes on this entry</div>`}
        ${tags.length ? `<div class="tags">${tags.join("")}</div>` : ""}
        <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">
          ${d.status && d.status !== "done" && canChange(d)
            ? `<button class="btn btn-sm" data-done="${esc(d.id)}">Mark as done</button>` : ""}
          ${isSchedulable(d) ? (() => {
            const mark = calendarMarkState(d);
            return `
            <a class="btn btn-sm" href="${esc(googleCalendarUrl(d, detail.companyName, { owner: viewer.names[d.ownerId], keyAccount: detail.keyAccount }))}"
               target="_blank" rel="noopener" data-marklink="${esc(d.id)}"
               title="Opens Google Calendar with the appointment filled in">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <rect x="3" y="4" width="18" height="18"/><line x1="16" y1="2" x2="16" y2="6"/>
                <line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
              </svg>
              Add to Google Calendar
            </a>
            ${mark === "current" ? `<span class="cal-badge current">✓ In your calendar</span>` : ""}
            ${mark === "stale" ? `<span class="cal-badge stale">⚠ Time changed — update your calendar</span>` : ""}
          `; })() : ""}
        </div>
      </div>
    </div>`;
  }).join(""));

  $("histList").onclick = async e => {
    const edit = e.target.closest("[data-edit]");
    if (edit) {
      const entry = (detail.requestDetails || []).find(x => x.id === edit.dataset.edit);
      if (entry) window.__editEntry?.(detail.companyName, entry);
      return;
    }
    const del = e.target.closest("[data-del]");
    if (del) {
      const entry = (detail.requestDetails || []).find(x => x.id === del.dataset.del);
      const ok = await confirmAction({
        eyebrow:"Delete Entry",
        title:"Delete this entry?",
        message:`${TYPE_LABEL[entry?.type] || "Entry"} recorded ${fmtDate(entry?.date)} on ${detail.companyName}.`,
        subject: entry?.notes ? entry.notes.slice(0, 90) : null,
        confirmLabel:"Delete", destructive:true,
      });
      if (!ok) return;
      const targetEntry = (detail.requestDetails || []).find(x => x.id === del.dataset.del);
      const res = await removeEntry({ companyName: detail.companyName, detailId: del.dataset.del });
      if (res.success) {
        /* If this entry had a live calendar event, take it down too —
           a deleted entry with a lingering meeting on someone's calendar
           is worse than no sync at all. Failure here doesn't block the
           deletion; it's reported quietly alongside it. */
        if (targetEntry?.googleEventId) {
          const calRes = await removeEntryFromCalendar(targetEntry.googleEventId);
          if (!calRes.success) console.warn("Calendar cleanup failed:", calRes.error);
        }
        await collapseRow(del.closest(".hist"));
        toast("Entry deleted" + (targetEntry?.googleEventId ? " and removed from your calendar." : "."), "good");
        await reload();
        onDataChanged();
      } else {
        toast(res.error || "Unable to delete this entry. Please try again.", "bad");
      }
      return;
    }
    const done = e.target.closest("[data-done]");
    if (done) {
      const res = await updateEventStatus({
        companyName: detail.companyName, detailId: done.dataset.done, newStatus: "done" });
      if (res.success) { toast("Marked as done", "good"); await reload(); onDataChanged(); }
      else toast(res.error || "Couldn't update that entry", "bad");
      return;
    }
    const link = e.target.closest("[data-marklink]");
    if (link) {
      const entry = (detail.requestDetails || []).find(x => x.id === link.dataset.marklink);
      if (entry) { markAddedToCalendar(entry); setTimeout(renderHistory, 300); }
      // no return — the <a> still opens Google Calendar normally
    }
    const top = e.target.closest(".hist-top");
    if (top) {
      top.classList.toggle("open");
      $("hb" + top.dataset.row).classList.toggle("open");
    }
  };
}

/* ── orientations ──────────────────────────────────────── */
function renderOrientations(){
  const list = detail.orientationsList || [];
  const panel = $("oriPanel");
  if (!list.length) { panel.style.display = "none"; return; }
  panel.style.display = "";
  $("oriCount").textContent = list.length;
  $("oriList").innerHTML = list.map((o, i) => `
    <div class="row">
      <span class="team-badge" style="width:26px;height:26px;flex:none;display:flex;align-items:center;
        justify-content:center;font-size:10px;font-weight:700;color:var(--gold);
        background:var(--gold-wash);border:1px solid rgba(201,169,97,.26)">${i + 1}</span>
      <div class="body">
        <div class="t">${esc((o.notes || "Orientation session").slice(0, 44))}</div>
        <div class="s">${fmtDate(o.date)}</div>
      </div>
      ${o.status ? `<span class="pill ${pillClass(o.status)}">${esc(o.status)}</span>` : ""}
    </div>`).join("");
}

/* ── teams ─────────────────────────────────────────────── */
function renderTeams(){
  const teams = detail.teams || [];
  const byTeam = detail.teamDetails || {};
  if (!teams.length) {
    $("teamList").innerHTML = emptyState({
      icon:"check", title:"No teams yet",
      body:"Add one to tag entries by the team that handled them.",
      cta:"Add Team", ctaId:"teamEmptyAdd",
    });
    $("teamEmptyAdd")?.addEventListener("click", () => $("btnAddTeam").click());
    return;
  }
  $("teamList").innerHTML = teams.map(t => {
    const ents = byTeam[t] || [];
    const counts = {};
    ents.forEach(e => { counts[e.type] = (counts[e.type] || 0) + 1; });
    const meta = Object.entries(counts)
      .map(([k, v]) => `${v} ${TYPE_LABEL[k] || k}`).join(" · ") || "No entries yet";
    return `<div class="team">
      <span class="badge">${initials(t)}</span>
      <div class="body"><div class="nm">${esc(t)}</div><div class="mt">${meta}</div></div>
      <button class="icon-btn danger" data-team="${esc(t)}" title="Remove team">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
        </svg>
      </button>
    </div>`;
  }).join("");

  $("teamList").onclick = async e => {
    const b = e.target.closest("[data-team]");
    if (!b) return;
    const ok = await confirmAction({
      eyebrow:"Remove Team", title:"Remove this team?",
      message:"Entries already tagged with it keep their label.",
      subject:b.dataset.team, confirmLabel:"Remove", destructive:true,
    });
    if (!ok) return;
    const res = await deleteTeam({ companyName: detail.companyName, teamName: b.dataset.team });
    if (res.success) { toast("Team removed", "good"); await reload(); }
    else toast(res.error || "Unable to remove this team. Please try again.", "bad");
  };
}

async function saveTeamFromModal(){
  const name = $("teamName").value.trim();
  if (!name) return note("teamNote", "Give the team a name first.");
  clearNote("teamNote");
  const btn = $("teamSave");
  setButton(btn, "loading", "Adding…");
  const res = await saveTeam({ companyName: detail.companyName, teamName: name });
  if (res.success) {
    setButton(btn, "success", "Added");
    btn.disabled = true;
    const cleanup = await celebrateWhile("teamScrim",
      { title: "Team added", sub: `${name} · ${detail.companyName}` },
      () => quietly(() => reload()));
    closeModal("teamScrim");
    setTimeout(() => { cleanup(); setButton(btn, "idle", "Add Team"); }, 420);
  } else {
    setButton(btn, "idle", "Add Team");
    note("teamNote", res.error || "Unable to add this team. Please try again.");
  }
}


/* ── branding ──────────────────────────────────────────── */
/* A company's crest lives with the company, not on a separate page.
   Upload replaces it; clearing falls back to coloured initials. */
const SWATCHES = ["#0C2117","#164028","#1E5237","#2A6349","#8B7645","#C9A961","#55524B","#8CB0BD"];
let pickedColor = null;

function renderBranding(){
  const d = detail;
  pickedColor = d.logoColor || "#0C2117";
  const shot = d.logoUrl
    ? `<img class="shot" src="${esc(d.logoUrl)}" alt="${esc(d.companyName)} logo">`
    : `<span class="shot-txt" style="background:${esc(pickedColor)}">${initials(d.companyName)}</span>`;

  $("logoPanel").innerHTML = `
    <div class="brand-box">
      <div class="brand-view">
        ${shot}
        <div class="meta">
          <div class="nm">${esc(d.companyName)}</div>
          <div class="st">${d.logoUrl ? "Custom logo" : "Colour crest — no logo uploaded"}</div>
        </div>
      </div>

      <div class="brand-edit" id="brandEdit">
        <label class="dropzone" id="dropzone" for="logoFile">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>
          </svg>
          <span class="t">Drop an image, or choose a file</span>
          <span class="s">JPG · PNG · WebP · up to 3 MB</span>
          <input type="file" id="logoFile" accept="image/jpeg,image/png,image/webp" style="display:none">
        </label>
        <div class="brand-bar" id="brandBar"><div class="fill" id="brandFill"></div></div>
        <div id="brandNote" class="note" style="margin-top:12px"></div>

        <div class="field" style="margin:18px 0 0">
          <label>Crest colour <span class="opt">used when there's no logo</span></label>
          <div class="swatches" id="swatches">
            ${SWATCHES.map(c => `<button type="button" class="swatch${c === pickedColor ? " on" : ""}"
                data-color="${c}" style="background:${c}" aria-label="Use ${c}"></button>`).join("")}
          </div>
        </div>

        ${d.logoUrl ? `<button class="btn btn-sm btn-danger" id="logoClear" style="margin-top:18px">Remove logo</button>` : ""}
      </div>
    </div>`;

  wireBranding();
}

function wireBranding(){
  const file = $("logoFile"), zone = $("dropzone");
  if (!file) return;

  file.onchange = () => file.files[0] && upload(file.files[0]);

  /* Drag-and-drop, since dropping a logo is the obvious gesture. */
  ["dragenter","dragover"].forEach(ev =>
    zone.addEventListener(ev, e => { e.preventDefault(); zone.classList.add("over"); }));
  ["dragleave","drop"].forEach(ev =>
    zone.addEventListener(ev, e => { e.preventDefault(); zone.classList.remove("over"); }));
  zone.addEventListener("drop", e => {
    const f = e.dataTransfer?.files?.[0];
    if (f) upload(f);
  });

  $("swatches").onclick = async e => {
    const b = e.target.closest(".swatch");
    if (!b) return;
    pickedColor = b.dataset.color;
    [...$("swatches").children].forEach(s => s.classList.toggle("on", s === b));
    const shot = document.querySelector(".brand-view .shot-txt");
    if (shot) shot.style.background = pickedColor;
    const res = await saveLogo({ companyName: detail.companyName, color: pickedColor });
    if (res.success) { detail.logoColor = pickedColor; toast("Crest colour updated.", "good"); onDataChanged(); }
    else toast(res.error || "Unable to save that colour.", "bad");
  };

  const clear = $("logoClear");
  if (clear) clear.onclick = async () => {
    const ok = await confirmAction({
      eyebrow:"Remove Logo", title:"Remove this logo?",
      message:`${detail.companyName} will fall back to a colour crest.`,
      confirmLabel:"Remove", destructive:true,
    });
    if (!ok) return;
    const res = await removeLogo(detail.companyName);
    if (res.success) { toast("Logo removed.", "good"); await reload(); onDataChanged(); }
    else toast(res.error || "Unable to remove this logo.", "bad");
  };
}

async function upload(file){
  const ALLOWED = ["image/jpeg","image/jpg","image/png","image/webp"];
  if (!ALLOWED.includes(file.type)) return note("brandNote", "Use a JPG, PNG or WebP image.");
  if (file.size > 3 * 1024 * 1024) return note("brandNote", "That image is over 3 MB — please use a smaller file.");
  clearNote("brandNote");

  /* Show the chosen image straight away; the upload catches up behind it. */
  const preview = URL.createObjectURL(file);
  const view = document.querySelector(".brand-view");
  if (view) view.querySelector(".shot, .shot-txt").outerHTML =
    `<img class="shot" src="${preview}" alt="">`;

  const bar = $("brandBar"), fill = $("brandFill");
  bar.classList.add("on");
  let pct = 12;
  fill.style.width = pct + "%";
  const creep = setInterval(() => { pct = Math.min(pct + 7, 88); fill.style.width = pct + "%"; }, 200);

  const res = await uploadLogo({ companyName: detail.companyName, file, color: pickedColor });
  clearInterval(creep);
  fill.style.width = "100%";

  setTimeout(async () => {
    bar.classList.remove("on");
    fill.style.width = "0%";
    URL.revokeObjectURL(preview);
    if (res.success) {
      toast("Logo updated successfully.", "good");
      await reload();
      onDataChanged();
    } else {
      note("brandNote", res.error || "Unable to upload this logo. Please try again.");
      await reload();
    }
  }, 420);
}
