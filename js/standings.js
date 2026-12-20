// ============================================================
// LIBERTY CRM — standings
// Two lists, side by side, each scrolling inside its own panel:
//   Company Rankings — the company as a whole; open a row in place
//                      for its figures.
//   Company Totals   — who built each company's score; a row opens
//                      the Contribution dialog with the split drawn
//                      as a donut.
// ============================================================

import { $, esc, crest, emptyState, paint, REDUCED } from "./ui.js";
import { openShare, SHARE_COLORS } from "./share.js";

const TYPES = [
  { k:"request",     label:"Requests",     w:1  },
  { k:"meeting",     label:"Meetings",     w:5  },
  { k:"donedeal",    label:"Done Deals",   w:10 },
  { k:"orientation", label:"Orientations", w:0  },
  { k:"eoi",         label:"EOI",          w:1  },
];

let rows = [];        // what Company Rankings shows — your own work, or the team's
let teamRows = [];    // what Company Totals shows — always the whole team
let logos = {};
let names = {};
let sortKey = "score";
let totals = new Map();   // company → its contribution split, for the dialog
const state = {
  rk: { q:"", open:null },
  ct: { q:"" },
};

const SORTS = {
  score:    (a, b) => b.totalScore - a.totalScore,
  requests: (a, b) => b.requestsCount - a.requestsCount,
  deals:    (a, b) => b.doneDealsCount - a.doneDealsCount,
  meetings: (a, b) => b.meetingCount - a.meetingCount,
  name:     (a, b) => a.companyName.localeCompare(b.companyName),
};

/* ── inputs ────────────────────────────────────────────── */
export function setData(ranking, logoMap, team){
  rows = ranking || [];
  teamRows = team || ranking || [];
  logos = logoMap || {};
}
export function setNames(map){ names = map || {}; }
export function setSort(k){ sortKey = k; renderRankings(); }

/* ── helpers ───────────────────────────────────────────── */
const match = (name, q) => !q || name.toLowerCase().includes(q.toLowerCase());

function countsOf(details){
  const c = { request:0, meeting:0, donedeal:0, orientation:0, eoi:0 };
  (details || []).forEach(d => { if (d.type in c) c[d.type]++; });
  return c;
}
const scoreOf = c => TYPES.reduce((s, t) => s + (c[t.k] || 0) * t.w, 0);

function figures(c){
  return `<div class="fig-row">${TYPES.map(t => `
    <div class="fig"><span class="n" data-to="${c[t.k] || 0}">${c[t.k] || 0}</span><span class="l">${t.label}</span></div>`).join("")}
  </div>`;
}

const CHEV = `<svg class="chev" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M9 18l6-6-6-6"/></svg>`;
const PIE  = `<svg class="pie-ico" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21.2 15.9A10 10 0 1 1 8 2.8"/><path d="M22 12A10 10 0 0 0 12 2v10z"/></svg>`;

/* Only the first rows of a repaint cascade in; the rest are already
   below the edge of the list and simply arrive. */
const cascadeIndex = i => Math.min(i, 14);

/* ── scroll edges ──────────────────────────────────────
   The list fades out at whichever edge has more beyond it, and a small
   cue invites a scroll until the person has made one. */
function edges(el){
  if (!el) return;
  const wrap = el.parentElement;
  const update = () => {
    const room = el.scrollHeight - el.clientHeight;
    const can = room > 2;
    const up = can && el.scrollTop > 4, down = can && el.scrollTop < room - 4;
    el.classList.toggle("fu", up);
    el.classList.toggle("fd", down);
    wrap?.classList.toggle("fu", up);
    wrap?.classList.toggle("fd", down);
    wrap?.classList.toggle("more", can && el.scrollTop < 8);
  };
  if (!el.__edges) {
    el.__edges = update;
    let raf = 0;
    el.addEventListener("scroll", () => {
      if (raf) return;
      raf = requestAnimationFrame(() => { raf = 0; update(); });
    }, { passive:true });
    window.addEventListener("resize", () => requestAnimationFrame(update), { passive:true });
  }
  requestAnimationFrame(update);
}

/* Bring an opened row fully into view — inside its own list, without
   moving the page. */
function settleInto(li, list){
  setTimeout(() => {
    const lr = li.getBoundingClientRect(), cr = list.getBoundingClientRect();
    let delta = 0;
    if (lr.bottom > cr.bottom - 6) delta = lr.bottom - cr.bottom + 10;
    if (lr.top - delta < cr.top) delta = lr.top - cr.top - 4;
    if (Math.abs(delta) > 2) list.scrollBy({ top: delta, behavior: REDUCED ? "auto" : "smooth" });
    list.__edges?.();
  }, 340);
}

/* Figures count up as a row opens, so the numbers read as arriving. */
function countFigures(scope){
  const nums = [...scope.querySelectorAll(".fig .n[data-to]")];
  if (REDUCED) return;
  const t0 = performance.now(), dur = 620;
  const tick = now => {
    const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
    nums.forEach(n => { n.textContent = Math.round(Number(n.dataset.to) * e); });
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/* ── Company Rankings ──────────────────────────────────── */
export function renderRankings(){
  const st = state.rk;
  const ordered = [...rows].sort(SORTS[sortKey]);
  const list = ordered.filter(r => match(r.companyName, st.q));
  const max = Math.max(1, ...rows.map(r => r.totalScore));
  $("rkCount").textContent = list.length;

  if (!list.length) {
    $("rkList").innerHTML = emptyState({
      icon: st.q ? "search" : "building",
      title: st.q ? `No company matches “${st.q}”` : "No companies yet",
      body: st.q ? "Check the spelling, or clear the search." : "Add your first company to start tracking.",
    });
    edges($("rkList"));
    return;
  }

  /* The rank shown is the company's place in the full list, so a search
     for "Palm" still tells you Palm Hills is fourth overall. */
  const rankOf = new Map(ordered.map((r, i) => [r.companyName, i + 1]));

  paint($("rkList"), list.map((r, idx) => {
    const rank = rankOf.get(r.companyName);
    const open = st.open === r.companyName;
    const pct = Math.round((r.totalScore / max) * 100);
    const c = countsOf(r.requestDetails);
    const conv = r.requestsCount ? ((r.doneDealsCount / r.requestsCount) * 100).toFixed(1) : "0.0";
    const last = r.lastActionDaysAgo == null ? "—"
      : r.lastActionDaysAgo === 0 ? "today" : `${r.lastActionDaysAgo}d ago`;
    return `
      <div class="li${open ? " open" : ""}" style="--i:${cascadeIndex(idx)}">
        <button class="li-top" data-rk="${esc(r.companyName)}" aria-expanded="${open}">
          <span class="rank ${rank===1?"r1":rank===2?"r2":rank===3?"r3":""}">${rank}</span>
          ${crest(r.companyName, logos)}
          <span class="li-name">${esc(r.companyName)}</span>
          <span class="li-bar"><span style="width:${pct}%"></span></span>
          <span class="li-num">${r.totalScore}</span>
          ${CHEV}
        </button>
        <div class="li-body"><div class="li-in">
          ${figures(c)}
          <div class="li-meta">
            <span><b>${conv}%</b> conversion</span>
            <span>Last action <b>${last}</b></span>
            ${r.operationStatus ? `<span class="pill ${pillOf(r.operationStatus)}">${esc(r.operationStatus)}</span>` : ""}
          </div>
          <button class="btn btn-sm li-go" data-open="${esc(r.companyName)}">Open full record</button>
        </div></div>
      </div>`;
  }).join(""));

  edges($("rkList"));
}

/* ── Company Totals ────────────────────────────────────── */
export function renderTotals(){
  const st = state.ct;
  totals = new Map();
  const all = [...teamRows]
    .map(r => {
      const byPerson = {};
      (r.requestDetails || []).forEach(d => {
        const who = d.ownerId || "unassigned";
        (byPerson[who] = byPerson[who] || []).push(d);
      });
      const people = Object.entries(byPerson).map(([id, ds]) => {
        const c = countsOf(ds);
        return { id, c, score: scoreOf(c) };
      });
      const total = people.reduce((s, p) => s + p.score, 0);
      people.forEach(p => { p.share = total ? (p.score / total) * 100 : 0; });
      people.sort((a, b) => b.score - a.score);
      const row = { name: r.companyName, total, people };
      totals.set(r.companyName, row);
      return row;
    })
    .filter(r => r.total > 0 && match(r.name, st.q))
    .sort((a, b) => b.total - a.total);

  $("ctCount").textContent = all.length;

  if (!all.length) {
    $("ctList").innerHTML = emptyState({
      icon: st.q ? "search" : "building",
      title: st.q ? `No company matches “${st.q}”` : "No activity yet",
      body: st.q ? "Check the spelling, or clear the search." : "Totals appear once entries are recorded.",
    });
    edges($("ctList"));
    return;
  }

  paint($("ctList"), all.map((r, idx) => {
    /* A stacked strip previews the split; the dialog tells the rest. */
    const strip = r.people.map((p, i) =>
      `<span style="width:${p.share}%;background:${SHARE_COLORS[i % SHARE_COLORS.length]}"></span>`).join("");
    return `
      <div class="li" style="--i:${cascadeIndex(idx)}">
        <button class="li-top" data-ct="${esc(r.name)}" aria-haspopup="dialog"
                aria-label="${esc(r.name)} — see each person's share">
          ${crest(r.name, logos)}
          <span class="li-name">${esc(r.name)}</span>
          <span class="li-strip">${strip}</span>
          <span class="li-num">${r.total}</span>
          <span class="li-sub">${r.people.length} ${r.people.length === 1 ? "person" : "people"}</span>
          ${PIE}
        </button>
      </div>`;
  }).join(""));

  edges($("ctList"));
}

function pillOf(s){
  return s === "done" ? "done" : s === "pending" ? "pending"
       : s === "no answer" ? "noanswer" : s === "lost to sales" ? "lost" : "noanswer";
}

/* ── wiring ────────────────────────────────────────────── */
export function initStandings({ onSort } = {}){
  /* Typing waits a beat so every keystroke doesn't repaint the list. */
  const debounce = (fn, ms = 140) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  $("rkSearch").addEventListener("input", debounce(e => {
    state.rk.q = e.target.value.trim();
    renderRankings();
    $("rkList").scrollTop = 0;
  }));
  $("ctSearch").addEventListener("input", debounce(e => {
    state.ct.q = e.target.value.trim();
    renderTotals();
    $("ctList").scrollTop = 0;
  }));

  /* Rankings open in place. Only the row's own classes change, so the
     fold animates and the list keeps its scroll position. */
  $("rkList").addEventListener("click", e => {
    const top = e.target.closest("[data-rk]");
    if (!top) return;
    const list = $("rkList");
    const li = top.closest(".li");
    const opening = !li.classList.contains("open");
    list.querySelectorAll(".li.open").forEach(x => {
      x.classList.remove("open");
      x.querySelector(".li-top")?.setAttribute("aria-expanded", "false");
    });
    state.rk.open = opening ? top.dataset.rk : null;
    if (opening) {
      li.classList.add("open");
      top.setAttribute("aria-expanded", "true");
      countFigures(li);
      settleInto(li, list);
    } else {
      setTimeout(() => list.__edges?.(), 340);
    }
  });

  $("ctList").addEventListener("click", e => {
    const top = e.target.closest("[data-ct]");
    if (!top) return;
    const company = totals.get(top.dataset.ct);
    if (!company) return;
    openShare({ company, logos, names, types: TYPES, origin: top });
  });

  $("sortBy").onchange = e => {
    sortKey = e.target.value;
    onSort?.(sortKey);
    renderRankings();
    $("rkList").scrollTop = 0;
  };
}

export function skeleton(){
  const row = `<div class="sk-row"><span class="skel" style="width:22px;height:22px"></span>
    <span class="skel sk-circle"></span>
    <div style="flex:1"><div class="skel sk-line" style="width:48%"></div></div>
    <span class="skel" style="width:32px;height:14px"></span></div>`;
  $("rkList").innerHTML = `<div class="sk-wrap">${row.repeat(6)}</div>`;
  $("ctList").innerHTML = `<div class="sk-wrap">${row.repeat(6)}</div>`;
}
