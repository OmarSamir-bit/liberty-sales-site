// ============================================================
// LIBERTY CRM — team (manager only)
// Add people, change their email, password or name, and suspend
// access when someone leaves. Every action goes through the
// team-admin Edge Function, which holds the admin key; the browser
// never sees it.
// ============================================================

import { supabase } from "./supabaseClient.js";
import {
  $, esc, initials, toast, openModal, note, clearNote, setButton, confirmAction,
} from "./ui.js";

let team = [];
let openId = null;

/* ── the one door to the server ───────────────────────── */
async function call(action, payload = {}){
  const { data, error } = await supabase.functions.invoke("team-admin", {
    body: { action, ...payload },
  });
  /* The function answers errors with a JSON body; supabase-js wraps
     non-2xx responses, so the message has to be read back out. */
  if (error) {
    let msg = error.message || "Something went wrong.";
    try {
      const body = await error.context?.json?.();
      if (body?.error) msg = body.error;
    } catch { /* keep the generic message */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

/* ── helpers ───────────────────────────────────────────── */
function strongPassword(){
  /* No look-alike characters (0/O, 1/l/I): this gets read out over the
     phone or typed from a WhatsApp message. */
  const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnpqrstuvwxyz", "23456789", "!@#$%*?"];
  const all = sets.join("");
  const pick = s => s[crypto.getRandomValues(new Uint32Array(1))[0] % s.length];
  const chars = sets.map(pick);
  while (chars.length < 12) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

function lastSeen(iso){
  if (!iso) return "Never signed in";
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (days <= 0) return "Signed in today";
  if (days === 1) return "Signed in yesterday";
  if (days < 30) return `Signed in ${days} days ago`;
  return `Signed in ${new Date(iso).toLocaleDateString("en-GB", { day:"numeric", month:"short" })}`;
}

function signInLink(){
  return new URL("login.html", location.href).href;
}

/** A message the manager can paste straight into WhatsApp. */
function credentialsText(name, email, password){
  return `Liberty CRM\n\nHi ${name.split(" ")[0]}, your account is ready.\n\n` +
         `Sign in: ${signInLink()}\nEmail: ${email}\nPassword: ${password}\n\n` +
         `You can change your password from your profile after signing in.`;
}

function showCredentials(name, email, password, heading){
  const text = credentialsText(name, email, password);
  $("tmCreds").innerHTML = `
    <div class="cr-head">
      <span>${esc(heading)}</span>
      <button class="x" id="crClose" aria-label="Dismiss">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>
    <pre class="cr-text">${esc(text)}</pre>
    <div class="cr-foot">
      <span>Shown once. Copy it now — the password isn't stored anywhere you can read it back.</span>
      <button class="btn btn-sm btn-gold" id="crCopy"><span class="sweep"></span><span>Copy message</span></button>
    </div>`;
  $("tmCreds").classList.add("on");
  $("crCopy").onclick = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setButton($("crCopy"), "success", "Copied");
    } catch {
      toast("Copy didn't work here — select the text and copy it by hand.", "warn");
    }
  };
  $("crClose").onclick = () => { $("tmCreds").classList.remove("on"); $("tmCreds").innerHTML = ""; };
}

/* ── list ──────────────────────────────────────────────── */
function render(){
  const active = team.filter(t => !t.suspended).length;
  $("tmCount").textContent = `${team.length} ${team.length === 1 ? "person" : "people"}` +
    (active !== team.length ? ` · ${team.length - active} suspended` : "");

  if (!team.length) {
    $("tmList").innerHTML = `<div class="tm-empty">No one here yet.</div>`;
    return;
  }

  $("tmList").innerHTML = team.map(t => {
    const open = openId === t.id;
    return `
    <div class="tm-row${open ? " open" : ""}${t.suspended ? " off" : ""}">
      <button class="tm-top" data-id="${esc(t.id)}" aria-expanded="${open}">
        <span class="tm-av">${t.avatar_url
          ? `<img src="${esc(t.avatar_url)}" alt="" onerror="const p=this.parentNode;this.remove();if(p)p.textContent='${initials(t.full_name)}'">`
          : initials(t.full_name || t.email)}</span>
        <span class="tm-who">
          <span class="tm-name">${esc(t.full_name || "—")}${t.is_me ? ' <em>(you)</em>' : ""}</span>
          <span class="tm-mail">${esc(t.email)}</span>
        </span>
        <span class="tm-chip ${t.role === "manager" ? "mgr" : ""}">${t.role === "manager" ? "Manager" : "Sales"}</span>
        ${t.suspended ? '<span class="tm-chip off">Suspended</span>' : ""}
        <span class="tm-seen">${esc(lastSeen(t.last_sign_in_at))}</span>
        <svg class="chev" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M9 18l6-6-6-6"/></svg>
      </button>
      <div class="li-body"><div class="li-in">
        ${open ? editor(t) : ""}
      </div></div>
    </div>`;
  }).join("");
}

function editor(t){
  return `
    <div class="tm-edit">
      <div class="tm-grid">
        <div class="field"><label>Full name</label>
          <input class="inp" data-f="fullName" value="${esc(t.full_name)}" autocomplete="off"></div>
        <div class="field"><label>Email</label>
          <input class="inp" data-f="email" type="email" value="${esc(t.email)}" autocomplete="off"></div>
      </div>
      <div class="field" style="margin-bottom:10px"><label>New password</label>
        <div class="tm-pass">
          <input class="inp" data-f="password" autocomplete="new-password" placeholder="Leave blank to keep the current one">
          <button type="button" class="btn btn-sm" data-gen>Generate</button>
        </div>
      </div>
      <div class="note" data-note></div>
      <div class="tm-actions">
        ${t.is_me ? "<span></span>" : `<button class="btn btn-sm ${t.suspended ? "" : "btn-danger"}" data-act="${t.suspended ? "restore" : "suspend"}">
          ${t.suspended ? "Restore access" : "Suspend access"}</button>`}
        <button class="btn btn-sm btn-gold" data-save><span class="sweep"></span><span>Save changes</span></button>
      </div>
    </div>`;
}

export async function loadTeam(){
  $("tmList").innerHTML = `<div class="sk-wrap">${
    `<div class="sk-row"><span class="skel sk-circle"></span><div style="flex:1">
      <div class="skel sk-line" style="width:40%;margin-bottom:7px"></div>
      <div class="skel sk-line" style="width:58%"></div></div></div>`.repeat(3)}</div>`;
  try {
    const res = await call("list");
    team = res.team || [];
    render();
  } catch (e) {
    $("tmList").innerHTML = `<div class="tm-empty">${esc(e.message)}</div>`;
  }
}

/* ── actions ───────────────────────────────────────────── */
async function save(row, t){
  const box = row.querySelector(".tm-edit");
  const val = f => box.querySelector(`[data-f="${f}"]`).value.trim();
  const noteEl = box.querySelector("[data-note]");
  const btn = box.querySelector("[data-save]");

  const payload = { userId: t.id };
  if (val("fullName") !== t.full_name) payload.fullName = val("fullName");
  if (val("email").toLowerCase() !== t.email.toLowerCase()) payload.email = val("email");
  const pw = box.querySelector('[data-f="password"]').value;
  if (pw) payload.password = pw;

  if (Object.keys(payload).length === 1) {
    noteEl.textContent = "Nothing has changed.";
    noteEl.classList.add("on");
    return;
  }

  setButton(btn, "loading", "Saving…");
  try {
    await call("update", payload);
    setButton(btn, "success", "Saved");
    if (payload.password) {
      showCredentials(payload.fullName || t.full_name, payload.email || t.email, payload.password,
        `New sign-in details for ${payload.fullName || t.full_name}`);
    } else {
      toast("Changes saved.", "good");
    }
    /* Changing your own email or password doesn't sign you out, but the
       header name should follow a rename. */
    if (t.is_me && payload.fullName && $("whoName")) $("whoName").textContent = payload.fullName;
    openId = null;
    await loadTeam();
  } catch (e) {
    setButton(btn, "idle", "Save changes");
    noteEl.textContent = e.message;
    noteEl.classList.add("on");
  }
}

async function toggleAccess(t, action){
  const ok = await confirmAction(action === "suspend" ? {
    eyebrow: "Suspend Access",
    title: `Suspend ${t.full_name}?`,
    message: "They won't be able to sign in. Everything they recorded stays in the CRM, and you can restore access at any time. A session already open ends within the hour.",
    confirmLabel: "Suspend", destructive: true,
  } : {
    eyebrow: "Restore Access",
    title: `Restore ${t.full_name}?`,
    message: "They'll be able to sign in again with their existing email and password.",
    confirmLabel: "Restore",
  });
  if (!ok) return;
  try {
    await call(action, { userId: t.id });
    toast(action === "suspend" ? `${t.full_name} can no longer sign in.` : `${t.full_name} can sign in again.`, "good");
    openId = null;
    await loadTeam();
  } catch (e) {
    toast(e.message, "bad");
  }
}

async function create(){
  const name = $("tmNewName").value.trim();
  const email = $("tmNewEmail").value.trim();
  const password = $("tmNewPass").value;
  clearNote("tmAddNote");

  if (name.length < 2) return note("tmAddNote", "Add the person's full name.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return note("tmAddNote", "That email doesn't look right.");
  if (password.length < 8) return note("tmAddNote", "Use a password of at least 8 characters — or press Generate.");

  const btn = $("tmAddSave");
  setButton(btn, "loading", "Creating…");
  try {
    await call("create", { fullName: name, email, password });
    setButton(btn, "success", "Created");
    showCredentials(name, email, password, `${name} is ready to sign in`);
    ["tmNewName", "tmNewEmail", "tmNewPass"].forEach(id => { $(id).value = ""; });
    setTimeout(() => {
      $("tmAdd").classList.remove("on");
      setButton(btn, "idle", "Create account");
    }, 500);
    await loadTeam();
  } catch (e) {
    setButton(btn, "idle", "Create account");
    note("tmAddNote", e.message);
  }
}

/* ── wiring ────────────────────────────────────────────── */
export function openTeam(){
  openId = null;
  $("tmAdd").classList.remove("on");
  $("tmCreds").classList.remove("on");
  $("tmCreds").innerHTML = "";
  openModal("teamAdminScrim");
  loadTeam();
}

export function initTeam(){
  $("tmAddToggle").onclick = () => {
    const on = !$("tmAdd").classList.contains("on");
    $("tmAdd").classList.toggle("on", on);
    clearNote("tmAddNote");
    if (on) setTimeout(() => $("tmNewName").focus(), 80);
  };
  $("tmAddCancel").onclick = () => $("tmAdd").classList.remove("on");
  $("tmGen").onclick = () => { $("tmNewPass").value = strongPassword(); };
  $("tmAddSave").onclick = create;

  $("tmList").addEventListener("click", e => {
    const top = e.target.closest(".tm-top");
    if (top) {
      openId = openId === top.dataset.id ? null : top.dataset.id;
      render();
      return;
    }
    const row = e.target.closest(".tm-row");
    if (!row) return;
    const t = team.find(x => x.id === row.querySelector(".tm-top").dataset.id);
    if (!t) return;

    if (e.target.closest("[data-gen]")) {
      row.querySelector('[data-f="password"]').value = strongPassword();
    } else if (e.target.closest("[data-save]")) {
      save(row, t);
    } else if (e.target.closest("[data-act]")) {
      toggleAccess(t, e.target.closest("[data-act]").dataset.act);
    }
  });
}
