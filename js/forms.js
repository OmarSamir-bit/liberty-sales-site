// ============================================================
// LIBERTY CRM — entry & company forms
// ============================================================

import { saveRequest, editEntry, getCompanyNames, getTeams, setCalendarEventId, getCompanyDetail } from "./data.js";
import { syncEntryToCalendar, isCalendarConnected } from "./calendarSync.js";
import {
  $, $$, esc, toast, openModal, closeModal, note, clearNote,
  today, attachPicker, crest, setButton, guardModal, releaseGuard,
  celebrateWhile, quietly, TYPE_LABEL,
} from "./ui.js";

let type = "request";
let qty  = 1;
let coQty = 1;
let scheduled = false;
let pinnedCompany = null;     // set when opened from a company page
let editing = null;           // the entry being edited, if any
let gcalOn = false;
let gcalAvailable = false;
let logos = {};
let afterSave = () => {};

export function setLogos(m){ logos = m || {}; }
export function onSaved(fn){ afterSave = fn; }

/* A date on its own can't go in a calendar as anything but an all-day
   block, so the two inputs are combined into a real local timestamp. */
function combineDateTime(date, time){
  if (!date) return null;
  const [h, m] = (time || "10:00").split(":").map(Number);
  const d = new Date(date + "T00:00:00");
  d.setHours(h || 10, m || 0, 0, 0);
  return d.toISOString();
}
function timeFrom(iso){
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d) || (d.getHours() === 0 && d.getMinutes() === 0)) return null;
  return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
}

/* Everything the entry form currently holds — the guard compares this
   against the snapshot taken when the modal opened. */
function entryState(){
  return {
    type, qty, scheduled,
    company: pinnedCompany || $("entryCo").value.trim(),
    status: $("entryStatus").value,
    meetingDate: $("entryMeetingDate").value,
    schedule: $("entrySchedule").value,
    scheduleTime: $("entryScheduleTime").value,
    location: $("entryLocation").value,
    team: $("entryTeam").value,
    notes: $("entryNotes").value,
    account: $("entryAccount").value,
  };
}
function companyState(){
  return {
    name: $("newCoName").value, qty: coQty,
    status: $("newCoStatus").value,
    account: $("newCoAccount").value, notes: $("newCoNotes").value,
  };
}

/* Which fields make sense for which entry type. */
function applyType(){
  $$("#entryTypes .type-opt").forEach(b => b.classList.toggle("on", b.dataset.type === type));
  const countable = type === "request" || type === "eoi";
  $("qtyField").style.display      = countable ? "" : "none";
  $("statusField").style.display   = type === "orientation" ? "" : "none";
  $("meetingField").style.display  = type === "meeting" ? "" : "none";
  $("locationField").style.display = (type === "meeting" || type === "orientation") ? "" : "none";
}

function setQty(n){ qty = Math.max(1, Math.min(50, n)); $("qtyVal").textContent = qty; }
function setCoQty(n){ coQty = Math.max(0, Math.min(50, n)); $("coQtyVal").textContent = coQty; }

function setSync(on){
  gcalOn = on;
  $("gcalSwitch")?.classList.toggle("on", on);
}

function setSchedule(on){
  scheduled = on;
  $("schedSwitch").classList.toggle("on", on);
  $("schedWrap").style.display = on ? "" : "none";
  $("schedSwitch").querySelector(".lb").textContent =
    on ? "Scheduled" : "Add a scheduled date";
  if (!on) setSync(false);
  refreshSyncAvailability();
}

async function refreshSyncAvailability(){
  const hint = $("gcalHint"), sw = $("gcalSwitch");
  if (!hint || !sw) return;              // calendar sync isn't in this build
  if (!scheduled) { hint.textContent = ""; hint.className = ""; return; }
  if (!gcalAvailable) {
    gcalAvailable = await isCalendarConnected().catch(() => false);
  }
  if (!gcalAvailable) {
    hint.textContent = "Connect your Google Calendar from the header first.";
    hint.className = "";
    setSync(false);
    sw.style.opacity = ".5";
    sw.style.pointerEvents = "none";
  } else {
    hint.textContent = "";
    sw.style.opacity = "";
    sw.style.pointerEvents = "";
  }
}

/* ── load the team list for whichever company is chosen ── */
async function loadTeams(company){
  const wrap = $("teamField"), sel = $("entryTeam");
  if (!company) { wrap.style.display = "none"; return; }
  try {
    const teams = await getTeams(company);
    sel.innerHTML = `<option value="">— No team —</option>` +
      teams.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join("");
    wrap.style.display = teams.length ? "" : "none";
  } catch { wrap.style.display = "none"; }
}

/* ── open ──────────────────────────────────────────────── */
export function openEntry(company = null){
  editing = null;
  pinnedCompany = company;
  type = "request"; applyType();
  setQty(1);
  if ($("gcalSwitch")) {
    $("gcalSwitch").style.opacity = ".5";
    $("gcalSwitch").style.pointerEvents = "none";
  }
  setSync(false); setSchedule(false);

  $("entryEyebrow").textContent = company || "New Record";
  $("entryTitle").textContent   = "Add Entry";
  $("entrySubtitle").textContent = "Create a new entry and add it to your pipeline.";
  $("entryCoField").style.display = company ? "none" : "";
  $("entryCo").value = company || "";
  $("entryStatus").value = "pending";
  $("entryMeetingDate").value = today();
  $("entrySchedule").value = today();
  $("entryScheduleTime").value = "10:00";
  ["entryLocation","entryNotes","entryAccount"].forEach(id => $(id).value = "");
  $("qtyField").style.display = (type === "request" || type === "eoi") ? "" : "none";
  clearNote("entryNote");
  setButton($("entrySave"), "idle", "Save Entry");
  loadTeams(company);
  openModal("entryScrim");
  setTimeout(() => guardModal("entryScrim", entryState), 300);
}

/* Editing reuses the same modal, pre-populated. Quantity is hidden —
   one existing entry is being changed, not several created. */
export async function openEditEntry(company, entry){
  editing = entry;
  pinnedCompany = company;
  type = entry.type || "request";
  applyType();
  $("qtyField").style.display = "none";
  setSync(!!entry.googleEventId);
  setSchedule(!!entry.scheduleDate);

  $("entryEyebrow").textContent = company;
  $("entryTitle").textContent   = "Edit Entry";
  $("entrySubtitle").textContent = "Update this record. Changes apply immediately.";
  $("entryCoField").style.display = "none";
  $("entryCo").value = company;
  $("entryStatus").value = entry.status || "pending";
  $("entryMeetingDate").value = (entry.meetingDate || "").slice(0, 10) || today();
  $("entrySchedule").value = (entry.scheduleDate || "").slice(0, 10) || today();
  $("entryScheduleTime").value = timeFrom(entry.scheduleDate) || "10:00";
  $("entryLocation").value = entry.location || "";
  $("entryNotes").value = entry.notes || "";
  $("entryAccount").value = "";
  clearNote("entryNote");
  setButton($("entrySave"), "idle", "Save Changes");
  await loadTeams(company);
  if (entry.team) $("entryTeam").value = entry.team;
  openModal("entryScrim");
  setTimeout(() => guardModal("entryScrim", entryState), 300);
}

export function openCompany(){
  setCoQty(1);
  ["newCoName","newCoAccount","newCoNotes"].forEach(id => $(id).value = "");
  $("newCoStatus").value = "";
  clearNote("coNote");
  setButton($("coSave"), "idle", "Add Company");
  openModal("coScrim");
  setTimeout(() => guardModal("coScrim", companyState), 300);
}

/* ── save ──────────────────────────────────────────────── */
async function saveEntry(){
  const company = pinnedCompany || $("entryCo").value.trim();
  if (!company) {
    note("entryNote", "Pick a company before saving.");
    $("entryCo").focus();
    return;
  }

  clearNote("entryNote");
  const btn = $("entrySave");
  const verb = editing ? "Save Changes" : "Save Entry";
  setButton(btn, "loading", editing ? "Saving…" : "Saving…");

  const payload = {
    companyName: company,
    type,
    qty: (type === "request" || type === "eoi") ? qty : 1,
    status: type === "orientation" ? $("entryStatus").value : "",
    meetingDate: type === "meeting" ? $("entryMeetingDate").value : null,
    location: (type === "meeting" || type === "orientation") ? $("entryLocation").value.trim() : "",
    team: $("entryTeam").value || "",
    scheduleDate: scheduled ? combineDateTime($("entrySchedule").value, $("entryScheduleTime").value) : null,
    notes: $("entryNotes").value.trim(),
    keyAccount: $("entryAccount").value.trim(),
  };

  const res = editing
    ? await editEntry({ ...payload, editDetailId: editing.id })
    : await saveRequest(payload);

  if (!res.success) {
    setButton(btn, "idle", verb);
    note("entryNote", res.error || "Unable to save this entry. Please try again.");
    return;
  }

  /* Calendar sync runs after the record is safely saved, and never
     blocks it — a Google hiccup should not cost the entry itself. */
  let calMsg = "";
  if (gcalOn && payload.scheduleDate) {
    // The just-saved entry's id: an edit already has one, a new entry's id
    // was assigned inside saveRequest and isn't returned — so for a brand
    // new entry we look it up by re-reading the company right after saving.
    let targetId = editing?.id;
    if (!targetId) {
      const fresh = await getCompanyDetail(company);
      const match = [...(fresh?.requestDetails || [])].reverse()
        .find(d => d.type === payload.type && !d.googleEventId);
      targetId = match?.id;
    }
    const entryForSync = { ...payload, id: targetId, googleEventId: editing?.googleEventId };
    const sync = await syncEntryToCalendar(entryForSync, company);
    if (sync.success) {
      calMsg = " Synced to your calendar.";
      if (targetId) await setCalendarEventId({ companyName: company, detailId: targetId, googleEventId: sync.googleEventId });
    } else {
      calMsg = ` (Calendar sync failed: ${sync.error})`;
    }
  }

  setButton(btn, "success", editing ? "Saved" : "Entry Added");
  btn.disabled = true;                 // no second save from a stray Enter
  releaseGuard("entryScrim");

  /* The modal celebrates while the dashboard refreshes quietly behind
     it — by the time it closes, the new numbers are already there. */
  const wasEditing = !!editing;
  const label = TYPE_LABEL[payload.type] || "Entry";
  const title = wasEditing ? "Changes saved"
    : payload.qty > 1 ? `${payload.qty} ${label === "EOI" ? "EOIs" : label + "s"} added`
    : `${label} added`;
  const cleanup = await celebrateWhile("entryScrim", { title, sub: company },
    () => quietly(() => afterSave(company)));
  closeModal("entryScrim");
  editing = null;
  setTimeout(() => { cleanup(); setButton(btn, "idle", verb); }, 420);
  if (calMsg) toast(calMsg.trim(), calMsg.includes("failed") ? "warn" : "good");
}

async function saveCompany(){
  const name = $("newCoName").value.trim();
  if (!name) {
    note("coNote", "The company needs a name.");
    $("newCoName").focus();
    return;
  }
  if (name.length < 2) {
    note("coNote", "That name looks too short — use the company's full name.");
    $("newCoName").focus();
    return;
  }

  /* The registry is shared, so a near-match usually means the company is
     already there under slightly different spelling. Catch it here rather
     than letting two versions of the same name exist. */
  try {
    const existing = await getCompanyNames();
    const key = n => n.toLowerCase().replace(/\s+/g, " ").trim();
    const hit = existing.find(n => key(n) === key(name));
    if (hit) {
      note("coNote", `"${hit}" is already on the list. Add an entry to it instead.`);
      return;
    }
  } catch { /* offline check is a courtesy — the database still enforces it */ }

  clearNote("coNote");
  const btn = $("coSave");
  setButton(btn, "loading", "Adding…");

  const res = await saveRequest({
    companyName: name,
    type: "request",
    qty: coQty,
    status: $("newCoStatus").value,
    notes: $("newCoNotes").value.trim(),
    keyAccount: $("newCoAccount").value.trim(),
    scheduleDate: null,
  });
  if (res.success) {
    setButton(btn, "success", "Company Added");
    btn.disabled = true;
    releaseGuard("coScrim");
    const cleanup = await celebrateWhile("coScrim", { title: "Company added", sub: name },
      () => quietly(() => afterSave(name)));
    closeModal("coScrim");
    setTimeout(() => { cleanup(); setButton(btn, "idle", "Add Company"); }, 420);
  } else {
    setButton(btn, "idle", "Add Company");
    note("coNote", res.error || "Unable to add this company. Please try again.");
  }
}

/* ── wiring ────────────────────────────────────────────── */
export function initForms(){
  $$("#entryTypes .type-opt").forEach(b => {
    b.onclick = () => { type = b.dataset.type; applyType(); };
  });
  $$("[data-qty]").forEach(b => { b.onclick = () => setQty(qty + Number(b.dataset.qty)); });
  $$("[data-coqty]").forEach(b => { b.onclick = () => setCoQty(coQty + Number(b.dataset.coqty)); });
  $("schedSwitch").onclick = () => setSchedule(!scheduled);
  if ($("gcalSwitch")) $("gcalSwitch").onclick = () => { if (gcalAvailable) setSync(!gcalOn); };
  $("entrySave").onclick = saveEntry;
  $("coSave").onclick    = saveCompany;

  /* In-Depth hands edits back through here. */
  window.__editEntry = (company, entry) => openEditEntry(company, entry);

  attachPicker({
    input: $("entryCo"),
    drop:  $("entryCoDrop"),
    getItems: getCompanyNames,
    renderRow: n => `${crest(n, logos)}<span>${esc(n)}</span>`,
    onPick: n => loadTeams(n),
  });
}
