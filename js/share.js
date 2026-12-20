// ============================================================
// LIBERTY CRM — contribution
// Opens from a row in Company Totals. A donut sweeps in to show how
// each sales person's points make up the company's score; hovering a
// slice or a name lifts it out and tells its share, clicking pins
// that person and lays out their own figures underneath.
// ============================================================

import { $, $$, esc, initials, crest, openModal, closeModal, REDUCED } from "./ui.js";

const CX = 130, R = 96, SW = 30, C = 2 * Math.PI * R;
const GAP = 2.4;                       // breathing room between slices

/* Neighbouring slices need to read as different people at a glance, so
   the house golds are interleaved with the greens and blues rather than
   sitting side by side. Company Totals' strip uses the same order. */
export const SHARE_COLORS = [
  "#C9A961", "#86BC94", "#8CB0BD", "#E6D3A3", "#5F9C7F",
  "#C98F5A", "#A9B9C9", "#9C8455", "#B4CFA8", "#7D97A8",
];
const POP = 7;                         // how far a lifted slice moves out

let cur = null;       // { name, total, people:[{ id, name, color, score, share, c, start, len }] }
let types = [];
let pinned = null;
let hot = null;
let raf = 0;
let onRecord = null;
let armed = false;    // hover counts only once the pointer has actually moved
const HINT = window.matchMedia("(hover:hover)").matches ? "Hover a slice" : "Tap a name for details";

const ease4 = x => 1 - Math.pow(1 - x, 4);

/* ── geometry ──────────────────────────────────────────── */
/* Angles are measured clockwise from twelve o'clock. */
function pointAt(angle, radius){
  return { x: CX + radius * Math.sin(angle), y: CX - radius * Math.cos(angle) };
}

function donutSvg(people){
  const multi = people.length > 1;
  const slices = people.map((p, i) => {
    /* The slices group is turned -90° so its zero sits at twelve. In the
       group's own frame the bisector is simply this angle from +x, and
       the lift is expressed in that frame. */
    const mid = ((p.start + p.len / 2) / C) * Math.PI * 2;
    const tx = (Math.cos(mid) * POP).toFixed(2), ty = (Math.sin(mid) * POP).toFixed(2);
    const gap = multi ? Math.min(GAP, p.len * .35) : 0;
    p.gap = gap;
    return `
      <g class="sh-sl" data-i="${i}" style="--tx:${tx}px;--ty:${ty}px;--c:${p.color}">
        <circle cx="${CX}" cy="${CX}" r="${R}" stroke="${p.color}" stroke-width="${SW}"
                stroke-dasharray="0 ${C}" stroke-dashoffset="${-(p.start + gap / 2)}"/>
      </g>`;
  }).join("");

  /* Percentages sit on the band itself for slices wide enough to hold one. */
  const labels = people.map((p, i) => {
    if (p.share < 9) return "";
    const mid = ((p.start + p.len / 2) / C) * Math.PI * 2;
    const pt = pointAt(mid, R);
    return `<text class="sh-lbl" data-i="${i}" x="${pt.x.toFixed(1)}" y="${(pt.y + 3.5).toFixed(1)}"
                  style="--d:${(1100 + i * 60)}ms">${Math.round(p.share)}%</text>`;
  }).join("");

  return `
    <svg class="sh-svg" viewBox="0 0 260 260" role="img" aria-label="Share of points by person">
      <defs>
        <radialGradient id="shDisc" cx="50%" cy="42%" r="62%">
          <stop offset="0" stop-color="#173B29"/>
          <stop offset=".7" stop-color="#0C2117"/>
          <stop offset="1" stop-color="#08170F"/>
        </radialGradient>
      </defs>
      <circle class="sh-track" cx="${CX}" cy="${CX}" r="${R}" stroke-width="${SW}"/>
      <g class="sh-slices" transform="rotate(-90 ${CX} ${CX})">${slices}</g>
      <circle class="sh-disc" cx="${CX}" cy="${CX}" r="${R - SW / 2 - 7}"/>
      <circle class="sh-inner" cx="${CX}" cy="${CX}" r="${R - SW / 2 - 7}"/>
      ${labels}
    </svg>`;
}

function legendHtml(people){
  return people.map((p, i) => `
    <button type="button" class="sh-row" data-i="${i}" aria-pressed="false" style="--c:${p.color};--i:${i}">
      <span class="sh-dot"></span>
      <span class="sh-av">${esc(initials(p.name))}</span>
      <span class="sh-nm">${esc(p.name)}<small>${p.entries} ${p.entries === 1 ? "entry" : "entries"}</small></span>
      <span class="sh-bar"><i style="--w:${p.share.toFixed(2)}%"></i></span>
      <span class="sh-pct" data-to="${p.share.toFixed(1)}">0%</span>
      <span class="sh-pts">${p.score} ${p.score === 1 ? "pt" : "pts"}</span>
    </button>`).join("");
}

/* ── the sweep ─────────────────────────────────────────
   One clock hand runs round the ring and each slice fills as it
   passes. The centre total and the legend percentages count up on
   the same clock, so everything lands together. */
function sweep(){
  cancelAnimationFrame(raf);
  const circles = $$("#shareDonut .sh-sl circle");
  const pcts = $$("#shareLegend .sh-pct");
  const big = $("shBig");
  const DELAY = REDUCED ? 0 : 260, DUR = REDUCED ? 1 : 1250;
  const t0 = performance.now();
  const step = now => {
    const p = Math.max(0, Math.min(1, (now - t0 - DELAY) / DUR));
    const e = ease4(p);
    const pos = e * C;
    cur.people.forEach((s, i) => {
      const vis = Math.max(0, Math.min(s.len - s.gap, pos - s.start));
      if (circles[i]) circles[i].setAttribute("stroke-dasharray", `${vis.toFixed(2)} ${C}`);
    });
    if (hot === null) big.textContent = Math.round(cur.total * e);
    pcts.forEach(el => { el.textContent = (Number(el.dataset.to) * e).toFixed(Number(el.dataset.to) < 10 ? 1 : 0) + "%"; });
    if (p < 1) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
}

/* ── focus a person ────────────────────────────────────── */
function center(i){
  const box = $("shareCenter");
  const set = () => {
    if (i === null || !cur.people[i]) {
      $("shBig").textContent = cur.total;
      $("shCap").textContent = "Total points";
      $("shSub").textContent = cur.people.length > 1 ? HINT : "One contributor";
      $("shareChart").style.removeProperty("--hc");
    } else {
      const p = cur.people[i];
      $("shBig").textContent = (p.share < 10 ? p.share.toFixed(1) : Math.round(p.share)) + "%";
      $("shCap").textContent = p.name;
      $("shSub").textContent = `${p.score} of ${cur.total} pts`;
      $("shareChart").style.setProperty("--hc", p.color);
    }
  };
  if (REDUCED) return set();
  box.classList.remove("swap");
  void box.offsetWidth;
  box.classList.add("swap");
  set();
}

function setHot(i){
  if (i === hot) return;
  hot = i;
  const svg = $("shareDonut").querySelector(".sh-svg");
  svg?.classList.toggle("has-hot", i !== null);
  $$("#shareDonut .sh-sl").forEach(g => g.classList.toggle("hot", Number(g.dataset.i) === i));
  $$("#shareDonut .sh-lbl").forEach(t => t.classList.toggle("hot", Number(t.dataset.i) === i));
  $$("#shareLegend .sh-row").forEach(r => r.classList.toggle("hot", Number(r.dataset.i) === i));
  $("shareLegend").classList.toggle("has-hot", i !== null);
  center(i);
}

function detail(){
  const p = pinned === null ? null : cur.people[pinned];
  const c = p ? p.c : cur.people.reduce((acc, x) => {
    types.forEach(t => { acc[t.k] = (acc[t.k] || 0) + (x.c[t.k] || 0); });
    return acc;
  }, {});
  const rank = p ? cur.people.indexOf(p) + 1 : null;
  $("shareDetail").innerHTML = `
    <div class="sh-det-head">
      ${p ? `<span class="sh-dot" style="--c:${p.color}"></span>
             <b>${esc(p.name)}</b>
             <span class="sh-tag">#${rank} of ${cur.people.length} · ${p.share.toFixed(1)}% of the score</span>
             <button type="button" class="sh-unpin" id="shUnpin">Show company total</button>`
          : `<b>Company total</b><span class="sh-tag">Pick a person to see their own figures</span>`}
    </div>
    <div class="fig-row sh-figs">
      ${types.map((t, i) => `
        <div class="fig" style="--i:${i}">
          <span class="n" data-to="${c[t.k] || 0}">0</span>
          <span class="l">${t.label}</span>
        </div>`).join("")}
    </div>`;
  const nums = $$("#shareDetail .fig .n");
  const t0 = performance.now(), dur = REDUCED ? 1 : 700;
  const tick = now => {
    const e = ease4(Math.min(1, (now - t0) / dur));
    nums.forEach(n => { n.textContent = Math.round(Number(n.dataset.to) * e); });
    if (e < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  $("shUnpin")?.addEventListener("click", () => pin(null));
}

function pin(i){
  pinned = (i === null || pinned === i) ? null : i;
  $$("#shareLegend .sh-row").forEach(r => {
    const on = Number(r.dataset.i) === pinned;
    r.classList.toggle("pinned", on);
    r.setAttribute("aria-pressed", String(on));
  });
  $$("#shareDonut .sh-sl").forEach(g => g.classList.toggle("pinned", Number(g.dataset.i) === pinned));
  setHot(pinned);
  detail();
}

/* ── open ──────────────────────────────────────────────── */
export function openShare({ company, logos = {}, names = {}, types: t, origin = null }){
  types = t || [];
  pinned = null;
  hot = null;
  armed = false;
  $("shareScrim").classList.remove("armed");

  let start = 0;
  const people = company.people.map((p, i) => {
    const len = company.total ? (p.score / company.total) * C : 0;
    const row = {
      ...p,
      name: p.id === "unassigned" ? "Unassigned" : (names[p.id] || "Team member"),
      color: SHARE_COLORS[i % SHARE_COLORS.length],
      entries: Object.values(p.c || {}).reduce((s, n) => s + n, 0),
      start, len,
    };
    start += len;
    return row;
  });
  cur = { name: company.name, total: company.total, people };

  $("shareCrest").innerHTML = crest(company.name, logos);
  $("shareTitle").textContent = company.name;
  $("shareLede").textContent =
    `${company.total} points · ${people.length} ${people.length === 1 ? "contributor" : "contributors"}`;
  $("shareDonut").innerHTML = donutSvg(people);
  $("shareLegend").innerHTML = legendHtml(people);
  $("shareLegend").classList.remove("has-hot");
  $("shareChart").style.removeProperty("--hc");
  $("shBig").textContent = "0";
  $("shCap").textContent = "Total points";
  $("shSub").textContent = people.length > 1 ? HINT : "One contributor";
  detail();

  /* The dialog grows out of the row that was clicked. */
  const scrim = $("shareScrim"), modal = scrim.querySelector(".modal");
  if (origin) {
    const r = origin.getBoundingClientRect();
    modal.style.setProperty("--ox", (r.left + r.width / 2 - modal.offsetLeft).toFixed(0) + "px");
    modal.style.setProperty("--oy", (r.top + r.height / 2 - modal.offsetTop).toFixed(0) + "px");
  } else {
    modal.style.removeProperty("--ox");
    modal.style.removeProperty("--oy");
  }
  scrim.classList.remove("played");
  void scrim.offsetWidth;
  scrim.classList.add("played");
  openModal("shareScrim");
  modal.querySelector(".modal-body").scrollTop = 0;
  sweep();
}

/* ── wiring ────────────────────────────────────────────── */
export function initShare({ onOpenRecord } = {}){
  onRecord = onOpenRecord;

  const donut = $("shareDonut"), legend = $("shareLegend");
  /* The dialog opens wherever the cursor already is; a slice that happens
     to land under it shouldn't light up until the person moves. */
  $("shareScrim").addEventListener("pointermove", () => {
    if (!armed) { armed = true; $("shareScrim").classList.add("armed"); }
  }, { passive:true });
  donut.addEventListener("pointerover", e => {
    const g = e.target.closest?.(".sh-sl");
    if (g && armed) setHot(Number(g.dataset.i));
  });
  donut.addEventListener("pointermove", e => {
    const g = e.target.closest?.(".sh-sl");
    if (g && hot !== Number(g.dataset.i)) setHot(Number(g.dataset.i));
  }, { passive:true });
  donut.addEventListener("pointerleave", () => setHot(pinned));
  donut.addEventListener("click", e => {
    const g = e.target.closest?.(".sh-sl");
    if (g) pin(Number(g.dataset.i));
  });

  legend.addEventListener("pointerover", e => {
    const r = e.target.closest?.(".sh-row");
    if (r && armed) setHot(Number(r.dataset.i));
  });
  legend.addEventListener("pointermove", e => {
    const r = e.target.closest?.(".sh-row");
    if (r && hot !== Number(r.dataset.i)) setHot(Number(r.dataset.i));
  }, { passive:true });
  legend.addEventListener("pointerleave", () => setHot(pinned));
  legend.addEventListener("focusin", e => {
    const r = e.target.closest?.(".sh-row");
    if (r) setHot(Number(r.dataset.i));
  });
  legend.addEventListener("focusout", e => {
    if (!legend.contains(e.relatedTarget)) setHot(pinned);
  });
  legend.addEventListener("click", e => {
    const r = e.target.closest?.(".sh-row");
    if (r) pin(Number(r.dataset.i));
  });

  $("shareOpen").onclick = () => {
    const name = cur?.name;
    closeModal("shareScrim");
    if (name) setTimeout(() => onRecord?.(name), 200);
  };
}
