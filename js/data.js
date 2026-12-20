// ============================================================
// LIBERTY CRM — DATA LAYER
// ============================================================
// كل دوال قراءة وكتابة الداتا من/إلى Supabase.
// بديل مباشر لكل استدعاءات google.script.run.XXX() في التطبيق القديم.
//
// الحماية بتيجي من Row Level Security في الداتا بيز نفسها:
// كل مستخدم بيشوف صفوفه بس، والمدير بيشوف صفوف فريقه (قراءة).
// مفيش داعي نفلتر يدوي على owner_id في أي query هنا.
// ============================================================

import { supabase, getCurrentUserId } from "./supabaseClient.js";

// ── UTILITIES ────────────────────────────────────────────────

// معادلة الـ score الأساسية (نفس اللي كانت في Apps Script)
function calcScore(requests, meetings, deals, eoi) {
  return requests * 1 + meetings * 5 + deals * 10 + (eoi || 0) * 1;
}

// يحسب عدد الأيام من تاريخ معين لحد النهاردة
function daysSince(dateStr) {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return null;
  return Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000));
}

// يحوّل أول حرف من كل كلمة لحرف كبير
function toTitleCase(s) {
  if (!s) return s;
  return String(s).replace(/\b\w/g, (c) => c.toUpperCase());
}

// معرّف فريد بسيط لكل detail entry (بديل Utilities.getUuid)
function newId() {
  return (
    "id-" +
    Date.now().toString(36) +
    "-" +
    Math.random().toString(36).slice(2, 10)
  );
}

// يحوّل صف من جدول companies للشكل اللي التطبيق القديم كان بيرجعه
function rowToCompany(row) {
  if (!row) return null;
  return {
    id: row.id,
    companyName: row.company_name,
    keyAccount: row.key_account || "",
    notes: row.notes || "",
    operationStatus: row.status || "",
    requestsCount: row.requests_count || 0,
    meetingCount: row.meetings_count || 0,
    doneDealsCount: row.deals_count || 0,
    orientationCount: row.orientations_count || 0,
    eoiCount: row.eoi_count || 0,
    totalScore: row.score || 0,
    lastActionDate: row.last_action_date,
    lastActionDaysAgo: daysSince(row.last_action_date),
    requestDetails: Array.isArray(row.request_details) ? row.request_details : [],
    logoUrl: row.logo_url || "",
    logoColor: row.logo_color || "#1C1A16",
  };
}

// يعيد حساب كل الأرقام (counts + score) من مصفوفة الـ details
function recomputeCounts(details) {
  const counts = { request: 0, meeting: 0, donedeal: 0, orientation: 0, eoi: 0 };
  (details || []).forEach((d) => {
    if (counts[d.type] !== undefined) counts[d.type]++;
  });
  return {
    requests_count: counts.request,
    meetings_count: counts.meeting,
    deals_count: counts.donedeal,
    orientations_count: counts.orientation,
    eoi_count: counts.eoi,
    score: calcScore(counts.request, counts.meeting, counts.donedeal, counts.eoi),
  };
}

// يرجّع رقم الأسبوع في السنة (ISO week)
function getWeekNumber(d) {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  return Math.ceil(((date - yearStart) / 86400000 + 1) / 7);
}

function dayLabel(d) {
  return ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"][d.getDay()];
}

// يبني كائن detail جديد بنفس شكل التطبيق القديم بالظبط
/* Companies are shared across the team, so ownership moved down to the
   entry: the row belongs to everyone, each entry belongs to a person. */
function makeDetail(payload, date, ownerId) {
  return {
    id: newId(),
    ownerId: ownerId || null,
    date: date.toISOString(),
    scheduleDate: payload.scheduleDate ? new Date(payload.scheduleDate).toISOString() : null,
    type: payload.type || "request",
    meetingDate: payload.meetingDate || null,
    status: payload.status || "",
    notes: payload.notes || "",
    location: payload.location || "",
    team: payload.team || "",
  };
}


// ── READ: كل الشركات بتاعت المستخدم (أو الفريق لو مدير) ──────

async function getAllCompaniesRaw() {
  const { data, error } = await supabase
    .from("companies")
    .select("*")
    .order("score", { ascending: false });
  if (error) throw error;
  return (data || []).map(rowToCompany);
}


// ── EXECUTIVE DATA (بديل getExecutiveData) ───────────────────

/* Does one entry fall inside the chosen period? Filters work on the
   entry's own date: picking "March" counts what happened in March, not a
   company's whole history because its last touch happened to be in March. */
function entryInPeriod(d, f) {
  if (!d?.date) return false;
  const when = new Date(d.date);
  if (isNaN(when)) return false;
  if (f.year && f.year !== "all" && when.getFullYear() != f.year) return false;
  if (f.quarter && f.quarter !== "all" && Math.floor(when.getMonth() / 3) + 1 != f.quarter) return false;
  if (f.month && f.month !== "all" && when.getMonth() + 1 != f.month) return false;
  if (f.week && f.week !== "all") {
    const [wy, wn] = f.week.split("-W").map(Number);
    if (when.getFullYear() !== wy || getWeekNumber(when) !== wn) return false;
  }
  return true;
}

/* A company seen through a window: only the entries that pass, with every
   count, the score and the last action recomputed from those entries.
   Returns null when nothing in the company passes. */
function viewOfCompany(c, f, ownerId) {
  const kept = (c.requestDetails || []).filter(d =>
    (!ownerId || d.ownerId === ownerId) && entryInPeriod(d, f));
  if (!kept.length) return null;

  const counts = recomputeCounts(kept);
  const last = kept.reduce((m, d) => {
    const t = new Date(d.date).getTime();
    return isNaN(t) ? m : Math.max(m, t);
  }, 0);
  const lastIso = last ? new Date(last).toISOString() : c.lastActionDate;

  return {
    ...c,
    requestsCount: counts.requests_count,
    meetingCount: counts.meetings_count,
    doneDealsCount: counts.deals_count,
    orientationCount: counts.orientations_count,
    eoiCount: counts.eoi_count,
    totalScore: counts.score,
    lastActionDate: lastIso,
    lastActionDaysAgo: daysSince(lastIso),
    requestDetails: kept,
  };
}

/**
 * scope.ownerId — when set, every figure is that person's own work: a
 * sales person sees their numbers, not the team's. The manager passes
 * no scope and sees everyone.
 */
export async function getExecutiveData(filters = {}, scope = null) {
  const ownerId = scope?.ownerId || null;
  const raw = await getAllCompaniesRaw();

  const byStatusAndName = raw.filter(r =>
    (!filters.status || filters.status === "all" ||
      (r.operationStatus || "").toLowerCase() === filters.status.toLowerCase()) &&
    (!filters.company || filters.company === "all" || r.companyName === filters.company));

  let data = byStatusAndName.map(c => viewOfCompany(c, filters, ownerId)).filter(Boolean);

  /* Company Totals shows who built each company, so it always looks at the
     whole team — for the same period — even on a sales person's screen. */
  const teamView = byStatusAndName.map(c => viewOfCompany(c, filters, null)).filter(Boolean)
    .sort((a, b) => b.totalScore - a.totalScore);

  // KPIs
  const tr = data.reduce((s, r) => s + r.requestsCount, 0);
  const td = data.reduce((s, r) => s + r.doneDealsCount, 0);
  const tm = data.reduce((s, r) => s + r.meetingCount, 0);
  const to = data.reduce((s, r) => s + r.orientationCount, 0);
  const te = data.reduce((s, r) => s + (r.eoiCount || 0), 0);
  const tdo = data.reduce(
    (s, r) => s + (r.requestDetails || []).filter((d) => d.type === "orientation" && d.status === "done").length,
    0
  );

  const sorted = [...data].sort((a, b) => b.totalScore - a.totalScore);

  // Zero closers + Need-to-action
  const zeroClosers = data.filter((r) => r.requestsCount > 10 && r.doneDealsCount === 0);
  const needToAction = [];
  zeroClosers.forEach((r) =>
    needToAction.push({
      company: r.companyName,
      reason: `High requests (${r.requestsCount}) — Zero Done Deals`,
      type: "danger",
    })
  );
  data
    .filter((r) => r.lastActionDaysAgo !== null && r.lastActionDaysAgo > 30 && r.requestsCount > 0)
    .forEach((r) =>
      needToAction.push({ company: r.companyName, reason: `Inactive for ${r.lastActionDaysAgo} days`, type: "warning" })
    );
  data
    .filter((r) => r.requestsCount > 5 && r.meetingCount === 0)
    .forEach((r) =>
      needToAction.push({ company: r.companyName, reason: `${r.requestsCount} requests — no meetings`, type: "info" })
    );

  // Upcoming events — نفس منطق التطبيق القديم بالظبط
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayMs = today.getTime();
  const tomorrowMs = todayMs + 86400000;
  const ALLOWED = ["request", "eoi", "meeting", "orientation"];
  const upcoming = [];

  // كل الداتا (بدون الفلاتر) عشان الـ upcoming دايمًا يظهر — نفس القراءة، مش طلب تاني
  const allData = raw;
  allData.forEach((row) => {
    (row.requestDetails || []).forEach((det) => {
      if (ownerId && det.ownerId !== ownerId) return;
      if (!ALLOWED.includes(det.type || "request")) return;
      const rawDate = det.scheduleDate || det.meetingDate;
      if (!rawDate) return;
      const evDate = new Date(rawDate);
      if (isNaN(evDate.getTime())) return;
      evDate.setHours(0, 0, 0, 0);
      const ms = evDate.getTime();
      const daysUntil = Math.round((ms - todayMs) / 86400000);
      const isOverdue = ms < todayMs;
      const isRelevant = isOverdue || (ms >= todayMs && ms <= tomorrowMs);
      if (!isRelevant) return;
      upcoming.push({
        company: row.companyName,
        keyAccount: row.keyAccount || "",
        eventDate: evDate.toISOString(),
        daysUntil,
        isOverdue,
        isToday: ms === todayMs,
        dayLabel: isOverdue
          ? `${Math.abs(daysUntil)}d overdue`
          : ms === todayMs
          ? "Today"
          : dayLabel(evDate),
        type: det.type || "request",
        status: det.status || "",
        notes: det.notes || "",
        detailId: det.id,
        /* the entry's own scheduling fields, so the calendar link can be
           built from the real date and time rather than the day bucket */
        id: det.id,
        scheduleDate: det.scheduleDate || null,
        meetingDate: det.meetingDate || null,
        location: det.location || "",
        team: det.team || "",
        ownerId: det.ownerId || null,
      });
    });
  });

  upcoming.sort((a, b) => {
    if (a.isOverdue && !b.isOverdue) return -1;
    if (!a.isOverdue && b.isOverdue) return 1;
    return new Date(a.eventDate) - new Date(b.eventDate);
  });

  // اللوجوهات — map بالاسم عشان الواجهة القديمة كانت بتستخدمه كده
  const logos = {};
  allData.forEach((r) => {
    logos[r.companyName] = { logoUrl: r.logoUrl, color: r.logoColor };
  });

  // Teams map
  const teamsMap = await getAllTeams();

  return {
    kpis: {
      totalRequests: tr,
      totalDoneDeals: td,
      totalMeetings: tm,
      totalOrientations: to,
      totalEOI: te,
      doneOrientations: tdo,
      conversionRate: tr > 0 ? ((td / tr) * 100).toFixed(1) : 0,
      totalCompanies: data.length,
    },
    top10: sorted.slice(0, 10),
    fullRanking: sorted,
    teamRanking: teamView,
    scope: ownerId ? "personal" : "team",
    zeroClosers,
    needToAction,
    upcomingEvents: upcoming,
    allCompanies: allData.map((r) => r.companyName).sort(),
    logos,
    teamsMap,
  };
}


// ── COMPANY DETAIL (بديل getCompanyDetail) ────────────────────

export async function getCompanyDetail(companyName) {
  const { data, error } = await supabase
    .from("companies")
    .select("*")
    .ilike("company_name", companyName)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;

  const c = rowToCompany(data);
  const teams = await getTeams(companyName);
  const teamDetails = {};
  (c.requestDetails || []).forEach((d) => {
    if (d.team) {
      if (!teamDetails[d.team]) teamDetails[d.team] = [];
      teamDetails[d.team].push(d);
    }
  });

  return {
    ...c,
    teams,
    teamDetails,
    orientationsList: (c.requestDetails || []).filter((d) => d.type === "orientation"),
    kpis: {
      conversionRate: c.requestsCount > 0 ? ((c.doneDealsCount / c.requestsCount) * 100).toFixed(1) : 0,
      meetingConversionRate: c.requestsCount > 0 ? ((c.meetingCount / c.requestsCount) * 100).toFixed(1) : 0,
      engagementScore: c.totalScore,
      activityLevel:
        c.lastActionDaysAgo === null
          ? "Unknown"
          : c.lastActionDaysAgo <= 7
          ? "Active"
          : c.lastActionDaysAgo <= 30
          ? "Moderate"
          : "Inactive",
    },
  };
}


// ── COMPANY NAMES (بديل getCompanyNames) ─────────────────────

export async function getCompanyNames() {
  const { data, error } = await supabase
    .from("companies")
    .select("company_name")
    .order("company_name");
  if (error) throw error;
  return (data || []).map((r) => r.company_name);
}


// ── SAVE ENTRY (بديل saveRequest) ────────────────────────────

export async function saveRequest(payload) {
  try {
    const userId = await getCurrentUserId();
    if (!userId) return { success: false, error: "Not logged in." };

    // Title case للحقول النصية
    const companyName = toTitleCase(String(payload.companyName || "").trim());
    if (!companyName) return { success: false, error: "Company name required." };
    const notes = toTitleCase(String(payload.notes || "").trim());
    const keyAccount = toTitleCase(String(payload.keyAccount || "").trim());
    const location = toTitleCase(String(payload.location || "").trim());
    const team = toTitleCase(String(payload.team || "").trim());
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const qty = Math.max(0, parseInt(payload.qty) || 0);

    // شوف الشركة موجودة قبل كده ولا لأ
    const { data: existing, error: findErr } = await supabase
      .from("companies")
      .select("*")
      .ilike("company_name", companyName)
      .maybeSingle();
    if (findErr) throw findErr;

    const preparedPayload = { ...payload, notes, keyAccount, location, team };

    if (!existing) {
      // إنشاء شركة جديدة
      const details = [];
      const numDetails = Math.max(
        qty,
        payload.meetingDate ? 1 : 0,
        payload.type !== "request" ? 1 : 0
      );
      for (let q = 0; q < numDetails; q++) details.push(makeDetail(preparedPayload, today, userId));

      const counts = recomputeCounts(details);
      const insertRow = {
        owner_id: userId,
        company_name: companyName,
        key_account: keyAccount || null,
        notes: notes || null,
        status: payload.status || null,
        last_action_date: today.toISOString(),
        request_details: details,
        ...counts,
      };
      const { error: insErr } = await supabase.from("companies").insert(insertRow);
      if (insErr) {
        /* The unique index on name_key catches a company someone else
           already added — including one typed with different casing. */
        if (insErr.code === "23505" || /duplicate|unique/i.test(insErr.message || "")) {
          return { success: false,
            error: `"${companyName}" is already on the list — pick it from the dropdown instead of typing it again.` };
        }
        throw insErr;
      }
    } else {
      // تحديث شركة موجودة
      if (payload.type === "donedeal" && (existing.requests_count || 0) === 0) {
        return { success: false, error: "Cannot add Done Deal without a Request." };
      }
      const currentDetails = Array.isArray(existing.request_details) ? existing.request_details : [];
      const additions = [];
      const additionsCount =
        payload.type === "request" || payload.type === "eoi" ? qty : 1;
      for (let q = 0; q < additionsCount; q++) additions.push(makeDetail(preparedPayload, today, userId));
      const newDetails = [...currentDetails, ...additions];
      const counts = recomputeCounts(newDetails);

      const updateRow = {
        request_details: newDetails,
        last_action_date: today.toISOString(),
        ...counts,
      };
      if (payload.status) updateRow.status = payload.status;
      if (notes) updateRow.notes = notes;
      if (keyAccount) updateRow.key_account = keyAccount;

      const { error: updErr } = await supabase.from("companies").update(updateRow).eq("id", existing.id);
      if (updErr) throw updErr;
    }
    return { success: true, calendarSynced: false };
  } catch (e) {
    return { success: false, error: e.message || String(e) };
  }
}


// ── EDIT ENTRY (بديل editEntry) ──────────────────────────────

export async function editEntry(payload) {
  try {
    const { data: existing, error: findErr } = await supabase
      .from("companies")
      .select("*")
      .ilike("company_name", payload.companyName)
      .maybeSingle();
    if (findErr) throw findErr;
    if (!existing) return { success: false, error: "Company not found." };

    const details = Array.isArray(existing.request_details) ? [...existing.request_details] : [];
    const idx = details.findIndex((d) => d.id === payload.editDetailId);
    if (idx === -1) return { success: false, error: "Entry not found." };

    details[idx] = {
      ...details[idx],
      type: payload.type || details[idx].type,
      status: payload.status || details[idx].status,
      notes: payload.notes || details[idx].notes,
      meetingDate: payload.meetingDate || details[idx].meetingDate,
      scheduleDate: payload.scheduleDate || details[idx].scheduleDate,
    };

    const counts = recomputeCounts(details);
    const { error: updErr } = await supabase
      .from("companies")
      .update({ request_details: details, ...counts })
      .eq("id", existing.id);
    if (updErr) throw updErr;
    return { success: true, calendarSynced: false };
  } catch (e) {
    return { success: false, error: e.message || String(e) };
  }
}


// ── REMOVE ENTRY (بديل removeEntry) ──────────────────────────

export async function removeEntry(payload) {
  try {
    const { data: existing, error: findErr } = await supabase
      .from("companies")
      .select("*")
      .ilike("company_name", payload.companyName)
      .maybeSingle();
    if (findErr) throw findErr;
    if (!existing) return { success: false, error: "Company not found." };

    const before = Array.isArray(existing.request_details) ? existing.request_details : [];
    const after = before.filter((d) => d.id !== payload.detailId);
    if (after.length === before.length) return { success: false, error: "Entry not found." };

    const counts = recomputeCounts(after);
    const { error: updErr } = await supabase
      .from("companies")
      .update({ request_details: after, ...counts })
      .eq("id", existing.id);
    if (updErr) throw updErr;
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message || String(e) };
  }
}


// ── UPDATE EVENT STATUS (بديل updateEventStatus) ─────────────

export async function updateEventStatus(payload) {
  try {
    const { data: existing, error: findErr } = await supabase
      .from("companies")
      .select("*")
      .ilike("company_name", payload.companyName)
      .maybeSingle();
    if (findErr) throw findErr;
    if (!existing) return { success: false, error: "Company not found." };

    const details = Array.isArray(existing.request_details) ? [...existing.request_details] : [];
    const idx = details.findIndex((d) => d.id === payload.detailId);
    if (idx === -1) return { success: false, error: "Entry not found." };

    details[idx] = { ...details[idx], status: payload.newStatus };
    const counts = recomputeCounts(details);
    const { error: updErr } = await supabase
      .from("companies")
      .update({ request_details: details, ...counts })
      .eq("id", existing.id);
    if (updErr) throw updErr;
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message || String(e) };
  }
}


// ── UPDATE ORIENTATION STATUS (بديل updateOrientationStatus) ─

export async function updateOrientationStatus(payload) {
  // نفس المنطق تمامًا
  return updateEventStatus(payload);
}


// ── TEAMS ────────────────────────────────────────────────────

export async function getTeams(companyName) {
  const { data: co, error: findErr } = await supabase
    .from("companies")
    .select("id")
    .ilike("company_name", companyName)
    .maybeSingle();
  if (findErr) throw findErr;
  if (!co) return [];
  const { data, error } = await supabase
    .from("teams")
    .select("team_name")
    .eq("company_id", co.id)
    .order("team_name");
  if (error) throw error;
  return (data || []).map((r) => r.team_name);
}

export async function getAllTeams() {
  const { data, error } = await supabase
    .from("teams")
    .select("team_name, companies!inner(company_name)");
  if (error) throw error;
  const map = {};
  (data || []).forEach((r) => {
    const co = r.companies?.company_name;
    if (co) {
      if (!map[co]) map[co] = [];
      map[co].push(r.team_name);
    }
  });
  return map;
}

export async function saveTeam(payload) {
  try {
    const userId = await getCurrentUserId();
    if (!userId) return { success: false, error: "Not logged in." };
    const companyName = String(payload.companyName || "").trim();
    const teamName = toTitleCase(String(payload.teamName || "").trim());
    if (!companyName || !teamName) return { success: false, error: "Company and team name required." };

    const { data: co, error: findErr } = await supabase
      .from("companies")
      .select("id")
      .ilike("company_name", companyName)
      .maybeSingle();
    if (findErr) throw findErr;
    if (!co) return { success: false, error: "Company not found." };

    const { error: insErr } = await supabase
      .from("teams")
      .insert({ owner_id: userId, company_id: co.id, team_name: teamName });
    if (insErr) {
      // 23505 = duplicate
      if (insErr.code === "23505") return { success: false, error: "Team already exists for this company." };
      throw insErr;
    }
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message || String(e) };
  }
}

export async function deleteTeam(payload) {
  try {
    const { data: co, error: findErr } = await supabase
      .from("companies")
      .select("id")
      .ilike("company_name", payload.companyName)
      .maybeSingle();
    if (findErr) throw findErr;
    if (!co) return { success: false, error: "Company not found." };

    const { error: delErr } = await supabase
      .from("teams")
      .delete()
      .eq("company_id", co.id)
      .eq("team_name", payload.teamName);
    if (delErr) throw delErr;
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message || String(e) };
  }
}


// ── LOGOS (Supabase Storage — بديل Google Drive) ─────────────

const LOGO_BUCKET = "logos";

/** خريطة { companyName: {logoUrl, color} } — الواجهة القديمة كانت تستخدم نفس الشكل */
export async function getAllLogos() {
  const { data, error } = await supabase
    .from("companies")
    .select("company_name, logo_url, logo_color");
  if (error) throw error;
  const map = {};
  (data || []).forEach((r) => {
    map[r.company_name] = { logoUrl: r.logo_url || "", color: r.logo_color || "#1C1A16" };
  });
  return map;
}

/** حفظ اللون و/أو رابط لوجو جاهز */
export async function saveLogo(payload) {
  try {
    const patch = {};
    if (payload.logoUrl !== undefined) patch.logo_url = payload.logoUrl || null;
    if (payload.color) patch.logo_color = payload.color;
    const { error } = await supabase
      .from("companies").update(patch)
      .ilike("company_name", payload.companyName);
    if (error) throw error;
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message || String(e) };
  }
}

/**
 * رفع صورة لوجو إلى Storage.
 * المسار: {user_id}/{company_id}.{ext} — متوافق مع سياسات الـ RLS في الـ schema.
 */
export async function uploadLogo({ companyName, file, color }) {
  try {
    const userId = await getCurrentUserId();
    if (!userId) return { success: false, error: "Not logged in." };

    const ALLOWED = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
    if (!ALLOWED.includes(file.type))
      return { success: false, error: "Unsupported format. Use JPG, PNG or WebP." };
    if (file.size > 3 * 1024 * 1024)
      return { success: false, error: "Image too large (max 3 MB)." };

    const { data: co, error: findErr } = await supabase
      .from("companies").select("id").ilike("company_name", companyName).maybeSingle();
    if (findErr) throw findErr;
    if (!co) return { success: false, error: "Company not found." };

    const ext = file.type.includes("png") ? "png" : file.type.includes("webp") ? "webp" : "jpg";
    const path = `${userId}/${co.id}.${ext}`;

    const { error: upErr } = await supabase.storage
      .from(LOGO_BUCKET)
      .upload(path, file, { upsert: true, contentType: file.type, cacheControl: "3600" });
    if (upErr) throw upErr;

    const { data: pub } = supabase.storage.from(LOGO_BUCKET).getPublicUrl(path);
    // cache-buster so a replaced logo shows immediately instead of the stale one
    const url = pub.publicUrl + "?v=" + Date.now();

    const patch = { logo_url: url };
    if (color) patch.logo_color = color;
    const { error: updErr } = await supabase.from("companies").update(patch).eq("id", co.id);
    if (updErr) throw updErr;

    return { success: true, url, companyName };
  } catch (e) {
    return { success: false, error: e.message || String(e) };
  }
}

/** إزالة اللوجو والرجوع لأفاتار اللون */
export async function removeLogo(companyName) {
  return saveLogo({ companyName, logoUrl: "" });
}


// ── CALENDAR LINK (بديل ربط الحدث في جوجل بالإدخال) ──────────

/**
 * يحفظ رقم حدث جوجل جوه الإدخال نفسه، عشان أي تعديل بعد كده
 * يعدّل نفس الحدث بدل ما يعمل واحد جديد.
 */
export async function setCalendarEventId({ companyName, detailId, googleEventId }) {
  try {
    const { data: existing, error: findErr } = await supabase
      .from("companies")
      .select("*")
      .ilike("company_name", companyName)
      .maybeSingle();
    if (findErr) throw findErr;
    if (!existing) return { success: false, error: "Company not found." };

    const details = Array.isArray(existing.request_details) ? [...existing.request_details] : [];
    const idx = details.findIndex((d) => d.id === detailId);
    if (idx === -1) return { success: false, error: "Entry not found." };

    details[idx] = { ...details[idx], googleEventId };
    const { error: updErr } = await supabase
      .from("companies").update({ request_details: details }).eq("id", existing.id);
    if (updErr) throw updErr;
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message || String(e) };
  }
}


// ── PROFILE (الاسم والصورة الشخصية) ──────────────────────────

const AVATAR_BUCKET = "avatars";

export async function getMyProfile() {
  const userId = await getCurrentUserId();
  if (!userId) return null;

  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, role, avatar_url")
    .eq("id", userId)
    .maybeSingle();

  /* Fall back when the avatar migration hasn't been run — the profile
     should still open so the person can at least change their name. */
  if (error) {
    const { data: basic, error: basicErr } = await supabase
      .from("profiles").select("id, full_name, role").eq("id", userId).maybeSingle();
    if (basicErr) throw basicErr;
    return basic ? { ...basic, avatar_url: null } : null;
  }
  return data;
}

export async function updateMyName(fullName) {
  try {
    const name = String(fullName || "").trim();
    if (!name) return { success: false, error: "Your name can't be empty." };
    if (name.length < 2) return { success: false, error: "That name looks too short." };

    const userId = await getCurrentUserId();
    if (!userId) return { success: false, error: "Not signed in." };

    const { error } = await supabase
      .from("profiles").update({ full_name: name }).eq("id", userId);
    if (error) throw error;

    /* Keep the auth record in step, so the name survives a fresh sign-in
       even before the profiles row is read. */
    await supabase.auth.updateUser({ data: { full_name: name } });
    return { success: true, fullName: name };
  } catch (e) {
    return { success: false, error: e.message || String(e) };
  }
}

export async function uploadMyAvatar(file) {
  try {
    const ALLOWED = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
    if (!ALLOWED.includes(file.type))
      return { success: false, error: "Use a JPG, PNG or WebP image." };
    if (file.size > 3 * 1024 * 1024)
      return { success: false, error: "That image is over 3 MB — please use a smaller file." };

    const userId = await getCurrentUserId();
    if (!userId) return { success: false, error: "Not signed in." };

    const ext = file.type.includes("png") ? "png" : file.type.includes("webp") ? "webp" : "jpg";
    const path = `${userId}/avatar.${ext}`;

    const { error: upErr } = await supabase.storage
      .from(AVATAR_BUCKET)
      .upload(path, file, { upsert: true, contentType: file.type, cacheControl: "3600" });
    if (upErr) {
      /* The commonest cause by far is the avatars bucket not existing —
         database/03_profile_avatars.sql hasn't been run. Say so, rather
         than surfacing Supabase's "Bucket not found". */
      const msg = String(upErr.message || "");
      if (/bucket/i.test(msg) || upErr.statusCode === "404") {
        return { success: false, error: "Photo storage isn't set up yet. Run database/03_profile_avatars.sql in Supabase, then try again." };
      }
      if (/row-level security|policy/i.test(msg)) {
        return { success: false, error: "Storage permissions are missing. Run database/03_profile_avatars.sql in Supabase." };
      }
      throw upErr;
    }

    const { data: pub } = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path);
    // cache-buster so a replaced photo shows immediately
    const url = pub.publicUrl + "?v=" + Date.now();

    const { error: updErr } = await supabase
      .from("profiles").update({ avatar_url: url }).eq("id", userId);
    if (updErr) {
      if (/avatar_url/.test(String(updErr.message || ""))) {
        return { success: false, error: "The avatar_url column is missing. Run database/03_profile_avatars.sql in Supabase." };
      }
      throw updErr;
    }

    return { success: true, url };
  } catch (e) {
    return { success: false, error: e.message || String(e) };
  }
}

export async function removeMyAvatar() {
  try {
    const userId = await getCurrentUserId();
    if (!userId) return { success: false, error: "Not signed in." };
    const { error } = await supabase
      .from("profiles").update({ avatar_url: null }).eq("id", userId);
    if (error) throw error;
    return { success: true };
  } catch (e) {
    return { success: false, error: e.message || String(e) };
  }
}


// ── MANAGER ANALYSIS ─────────────────────────────────────────
// تجميع عبر كل الـ Sales People. الوصول للبيانات دي محكوم بـ RLS:
// الدور اللي عليه sees_all في جدول roles هو اللي بيشوفها.

const METRIC_KEYS = ["requests", "meetings", "deals", "orientations", "eoi"];

const METRIC_DEFS = {
  requests:     { label: "Requests",     type: "request",     weight: 1 },
  meetings:     { label: "Meetings",     type: "meeting",     weight: 5 },
  deals:        { label: "Done Deals",   type: "donedeal",    weight: 10 },
  orientations: { label: "Orientations", type: "orientation", weight: 0 },
  eoi:          { label: "EOI",          type: "eoi",         weight: 1 },
};

export function managerMetricDefs() {
  return METRIC_DEFS;
}

/** هل المستخدم الحالي دوره بيشوف بيانات الجميع؟ */
export async function canSeeAll() {
  try {
    const { data, error } = await supabase.rpc("current_user_sees_all");
    if (!error && typeof data === "boolean") return data;
  } catch { /* الدالة لسه ماتعملتش — نرجع لفحص الدور مباشرة */ }

  const userId = await getCurrentUserId();
  if (!userId) return false;
  const { data } = await supabase
    .from("profiles").select("role").eq("id", userId).maybeSingle();
  return data?.role === "manager";
}

/** يقرر لو إدخال بتاريخ معيّن داخل نطاق الفلتر المختار. */
function withinPeriod(iso, f) {
  if (!iso) return false;
  const d = new Date(iso);
  if (isNaN(d)) return false;
  if (f.year && f.year !== "all" && d.getFullYear() !== Number(f.year)) return false;
  if (f.month && f.month !== "all" && d.getMonth() + 1 !== Number(f.month)) return false;
  if (f.quarter && f.quarter !== "all" && Math.floor(d.getMonth() / 3) + 1 !== Number(f.quarter)) return false;
  if (f.from && d < new Date(f.from)) return false;
  if (f.to) { const end = new Date(f.to); end.setHours(23,59,59,999); if (d > end) return false; }
  return true;
}

const monthKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

function emptyCounts() {
  return { requests: 0, meetings: 0, deals: 0, orientations: 0, eoi: 0 };
}

function typeToKey(t) {
  const map = { request:"requests", meeting:"meetings", donedeal:"deals", orientation:"orientations", eoi:"eoi" };
  return map[t] || null;
}

/**
 * كل ما تحتاجه شاشة المدير في نداء واحد:
 *   totals        — إجمالي الفريق
 *   people        — صف لكل Sales Person بأرقامه ونقاطه
 *   monthly       — نقطة لكل شهر لكل مقياس (للرسم الخطي)
 *   byPersonMonth — تفصيل الأعمدة حسب الشخص
 *   previous      — نفس الأرقام للفترة السابقة، للمقارنة
 */
export async function getManagerData(filters = {}) {
  const f = filters || {};

  const [{ data: companies, error: coErr }, { data: people, error: pErr }] = await Promise.all([
    supabase.from("companies").select("id, owner_id, company_name, request_details"),
    supabase.from("profiles").select("id, full_name, role, avatar_url"),
  ]);
  if (coErr) throw coErr;
  if (pErr) throw pErr;

  const nameOf = {};
  (people || []).forEach(p => { nameOf[p.id] = p.full_name || "Unnamed"; });

  const perPerson = {};      // ownerId -> counts + companies
  const perMonth  = {};      // "2026-03" -> counts
  const perPersonMonth = {}; // ownerId -> { "2026-03": counts }
  const totals = emptyCounts();
  const prevTotals = emptyCounts();
  const companiesOf = {};    // ownerId -> Set of company names

  /* الفترة السابقة بنفس طول الفترة الحالية، عشان المقارنة تبقى عادلة */
  const prevFilter = previousPeriod(f);
  const hasComparison = prevFilter !== null;

  /* Per-company totals matter now that a company is shared: the manager
     needs "how is Palm Hills doing overall", not "how is Omar's copy of
     Palm Hills doing". */
  const perCompany = {};
  /* Every matching entry, kept flat. The chart derives years, quarters,
     months or days from this rather than asking the server again each
     time someone drills in. */
  const timeline = [];
  /* Last-touch and lifetime counts per company, regardless of the date
     filter — an alert about silence has to look outside the window. */
  const companyPulse = {};

  (companies || []).forEach(co => {
    const details = Array.isArray(co.request_details) ? co.request_details : [];

    companyPulse[co.company_name] = { name: co.company_name, last: null, total: details.length };
    details.forEach(d => {
      const when = new Date(d.date);
      if (!isNaN(when) && (!companyPulse[co.company_name].last || when > companyPulse[co.company_name].last)) {
        companyPulse[co.company_name].last = when;
      }
    });
    perCompany[co.company_name] = perCompany[co.company_name] || {
      name: co.company_name, ...emptyCounts(), people: new Set(),
    };

    details.forEach(d => {
      const key = typeToKey(d.type);
      if (!key) return;
      /* Fall back to the company creator for entries written before the
         shared-registry migration added ownerId. */
      const owner = d.ownerId || co.owner_id;
      if (f.person && f.person !== "all" && owner !== f.person) return;
      if (f.status && f.status !== "all" && (d.status || "") !== f.status) return;

      if (withinPeriod(d.date, f)) {
        perPerson[owner] = perPerson[owner] || emptyCounts();
        perPersonMonth[owner] = perPersonMonth[owner] || {};
        companiesOf[owner] = companiesOf[owner] || new Set();

        totals[key]++;
        perPerson[owner][key]++;
        companiesOf[owner].add(co.company_name);

        const mk = monthKey(new Date(d.date));
        perMonth[mk] = perMonth[mk] || emptyCounts();
        perMonth[mk][key]++;
        perPersonMonth[owner][mk] = perPersonMonth[owner][mk] || emptyCounts();
        perPersonMonth[owner][mk][key]++;

        perCompany[co.company_name][key]++;
        perCompany[co.company_name].people.add(owner);
        timeline.push({ date: d.date, key, owner });
      } else if (prevFilter && withinPeriod(d.date, prevFilter)) {
        prevTotals[key]++;
      }
    });
  });

  const scoreOf = c =>
    c.requests * METRIC_DEFS.requests.weight +
    c.meetings * METRIC_DEFS.meetings.weight +
    c.deals    * METRIC_DEFS.deals.weight +
    c.eoi      * METRIC_DEFS.eoi.weight;

  const rows = Object.entries(perPerson).map(([id, c]) => ({
    id,
    name: nameOf[id] || "Unknown",
    ...c,
    companies: companiesOf[id]?.size || 0,
    score: scoreOf(c),
    conversion: c.requests > 0 ? +((c.deals / c.requests) * 100).toFixed(1) : 0,
    meetingRate: c.requests > 0 ? +((c.meetings / c.requests) * 100).toFixed(1) : 0,
  })).sort((a, b) => b.score - a.score);

  /* الحصة من نقاط الفريق — الأساس اللي بيتقاس عليه الأداء */
  const teamScore = rows.reduce((s, r) => s + r.score, 0);
  rows.forEach(r => { r.share = teamScore > 0 ? +((r.score / teamScore) * 100).toFixed(1) : 0; });

  const months = Object.keys(perMonth).sort();

  return {
    totals: { ...totals, score: scoreOf(totals), companies: new Set(
      (companies || []).map(c => c.company_name)).size },
    /* null, not zeroes — "no previous period" and "a previous period with
       no activity" are different things, and only one of them supports a
       percentage. */
    previous: hasComparison ? { ...prevTotals, score: scoreOf(prevTotals) } : null,
    people: rows,
    months,
    monthly: months.map(m => ({ month: m, ...perMonth[m] })),
    byPersonMonth: rows.map(r => ({
      id: r.id,
      name: r.name,
      months: months.map(m => perPersonMonth[r.id]?.[m] || emptyCounts()),
    })),
    timeline,
    alerts: buildAlerts(perCompany, companyPulse, rows, perPersonMonth, nameOf),
    roster: (people || []).map(p => ({ id: p.id, name: p.full_name, role: p.role })),
    companies_detail: Object.values(perCompany)
      .map(c => ({
        name: c.name,
        requests: c.requests, meetings: c.meetings, deals: c.deals,
        orientations: c.orientations, eoi: c.eoi,
        contributors: c.people.size,
        score: scoreOf(c),
      }))
      .filter(c => c.score > 0)
      .sort((a, b) => b.score - a.score),
  };
}

/** يبني نطاق الفترة السابقة بنفس الطول، للمقارنة. */
function previousPeriod(f) {
  if (f.from && f.to) {
    const from = new Date(f.from), to = new Date(f.to);
    const span = to - from;
    return { from: new Date(from - span - 86400000).toISOString(),
             to:   new Date(from - 86400000).toISOString(),
             status: f.status, person: f.person };
  }
  if (f.month && f.month !== "all" && f.year && f.year !== "all") {
    const m = Number(f.month), y = Number(f.year);
    const pm = m === 1 ? 12 : m - 1;
    const py = m === 1 ? y - 1 : y;
    return { year: String(py), month: String(pm), status: f.status, person: f.person };
  }
  if (f.year && f.year !== "all") {
    return { year: String(Number(f.year) - 1), quarter: f.quarter, status: f.status, person: f.person };
  }
  return null;   // "كل الفترات" مالهاش فترة سابقة تقارن بيها
}


/* ── ALERTS ───────────────────────────────────────────────────
   What the numbers imply, rather than the numbers themselves. Each
   alert names a company or a person and says why it is on the list, so
   a manager can act without reading a table first. */
function buildAlerts(perCompany, pulse, people, perPersonMonth, nameOf) {
  const out = [];
  const now = Date.now();
  const DAY = 86400000;

  // 1 · volume with nothing closed
  Object.values(perCompany).forEach((c) => {
    const activity = c.requests + c.meetings + c.eoi;
    if (activity >= 5 && c.deals === 0) {
      out.push({
        kind: "stalled",
        severity: activity >= 12 ? "high" : "mid",
        subject: c.name,
        reason: `${activity} touches, nothing closed`,
        metric: activity,
      });
    }
  });

  // 2 · gone quiet
  Object.values(pulse).forEach((c) => {
    if (!c.last || c.total === 0) return;
    const days = Math.floor((now - c.last.getTime()) / DAY);
    if (days >= 30) {
      out.push({
        kind: "quiet",
        severity: days >= 60 ? "high" : "mid",
        subject: c.name,
        reason: `no activity for ${days} days`,
        metric: days,
      });
    }
  });

  // 3 · a person whose month has dropped sharply
  const months = Object.values(perPersonMonth).flatMap((m) => Object.keys(m));
  const sorted = [...new Set(months)].sort();
  if (sorted.length >= 2) {
    const thisM = sorted[sorted.length - 1];
    const lastM = sorted[sorted.length - 2];
    Object.entries(perPersonMonth).forEach(([id, byMonth]) => {
      const a = byMonth[lastM], b = byMonth[thisM];
      if (!a || !b) return;
      const sum = (o) => o.requests + o.meetings + o.deals + o.orientations + o.eoi;
      const before = sum(a), after = sum(b);
      if (before >= 6 && after < before * 0.6) {
        out.push({
          kind: "slowing",
          severity: after < before * 0.35 ? "high" : "mid",
          subject: nameOf[id] || "Unknown",
          reason: `activity down from ${before} to ${after} this month`,
          metric: before - after,
        });
      }
    });
  }

  // 4 · carrying volume but converting poorly
  people.forEach((p) => {
    if (p.requests >= 10 && p.conversion < 10) {
      out.push({
        kind: "conversion",
        severity: p.conversion === 0 ? "high" : "mid",
        subject: p.name,
        reason: `${p.requests} requests at ${p.conversion}% conversion`,
        metric: p.requests,
      });
    }
  });

  const rank = { high: 0, mid: 1 };
  return out
    .sort((a, b) => rank[a.severity] - rank[b.severity] || b.metric - a.metric)
    .slice(0, 12);
}
