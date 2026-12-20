// ============================================================
// LIBERTY — calendar
// Turns a scheduled entry into a calendar event that reads like a
// proper business appointment: a clear title, the purpose, the
// details that matter, a short preparation list, and a link straight
// back to the company's record. No OAuth, no server — a Google
// Calendar template link, plus an .ics for anything else.
// ============================================================

import { TYPE_LABEL } from "./ui.js";

/** When an entry has a day but no time, it's held at 10:00 and marked
    "to be confirmed" rather than placed at midnight. */
const DEFAULT_HOUR = 10;

/* What each kind of entry is, as it should appear in a calendar. */
const KIND = {
  meeting: {
    title: "Client Meeting",
    minutes: 60,
    purpose: "Review the account's pipeline and agree on clear next steps.",
    prep: [
      "Review the account's latest requests and EOIs in Liberty",
      "Bring the current price list and payment plans",
      "Leave with an agreed next step and a follow-up date",
    ],
  },
  orientation: {
    title: "Project Orientation",
    minutes: 90,
    purpose: "Walk the broker's team through the project: availability, pricing and payment plans.",
    prep: [
      "Confirm the number of attendees the day before",
      "Prepare brochures, current availability and payment plans",
      "Record attendance and feedback in Liberty afterwards",
    ],
  },
  request: {
    title: "Request Follow-up",
    minutes: 30,
    purpose: "Follow up on the open request and move it toward a meeting.",
    prep: [
      "Check the request details and the client's budget",
      "Shortlist the units that match",
      "Book a meeting, or log the outcome in Liberty",
    ],
  },
  eoi: {
    title: "EOI Follow-up",
    minutes: 30,
    purpose: "Confirm the client's interest and agree the reservation steps.",
    prep: [
      "Confirm the preferred unit and budget",
      "Share the reservation steps and the documents required",
      "Log the outcome in Liberty",
    ],
  },
  donedeal: {
    title: "Deal Closing",
    minutes: 60,
    purpose: "Complete the paperwork for the agreed deal.",
    prep: [
      "Prepare the contract and the payment schedule",
      "Confirm who signs and what they need to bring",
      "Mark the deal complete in Liberty",
    ],
  },
};
const kindOf = entry => KIND[entry?.type] || {
  title: TYPE_LABEL[entry?.type] || "Appointment", minutes: 60, purpose: "", prep: [],
};

const STATUS = { "pending":"Pending", "done":"Done", "no answer":"No answer", "lost to sales":"Lost to sales" };

/* ── when ──────────────────────────────────────────────── */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const UTC_MIDNIGHT = /T00:00(:00(\.0+)?)?(Z|\+00:00)$/;

/* A day recorded without a time arrives in one of three shapes: a bare
   "2026-10-08" from the meeting date picker, local midnight, or UTC
   midnight from older records. None of them is a real time — read
   naively, the first and last land at 03:00 in Cairo. All three become
   that day at 10:00, flagged as unconfirmed. */
function parseWhen(raw){
  if (!raw) return null;
  const str = String(raw);
  if (DATE_ONLY.test(str)) {
    const [y, m, d] = str.split("-").map(Number);
    return { date: new Date(y, m - 1, d, DEFAULT_HOUR, 0, 0, 0), bare: true };
  }
  const d = new Date(raw);
  if (isNaN(d)) return null;
  if (UTC_MIDNIGHT.test(str)) {
    return { date: new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), DEFAULT_HOUR, 0, 0, 0), bare: true };
  }
  if (d.getHours() === 0 && d.getMinutes() === 0) {
    d.setHours(DEFAULT_HOUR, 0, 0, 0);
    return { date: d, bare: true };
  }
  return { date: d, bare: false };
}

/** Start and end for an entry, whatever shape its date is in. */
export function slotFor(entry){
  const when = parseWhen(entry?.scheduleDate || entry?.meetingDate);
  if (!when) return null;
  const minutes = entry.durationMinutes || kindOf(entry).minutes || 60;
  const end = new Date(when.date.getTime() + minutes * 60000);
  return { start: when.date, end, assumedTime: when.bare, minutes };
}

/** Calendar-format timestamps: 20260915T080000Z */
const stampUTC = d => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/* ── a link back to the record ─────────────────────────── */
/** The app's own address with the company pre-selected; opening it lands
    on that company's In-Depth record (via sign-in if needed). */
export function appLinkFor(company){
  try {
    if (!/^https?:$/.test(location.protocol)) return "";
    const dir = location.pathname.replace(/[^/]*$/, "");
    return `${location.origin}${dir}index.html?company=${encodeURIComponent(company)}`;
  } catch { return ""; }
}

/* ── content ───────────────────────────────────────────── */
/** "Palm Hills · Client Meeting" — the company first, so it's the part
    that survives a narrow calendar cell. */
export function eventTitle(entry, company){
  const k = kindOf(entry);
  return `${company} · ${k.title}${entry.team ? ` (${entry.team})` : ""}`;
}

/* Everything the description says, as structured parts; rendered as
   light HTML for Google and as plain text for .ics. */
function contentFor(entry, company, ctx = {}){
  const k = kindOf(entry);
  const slot = slotFor(entry);
  /* The company is already in the title and the location has its own
     field in every calendar, so neither is repeated here. */
  const details = [
    ["Key account", ctx.keyAccount],
    ["Team", entry.team],
    ["Status", STATUS[entry.status] || entry.status],
    ["Account owner", ctx.owner],
  ].filter(([, v]) => v && String(v).trim());
  return {
    heading: k.title,
    purpose: k.purpose,
    details,
    timeNote: slot?.assumedTime
      ? `Time to be confirmed. Held at ${String(DEFAULT_HOUR).padStart(2, "0")}:00 as a placeholder.`
      : "",
    notes: (entry.notes || "").trim(),
    prep: k.prep,
    link: ctx.link === undefined ? appLinkFor(company) : ctx.link,
  };
}

const escHtml = s => String(s ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/* Google renders a small set of HTML in descriptions. Line breaks are
   written as <br> only: a raw newline next to a tag is shown as an
   extra blank line, which makes the event look sloppy. */
function descriptionHtml(entry, company, ctx){
  const c = contentFor(entry, company, ctx);
  const out = [];
  out.push(`<b>${escHtml(c.heading)}</b> with <b>${escHtml(company)}</b>`);
  if (c.purpose) out.push(`<br><i>${escHtml(c.purpose)}</i>`);
  if (c.timeNote) out.push(`<br><br><b>${escHtml(c.timeNote)}</b>`);
  if (c.details.length) {
    out.push(`<br><br><b>Details</b>`);
    c.details.forEach(([label, value]) => out.push(`<br>${escHtml(label)}: ${escHtml(value)}`));
  }
  if (c.notes) out.push(`<br><br><b>Notes</b><br>${escHtml(c.notes).replace(/\r?\n/g, "<br>")}`);
  if (c.prep.length) {
    out.push(`<br><br><b>Preparation</b>`);
    c.prep.forEach(p => out.push(`<br>• ${escHtml(p)}`));
  }
  if (c.link) out.push(`<br><br><a href="${escHtml(c.link)}">Open ${escHtml(company)} in Liberty</a>`);
  out.push(`<br><br>Liberty Developments · Sales &amp; Management`);
  return out.join("");
}

function descriptionText(entry, company, ctx){
  const c = contentFor(entry, company, ctx);
  const out = [`${c.heading} with ${company}`];
  if (c.purpose) out.push(c.purpose);
  if (c.timeNote) out.push("", c.timeNote);
  if (c.details.length) {
    out.push("", "DETAILS");
    c.details.forEach(([label, value]) => out.push(`${label}: ${value}`));
  }
  if (c.notes) out.push("", "NOTES", c.notes);
  if (c.prep.length) {
    out.push("", "PREPARATION");
    c.prep.forEach(p => out.push(`• ${p}`));
  }
  if (c.link) out.push("", `Open in Liberty: ${c.link}`);
  out.push("", "Liberty Developments · Sales & Management");
  return out.join("\n");
}

/* ── Google Calendar template link ─────────────────────── */
/* Opens Google Calendar with everything filled in; the person presses
   Save. Nothing is granted, nothing is stored.
   ctx (optional): { owner, keyAccount, link } */
export function googleCalendarUrl(entry, company, ctx = {}){
  const slot = slotFor(entry);
  if (!slot) return null;
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: eventTitle(entry, company),
    dates: `${stampUTC(slot.start)}/${stampUTC(slot.end)}`,
    details: descriptionHtml(entry, company, ctx),
  });
  if (entry.location) q.set("location", entry.location);
  q.set("crm", "BUSY");
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

/* ── .ics ──────────────────────────────────────────────── */
/* Outlook, Apple Calendar and anything else. RFC 5545 wants CRLF
   line endings and folded lines; both are handled here. */
function escapeICS(s){
  return String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;")
    .replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}
function fold(line){
  if (line.length <= 74) return line;
  const out = [line.slice(0, 74)];
  let rest = line.slice(74);
  while (rest.length > 73) { out.push(" " + rest.slice(0, 73)); rest = rest.slice(73); }
  if (rest) out.push(" " + rest);
  return out.join("\r\n");
}

export function icsFor(entry, company, ctx = {}){
  const slot = slotFor(entry);
  if (!slot) return null;
  const uid = `${entry.id || Date.now()}@liberty-sales`;
  const rows = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Liberty Developments//Sales & Management//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${stampUTC(new Date())}`,
    `DTSTART:${stampUTC(slot.start)}`,
    `DTEND:${stampUTC(slot.end)}`,
    `SUMMARY:${escapeICS(eventTitle(entry, company))}`,
    `DESCRIPTION:${escapeICS(descriptionText(entry, company, ctx))}`,
  ];
  if (entry.location) rows.push(`LOCATION:${escapeICS(entry.location)}`);
  const link = ctx.link === undefined ? appLinkFor(company) : ctx.link;
  if (link) rows.push(`URL:${link}`);
  rows.push(
    "BEGIN:VALARM",
    "TRIGGER:-PT30M",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeICS(eventTitle(entry, company))}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  );
  return rows.map(fold).join("\r\n");
}

export function downloadICS(entry, company, ctx = {}){
  const body = icsFor(entry, company, ctx);
  if (!body) return false;
  const blob = new Blob([body], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${company.replace(/[^\w\s-]/g, "")} - ${kindOf(entry).title}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

/** True when this entry has something a calendar could hold. */
export const isSchedulable = e => Boolean(e.scheduleDate || e.meetingDate);


// ── "did this change since I added it?" tracking ──────────────
// No account needed: the browser remembers, per entry, what schedule
// it last saw when the person clicked a calendar button. If the entry
// changes afterwards, that's flagged so the stale calendar event
// doesn't go unnoticed.

const STORE_KEY = "liberty_cal_marks";

function readMarks(){
  try { return JSON.parse(localStorage.getItem(STORE_KEY) || "{}"); }
  catch { return {}; }
}
function writeMarks(marks){
  try { localStorage.setItem(STORE_KEY, JSON.stringify(marks)); } catch {}
}

/** Call this right after the person opens the Google link or downloads the .ics. */
export function markAddedToCalendar(entry){
  const marks = readMarks();
  marks[entry.id] = entry.scheduleDate || entry.meetingDate || null;
  writeMarks(marks);
}

/**
 * Returns:
 *   "new"      — never added to a calendar from this browser
 *   "current"  — added, and nothing has changed since
 *   "stale"    — added, but the date/time has since changed
 */
export function calendarMarkState(entry){
  const marks = readMarks();
  if (!(entry.id in marks)) return "new";
  const now = entry.scheduleDate || entry.meetingDate || null;
  return marks[entry.id] === now ? "current" : "stale";
}
