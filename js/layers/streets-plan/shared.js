// Shared by the seven Streets Plan maps.
import { metres } from '../../core/util.js';

export const PLAN = { name: 'NYC Streets Plan 2027–2031, NYC DOT (December 2026)', url: 'https://www.nyc.gov/html/dot/downloads/pdf/nyc-streets-plan.pdf' };
export const planPage = (n, extra) => ({ ...PLAN, when: `Page ${n}. ${extra || 'The City has not released this map as data, so it was read from the picture in the report.'}` });
export const CENTERLINE = { name: 'Street Centerline (CSCL), City of New York', url: 'https://data.cityofnewyork.us/d/inkn-q76z', when: 'Used to place lines and dots on real streets' };
export const traced = 'This map was read from a picture in the report, then matched to the City’s street map. It can be off by a block in places. Use it to explore, not to settle what is planned on one corner.';

/** Nearest point on any line feature. Returns {m, f}. */
export function nearest(features, ll) {
  let best = { m: Infinity, f: null };
  const kx = Math.cos(ll[1] * Math.PI / 180), part = (f, c) => {
    for (let i = 1; i < c.length; i++) {
      const [a, b] = [c[i - 1], c[i]], dx = (b[0] - a[0]) * kx, dy = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((ll[0] - a[0]) * kx * dx + (ll[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
      const m = metres(ll, [a[0] + (b[0] - a[0]) * t, a[1] + dy * t]);
      if (m < best.m) best = { m, f };
    }
  };
  for (const f of features) { const g = f.geometry; if (g.type === 'LineString') part(f, g.coordinates); else if (g.type === 'MultiLineString') g.coordinates.forEach(c => part(f, c)); else if (g.type === 'Point') { const m = metres(ll, g.coordinates); if (m < best.m) best = { m, f }; } }
  return best;
}
/** "about 300 feet", "about 0.6 miles", rounded to what the tracing can support. */
export const far = m => { const ft = m * 3.28084; return ft < 250 ? 'less than a block' : ft < 1200 ? `about ${Math.round(ft / 100) * 100} feet` : `about ${(ft / 5280).toFixed(1)} miles`; };
export const cap = s => s[0].toUpperCase() + s.slice(1);
/** Line width that grows with zoom. */
export const width = (a, b) => ['interpolate', ['exponential', 1.4], ['zoom'], 9, a, 15, b];
export const fade = (key, only, on = 1) => only == null ? on : ['case', ['==', ['get', key], only], on, .12];
