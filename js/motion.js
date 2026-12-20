// ============================================================
// LIBERTY CRM — motion layer
// Everything here is presentation only: light that follows the
// pointer, a press that ripples, sections that rise into view as
// they're reached, and the gold ink that glides under the tabs.
// All of it stands down when the system asks for reduced motion.
// ============================================================

import { REDUCED } from "./ui.js";

const FINE = window.matchMedia("(hover:hover) and (pointer:fine)").matches;

/* ── light under the pointer ───────────────────────────
   Metric cards carry a soft gold pool wherever the pointer is and lean
   a few degrees toward it. One listener for the whole page, throttled
   to the frame.
   Only the small cards follow the pointer. Writing the position onto a
   big panel made the browser restyle every row inside it on every
   mouse move (custom properties inherit) — thousands of elements per
   frame, and the main reason the dashboard felt heavy. Panels now
   carry a still glow that fades in on hover instead. */
function spotlight(){
  if (!FINE) return;
  let raf = 0, last = null;
  document.addEventListener("pointermove", e => {
    last = e;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const t = last.target?.closest?.(".kpi");
      if (!t) return;
      const r = t.getBoundingClientRect();
      const x = last.clientX - r.left, y = last.clientY - r.top;
      t.style.setProperty("--mx", x.toFixed(0) + "px");
      t.style.setProperty("--my", y.toFixed(0) + "px");
      if (!REDUCED) {
        t.style.setProperty("--rx", (((y / r.height) - .5) * -5).toFixed(2) + "deg");
        t.style.setProperty("--ry", (((x / r.width) - .5) *  6).toFixed(2) + "deg");
      }
    });
  }, { passive:true });

  document.addEventListener("pointerout", e => {
    const k = e.target?.closest?.(".kpi");
    if (k && !k.contains(e.relatedTarget)) {
      k.style.setProperty("--rx", "0deg");
      k.style.setProperty("--ry", "0deg");
    }
  }, { passive:true });
}

/* ── the press ─────────────────────────────────────────
   A ring of light spreads from exactly where the finger or cursor
   landed, so every tap visibly registers. */
const RIPPLE_HOSTS = ".btn, .li-top, .kpi, .sh-row, .tm-top, .nav button, .type-opt";
function ripple(){
  if (REDUCED) return;
  document.addEventListener("pointerdown", e => {
    if (e.button !== 0) return;
    const host = e.target?.closest?.(RIPPLE_HOSTS);
    if (!host || host.disabled) return;
    const r = host.getBoundingClientRect();
    const size = Math.max(r.width, r.height) * 2.1;
    const s = document.createElement("span");
    s.className = "rp";
    s.style.width = s.style.height = size + "px";
    s.style.left = (e.clientX - r.left - size / 2) + "px";
    s.style.top  = (e.clientY - r.top  - size / 2) + "px";
    host.appendChild(s);
    s.addEventListener("animationend", () => s.remove(), { once:true });
    setTimeout(() => s.remove(), 1200);
  }, { passive:true });
}

/* ── rise into view ────────────────────────────────────
   On arrival at a page, anything below the fold waits out of sight
   and rises as it's scrolled to; siblings that arrive together come
   in a beat apart. Once in, the element is left exactly as it was. */
let io = null;
function observer(){
  if (io) return io;
  io = new IntersectionObserver(entries => {
    const hits = entries.filter(e => e.isIntersecting)
      .sort((a, b) => (a.boundingClientRect.top - b.boundingClientRect.top) ||
                      (a.boundingClientRect.left - b.boundingClientRect.left));
    hits.forEach((e, i) => {
      const el = e.target;
      io.unobserve(el);
      el.style.transitionDelay = (i * 90) + "ms";
      el.classList.add("rv-in");
      setTimeout(() => {
        el.classList.remove("rv", "rv-in");
        el.style.transitionDelay = "";
      }, 1000 + i * 90);
    });
  }, { rootMargin:"0px 0px -6% 0px", threshold:.06 });
  return io;
}

const REVEAL_SEL = ".section, .panel, .kpis";
/* Reads all happen together, then all writes — one layout pass for the
   whole page. (It used to measure, write, measure, write… which forced
   a fresh layout for every block on the page.) */
export function revealScan(page){
  if (!page || REDUCED || !("IntersectionObserver" in window)) return;
  const obs = observer();
  page.querySelectorAll(".rv").forEach(el => { el.classList.remove("rv", "rv-in"); el.style.transitionDelay = ""; obs.unobserve(el); });

  const picks = [];
  for (const el of page.querySelectorAll(REVEAL_SEL)) {
    const outer = el.parentElement?.closest(REVEAL_SEL);
    if (outer && page.contains(outer)) continue;        // inside a block that already rises
    if (el.closest(".modal")) continue;
    picks.push(el);
  }
  const fold = window.innerHeight * .96;
  const below = picks.filter(el => {
    const r = el.getBoundingClientRect();
    return r.height > 0 && r.top >= fold;              // hidden or already on screen: leave it
  });
  below.forEach(el => { el.classList.add("rv"); obs.observe(el); });
}

/* ── the tab ink ───────────────────────────────────────
   One gold line under the tabs that travels to the chosen one rather
   than blinking out under one tab and in under the next. */
export function navInk(view, instant = false){
  const nav = document.querySelector(".nav");
  const ink = nav?.querySelector(".nav-ink");
  const b = nav?.querySelector(`button[data-view="${view}"]`);
  if (!ink || !b || b.offsetParent === null) return;
  const pad = parseFloat(getComputedStyle(b).paddingLeft) || 15;
  nav.classList.add("inked");
  if (instant) ink.style.transition = "none";
  ink.style.width = Math.max(8, b.offsetWidth - pad * 2) + "px";
  ink.style.transform = `translateX(${b.offsetLeft + pad}px)`;
  ink.classList.add("on");
  if (instant) { void ink.offsetWidth; ink.style.transition = ""; }
}

/* A sweep of light runs along the header's gold hairline whenever the
   view changes — the page turning, not just swapping. */
/* Alternates between two identical animations so it restarts without
   forcing a layout to reset it. */
let sweepFlip = false;
export function sweepTopbar(){
  const s = document.getElementById("tbSweep");
  if (!s || REDUCED) return;
  sweepFlip = !sweepFlip;
  s.classList.toggle("go", sweepFlip);
  s.classList.toggle("go2", !sweepFlip);
}

/* ── magnetic gold buttons ─────────────────────────────
   The main actions lean a few pixels toward the pointer, as if drawn
   to it, and settle back when it leaves. Uses the separate translate
   property so the press (transform) still works on top of it. */
function magnetic(){
  if (!FINE || REDUCED) return;
  let raf = 0, last = null, held = null;
  const release = b => { b.style.setProperty("--mgx", "0px"); b.style.setProperty("--mgy", "0px"); };
  document.addEventListener("pointermove", e => {
    last = e;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const b = last.target?.closest?.(".btn-gold:not(:disabled)");
      if (held && held !== b) release(held);
      held = b;
      if (!b) return;
      const r = b.getBoundingClientRect();
      const dx = (last.clientX - (r.left + r.width / 2)) / (r.width / 2);
      const dy = (last.clientY - (r.top + r.height / 2)) / (r.height / 2);
      b.style.setProperty("--mgx", (dx * 5).toFixed(1) + "px");
      b.style.setProperty("--mgy", (dy * 3).toFixed(1) + "px");
    });
  }, { passive:true });
  document.addEventListener("pointerleave", () => { if (held) release(held); held = null; }, { passive:true });
}

export function initMotion(){
  spotlight();
  ripple();
  magnetic();
}
