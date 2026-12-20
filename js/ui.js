// ============================================================
// LIBERTY CRM — shared UI helpers
// ============================================================

export const $  = id  => document.getElementById(id);
export const $$ = sel => [...document.querySelectorAll(sel)];

export const esc = s => { const d = document.createElement("div"); d.textContent = s ?? ""; return d.innerHTML; };
export const initials = n => {
  const words = (n || "?").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  return (words.length === 1 ? words[0].slice(0, 2) : words.map(w => w[0]).join(""))
    .slice(0, 2).toUpperCase();
};

export const pillClass = s =>
  s === "done" ? "done" : s === "pending" ? "pending" :
  s === "no answer" ? "noanswer" : s === "lost to sales" ? "lost" : "noanswer";

export const TYPE_LABEL = {
  request:"Request", eoi:"EOI", meeting:"Meeting",
  orientation:"Orientation", donedeal:"Done Deal",
};

export const REDUCED = window.matchMedia("(prefers-reduced-motion:reduce)").matches;

/* Formatters are built once — toLocaleDateString builds a fresh one on
   every call, which showed up in profiles of long lists. */
const DF_SHORT = new Intl.DateTimeFormat("en-GB", { day:"numeric", month:"short", year:"numeric" });
const DF_LONG  = new Intl.DateTimeFormat("en-GB", { weekday:"long", day:"numeric", month:"long", year:"numeric" });
export const fmtDate = (d, long = false) => {
  if (!d) return "—";
  const x = new Date(d);
  if (isNaN(x)) return "—";
  return (long ? DF_LONG : DF_SHORT).format(x);
};

export const today = () => new Date().toISOString().slice(0, 10);

/* ── toast ─────────────────────────────────────────────── */
/* One notification at a time, dismissible, optionally carrying a single
   action (used for Undo). Types map onto the existing status colours. */
const GLYPH = {
  good: '<polyline points="20 6 9 17 4 12"/>',
  bad:  '<circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>',
  warn: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
};

let toastTimer = null;
export function toast(msg, kind = "info", opts = {}){
  const { action = null, onAction = null, duration = 3800 } = opts;
  clearTimeout(toastTimer);
  const t = $("toast");
  const g = GLYPH[kind] || GLYPH.info;

  t.innerHTML = `
    <span class="glyph"><svg width="15" height="15" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" stroke-width="2">${g}</svg></span>
    <div class="stack">
      <p>${esc(msg)}</p>
      ${action ? `<button class="act" type="button" id="toastAct">${esc(action)}</button>` : ""}
    </div>
    <button class="dismiss" type="button" id="toastX" aria-label="Dismiss">
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
      </svg>
    </button>`;

  t.className = "toast up " + kind;
  t.setAttribute("role", kind === "bad" ? "alert" : "status");
  const hide = () => { t.className = "toast " + kind; };
  $("toastX").onclick = hide;
  if (action) $("toastAct").onclick = () => { hide(); onAction?.(); };
  toastTimer = setTimeout(hide, action ? Math.max(duration, 7000) : duration);
}

/* ── company crest — uploaded logo, or coloured initials ── */
export function crest(name, logos, cls = "crest", txtCls = "crest-txt"){
  const l = logos?.[name] || {};
  const fallback = `<span class="${txtCls}" style="background:${esc(l.color || "#0F3020")}">${initials(name)}</span>`;
  return l.logoUrl
    ? `<img class="${cls}" src="${esc(l.logoUrl)}" alt=""
         onerror="this.insertAdjacentHTML('afterend', this.dataset.fb); this.remove()"
         data-fb="${esc(fallback)}">`
    : fallback;
}

/* ── modals ────────────────────────────────────────────── */
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/* Keeps Tab inside the open layer so keyboard users can't wander into the
   page behind it. */
function trapFocus(root){
  root.__trap = e => {
    if (e.key !== "Tab") return;
    const items = [...root.querySelectorAll(FOCUSABLE)].filter(el => el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  root.addEventListener("keydown", root.__trap);
}
function releaseFocus(root){
  if (root.__trap) root.removeEventListener("keydown", root.__trap);
}

let lastFocus = null;
export function openModal(id){
  lastFocus = document.activeElement;
  const el = $(id);
  el.classList.add("open");
  el.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
  trapFocus(el);
  const first = el.querySelector("input,select,textarea,button");
  setTimeout(() => first?.focus(), 240);
}
export function closeModal(id){
  const el = $(id);
  el.classList.remove("open");
  el.setAttribute("aria-hidden", "true");
  releaseFocus(el);
  if (!$$(".scrim.open, .drawer.open, .palette-scrim.open").length) document.body.style.overflow = "";
  lastFocus?.focus?.();
}

/* ── unsaved-changes guard ─────────────────────────────── */
/* A modal registers a snapshot of its fields when it opens. If anything
   differs when the person tries to leave, we ask before discarding. */
const guards = new Map();
export function guardModal(id, readState){
  guards.set(id, { read: readState, snapshot: JSON.stringify(readState()) });
}
export function releaseGuard(id){ guards.delete(id); }
export function isDirty(id){
  const g = guards.get(id);
  return g ? JSON.stringify(g.read()) !== g.snapshot : false;
}
/* Resolves true when it's safe to close. */
export async function tryClose(id){
  if (!isDirty(id)) { releaseGuard(id); closeModal(id); return true; }
  const go = await confirmAction({
    eyebrow: "Unsaved Changes",
    title: "You have changes that haven't been saved",
    message: "Close this and the details you've entered will be lost.",
    confirmLabel: "Discard Changes",
    cancelLabel: "Continue Editing",
    destructive: true,
  });
  if (go) { releaseGuard(id); closeModal(id); }
  return go;
}
/* click the backdrop, press Escape, or hit a [data-close] button */
export function wireModals(){
  $$(".scrim").forEach(sc => {
    sc.setAttribute("aria-hidden", "true");
    sc.addEventListener("mousedown", e => { if (e.target === sc) tryClose(sc.id); });
  });
  $$("[data-close]").forEach(b => { b.onclick = () => tryClose(b.dataset.close); });
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    /* Layers close from the top down: palette, then drawer, then modal. */
    if ($("paletteScrim")?.classList.contains("open")) return closePalette();
    if ($("drawerScrim")?.classList.contains("open")) return closeDrawer();
    const open = $$(".scrim.open").filter(s => s.id !== "confirmScrim").pop();
    const confirmOpen = $("confirmScrim")?.classList.contains("open");
    if (confirmOpen) return;                    /* the confirm owns Escape itself */
    if (open) tryClose(open.id);
  });
}

/* ── inline note inside a modal ────────────────────────── */
export function note(id, msg, kind = "bad"){
  const el = $(id);
  el.textContent = msg;
  el.className = "note show " + kind;
}
export function clearNote(id){ $(id).className = "note"; }

/* ── button busy state ─────────────────────────────────── */
export function busy(btn, on, label){
  btn.disabled = on;
  btn.innerHTML = on
    ? `<span class="spin"></span><span>${esc(label)}</span>`
    : `<span class="sweep"></span><span>${esc(label)}</span>`;
}

/* ── count-up ──────────────────────────────────────────── */
/* Numbers settle into place rather than snapping — it reads as the data
   arriving. Skipped entirely when the system asks for reduced motion. */
export function countUp(el, to, ms = 850){
  const target = Number(to) || 0;
  if (REDUCED || target === 0) { el.textContent = target; return; }
  const start = performance.now();
  const tick = now => {
    const p = Math.min((now - start) / ms, 1);
    const eased = 1 - Math.pow(1 - p, 3);
    el.textContent = Math.round(target * eased);
    if (p < 1) requestAnimationFrame(tick);
    else el.textContent = target;
  };
  requestAnimationFrame(tick);
}

/* ── searchable dropdown ───────────────────────────────── */
/* Shared by the In-Depth picker and the entry form's company field. */
export function attachPicker({ input, drop, getItems, onPick, renderRow }){
  let items = [];
  const paint = q => {
    const needle = (q || "").toLowerCase();
    const hits = items.filter(n => n.toLowerCase().includes(needle)).slice(0, 60);
    if (!hits.length) {
      drop.innerHTML = `<div style="padding:14px 16px;font-size:12px;color:var(--ink-3)">No match</div>`;
    } else {
      drop.innerHTML = hits.map(n =>
        `<button type="button" data-name="${esc(n)}">${renderRow ? renderRow(n) : esc(n)}</button>`).join("");
    }
    drop.classList.add("open");
  };
  const open = async () => { items = await getItems(); paint(input.value); };

  input.addEventListener("focus", open);
  input.addEventListener("input", () => paint(input.value));
  drop.addEventListener("mousedown", e => {
    const b = e.target.closest("button[data-name]");
    if (!b) return;
    e.preventDefault();
    input.value = b.dataset.name;
    drop.classList.remove("open");
    onPick(b.dataset.name);
  });
  input.addEventListener("blur", () => setTimeout(() => drop.classList.remove("open"), 140));
}


/* ── loading ───────────────────────────────────────────
   A veil over the live dashboard: the Liberty mark in gold with a band
   of light passing through it, two orbits turning around it. All of
   that is plain CSS on transform and opacity, so it plays on the
   compositor and never stutters while the page is busy (see the
   loader block in liberty.css). This file only decides when the veil
   is up and what it says.

   Calls are counted, so two overlapping loads (a company opening while
   the dashboard refreshes) share one veil and it lifts only when both
   are done. A veil that blinks for 80ms reads as a glitch, so once it
   appears it stays long enough for the mark to be seen. */
const LD = {
  count:0, quiet:0, visible:false, shownAt:0,
  hideT:null, outT:null, hintT:null, hintI:0, minFor:0,
};
const LD_MIN = 420;
/* The first load is an entrance: the mark writes itself and LIBERTY
   rises. Lifting the curtain before that has played would cut it off
   mid-word, so the first reveal waits at least this long from the
   moment the page started loading. */
const LD_BOOT_MIN = 1500;
const LD_HINTS = ["Syncing the pipeline", "Scoring every company", "Ranking the team", "Almost there"];

function ldHints(on){
  clearTimeout(LD.hintT);
  if (!on || REDUCED) return;
  const sub = $("loadSub");
  const next = () => {
    if (!LD.visible || !sub) return;
    sub.classList.add("swap");
    setTimeout(() => {
      sub.textContent = LD_HINTS[LD.hintI++ % LD_HINTS.length];
      sub.classList.remove("swap");
    }, 220);
    LD.hintT = setTimeout(next, 1800);
  };
  LD.hintT = setTimeout(next, 1900);
}

function ldShow(lead, sub){
  const el = $("loading");
  if (!el) return;
  clearTimeout(LD.hideT);
  if (lead) $("loadLead").textContent = lead;
  if (sub)  $("loadSub").textContent = sub;
  if (el.classList.contains("out")) {
    /* caught on its way out — take it back rather than flashing */
    clearTimeout(LD.outT);
    el.classList.remove("out");
    LD.visible = true;
    ldHints(true);
    return;
  }
  if (LD.visible) return;
  LD.visible = true;
  LD.shownAt = performance.now();
  LD.minFor = LD_MIN;
  LD.hintI = 0;
  el.classList.add("on");
  el.setAttribute("aria-hidden", "false");
  ldHints(true);
}

function ldHide(){
  const el = $("loading");
  if (!el || !LD.visible || LD.count) return;
  LD.visible = false;
  ldHints(false);
  const boot = el.classList.contains("boot") && !REDUCED;
  el.classList.add("out");
  el.setAttribute("aria-hidden", "true");
  /* The page behind starts rising as the curtain begins to part. */
  if (boot) setTimeout(() => document.dispatchEvent(new CustomEvent("liberty:reveal")), 300);
  LD.outT = setTimeout(() => {
    /* Taken down in one step, with no fade — the curtain halves are
       already off-screen and must not slide back into view. */
    el.style.transition = "none";
    el.classList.remove("on", "out", "boot");
    requestAnimationFrame(() => requestAnimationFrame(() => { el.style.transition = ""; }));
  }, REDUCED ? 220 : boot ? 1420 : 640);
  if (!boot) el.classList.remove("boot");
}

/* The page ships with the veil already up, so the very first frame is
   the mark rather than an empty dashboard. This adopts it and holds it
   until the app says its first load is done (or 15s pass — a hard
   failure must never leave the screen veiled). */
let bootHeld = false;
(() => {
  const el = $("loading");
  if (!el?.classList.contains("on")) return;
  bootHeld = true;
  LD.count = 1;
  LD.visible = true;
  LD.shownAt = 0;                    // measured from when the page began loading
  LD.minFor = REDUCED ? LD_MIN : LD_BOOT_MIN;
  ldHints(true);
  setTimeout(() => loadingBootDone(), 15000);
})();
export function loadingBootDone(){
  if (!bootHeld) return;
  bootHeld = false;
  loadingStop();
}

export function loadingStart(lead, sub){
  LD.count++;
  if (LD.quiet) return;
  ldShow(lead, sub);
}
export function loadingStop(){
  LD.count = Math.max(0, LD.count - 1);
  if (LD.count || !LD.visible) return;
  const wait = Math.max(0, LD.minFor - (performance.now() - LD.shownAt));
  clearTimeout(LD.hideT);
  LD.hideT = setTimeout(ldHide, wait);
}

/* Work that happens behind something already on screen — a modal
   celebrating a save — refreshes without raising the veil on top of it. */
export async function quietly(fn){
  LD.quiet++;
  try { return await fn(); }
  finally { LD.quiet = Math.max(0, LD.quiet - 1); }
}

/* ── the moment a save lands ────────────────────────────
   Plays inside the open modal: a gold ring draws, the tick writes
   itself, light bursts outward. The refresh runs underneath; if it
   outlasts the animation a quiet line says so. Resolves with a cleanup
   to call once the modal has closed. */
export async function celebrateWhile(scrimId, { title, sub = "" } = {}, work = null){
  const modal = $(scrimId)?.querySelector(".modal");
  let finished = !work;
  const job = work
    ? Promise.resolve().then(work).catch(e => console.warn("[Liberty] refresh:", e?.message || e))
        .finally(() => { finished = true; })
    : Promise.resolve();
  if (!modal) { await job; return () => {}; }

  modal.querySelector(".celebrate")?.remove();
  const el = document.createElement("div");
  el.className = "celebrate";
  el.setAttribute("role", "status");
  const sparks = Array.from({ length:18 }, (_, i) =>
    `<i style="--a:${i * 20 + (i % 2 ? 6 : 0)}deg;--d:${62 + (i % 3) * 16}px;--s:${i % 3 === 0 ? 1 : .62};--t:${i % 4 * 40}ms"></i>`).join("");
  el.innerHTML = `
    <div class="cb-stage">
      <span class="cb-wave"></span><span class="cb-wave w2"></span>
      <div class="cb-burst">${sparks}</div>
      <svg class="cb-art" viewBox="0 0 120 120" aria-hidden="true">
        <defs>
          <linearGradient id="cbGold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#F3E6C2"/><stop offset=".55" stop-color="#C9A961"/><stop offset="1" stop-color="#8B7645"/>
          </linearGradient>
        </defs>
        <circle class="cb-disc" cx="60" cy="60" r="44"/>
        <circle class="cb-ring" cx="60" cy="60" r="44"/>
        <path class="cb-tick" d="M41 61.5 L54.5 75 L80 47.5"/>
      </svg>
    </div>
    <div class="cb-title">${esc(title)}</div>
    ${sub ? `<div class="cb-sub">${esc(sub)}</div>` : ""}
    <div class="cb-wait"><span class="spin"></span><span>Updating the dashboard</span></div>`;
  modal.appendChild(el);
  void el.offsetWidth;
  el.classList.add("on");

  await new Promise(r => setTimeout(r, REDUCED ? 650 : 1350));
  if (!finished) el.classList.add("waiting");
  await job;
  if (el.classList.contains("waiting")) await new Promise(r => setTimeout(r, 180));
  return () => el.remove();
}

/* Kept as no-ops so any remaining call sites stay harmless. */
export function progressStart(){ loadingStart(); }
export function progressDone(){ loadingStop(); }

/* ── skeletons ─────────────────────────────────────────── */
export function skeletonRows(n = 4, opts = {}){
  const { circle = false } = opts;
  return `<div class="sk-wrap">` + Array.from({ length:n }, () => `
    <div class="sk-row">
      ${circle ? `<span class="skel sk-circle"></span>` : `<span class="skel" style="width:2px;height:26px"></span>`}
      <div style="flex:1">
        <div class="skel sk-line" style="width:${38 + Math.round(Math.random()*26)}%;margin-bottom:8px"></div>
        <div class="skel sk-line" style="width:${52 + Math.round(Math.random()*24)}%;height:7px"></div>
      </div>
      <span class="skel" style="width:54px;height:16px"></span>
    </div>`).join("") + `</div>`;
}

export function skeletonMetrics(n = 6){
  return Array.from({ length:n }, () => `
    <div class="kpi">
      <div class="skel" style="position:absolute;top:19px;right:20px;width:22px;height:22px"></div>
      <div class="skel" style="width:68px;height:38px"></div>
      <div class="skel" style="width:22px;height:1px;margin:14px 0 11px"></div>
      <div class="skel" style="width:86px;height:8px"></div>
    </div>`).join("");
}

export function skeletonTable(rows = 6, cols = 10){
  return Array.from({ length:rows }, () => `<tr>
    <td><span class="skel" style="display:block;width:22px;height:22px"></span></td>
    <td><div style="display:flex;align-items:center;gap:11px">
      <span class="skel sk-circle"></span>
      <span class="skel" style="width:${86 + Math.round(Math.random()*54)}px;height:10px"></span>
    </div></td>
    ${Array.from({ length:cols - 2 }, () =>
      `<td><span class="skel" style="display:block;width:26px;height:9px"></span></td>`).join("")}
  </tr>`).join("");
}

/* Swap content with a short cross-fade so refreshed data doesn't snap. */
export function paint(el, html){
  if (!el) return;
  el.classList.remove("fade-in");
  el.innerHTML = html;
  void el.offsetWidth;          // restart the animation
  el.classList.add("fade-in");
}


/* ── confirmation ──────────────────────────────────────── */
/* Replaces window.confirm so destructive actions read in the app's own
   voice. Optionally requires the subject's name to be typed first. */
export function confirmAction({
  eyebrow = "Confirm",
  title,
  message = "",
  subject = null,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  destructive = false,
  requireTyping = false,
}){
  return new Promise(resolve => {
    const sc = $("confirmScrim");
    $("confirmEyebrow").textContent = eyebrow;
    $("confirmTitle").textContent = title;
    $("confirmBody").innerHTML =
      (message ? `<p class="confirm-msg">${esc(message)}</p>` : "") +
      (subject ? `<span class="confirm-subject">${esc(subject)}</span>` : "") +
      (destructive ? `<p class="confirm-warn">This action cannot be undone.</p>` : "") +
      (requireTyping && subject
        ? `<div class="field" style="margin:18px 0 0">
             <label for="confirmType">Type <span class="opt">${esc(subject)}</span> to continue</label>
             <input class="inp" id="confirmType" autocomplete="off" placeholder="${esc(subject)}">
           </div>`
        : "");

    const ok = $("confirmOk"), cancel = $("confirmCancel");
    ok.className = "btn " + (destructive ? "btn-destroy" : "btn-gold");
    ok.innerHTML = destructive ? `<span>${esc(confirmLabel)}</span>`
                               : `<span class="sweep"></span><span>${esc(confirmLabel)}</span>`;
    cancel.innerHTML = esc(cancelLabel);

    let armed = !(requireTyping && subject);
    ok.disabled = !armed;
    if (!armed) {
      setTimeout(() => {
        const box = $("confirmType");
        box?.addEventListener("input", () => {
          armed = box.value.trim().toLowerCase() === subject.trim().toLowerCase();
          ok.disabled = !armed;
        });
      }, 60);
    }

    const finish = val => {
      sc.classList.remove("open");
      sc.setAttribute("aria-hidden", "true");
      releaseFocus(sc);
      document.removeEventListener("keydown", onKey, true);
      if (!$$(".scrim.open, .drawer.open").length) document.body.style.overflow = "";
      resolve(val);
    };
    const onKey = e => {
      if (e.key === "Escape") { e.stopPropagation(); finish(false); }
      if (e.key === "Enter" && armed) { e.stopPropagation(); finish(true); }
    };

    ok.onclick = () => armed && finish(true);
    cancel.onclick = () => finish(false);
    sc.onmousedown = e => { if (e.target === sc) finish(false); };
    document.addEventListener("keydown", onKey, true);

    sc.classList.add("open");
    sc.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    trapFocus(sc);
    setTimeout(() => (requireTyping && subject ? $("confirmType") : cancel)?.focus(), 240);
  });
}

/* ── side drawer ───────────────────────────────────────── */
let drawerFocus = null;
export function openDrawer({ eyebrow = "Details", title, body, footer = "" }){
  drawerFocus = document.activeElement;
  $("drawerEyebrow").textContent = eyebrow;
  $("drawerTitle").textContent = title;
  $("drawerBody").innerHTML = body;
  const foot = $("drawerFoot");
  foot.innerHTML = footer;
  foot.style.display = footer ? "" : "none";
  const d = $("drawer"), sc = $("drawerScrim");
  sc.classList.add("open");
  d.classList.add("open");
  d.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
  trapFocus(d);
  setTimeout(() => $("drawerClose")?.focus(), 260);
}
export function closeDrawer(){
  const d = $("drawer"), sc = $("drawerScrim");
  d.classList.remove("open");
  sc.classList.remove("open");
  document.body.classList.remove("drawer-open");
  setTimeout(() => document.querySelectorAll(".origin").forEach(el => el.classList.remove("origin")), 260);
  d.setAttribute("aria-hidden", "true");
  releaseFocus(d);
  if (!$$(".scrim.open").length) document.body.style.overflow = "";
  drawerFocus?.focus?.();
}
export function wireDrawer(){
  $("drawerScrim").onmousedown = e => { if (e.target === $("drawerScrim")) closeDrawer(); };
  $("drawerClose").onclick = closeDrawer;
}

/* ── button states ─────────────────────────────────────── */
/* One helper for the whole lifecycle: idle → loading → success → idle. */
export function setButton(btn, state, label, opts = {}){
  const { gold = true, tick = true } = opts;
  btn.disabled = state === "loading";
  if (state === "loading") {
    btn.innerHTML = `<span class="spin"></span><span>${esc(label)}</span>`;
  } else if (state === "success") {
    btn.classList.add("done-flash");
    btn.innerHTML = `${tick ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><polyline points="20 6 9 17 4 12"/></svg>' : ""}<span>${esc(label)}</span>`;
  } else {
    btn.classList.remove("done-flash");
    btn.innerHTML = (gold ? `<span class="sweep"></span>` : "") + `<span>${esc(label)}</span>`;
  }
}

/* ── empty state ───────────────────────────────────────── */
/* §14/§15 — drawn illustrations for the two resting states. A ring, a
   glyph that strokes itself on, and a faint halo. Nothing loops. */
const ART = {
  allClear: `
    <svg class="es-art" viewBox="0 0 48 48" aria-hidden="true">
      <circle class="halo" cx="24" cy="24" r="19"/>
      <circle class="ring" cx="24" cy="24" r="20"/>
      <path class="glyph" d="M16 24.5 L21.5 30 L32 19"/>
    </svg>`,
  healthy: `
    <svg class="es-art" viewBox="0 0 48 48" aria-hidden="true">
      <circle class="halo" cx="24" cy="24" r="19"/>
      <circle class="ring" cx="24" cy="24" r="20"/>
      <path class="glyph" d="M15 30 L21 23 L27 27 L34 17"/>
      <path class="glyph" d="M30 17 L34 17 L34 21" style="animation-delay:.75s"/>
    </svg>`,
};

export function emptyState({ icon = "check", title, body = "", cta = null, ctaId = "", good = false, art = null }){
  if (art && ART[art]) {
    return `<div class="empty">
      ${ART[art]}
      <h4>${esc(title)}</h4>
      ${body ? `<p>${esc(body)}</p>` : ""}
      ${cta ? `<div class="cta"><button class="btn btn-sm" id="${ctaId}">${esc(cta)}</button></div>` : ""}
    </div>`;
  }
  const ICONS = {
    check:'<polyline points="20 6 9 17 4 12"/>',
    search:'<circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>',
    doc:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>',
    building:'<rect x="2" y="7" width="20" height="14"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
    calendar:'<rect x="3" y="4" width="18" height="18"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  };
  return `<div class="empty">
    <div class="glyph${good ? " good" : ""}">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7">${ICONS[icon] || ICONS.check}</svg>
    </div>
    <h4>${esc(title)}</h4>
    ${body ? `<p>${esc(body)}</p>` : ""}
    ${cta ? `<div class="cta"><button class="btn btn-sm" id="${ctaId}">${esc(cta)}</button></div>` : ""}
  </div>`;
}


/* ── loading, two models ───────────────────────────────
   First paint has no content worth keeping, so it shows skeletons.
   Every refetch after that blurs the stale region in place: the
   numbers stay legible enough to hold context and the page never
   changes height. */
const REGION_LONG = new WeakMap();
export function blurRegion(el){
  if (!el) return;
  el.classList.remove("settled");
  el.classList.add("stale");
  /* Past 1.2s the blur deepens once, so a slow request looks like
     work rather than a freeze. */
  REGION_LONG.set(el, setTimeout(() => el.classList.add("long"), 1200));
}
export function settleRegion(el, changed = false){
  if (!el) return;
  clearTimeout(REGION_LONG.get(el));
  el.classList.remove("stale", "long");
  el.classList.add("settled");
  if (changed) {
    el.classList.remove("landed");
    void el.offsetWidth;
    el.classList.add("landed");
  }
}

/* ── row removal ───────────────────────────────────────
   The row leaves first, then its space closes. Deleting looks
   deliberate, which is what makes an accidental delete obvious. */
export function collapseRow(el){
  return new Promise(resolve => {
    if (!el) return resolve();
    const h = el.getBoundingClientRect().height;
    el.style.maxHeight = h + "px";
    el.classList.add("row-going");
    setTimeout(() => el.classList.add("row-collapse"), 120);
    setTimeout(() => { el.remove(); resolve(); }, 360);
  });
}

/* ── list swap ─────────────────────────────────────────
   On a filter change the old rows dip in place rather than
   vanishing, so the list never appears to jump. */
export function swapList(el, html){
  if (!el) return;
  el.classList.add("dimmed");
  setTimeout(() => {
    el.innerHTML = html;
    el.classList.remove("dimmed");
    el.classList.remove("list-back");
    void el.offsetWidth;
    el.classList.add("list-back");
  }, 140);
}

/* ── freshness ─────────────────────────────────────────
   A hairline under the header that fades over the five minutes
   after a fetch. Managers act on numbers they assume are current;
   this is honest about age without adding a timestamp to read. */
export function markFresh(){
  const el = $("freshness");
  if (!el) return;
  el.classList.remove("lit");
  void el.offsetWidth;
  el.classList.add("lit");
}
