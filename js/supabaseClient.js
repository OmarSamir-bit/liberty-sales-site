// ============================================================
// LIBERTY CRM — SUPABASE CLIENT
// ============================================================

/* Bundled locally (js/vendor) — one request instead of the chain of
   module downloads a CDN import triggers on every cold load. */
import { createClient } from "./vendor/supabase-js-2.45.4.js";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "../config.js";

if (
  !SUPABASE_URL || !SUPABASE_ANON_KEY ||
  SUPABASE_URL.startsWith("PASTE_") || SUPABASE_ANON_KEY.startsWith("PASTE_")
) {
  throw new Error(
    "Supabase config missing — املأ config.js بقيم Project URL و anon key من Supabase Dashboard → Settings → API"
  );
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

if (typeof supabase.auth.signInWithPassword !== "function") {
  console.error(
    "[Liberty] Wrong Supabase version loaded — this build needs v2. " +
    "Hard-refresh with Ctrl+Shift+R to clear the cached copy."
  );
}

export async function getCurrentUser() {
  const { data, error } = await supabase.auth.getUser();
  if (error) return null;
  return data.user;
}

/* The id is read from the session already held in the browser — no
   round trip to the auth server on every save and every load. The
   database still checks the token on each request, so nothing is
   trusted that wasn't before. */
export async function getCurrentUserId() {
  const { data } = await supabase.auth.getSession();
  return data?.session?.user?.id ?? null;
}
