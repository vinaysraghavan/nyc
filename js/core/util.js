// Small shared helpers. No DOM access at import time, so tests can load this anywhere.

/** Build an element. Strings become text nodes, so data can never inject markup. */
export function h(tag, props = {}, ...kids) {
  const svg = ['svg', 'g', 'path', 'rect', 'circle', 'line', 'polyline', 'text', 'title'].includes(tag);
  const el = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'c') el.style.setProperty('--c', v);
    else if (k === 'style') el.style.cssText = v;
    else if (k in el && !svg && ['value', 'checked', 'hidden', 'disabled'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter(k => k != null && k !== false));
  return el;
}

export const fmt = {
  int: n => Math.round(n).toLocaleString('en-US'),
  usd: n => n >= 200000 ? '$200,000+' : '$' + Math.round(n).toLocaleString('en-US'),
  usdShort: n => n >= 1000 ? `$${Math.round(n / 1000)}k` : `$${Math.round(n)}`,
  pct: n => `${Math.round(n)}%`,
  one: n => (Math.round(n * 10) / 10).toLocaleString('en-US'),
  short: n => n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(n < 10000 ? 1 : 0)}k` : `${Math.round(n)}`,
  hour: v => `${(v % 12) || 12} ${v % 24 < 12 ? 'am' : 'pm'}`,
  miles: m => m < 161 ? `${Math.round(m * 3.281 / 50) * 50} ft` : `${(m / 1609.34).toFixed(1)} mi`,
};

export function quantile(sorted, q) {
  const p = (sorted.length - 1) * q, i = Math.floor(p);
  return sorted[i] + ((sorted[i + 1] ?? sorted[i]) - sorted[i]) * (p - i);
}

/** Round to two significant digits so legends read as plain numbers. */
export function nice(n) {
  if (!n) return 0;
  const m = 10 ** (Math.floor(Math.log10(Math.abs(n))) - 1);
  return +(Math.round(n / m) * m).toPrecision(12);
}

/** Class breaks with roughly equal membership, rounded, strictly increasing. */
export function breaks(values, classes) {
  const s = values.filter(Number.isFinite).sort((a, b) => a - b);
  const out = [];
  for (let i = 1; i < classes; i++) {
    const b = nice(quantile(s, i / classes));
    if (b > s[0] && (!out.length || b > out.at(-1))) out.push(b);
  }
  return out;
}

export const classOf = (v, brks) => { let i = 0; while (i < brks.length && v >= brks[i]) i++; return i; };

/** Share of values below v, 0 to 100. */
export const percentile = (v, all) => 100 * all.filter(a => a < v).length / all.length;

/** Metres between two lng/lat points. */
export function metres(a, b) {
  const r = Math.PI / 180, x = (b[0] - a[0]) * r * Math.cos((a[1] + b[1]) / 2 * r), y = (b[1] - a[1]) * r;
  return Math.hypot(x, y) * 6371008;
}

function inRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function contains(geometry, pt) {
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
  return polys.some(([outer, ...holes]) => inRing(pt, outer) && !holes.some(r => inRing(pt, r)));
}

/** Curved line between two points, for flows. Bends to a consistent side so A-B and B-A separate. */
export function arc(a, b, bend = 0.18, steps = 24) {
  const k = Math.cos(40.72 * Math.PI / 180);
  const dx = (b[0] - a[0]) * k, dy = b[1] - a[1];
  const c = [(a[0] + b[0]) / 2 - dy * bend / k, (a[1] + b[1]) / 2 + dx * bend];
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps, u = 1 - t;
    return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]];
  });
}

export const parseHash = s => Object.fromEntries(new URLSearchParams(s.replace(/^#/, '')));
export const toHash = o => '#' + new URLSearchParams(Object.entries(o).filter(([, v]) => v != null && v !== '')).toString().replaceAll('%2C', ',');

export const toCSV = (cols, rows) => [cols.map(c => c.label), ...rows.map(r => cols.map(c => r[c.key] ?? ''))]
  .map(r => r.map(v => /[",\n]/.test(v) ? `"${String(v).replaceAll('"', '""')}"` : v).join(',')).join('\n');
