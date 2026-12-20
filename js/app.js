// ============================================================
// LIBERTY CRM — app shell
// Auth guard, navigation, the Executive view, and the wiring
// that keeps In-Depth and the forms in step with it.
// ============================================================

import { supabase, getCurrentUser } from "./supabaseClient.js";
import { getExecutiveData, getCompanyDetail } from "./data.js";
import {
  $, $$, esc, initials, pillClass, TYPE_LABEL, toast, crest,
  wireModals, wireDrawer, countUp, loadingStart, loadingStop, loadingBootDone,
  skeletonRows, skeletonMetrics, skeletonTable, paint,
  confirmAction, emptyState, setButton, closeDrawer,
  swapList, markFresh, REDUCED,
} from "./ui.js";
import { initMotion, navInk, revealScan, sweepTopbar } from "./motion.js";
import { initShare } from "./share.js";
import { openKpiDrawer, openCompanyDrawer } from "./drawer.js";
import { googleCalendarUrl, slotFor } from "./calendar.js";
import * as palette from "./palette.js";
import * as depth from "./indepth.js";
import * as forms from "./forms.js";
import * as profile from "./profile.js";
import { enhanceSelect } from "./dropdown.js";
import * as analysis from "./analysis.js";
import * as standings from "./standings.js";
import { initTeam, openTeam } from "./team.js";
import { openReport, initReport } from "./report.js";
import { canSeeAll } from "./data.js";

/* ── auth guard ────────────────────────────────────────── */
/* A link from a calendar event (index.html?company=…) survives the trip
   through sign-in, so it still lands on that company afterwards. */
const DEEP_COMPANY = new URLSearchParams(location.search).get("company");

/* The session in the browser says who this is straight away, so the
   server check, the profile and the role check all go out together
   instead of one after another — three round trips become one. */
const sessionUser = (await supabase.auth.getSession()).data?.session?.user || null;
const [user, profileRes, seesAll] = sessionUser
  ? await Promise.all([
      getCurrentUser(),
      supabase.from("profiles").select("role, full_name, avatar_url").eq("id", sessionUser.id).maybeSingle()
        .then(r => r, e => ({ data:null, error:e })),
      canSeeAll().catch(e => { console.warn("[Liberty] role check:", e.message); return false; }),
    ])
  : [null];
if (!user) {
  const next = DEEP_COMPANY ? "?next=" + encodeURIComponent("index.html?company=" + encodeURIComponent(DEEP_COMPANY)) : "";
  window.location.replace("login.html" + next);
  throw new Error("redirecting");
}

const fallbackName = user.user_metadata?.full_name || user.email.split("@")[0];
$("whoName").textContent = fallbackName;
$("whoAvatar").textContent = initials(fallbackName);

try {
  const data = profileRes?.data;
  $("whoRole").textContent = data?.role === "manager" ? "Manager" : "Sales";
  if (data) profile.paintHeaderAvatar(data);
} catch { $("whoRole").textContent = "Sales"; }

/* Decided once, before anything loads: a sales person's dashboard shows
   their own work; the manager's shows the team. */
const IS_MANAGER = !!seesAll;
$("execEyebrow").textContent = IS_MANAGER ? "Team Performance" : "Your Performance";
depth.setViewer({ id: user.id, isManager: IS_MANAGER });

$("signOut").onclick = async () => {
  const btn = $("signOut");
  if (btn.dataset.busy) return;
  btn.dataset.busy = "1";

  /* scope:"global" revokes the refresh token server-side as well.
     The default only clears this tab, which left a valid token in
     storage — the sign-in page then found it and sent the person
     straight back in. */
  try { await supabase.auth.signOut({ scope: "global" }); }
  catch (e) { console.warn("[Liberty] sign-out:", e.message); }

  /* Belt and braces: clear anything Supabase left behind, so a stale
     token can never resurrect the session. */
  try {
    Object.keys(localStorage)
      .filter(k => k.startsWith("sb-") || k.includes("supabase"))
      .forEach(k => localStorage.removeItem(k));
    sessionStorage.clear();
  } catch {}

  /* ?intro=1 — signing out is a deliberate arrival at the sign-in
     screen, so the opening plays rather than being cut.
     signedout=1 tells that page to skip its auto-redirect once. */
  window.location.replace("login.html?intro=1&signedout=1");
};

/* ── navigation ────────────────────────────────────────────
   The page being left slips away toward the side it came from and
   fades; the gold ink slides to the new tab while a sweep of light
   runs along the header; the new page's blocks then rise in one after
   another. Everything that moves is transform or opacity, so the GPU
   plays it. Work that is not needed for the first frame — measuring
   which blocks wait below the fold — is put off until the browser is
   idle, so it never lands in the middle of the turn.
   A second click mid-turn simply retargets; two pages are never on at
   once. Reduced motion switches instantly. */
const ORDER = ["exec", "depth", "analysis"];
let currentView = "exec";
let navTimer = null;
let scanT = null;
const idle = window.requestIdleCallback
  ? fn => requestIdleCallback(fn, { timeout: 900 })
  : fn => setTimeout(fn, 700);

function go(view){
  const to = $("view-" + view);
  if (!to || view === currentView) return;
  const back = ORDER.indexOf(view) < ORDER.indexOf(currentView);
  clearTimeout(navTimer);
  currentView = view;
  navInk(view);
  $$(".nav button").forEach(b => b.classList.toggle("on", b.dataset.view === view));
  sweepTopbar();
  document.documentElement.dataset.nav = back ? "back" : "fwd";

  const leaving = $$(".page.on").filter(p => p !== to);
  leaving.forEach(p => p.classList.add("leaving"));

  const arrive = () => {
    navTimer = null;
    const target = $("view-" + currentView);
    $$(".page").forEach(p => {
      if (p !== target) p.classList.remove("on", "leaving", "arrived");
    });
    target.classList.remove("leaving");
    if (!target.classList.contains("on")) {
      window.scrollTo(0, 0);
      target.classList.add("on");
      if (!REDUCED) target.classList.add("arrived");
    }
    const mine = scanT = {};
    idle(() => { if (scanT === mine && target.classList.contains("on")) revealScan(target); });
  };
  if (!leaving.length || REDUCED) arrive();
  else navTimer = setTimeout(arrive, 170);
}
$$(".nav button").forEach(b => {
  b.onclick = () => {
    go(b.dataset.view);
    if (b.dataset.view === "analysis" && !analysisReady) {
      analysisReady = true;
      analysis.load();
    }
  };
});

/* ── state ─────────────────────────────────────────────── */
let snapshot = null;
let NAMES = {};       // profile id → full name, for "Account owner" in calendar events

let sortKey = "score";
const filters = { year:"all", quarter:"all", month:"all", status:"all", company:"all" };

const SORTS = {
  score:    (a,b) => b.totalScore - a.totalScore,
  requests: (a,b) => b.requestsCount - a.requestsCount,
  deals:    (a,b) => b.doneDealsCount - a.doneDealsCount,
  meetings: (a,b) => b.meetingCount - a.meetingCount,
  name:     (a,b) => a.companyName.localeCompare(b.companyName),
};

/* ── KPIs ──────────────────────────────────────────────── */
const ICON = {
  doc:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>',
  tick:'<polyline points="20 6 9 17 4 12"/>',
  ppl:'<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/>',
  clk:'<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  star:'<path d="M12 2l2.4 7.4H22l-6 4.6 2.3 7.4L12 17l-6.3 4.4L8 14 2 9.4h7.6z"/>',
  bldg:'<rect x="2" y="7" width="20" height="14"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
};

function renderKpis(k, prev){
  const filtered = filters.status !== "all";
  const cards = [
    { key:"requests",     v:k.totalRequests,  l:"Total Requests", i:ICON.doc },
    { key:"deals",        v:k.totalDoneDeals, l:"Done Deals",     i:ICON.tick, s:`${k.conversionRate}% conversion` },
    { key:"meetings",     v:k.totalMeetings,  l:"Meetings",       i:ICON.ppl },
    { key:"orientations", v:filtered ? k.totalOrientations : k.doneOrientations,
      l:filtered ? "Orientations" : "Done Orientations",
      i:ICON.clk, s:filtered ? "" : `${k.totalOrientations || 0} recorded` },
    { key:"eoi",          v:k.totalEOI,       l:"Total EOI",      i:ICON.star },
    { key:"companies",    v:k.totalCompanies, l:"Companies",      i:ICON.bldg },
  ];
  $("kpis").className = "kpis stagger";
  $("kpis").innerHTML = cards.map((c, i) => `
    <div class="kpi${i < 2 ? " lead" : ""}" role="button" tabindex="0"
         data-kpi="${c.key}" aria-label="${esc(c.l)} — open breakdown">
      <span class="frame" aria-hidden="true"><i class="tl"></i><i class="tr"></i><i class="bl"></i><i class="br"></i></span>
      <div class="ico"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">${c.i}</svg></div>
      <div class="val" id="kv${i}">0</div>
      <div class="rule"></div>
      <div class="lbl">${c.l}</div>
      ${c.s ? `<div class="sub">${c.s}</div>` : ""}
    </div>`).join("");
  /* A number that hasn't moved gets no motion at all — animating an
     unchanged value trains people to ignore the animation. */
  cards.forEach((c, i) => {
    const el = $("kv" + i), now = c.v || 0;
    const before = prev ? prevValueFor(c.key, prev) : null;
    if (before === null) countUp(el, now);
    else if (before !== now) {
      countUp(el, now);
      el.closest(".kpi").classList.add("changed");
    } else {
      el.textContent = now;
    }
  });

  /* Metrics open their own breakdown — mouse or keyboard. */
  $$("#kpis .kpi").forEach(card => {
    const fire = () => snapshot && openKpiDrawer(card.dataset.kpi, snapshot);
    card.onclick = fire;
    card.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fire(); } };
  });
}

function prevValueFor(key, k){
  const map = {
    requests:k.totalRequests, deals:k.totalDoneDeals, meetings:k.totalMeetings,
    orientations:k.doneOrientations, eoi:k.totalEOI, companies:k.totalCompanies,
  };
  return map[key] ?? null;
}

/* ── agenda ────────────────────────────────────────────── */
let agendaEvents = [];
const agendaCalUrl = e => googleCalendarUrl(e, e.company, { owner: NAMES[e.ownerId], keyAccount: e.keyAccount });

function renderAgenda(events){
  const list = (events || []).filter(e => e.type !== "donedeal");
  agendaEvents = list;
  const panel = $("agendaPanel"), sect = $("agendaSection");
  if (!list.length) { panel.style.display = "none"; sect.style.display = "none"; return; }
  panel.style.display = ""; sect.style.display = "";
  $("agendaCount").textContent = list.length;

  const groups = [
    { lb:"Overdue",  cls:"overdue", items:list.filter(e => e.isOverdue) },
    { lb:"Today",    cls:"today",   items:list.filter(e => !e.isOverdue && e.isToday) },
    { lb:"Tomorrow", cls:"soon",    items:list.filter(e => !e.isOverdue && !e.isToday) },
  ].filter(g => g.items.length);

  paint($("agendaList"), groups.map(g => `
    <div class="agenda-group">
      <div class="agenda-head">
        <span class="dot ${g.cls}"></span><span class="lb">${g.lb}</span><span class="n">${g.items.length}</span>
      </div>
      ${g.items.map(e => `
        <div class="row tap" data-open="${esc(e.company)}">
          <div class="body">
            <div class="t">${esc(e.company)}</div>
            <div class="s">${agendaWhen(e)}${e.notes ? " · " + esc(e.notes.slice(0,52)) : ""}</div>
          </div>
          <span class="pill type">${TYPE_LABEL[e.type] || e.type}</span>
          ${e.status ? `<span class="pill ${pillClass(e.status)}">${esc(e.status)}</span>` : ""}
          ${googleCalendarUrl(e, e.company) ? `<a class="icon-btn" title="Add to Google Calendar" aria-label="Add to Google Calendar"
             href="${esc(agendaCalUrl(e))}" data-cal="${agendaEvents.indexOf(e)}"
             target="_blank" rel="noopener">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="3" y="4" width="18" height="18"/><line x1="16" y1="2" x2="16" y2="6"/>
              <line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
            </svg>
          </a>` : ""}
        </div>`).join("")}
    </div>`).join(""));
}

/* The calendar link is rebuilt as it's clicked, so it carries the owner's
   name even if the team names arrived after the list was drawn. It must
   not also open the company drawer behind it. */
$("agendaList").addEventListener("click", e => {
  const a = e.target.closest("a[data-cal]");
  if (!a) return;
  e.stopPropagation();
  const ev = agendaEvents[Number(a.dataset.cal)];
  if (ev) a.href = agendaCalUrl(ev);
});

/* "Thu 8 Oct · 14:30" — the time only when one was actually set. */
function agendaWhen(e){
  const slot = slotFor(e);
  const day = new Date(e.eventDate).toLocaleDateString("en-GB", { weekday:"short", day:"numeric", month:"short" });
  return slot && !slot.assumedTime
    ? `${day} · ${slot.start.toLocaleTimeString("en-GB", { hour:"2-digit", minute:"2-digit" })}`
    : day;
}

/* ── alerts ────────────────────────────────────────────── */
function renderAlerts(actions, zeros){
  $("actionCount").textContent = actions.length;
  paint($("actionList"), actions.length ? actions.map(a => `
    <div class="row tap" data-open="${esc(a.company)}">
      <span class="flag ${a.type === "danger" ? "bad" : a.type === "warning" ? "warn" : "calm"}"></span>
      <div class="body"><div class="t">${esc(a.company)}</div><div class="s">${esc(a.reason)}</div></div>
    </div>`).join("") : emptyState({
      art:"allClear", title:"All caught up",
      body:"There are no pending actions at the moment.",
    }));

  $("zeroCount").textContent = zeros.length;
  paint($("zeroList"), zeros.length ? zeros.map(z => `
    <div class="row tap" data-open="${esc(z.companyName)}">
      <span class="flag bad"></span>
      <div class="body"><div class="t">${esc(z.companyName)}</div>
        <div class="s">${z.requestsCount} requests · nothing closed</div></div>
    </div>`).join("") : emptyState({
      art:"healthy", title:"No zero closers",
      body:"Every company with volume has closed something.",
    }));
}


/* ── rankings ──────────────────────────────────────────── */
function renderRanking(){
  if (!snapshot) return;
  standings.setData(snapshot.fullRanking || [], snapshot.logos || {}, snapshot.teamRanking || []);
  standings.renderRankings();
  standings.renderTotals();
}

/* One click previews the company in the drawer; the drawer offers the
   full record. Anything already inside the drawer navigates straight there. */
document.addEventListener("click", async e => {
  const el = e.target.closest("[data-open]");
  if (!el) return;
  const name = el.dataset.open;
  if (el.closest("#drawer")) { closeDrawer(); go("depth"); depth.load(name); return; }
  await previewCompany(name, el);
});

export async function previewCompany(name, originEl = null){
  document.querySelectorAll(".origin").forEach(el => el.classList.remove("origin"));
  originEl?.classList.add("origin");
  document.body.classList.add("drawer-open");
  loadingStart("Opening " + name, "Gathering the full record");
  try {
    const d = await getCompanyDetail(name);
    if (!d) { toast(`Couldn't find ${name}`, "bad"); return; }
    openCompanyDrawer(d, snapshot?.logos || {});
    $("drawerOpenFull").onclick = () => { closeDrawer(); go("depth"); depth.load(name); };
    $("drawerNewEntry").onclick = () => { closeDrawer(); forms.openEntry(name); };
  } catch (err) {
    toast("Unable to load that company. " + (err.message || ""), "bad");
  } finally { loadingStop(); }
}

/* ── filters ───────────────────────────────────────────── */
function populateFilters(d){
  const years = [...new Set((d.fullRanking || [])
    .map(r => r.lastActionDate ? new Date(r.lastActionDate).getFullYear() : null)
    .filter(Boolean))].sort((a,b) => b - a);
  $("fYear").innerHTML = `<option value="all">All Years</option>` +
    years.map(y => `<option value="${y}"${filters.year == y ? " selected" : ""}>${y}</option>`).join("");
  $("fCompany").innerHTML = `<option value="all">All Companies</option>` +
    (d.allCompanies || []).map(c =>
      `<option value="${esc(c)}"${filters.company === c ? " selected" : ""}>${esc(c)}</option>`).join("");
}

/* ── load ──────────────────────────────────────────────── */
function skeleton(){
  $("kpis").className      = "kpis";
  $("kpis").innerHTML      = skeletonMetrics(6);
  $("actionList").innerHTML = skeletonRows(3);
  $("zeroList").innerHTML   = skeletonRows(2);
  standings.skeleton();
  if ($("agendaPanel").style.display !== "none") $("agendaList").innerHTML = skeletonRows(3, { circle:true });
}

let firstPaint = true;
let prevKpis = null;
const REGIONS = () => [$("kpis"), $("agendaPanel"), $("alertGrid"), $("rkList")?.closest(".chart-pair")].filter(Boolean);

let loading = false;
async function load(){
  if (loading) return;
  loading = true;
  /* The veil carries the loading state now; the dashboard stays visible
     and legible underneath it, so there is nothing left to blur or
     skeleton on a refetch. Skeletons remain only for the very first
     paint, where there is genuinely nothing to show yet. */
  loadingStart(
    firstPaint ? "Preparing your dashboard" : "Updating your dashboard",
    firstPaint ? "Loading the latest data"  : "Fetching the latest figures"
  );
  if (firstPaint) skeleton();
  const started = performance.now();
  try {
    const d = await getExecutiveData(filters, IS_MANAGER ? null : { ownerId: user.id });
    snapshot = d;
    depth.setLogos(d.logos);
    forms.setLogos(d.logos);
    populateFilters(d);
    refreshDropdowns();
    renderKpis(d.kpis || {}, prevKpis);
    prevKpis = d.kpis || {};
    renderAgenda(d.upcomingEvents || []);
    renderAlerts(d.needToAction || [], d.zeroClosers || []);
    renderRanking();
  } catch (e) {
    console.error(e);
    /* A failed refetch keeps the numbers that were already there —
       throwing them away would leave the person with nothing. */
    if (firstPaint) $("kpis").innerHTML = "";
    toast("Unable to load your data. " + (e.message || "Please try again."), "bad", {
      action: "Retry", onAction: () => load(),
    });
  } finally {
    /* Hold the skeleton a beat on very fast responses — a flash that
       appears and vanishes in 40ms reads as a glitch, not as loading. */
    /* A veil that appears and vanishes inside 200ms reads as a flicker,
       not as loading — so hold it briefly on very fast responses. */
    const held = performance.now() - started;
    if (held < 320) await new Promise(r => setTimeout(r, 320 - held));
    loadingStop();
    markFresh();
    firstPaint = false;
    loading = false;
  }
}

/* ── wiring ────────────────────────────────────────────── */
const DDS = {};
function initDropdowns(){
  DDS.fYear    = enhanceSelect("fYear");
  DDS.fQuarter = enhanceSelect("fQuarter");
  DDS.fMonth   = enhanceSelect("fMonth");
  DDS.fStatus  = enhanceSelect("fStatus");
  /* Company is the only list long enough to need finding rather than scanning. */
  DDS.fCompany = enhanceSelect("fCompany", { searchable: true, searchPlaceholder: "Search companies…" });
  DDS.sortBy   = enhanceSelect("sortBy");
}
function refreshDropdowns(){ Object.values(DDS).forEach(d => d?.refresh()); }

function reflectFilters(){
  const active = Object.values(filters).filter(v => v !== "all").length;
  document.querySelector(".filters").classList.toggle("active", active > 0);
  $("filterCount").classList.toggle("on", active > 0);
  $("filterCountText").textContent = `${active} filter${active === 1 ? "" : "s"} on`;
  [["fYear","year"],["fQuarter","quarter"],["fMonth","month"],["fStatus","status"],["fCompany","company"]]
    .forEach(([id, key]) => $(id).closest(".fgroup").classList.toggle("set", filters[key] !== "all"));
  refreshDropdowns();
}

["fYear","fQuarter","fMonth","fStatus","fCompany"].forEach(id => {
  $(id).onchange = () => {
    filters.year = $("fYear").value;
    filters.quarter = $("fQuarter").value;
    filters.month = $("fMonth").value;
    filters.status = $("fStatus").value;
    filters.company = $("fCompany").value;
    reflectFilters();
    load();
  };
});
$("btnClearFilters").onclick = () => {
  Object.assign(filters, { year:"all", quarter:"all", month:"all", status:"all", company:"all" });
  ["fYear","fQuarter","fMonth","fStatus","fCompany"].forEach(id => $(id).value = "all");
  reflectFilters();
  load();
  toast("Filters cleared", "info");
};
$("btnRefresh").onclick = async () => {
  const b = $("btnRefresh");
  if (b.disabled) return;
  b.disabled = true;
  b.classList.add("working");
  await load();
  b.classList.remove("working");
  b.disabled = false;
  b.classList.add("done-flash");
  setTimeout(() => b.classList.remove("done-flash"), 1200);
  toast("Dashboard up to date", "good");
};
$("btnAddEntry").onclick   = () => forms.openEntry(depth.currentCompany());
$("btnAddCompany").onclick = () => forms.openCompany();

/* In-Depth uses this to open the entry form pinned to its company. */
window.__openEntry = company => forms.openEntry(company);

/* ── Analysis: managers only ─────────────────────────────
   The tab is hidden rather than disabled — a control that exists but
   refuses to work is worse than one that was never offered. Hiding it
   is presentation only; the database still enforces who can read what. */
let analysisReady = false;
(async () => {
  if (!IS_MANAGER) return;

  $("navAnalysis").style.display = "";
  analysis.initAnalysis();
  analysis.enhanceFilters?.();
  initReport();
  $("btnReport").onclick = () =>
    openReport(analysis.currentSnapshot(), analysis.currentFilters());
})();

standings.initStandings({ onSort: k => { sortKey = k; } });
initShare({ onOpenRecord: name => { go("depth"); depth.load(name); } });
initTeam();

/* Motion: light under the pointer, the press ripple, the tab ink. The
   ink is measured again once the web fonts land, since they change
   the width of every tab. */
initMotion();
revealScan($("view-exec"));
navInk(currentView, true);
document.fonts?.ready?.then(() => navInk(currentView, true));
let inkT = null;
window.addEventListener("resize", () => {
  clearTimeout(inkT);
  inkT = setTimeout(() => navInk(currentView, true), 120);
}, { passive:true });

/* Names for the "who contributed" breakdown. Needs 06_team_visibility.sql;
   without it only your own name resolves and the rest read "Team member". */
(async () => {
  try {
    const { data } = await supabase.from("profiles").select("id, full_name");
    const map = {};
    (data || []).forEach(p => { map[p.id] = p.full_name; });
    standings.setNames(map);
    NAMES = map;
    depth.setViewer({ names: map });
    if (snapshot) standings.renderTotals();
  } catch (e) { console.warn("[Liberty] team names:", e.message); }
})();

initDropdowns();
wireModals();
wireDrawer();
profile.initProfile();
forms.initForms();
depth.initPicker();

palette.initPalette({
  getCompanies: () => snapshot?.allCompanies || [],
  getLogos: () => snapshot?.logos || {},
  actions: [
    { label:"Add Entry",            icon:"plus",     keywords:"new record request meeting", hint:"Create", run:() => forms.openEntry(depth.currentCompany()) },
    { label:"Add Company",          icon:"building", keywords:"new client developer",       hint:"Create", run:() => forms.openCompany() },
    { label:"Refresh Dashboard",    icon:"refresh",  keywords:"reload update sync",         hint:"Action", run:() => $("btnRefresh").click() },
    { label:"Go to Executive",      icon:"grid",     keywords:"dashboard overview home",    hint:"Navigate", run:() => go("exec") },
    { label:"Go to In-Depth",       icon:"search",   keywords:"company analysis detail",    hint:"Navigate", run:() => go("depth") },
    { label:"Manage team",          icon:"grid",     keywords:"users people add email password suspend staff",  hint:"Manager",
      run:() => { if ($("navAnalysis").style.display === "none") return toast("Team management is for the manager.", "info");
                  openTeam(); } },
    { label:"Go to Analysis",       icon:"grid",     keywords:"team performance manager",   hint:"Navigate",
      run:() => { if ($("navAnalysis").style.display === "none") return toast("Analysis is available to managers.", "info");
                  go("analysis"); if (!analysisReady) { analysisReady = true; analysis.load(); } } },
    { label:"Sign Out",             icon:"out",      keywords:"log out leave exit",         hint:"Account", run:() => $("signOut").click() },
  ],
});
window.__paletteCompany = name => previewCompany(name);
reflectFilters();

/* After any write, refresh the executive numbers and the open company. */
forms.onSaved(async company => {
  await load();
  if (depth.currentCompany() === company) await depth.reload({ highlightNewest: true });
  else if (company) await depth.load(company);
});
depth.onChange(load);

/* As the curtain parts on the first load, the page's blocks rise into
   the gap one after another. */
document.addEventListener("liberty:reveal", () => {
  const page = $("view-" + currentView);
  page?.classList.add("arrived");
}, { once:true });

/* The veil has been up since the first frame; it lifts once the first
   load has painted underneath it. */
load().finally(() => {
  loadingBootDone();
  if (DEEP_COMPANY) {
    history.replaceState({}, "", location.pathname);
    go("depth");
    depth.load(DEEP_COMPANY);
  }
});
