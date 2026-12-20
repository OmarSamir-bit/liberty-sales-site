// ============================================================
// LIBERTY CRM — charts
// Hand-drawn SVG rather than a charting library: it keeps the
// exact palette and stroke weights of the rest of the app, adds
// no dependency, and stays legible on a dark surface.
// ============================================================

import { esc } from "./ui.js";

/* Champagne first, then the status hues already in the system. No new
   colours enter here. */
export const SERIES_COLORS = [
  "#C9A961", "#86BC94", "#8CB0BD", "#D9B36C", "#E0C88A",
  "#7FA3B0", "#B08C5A", "#9BC4A6", "#A8917A", "#6E8F7C",
];

const MONTH_SHORT = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
export function monthLabel(key){
  const [y, m] = String(key).split("-");
  return `${MONTH_SHORT[Number(m) - 1]} ${String(y).slice(2)}`;
}

/** A smooth path through the points that never overshoots them. */
export function smoothPath(pts){
  const n = pts.length;
  if (n === 0) return "";
  if (n === 1) return `M${pts[0][0]},${pts[0][1]}`;
  if (n === 2) return `M${pts[0][0]},${pts[0][1]} L${pts[1][0]},${pts[1][1]}`;

  const dx = [], dy = [], m = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(pts[i + 1][0] - pts[i][0]);
    dy.push(pts[i + 1][1] - pts[i][1]);
    m.push(dy[i] / (dx[i] || 1));
  }

  /* Tangents: averaged where the slope keeps its sign, flat at a peak
     or a trough — that flatness is what stops the overshoot. */
  const t = [m[0]];
  for (let i = 1; i < n - 1; i++) {
    t.push(m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2);
  }
  t.push(m[n - 2]);

  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i];
    const h = a * a + b * b;
    if (h > 9) {
      const k = 3 / Math.sqrt(h);
      t[i] = k * a * m[i];
      t[i + 1] = k * b * m[i];
    }
  }

  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    const c1x = pts[i][0] + h,     c1y = pts[i][1] + t[i] * h;
    const c2x = pts[i + 1][0] - h, c2y = pts[i + 1][1] - t[i + 1] * h;
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${pts[i + 1][0].toFixed(1)},${pts[i + 1][1].toFixed(1)}`;
  }
  return d;
}

/** Rounds an axis maximum up to something a person would choose. */
function niceMax(v){
  if (v <= 5) return 5;
  const mag = Math.pow(10, Math.floor(Math.log10(v)));
  const step = v / mag <= 2 ? 0.5 : v / mag <= 5 ? 1 : 2;
  return Math.ceil(v / (step * mag)) * step * mag;
}

function gridAndAxis(max, W, H, P, months, ink){
  const axisInk = ink || "rgba(242,238,228,.34)";
  const gridInk = ink ? "rgba(0,0,0,.10)" : "rgba(255,255,255,.055)";
  const lines = 4;
  let g = "";
  for (let i = 0; i <= lines; i++) {
    const y = P.t + ((H - P.t - P.b) * i) / lines;
    const val = Math.round(max - (max * i) / lines);
    g += `<line x1="${P.l}" y1="${y}" x2="${W - P.r}" y2="${y}"
            stroke="${gridInk}" stroke-width="1"/>
          <text x="${P.l - 10}" y="${y + 3.5}" text-anchor="end"
            fill="${axisInk}" font-size="9"
            font-family="Manrope,sans-serif">${val}</text>`;
  }
  const step = months.length > 1 ? (W - P.l - P.r) / (months.length - 1) : 0;
  /* Thin the labels when there are more buckets than will fit — a day
     view of a month would otherwise print 31 overlapping dates. */
  const every = Math.max(1, Math.ceil(months.length / 14));
  months.forEach((m, i) => {
    if (i % every !== 0 && i !== months.length - 1) return;
    const x = months.length > 1 ? P.l + step * i : (W - P.r + P.l) / 2;
    g += `<text x="${x}" y="${H - P.b + 16}" text-anchor="middle"
            fill="${axisInk}" font-size="8.5"
            font-family="Manrope,sans-serif">${esc(m)}</text>`;
  });
  return g;
}

/**
 * Month-over-month line chart — one line per metric.
 * series: [{ key, label, values:[…], color }]
 */
export function lineChart({ months, series, width = 860, height = 300, axisInk = null, labels = null, interactive = false }){
  if (!months?.length) return emptyChart("No activity in this period");

  const W = width, H = height;
  const P = { t: 14, r: 16, b: 30, l: 40 };
  const max = niceMax(Math.max(1, ...series.flatMap(s => s.values)));
  const stepX = months.length > 1 ? (W - P.l - P.r) / (months.length - 1) : 0;
  const yOf = v => P.t + (H - P.t - P.b) * (1 - v / max);
  const xOf = i => months.length > 1 ? P.l + stepX * i : (W - P.r + P.l) / 2;
  const dotEdge = axisInk ? "#F6F2E8" : "#08170F";
  const axisLabels = labels || months;

  const paths = series.map((s, si) => {
    const d = smoothPath(s.values.map((v, i) => [xOf(i), yOf(v)]));
    const dots = interactive ? "" : s.values.map((v, i) => `
      <circle class="pt" cx="${xOf(i).toFixed(1)}" cy="${yOf(v).toFixed(1)}" r="2.5"
              fill="${s.color}" stroke="${dotEdge}" stroke-width="1.4">
        <title>${esc(s.label)} · ${esc(axisLabels[i])} · ${v}</title>
      </circle>`).join("");
    const base = H - P.b;
    const area = si === 0 && s.values.length > 1
      ? `<path d="${d} L${xOf(s.values.length - 1).toFixed(1)},${base} L${xOf(0).toFixed(1)},${base} Z"
           fill="url(#fade-${si})" stroke="none" style="animation:fadeArea .9s ease-out .3s backwards"/>`
      : "";
    return `<g class="ser" data-k="${esc(s.key)}">
        ${area}
        <path d="${d}" fill="none" stroke="${s.color}" stroke-width="1.8"
              stroke-linejoin="round" stroke-linecap="round"
              style="stroke-dasharray:1400;stroke-dashoffset:1400;
                     animation:drawLine 1s cubic-bezier(.22,.61,.36,1) ${si * 80}ms forwards"/>
        ${dots}
      </g>`;
  }).join("");

  /* An interactive chart carries a crosshair and one marker per series,
     both hidden until the pointer arrives. Positions are resolved by the
     script that attaches to it, so the markup stays static. */
  const overlay = interactive ? `
    <g class="xhair" style="opacity:0">
      <line class="xh-line" y1="${P.t}" y2="${H - P.b}"
            stroke="${axisInk ? "rgba(0,0,0,.28)" : "rgba(201,169,97,.5)"}"
            stroke-width="1" stroke-dasharray="3 3"/>
      ${series.map(s => `<circle class="xh-dot" data-k="${esc(s.key)}" r="3.5"
          fill="${s.color}" stroke="${dotEdge}" stroke-width="1.6"/>`).join("")}
    </g>
    <rect class="hit" x="${P.l}" y="${P.t}" width="${W - P.l - P.r}" height="${H - P.t - P.b}"
          fill="transparent" style="cursor:crosshair"/>` : "";

  const geom = interactive
    ? ` data-p="${P.l},${P.t},${P.r},${P.b}" data-max="${max}" data-n="${months.length}"`
    : "";

  const lead = series[0]?.color || "#C9A961";
  return `<svg class="chart${interactive ? " live" : ""}" viewBox="0 0 ${W} ${H}"
    preserveAspectRatio="xMidYMid meet" role="img"${geom}>
    <defs>
      <linearGradient id="fade-0" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${lead}" stop-opacity="${axisInk ? ".16" : ".22"}"/>
        <stop offset="100%" stop-color="${lead}" stop-opacity="0"/>
      </linearGradient>
    </defs>
    ${gridAndAxis(max, W, H, P, axisLabels, axisInk)}
    ${paths}
    ${overlay}
  </svg>`;
}

export function columnChart({ months, people, width = 860, height = 280, labels = null }){
  if (!months?.length || !people?.length) return emptyChart("No activity in this period");

  const W = width, H = height;
  const P = { t: 16, r: 18, b: 34, l: 42 };
  const max = niceMax(Math.max(1, ...people.flatMap(p => p.values)));
  const plotW = W - P.l - P.r;
  const slot = plotW / months.length;
  const groupPad = Math.min(10, slot * 0.18);
  const barW = Math.max(3, (slot - groupPad * 2) / people.length - 2);
  const yOf = v => P.t + (H - P.t - P.b) * (1 - v / max);
  const base = H - P.b;

  let bars = "";
  months.forEach((m, mi) => {
    people.forEach((p, pi) => {
      const v = p.values[mi] || 0;
      if (!v) return;
      const x = P.l + slot * mi + groupPad + pi * (barW + 2);
      const y = yOf(v);
      const lab = (labels || months.map(monthLabel))[mi];
      bars += `<rect class="bar" x="${x.toFixed(1)}" y="${y.toFixed(1)}"
          width="${barW.toFixed(1)}" height="${(base - y).toFixed(1)}"
          fill="${p.color}" opacity=".88"
          style="transform-origin:${x.toFixed(1)}px ${base}px;
                 animation:growBar .6s cubic-bezier(.22,.61,.36,1) ${mi * 40 + pi * 25}ms backwards">
          <title>${esc(p.name)} · ${esc(lab)} · ${v}</title>
        </rect>`;
    });
  });

  const axis = (() => {
    const lines = 4;
    let g = "";
    for (let i = 0; i <= lines; i++) {
      const y = P.t + ((H - P.t - P.b) * i) / lines;
      const val = Math.round(max - (max * i) / lines);
      g += `<line x1="${P.l}" y1="${y}" x2="${W - P.r}" y2="${y}"
              stroke="rgba(255,255,255,.055)"/>
            <text x="${P.l - 10}" y="${y + 3.5}" text-anchor="end"
              fill="rgba(242,238,228,.34)" font-size="9"
              font-family="Manrope,sans-serif">${val}</text>`;
    }
    /* Thin the labels so a day-level view doesn't print 31 overlapping
       dates along the axis. */
    const axisLabels = labels || months.map(monthLabel);
    const every = Math.max(1, Math.ceil(months.length / 12));
    months.forEach((m, i) => {
      if (i % every !== 0 && i !== months.length - 1) return;
      g += `<text x="${(P.l + slot * i + slot / 2).toFixed(1)}" y="${H - P.b + 16}"
              text-anchor="middle" fill="rgba(242,238,228,.34)" font-size="8.5"
              font-family="Manrope,sans-serif">${esc(axisLabels[i])}</text>`;
    });
    return g;
  })();

  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img">
    ${axis}${bars}
  </svg>`;
}

export function legend(items){
  return `<div class="legend-row">${items.map(i => `
    <span class="lg"><span class="sw" style="background:${i.color}"></span>${esc(i.label)}</span>
  `).join("")}</div>`;
}

function emptyChart(msg){
  return `<div class="chart-empty">${esc(msg)}</div>`;
}

/** "+18%" against the previous period — the judgement, not just the number. */
export function delta(now, before){
  if (before === 0) return now > 0 ? { text: "New", dir: "up" } : { text: "—", dir: "flat" };
  const pct = ((now - before) / before) * 100;
  const rounded = Math.abs(pct) < 0.5 ? 0 : Math.round(pct);
  return {
    text: (rounded > 0 ? "+" : "") + rounded + "%",
    dir: rounded > 0 ? "up" : rounded < 0 ? "down" : "flat",
  };
}


// ── interaction ─────────────────────────────────────────────
// Attaches pointer tracking to a chart rendered with interactive:true.
// The nearest bucket wins, so the crosshair snaps rather than drifting
// between points — a value that lands between two dates is meaningless.

export function attachChartCursor(svg, { keys, labels, series, onPick, tip }){
  if (!svg || !svg.classList.contains("live")) return;

  const [pl, pt, pr, pb] = (svg.dataset.p || "40,14,16,30").split(",").map(Number);
  const max = Number(svg.dataset.max) || 1;
  const n = Number(svg.dataset.n) || keys.length;
  const vb = svg.viewBox.baseVal;
  const W = vb.width, H = vb.height;

  const hair = svg.querySelector(".xhair");
  const line = svg.querySelector(".xh-line");
  const dots = [...svg.querySelectorAll(".xh-dot")];
  const hit = svg.querySelector(".hit");
  if (!hit) return;

  const stepX = n > 1 ? (W - pl - pr) / (n - 1) : 0;
  const xOf = i => n > 1 ? pl + stepX * i : (W - pr + pl) / 2;
  const yOf = v => pt + (H - pt - pb) * (1 - v / max);

  let active = -1;

  /* The pointer arrives in screen pixels; the chart thinks in viewBox
     units. Converting keeps the crosshair aligned at any width. */
  const toViewBox = clientX => {
    const r = svg.getBoundingClientRect();
    return ((clientX - r.left) / r.width) * W;
  };

  function show(i){
    if (i === active) return;
    active = i;
    hair.style.opacity = "1";
    const x = xOf(i);
    line.setAttribute("x1", x);
    line.setAttribute("x2", x);
    dots.forEach(dot => {
      const s = series.find(s => s.key === dot.dataset.k);
      const v = s ? (s.values[i] || 0) : 0;
      dot.setAttribute("cx", x);
      dot.setAttribute("cy", yOf(v));
    });
    if (tip) paintTip(tip, svg, x, i, labels[i], series);
  }

  function hide(){
    active = -1;
    hair.style.opacity = "0";
    if (tip) tip.classList.remove("on");
  }

  hit.addEventListener("pointermove", e => {
    const x = toViewBox(e.clientX);
    const i = Math.max(0, Math.min(n - 1, Math.round((x - pl) / (stepX || 1))));
    show(i);
  });
  hit.addEventListener("pointerleave", hide);
  hit.addEventListener("pointerdown", e => {
    const x = toViewBox(e.clientX);
    const i = Math.max(0, Math.min(n - 1, Math.round((x - pl) / (stepX || 1))));
    onPick?.(keys[i], i);
  });
}

function paintTip(tip, svg, xInVb, i, label, series){
  const r = svg.getBoundingClientRect();
  const vb = svg.viewBox.baseVal;
  const px = r.left + (xInVb / vb.width) * r.width;

  tip.innerHTML = `
    <div class="tip-h">${esc(label)}</div>
    ${series.map(s => `
      <div class="tip-r">
        <span class="sw" style="background:${s.color}"></span>
        <span class="nm">${esc(s.label)}</span>
        <span class="v">${s.values[i] || 0}</span>
      </div>`).join("")}`;
  tip.classList.add("on");

  /* Keep the card inside the viewport — near the right edge it flips to
     the other side of the cursor rather than being clipped. */
  const w = tip.offsetWidth || 150;
  const flip = px + w + 18 > window.innerWidth;
  tip.style.left = (flip ? px - w - 14 : px + 14) + "px";
  tip.style.top = (r.top + 14) + "px";
}
