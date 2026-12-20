// ============================================================
// LIBERTY CRM — Google Calendar live sync
// Connects a Google account once (in addition to the person's normal
// sign-in), then creates/updates/deletes real calendar events through
// the google-calendar-sync Edge Function whenever an entry changes.
// ============================================================

import { supabase } from "./supabaseClient.js";

const FN = "google-calendar-sync";

/**
 * Starts the one-time Google consent flow. This links a Google identity
 * to the person's existing account — it does not change how they sign
 * in — and requests calendar access alongside it.
 */
export async function connectGoogleCalendar(){
  const { error } = await supabase.auth.linkIdentity({
    provider: "google",
    options: {
      scopes: "https://www.googleapis.com/auth/calendar.events",
      redirectTo: new URL("index.html?calendar=connecting", window.location.href).href,
      queryParams: { access_type: "offline", prompt: "consent" },
    },
  });
  if (error) throw error;
  // The browser now leaves for Google's consent screen and comes back
  // to redirectTo above; finishGoogleConnection() picks up from there.
}

/**
 * Called once on app load. If the person has just come back from Google's
 * consent screen, the refresh token Supabase captured is sitting on the
 * current session for this one moment only — this is the only chance to
 * store it, so it happens automatically and silently.
 */
export async function finishGoogleConnection(){
  const params = new URLSearchParams(window.location.search);
  if (params.get("calendar") !== "connecting") return null;

  // Clean the URL regardless of outcome, so a refresh doesn't repeat this.
  window.history.replaceState({}, "", window.location.pathname);

  const { data: { session } } = await supabase.auth.getSession();
  const refreshToken = session?.provider_refresh_token;
  if (!refreshToken) {
    return { success: false, error: "Google didn't return a long-lived token. Try connecting again." };
  }

  const { error } = await supabase
    .from("profiles")
    .update({ google_refresh_token: refreshToken, google_calendar_connected: true })
    .eq("id", session.user.id);

  return error ? { success: false, error: error.message } : { success: true };
}

export async function isCalendarConnected(){
  try {
    const { data } = await invoke({ action: "status" });
    return !!data?.connected;
  } catch {
    return false;
  }
}

export async function disconnectCalendar(){
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, error: "Not signed in." };
  const { error } = await supabase
    .from("profiles")
    .update({ google_refresh_token: null, google_calendar_connected: false })
    .eq("id", user.id);
  return error ? { success: false, error: error.message } : { success: true };
}

/** Turns a schedulable entry into the payload the Edge Function expects. */
function toEventPayload(entry, company){
  const raw = entry.scheduleDate || entry.meetingDate;
  const start = new Date(raw);
  const bare = start.getHours() === 0 && start.getMinutes() === 0;
  if (bare) start.setHours(10, 0, 0, 0);
  const end = new Date(start.getTime() + (entry.durationMinutes || 60) * 60000);
  return {
    company, type: entry.type, status: entry.status, team: entry.team,
    notes: entry.notes, location: entry.location,
    start: start.toISOString(), end: end.toISOString(),
  };
}

/**
 * Creates or updates the Google event for an entry. Returns the
 * googleEventId to store on the entry so future edits patch the same
 * event instead of creating duplicates.
 */
export async function syncEntryToCalendar(entry, company){
  const payload = toEventPayload(entry, company);
  const action = entry.googleEventId ? "update" : "create";
  const { data, error } = await invoke({ action, event: payload, googleEventId: entry.googleEventId });
  if (error) return { success: false, error: error.message || "Sync failed." };
  if (data?.error) return { success: false, error: data.error };
  return { success: true, googleEventId: data.googleEventId };
}

export async function removeEntryFromCalendar(googleEventId){
  if (!googleEventId) return { success: true };
  const { data, error } = await invoke({ action: "delete", googleEventId });
  if (error) return { success: false, error: error.message || "Couldn't remove the calendar event." };
  if (data?.error) return { success: false, error: data.error };
  return { success: true };
}

async function invoke(body){
  return supabase.functions.invoke(FN, { body });
}
