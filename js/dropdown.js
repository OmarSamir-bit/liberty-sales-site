// ============================================================
// LIBERTY CRM — dropdown
// Replaces the native <select> with a glass popover, without
// losing anything the native control gave us: keyboard access,
// a label, and a value the rest of the app can read.
// ============================================================

import { $, esc } from "./ui.js";

const CARET = '<svg class="caret" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M6 9l6 6 6-6"/></svg>';
const TICK  = '<svg class="tick" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><path d="M20 6 9 17l-5-5"/></svg>';
const MAG   = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>';

let openOne = null;   // only one popover at a time

/**
 * Upgrades an existing <select> in place. The select stays in the DOM,
 * hidden — so every `$("fYear").value` read elsewhere keeps working and
 * `onchange` still fires. Nothing downstream has to know.
 */
export function enhanceSelect(selectId, opts = {}){
  const sel = $(selectId);
  if (!sel || sel.dataset.enhanced) return null;
  const { searchable = false, searchPlaceholder = "Search…" } = opts;

  sel.dataset.enhanced = "1";
  sel.style.display = "none";
  sel.setAttribute("aria-hidden", "true");
  sel.tabIndex = -1;

  const wrap = document.createElement("div");
  wrap.className = "dd";
  const labelId = sel.getAttribute("aria-labelledby")
    || sel.closest(".fgroup")?.querySelector("label")?.getAttribute("for");

  wrap.innerHTML = `
    <button type="button" class="dd-btn" aria-haspopup="listbox" aria-expanded="false">
      <span class="live" aria-hidden="true"></span>
      <span class="v"></span>
      ${CARET}
    </button>
    <div class="dd-pop" role="listbox" tabindex="-1">
      ${searchable ? `<div class="dd-search">${MAG}<input type="text" placeholder="${esc(searchPlaceholder)}" aria-label="${esc(searchPlaceholder)}"></div>` : ""}
      <div class="dd-list"></div>
    </div>`;
  sel.parentNode.insertBefore(wrap, sel.nextSibling);

  const btn = wrap.querySelector(".dd-btn");
  const pop = wrap.querySelector(".dd-pop");

  /* §1 — .filters carries backdrop-filter, which makes it a stacking
     context; the metric cards below it make their own. A popover left
     inside .filters can never paint above them, whatever its z-index.
     Moving it to a body-level layer is the architectural fix. */
  const layer = document.getElementById("overlay-layer");
  if (layer) { layer.appendChild(pop); pop.classList.add("portal"); }
  /* The popover has already been moved out of `wrap`, so anything inside
     it must be found on `pop` — not on the wrapper. */
  const list = pop.querySelector(".dd-list");
  const search = pop.querySelector(".dd-search input");
  if (labelId) btn.setAttribute("aria-label", document.querySelector(`label[for="${labelId}"]`)?.textContent || "");

  let cursor = 0;
  let shown = [];

  const options = () => [...sel.options].map(o => ({ value: o.value, label: o.textContent }));

  function paintButton(){
    const cur = sel.options[sel.selectedIndex];
    btn.querySelector(".v").textContent = cur ? cur.textContent : "";
    /* "All …" is the resting state for every filter here, so treat it as
       unset rather than as an active choice. */
    const isSet = sel.value && sel.value !== "all" && sel.value !== "";
    wrap.classList.toggle("set", !!isSet);
  }

  function paintList(){
    const q = (search?.value || "").toLowerCase();
    shown = options().filter(o => !q || o.label.toLowerCase().includes(q));
    if (!shown.length) {
      list.innerHTML = `<div class="dd-none">No match</div>`;
      return;
    }
    if (cursor >= shown.length) cursor = shown.length - 1;
    list.innerHTML = shown.map((o, i) => `
      <button type="button" class="dd-opt${o.value === sel.value ? " on" : ""}${i === cursor ? " cursor" : ""}"
              role="option" aria-selected="${o.value === sel.value}" data-v="${esc(o.value)}">
        ${TICK}<span>${esc(o.label)}</span>
      </button>`).join("");
  }

  /* Portalled, so it is positioned against the viewport and follows its
     trigger on scroll and resize. Flips above when there is no room
     below, and is clamped so it can never leave the screen. */
  let naturalHeight = 0;   // measured once per open, never during scroll

  function placePopover(remeasure = false){
    if (!pop.classList.contains("portal")) return;
    const r = btn.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    const narrow = vw <= 900;
    const gap = 6;

    const width = narrow ? Math.min(vw - 28, 320) : Math.max(r.width, 180);
    pop.style.width = width + "px";

    let left = narrow ? Math.max(14, Math.min(r.left, vw - width - 14)) : r.left;
    left = Math.max(8, Math.min(left, vw - width - 8));
    pop.style.left = left + "px";

    const below = vh - r.bottom;
    const above = r.top;
    const cap = narrow ? vh * 0.52 : 320;

    /* Measured only when the contents can actually have changed. Doing
       it on every scroll tick made the list flick open and shut. */
    if (remeasure || !naturalHeight) {
      const keep = pop.style.maxHeight;
      pop.style.maxHeight = "none";
      naturalHeight = pop.scrollHeight || 200;
      pop.style.maxHeight = keep;
    }
    const wanted = Math.min(naturalHeight, cap);

    /* Whichever side has room wins; the height is then clamped to that
       side so the popover can never run past the viewport edge. */
    const flip = below < wanted + gap + 8 && above > below;
    const room = (flip ? above : below) - gap - 8;
    pop.style.maxHeight = Math.max(120, Math.min(wanted, room)) + "px";

    if (flip) {
      pop.style.top = "auto";
      pop.style.bottom = (vh - r.top + gap) + "px";
    } else {
      pop.style.bottom = "auto";
      pop.style.top = (r.bottom + gap) + "px";
    }
  }

  function open(){
    if (openOne && openOne !== close) openOne();
    openOne = close;
    wrap.classList.add("open");
    pop.classList.add("open");
    naturalHeight = 0;            // fresh measurement for this opening
    placePopover(true);
    btn.setAttribute("aria-expanded", "true");
    cursor = Math.max(0, options().findIndex(o => o.value === sel.value));
    if (search) search.value = "";
    paintList();
    setTimeout(() => (search || pop).focus(), 60);
    scrollToCursor();
  }

  function close(){
    wrap.classList.remove("open");
    pop.classList.remove("open");
    btn.setAttribute("aria-expanded", "false");
    if (openOne === close) openOne = null;
  }

  function choose(value){
    if (sel.value !== value) {
      sel.value = value;
      /* Fire the same event the native control would, so existing
         onchange handlers run untouched. */
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    }
    paintButton();
    close();
    btn.focus();
  }

  function scrollToCursor(){
    list.querySelectorAll(".dd-opt")[cursor]?.scrollIntoView({ block: "nearest" });
  }

  btn.onclick = () => (wrap.classList.contains("open") ? close() : open());

  list.addEventListener("mousedown", e => {
    const o = e.target.closest(".dd-opt");
    if (!o) return;
    e.preventDefault();
    choose(o.dataset.v);
  });

  search?.addEventListener("input", () => {
    cursor = 0;
    paintList();
    placePopover(true);   // the list just changed length
  });

  [wrap, pop].forEach(node => node.addEventListener("keydown", e => {
    if (!wrap.classList.contains("open")) {
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") { e.preventDefault(); open(); }
      return;
    }
    if (e.key === "Escape")      { e.preventDefault(); e.stopPropagation(); close(); btn.focus(); }
    if (e.key === "ArrowDown")   { e.preventDefault(); cursor = Math.min(cursor + 1, shown.length - 1); paintList(); scrollToCursor(); }
    if (e.key === "ArrowUp")     { e.preventDefault(); cursor = Math.max(cursor - 1, 0); paintList(); scrollToCursor(); }
    if (e.key === "Enter")       { e.preventDefault(); shown[cursor] && choose(shown[cursor].value); }
    if (e.key === "Home")        { e.preventDefault(); cursor = 0; paintList(); scrollToCursor(); }
    if (e.key === "End")         { e.preventDefault(); cursor = shown.length - 1; paintList(); scrollToCursor(); }
  }));

  document.addEventListener("mousedown", e => {
    if (!wrap.classList.contains("open")) return;
    if (wrap.contains(e.target) || pop.contains(e.target)) return;
    close();
  });
  window.addEventListener("resize", () => wrap.classList.contains("open") && placePopover(true));
  /* Capture phase catches scrolling anywhere on the page, including
     inside the popover itself — which must not trigger a reposition. */
  window.addEventListener("scroll", e => {
    if (!wrap.classList.contains("open")) return;
    if (e.target instanceof Node && pop.contains(e.target)) return;
    placePopover();
  }, true);

  /* The app repopulates these selects after every load, so the button
     has to follow the select rather than assume it never changes. */
  const api = { refresh(){ paintButton(); if (wrap.classList.contains("open")) paintList(); } };
  sel.addEventListener("change", paintButton);
  paintButton();
  return api;
}
