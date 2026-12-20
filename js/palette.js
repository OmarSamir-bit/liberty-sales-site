// ============================================================
// LIBERTY CRM — command palette (Ctrl/Cmd + K)
// One box for jumping to a company or firing an action.
// ============================================================

import { $, $$, esc, crest } from "./ui.js";

const IC = {
  building:'<rect x="2" y="7" width="20" height="14"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
  plus:'<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  grid:'<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>',
  search:'<circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>',
  refresh:'<path d="M23 4v6h-6"/><path d="M1 20v-6h6"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>',
  image:'<rect x="3" y="3" width="18" height="18"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
  out:'<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
};

let actions = [];
let getCompanies = () => [];
let getLogos = () => ({});
let cursor = 0;
let visible = [];

export function initPalette(config){
  actions = config.actions || [];
  getCompanies = config.getCompanies || (() => []);
  getLogos = config.getLogos || (() => ({}));

  $("paletteInput").addEventListener("input", paint);
  $("paletteInput").addEventListener("keydown", onKey);
  $("paletteScrim").addEventListener("mousedown", e => {
    if (e.target === $("paletteScrim")) close();
  });
  $("paletteList").addEventListener("mousedown", e => {
    const b = e.target.closest(".palette-item");
    if (!b) return;
    e.preventDefault();
    run(Number(b.dataset.i));
  });
  $("kbdHint")?.addEventListener("click", open);

  document.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      $("paletteScrim").classList.contains("open") ? close() : open();
    }
  });
}

export function open(){
  const sc = $("paletteScrim");
  sc.classList.add("open");
  sc.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
  $("paletteInput").value = "";
  cursor = 0;
  paint();
  setTimeout(() => $("paletteInput").focus(), 90);
}

export function close(){
  const sc = $("paletteScrim");
  sc.classList.remove("open");
  sc.setAttribute("aria-hidden", "true");
  if (!$$(".scrim.open, .drawer.open").length) document.body.style.overflow = "";
}

function match(q, s){ return s.toLowerCase().includes(q); }

function paint(){
  const q = $("paletteInput").value.trim().toLowerCase();
  const logos = getLogos();

  const acts = actions.filter(a => !q || match(q, a.label) || match(q, a.keywords || ""));
  const cos  = getCompanies().filter(c => !q || match(q, c)).slice(0, 8);

  visible = [
    ...acts.map(a => ({ kind:"action", ...a })),
    ...cos.map(c => ({ kind:"company", label:c })),
  ];
  if (cursor >= visible.length) cursor = Math.max(0, visible.length - 1);

  if (!visible.length) {
    $("paletteList").innerHTML = `<div class="palette-empty">Nothing matches “${esc($("paletteInput").value)}”</div>`;
    return;
  }

  let html = "", i = 0, lastKind = null;
  visible.forEach(v => {
    if (v.kind !== lastKind) {
      html += `<div class="palette-group">${v.kind === "action" ? "Actions" : "Companies"}</div>`;
      lastKind = v.kind;
    }
    const icon = v.kind === "company"
      ? crest(v.label, logos, "crest", "crest-txt")
      : `<span class="ic"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">${IC[v.icon] || IC.grid}</svg></span>`;
    html += `<button class="palette-item${i === cursor ? " cursor" : ""}" type="button" data-i="${i}">
      ${icon}<span>${esc(v.label)}</span>
      ${v.hint ? `<span class="hint">${esc(v.hint)}</span>` : ""}
    </button>`;
    i++;
  });
  $("paletteList").innerHTML = html;
}

function onKey(e){
  if (e.key === "Escape") { e.stopPropagation(); return close(); }
  if (e.key === "ArrowDown") { e.preventDefault(); cursor = Math.min(cursor + 1, visible.length - 1); paint(); scrollToCursor(); }
  if (e.key === "ArrowUp")   { e.preventDefault(); cursor = Math.max(cursor - 1, 0); paint(); scrollToCursor(); }
  if (e.key === "Enter")     { e.preventDefault(); run(cursor); }
}

function scrollToCursor(){
  $$(".palette-item")[cursor]?.scrollIntoView({ block:"nearest" });
}

function run(i){
  const v = visible[i];
  if (!v) return;
  close();
  setTimeout(() => v.kind === "company" ? window.__paletteCompany?.(v.label) : v.run?.(), 120);
}
