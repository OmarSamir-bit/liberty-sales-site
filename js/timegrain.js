// ============================================================
// LIBERTY CRM — time grain
// Turns the flat timeline into buckets at whichever level the person
// is looking: years, quarters, months or days. Drilling in narrows the
// window rather than fetching again.
// ============================================================

const MONTH_SHORT = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const MONTH_LONG  = ["January","February","March","April","May","June",
                     "July","August","September","October","November","December"];

export const GRAINS = ["year", "quarter", "month", "day"];

/** The level you land on when you click a bucket at this level. */
export const NEXT_GRAIN = { year:"quarter", quarter:"month", month:"day", day:null };

const pad = n => String(n).padStart(2, "0");

/** A stable key for the bucket a date falls into, at a given grain. */
export function bucketKey(date, grain){
  const d = new Date(date);
  switch (grain) {
    case "year":    return `${d.getFullYear()}`;
    case "quarter": return `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`;
    case "month":   return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
    default:        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
}

/** How a bucket reads on an axis — short enough not to collide. */
export function bucketLabel(key, grain){
  const parts = String(key).split("-");
  switch (grain) {
    case "year":    return key;
    case "quarter": return `${parts[1]} ${parts[0].slice(2)}`;
    case "month":   return `${MONTH_SHORT[Number(parts[1]) - 1]} ${parts[0].slice(2)}`;
    default:        return String(Number(parts[2]));
  }
}

/** The same bucket, spelled out — for a tooltip or a breadcrumb. */
export function bucketTitle(key, grain){
  const parts = String(key).split("-");
  switch (grain) {
    case "year":    return key;
    case "quarter": return `${parts[1]} ${parts[0]}`;
    case "month":   return `${MONTH_LONG[Number(parts[1]) - 1]} ${parts[0]}`;
    default:        return `${Number(parts[2])} ${MONTH_SHORT[Number(parts[1]) - 1]} ${parts[0]}`;
  }
}

/** Does this date sit inside the bucket that was drilled into? */
function withinScope(date, scope){
  if (!scope) return true;
  return bucketKey(date, scope.grain) === scope.key;
}

/**
 * Buckets the timeline at `grain`, limited to `scope` (the bucket the
 * person drilled into, or null for everything).
 * Returns { keys, byKey, byOwner } ready for the charts.
 */
export function bucketize(timeline, grain, scope, metricKeys, owners){
  const byKey = {};
  const byOwner = {};

  (timeline || []).forEach(e => {
    if (!withinScope(e.date, scope)) return;
    const k = bucketKey(e.date, grain);

    byKey[k] = byKey[k] || blank(metricKeys);
    byKey[k][e.key] = (byKey[k][e.key] || 0) + 1;

    byOwner[e.owner] = byOwner[e.owner] || {};
    byOwner[e.owner][k] = byOwner[e.owner][k] || blank(metricKeys);
    byOwner[e.owner][k][e.key] = (byOwner[e.owner][k][e.key] || 0) + 1;
  });

  /* Days need every date present, even empty ones, or the line lies
     about the shape of the month. */
  const keys = grain === "day" && scope
    ? allDaysOf(scope)
    : Object.keys(byKey).sort();

  keys.forEach(k => { byKey[k] = byKey[k] || blank(metricKeys); });

  return { keys, byKey, byOwner };
}

function blank(metricKeys){
  const o = {};
  (metricKeys || []).forEach(k => { o[k] = 0; });
  return o;
}

function allDaysOf(scope){
  if (scope.grain !== "month") return [];
  const [y, m] = scope.key.split("-").map(Number);
  const last = new Date(y, m, 0).getDate();
  return Array.from({ length:last }, (_, i) => `${y}-${pad(m)}-${pad(i + 1)}`);
}

/**
 * The trail of buckets drilled through, for the breadcrumb.
 * path is an array of { grain, key }.
 */
export function crumbs(path){
  return [{ grain:null, key:null, label:"All time" }].concat(
    path.map(p => ({ ...p, label: bucketTitle(p.key, p.grain) }))
  );
}

/** Where a click on a bucket takes you — or null if it's as deep as it goes. */
export function drillTarget(grain, key){
  const next = NEXT_GRAIN[grain];
  return next ? { grain, key, next } : null;
}
