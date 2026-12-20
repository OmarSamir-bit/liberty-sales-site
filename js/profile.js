// ============================================================
// LIBERTY CRM — profile
// The person's own photo and display name. Reached from the avatar
// in the header.
// ============================================================

import { getMyProfile, updateMyName, uploadMyAvatar, removeMyAvatar } from "./data.js";
import { supabase } from "./supabaseClient.js";
import { openTeam } from "./team.js";
import {
  $, esc, initials, toast, openModal, closeModal, note, clearNote,
  setButton, confirmAction, guardModal, releaseGuard,
} from "./ui.js";

let current = null;
let pendingFile = null;
let onProfileChanged = () => {};

export function onChange(fn){ onProfileChanged = fn; }

/** Paints the header avatar — photo if there is one, initials otherwise. */
export function paintHeaderAvatar(profile){
  const el = $("whoAvatar");
  if (!el) return;
  const name = profile?.full_name || "";
  const url = (profile?.avatar_url || "").trim();   // "" is not a photo
  el.innerHTML = url
    ? `<img src="${esc(url)}" alt=""
         onerror="const p=this.parentNode; this.remove(); if(p) p.textContent='${initials(name)}'">`
    : initials(name);
  if ($("whoName") && name) $("whoName").textContent = name;
}

function paintModal(){
  const shot = $("pfShot");
  const stored = (current?.avatar_url || "").trim();
  const preview = pendingFile ? URL.createObjectURL(pendingFile) : stored;
  shot.innerHTML = preview
    ? `<img src="${esc(preview)}" alt="" onerror="const p=this.parentNode; this.remove(); if(p) p.textContent='${initials(current?.full_name || "")}'">`
    : initials(current?.full_name || "");
  $("pfName").textContent = current?.full_name || "—";
  $("pfRole").textContent = current?.role === "manager" ? "Manager" : "Sales";
  $("pfRemove").style.display = (current?.avatar_url || pendingFile) ? "" : "none";
}

function formState(){
  return { name: $("pfNameInput").value.trim(), hasFile: !!pendingFile, pass: !!$("pfPass").value };
}

export async function openProfile(){
  pendingFile = null;
  clearNote("pfNote");
  setButton($("pfSave"), "idle", "Save Changes");
  $("pfBar").classList.remove("on");
  $("pfFill").style.width = "0%";

  try {
    current = await getMyProfile();
  } catch {
    current = null;
  }
  $("pfNameInput").value = current?.full_name || "";
  $("pfPass").value = "";
  $("pfPass").type = "password";
  $("pfPassShow").textContent = "Show";
  $("pfTeam").style.display = current?.role === "manager" ? "" : "none";
  paintModal();
  openModal("profileScrim");
  setTimeout(() => guardModal("profileScrim", formState), 300);
}

function pickFile(file){
  const ALLOWED = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
  if (!ALLOWED.includes(file.type)) return note("pfNote", "Use a JPG, PNG or WebP image.");
  if (file.size > 3 * 1024 * 1024) return note("pfNote", "That image is over 3 MB — please use a smaller file.");
  clearNote("pfNote");
  pendingFile = file;
  paintModal();
}

async function save(){
  const name = $("pfNameInput").value.trim();
  if (!name) {
    note("pfNote", "Your name can't be empty.");
    $("pfNameInput").focus();
    return;
  }
  const newPass = $("pfPass").value;
  if (newPass && newPass.length < 8) {
    note("pfNote", "Your new password needs at least 8 characters.");
    $("pfPass").focus();
    return;
  }

  clearNote("pfNote");
  const btn = $("pfSave");
  setButton(btn, "loading", "Saving…");

  /* The photo goes first: if it fails we can still save the name and
     report the photo separately, rather than losing both. */
  if (pendingFile) {
    const bar = $("pfBar"), fill = $("pfFill");
    bar.classList.add("on");
    let pct = 14;
    fill.style.width = pct + "%";
    const creep = setInterval(() => { pct = Math.min(pct + 8, 88); fill.style.width = pct + "%"; }, 180);

    const up = await uploadMyAvatar(pendingFile);
    clearInterval(creep);
    fill.style.width = "100%";
    setTimeout(() => { bar.classList.remove("on"); fill.style.width = "0%"; }, 400);

    if (!up.success) {
      /* Stop here. Closing the modal on a failed upload made it look as
         though the photo had saved, and left the avatar blank. */
      setButton(btn, "idle", "Save Changes");
      note("pfNote", up.error || "The photo couldn't be uploaded. Please try again.");
      pendingFile = null;
      paintModal();
      return;
    }
    current = { ...current, avatar_url: up.url };
    pendingFile = null;
  }

  if (name !== current?.full_name) {
    const res = await updateMyName(name);
    if (!res.success) {
      setButton(btn, "idle", "Save Changes");
      note("pfNote", res.error || "Unable to save your name.");
      return;
    }
    current = { ...current, full_name: name };
  }

  if (newPass) {
    const { error } = await supabase.auth.updateUser({ password: newPass });
    if (error) {
      setButton(btn, "idle", "Save Changes");
      const msg = String(error.message || "");
      note("pfNote",
        /reauth|recent/i.test(msg)
          ? "For security, sign out and back in, then change your password."
          : /same|different/i.test(msg)
            ? "That's your current password — choose a different one."
            : (msg || "Your password couldn't be changed."));
      return;
    }
    $("pfPass").value = "";
  }

  setButton(btn, "success", "Saved");
  releaseGuard("profileScrim");
  paintHeaderAvatar(current);
  onProfileChanged(current);

  setTimeout(() => {
    closeModal("profileScrim");
    setButton(btn, "idle", "Save Changes");
    toast(newPass ? "Profile and password updated." : "Profile updated.", "good");
  }, 640);
}

export function initProfile(){
  const openBtn = $("whoAvatar");
  if (openBtn) openBtn.onclick = openProfile;

  const file = $("pfFile"), zone = $("pfDrop");
  if (file) file.onchange = () => file.files[0] && pickFile(file.files[0]);

  if (zone) {
    ["dragenter", "dragover"].forEach(ev =>
      zone.addEventListener(ev, e => { e.preventDefault(); zone.classList.add("over"); }));
    ["dragleave", "drop"].forEach(ev =>
      zone.addEventListener(ev, e => { e.preventDefault(); zone.classList.remove("over"); }));
    zone.addEventListener("drop", e => {
      const f = e.dataTransfer?.files?.[0];
      if (f) pickFile(f);
    });
  }

  const rm = $("pfRemove");
  if (rm) rm.onclick = async () => {
    if (pendingFile) { pendingFile = null; paintModal(); return; }
    const ok = await confirmAction({
      eyebrow: "Remove Photo", title: "Remove your profile photo?",
      message: "Your initials will be shown instead.",
      confirmLabel: "Remove", destructive: true,
    });
    if (!ok) return;
    const res = await removeMyAvatar();
    if (res.success) {
      current = { ...current, avatar_url: null };
      paintModal();
      paintHeaderAvatar(current);
      onProfileChanged(current);
      toast("Photo removed.", "good");
    } else {
      note("pfNote", res.error || "Unable to remove the photo.");
    }
  };

  const saveBtn = $("pfSave");
  if (saveBtn) saveBtn.onclick = save;

  const show = $("pfPassShow");
  if (show) show.onclick = () => {
    const vis = $("pfPass").type === "password";
    $("pfPass").type = vis ? "text" : "password";
    show.textContent = vis ? "Hide" : "Show";
  };

  const teamBtn = $("pfTeam");
  if (teamBtn) teamBtn.onclick = () => {
    releaseGuard("profileScrim");
    closeModal("profileScrim");
    setTimeout(openTeam, 260);
  };
}
