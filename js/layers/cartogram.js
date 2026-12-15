import { metrics, metric } from '../core/metrics.js';
import { ramps } from '../core/colors.js';
import { breaks, fmt } from '../core/util.js';
import { groundRadius, pxPerMetre, FONT } from '../core/scale.js';
import { ramp, bubbles } from '../core/legend.js';
import { mountAreas, stepColor, isolate, classExpr, settled } from './areas.js';

const ease = t => t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
export default {
  id: 'cartogram', bullet: 'C', topic: 'people',
  question: 'What if the map showed people instead of land?', form: 'Neighborhoods resized by population',
  camera: { center: [-73.96, 40.71], zoom: 9.9 },
  controls: [
    { id: 'shape', type: 'segmented', label: 'Size by', default: 'people', options: [{ value: 'land', label: 'Land' }, { value: 'people', label: 'People' }] },
    { id: 'm', type: 'select', label: 'Color by', default: 'income', options: metrics.map(m => ({ value: m.id, label: m.long })) },
    { id: 'only', type: 'hidden', default: null },
  ],
  load: async ctx => settled(ctx),
  guess: d => {
    const s = [...d].sort((a, b) => b.properties.density - a.properties.density), total = d.reduce((n, f) => n + f.properties.pop, 0), land = d.reduce((n, f) => n + f.properties.sqmi, 0);
    let p = 0, a = 0; for (const f of s) { if (p >= total / 2) break; p += f.properties.pop; a += f.properties.sqmi; }
    return { prompt: 'Picture all the land in residential neighborhoods. How much of it would the most crowded half of New Yorkers fill?', min: 5, max: 50, step: 1, start: 40, close: 4, answer: Math.round(100 * a / land), fmt: fmt.pct };
  },
  finding(d, s) { return `The most crowded neighborhoods hold half of all New Yorkers on about ${this.guess(d).answer}% of the residential land. On an ordinary map they are easy to miss. Switch between land and people to see which places grow.`; },
  mount(ctx, d) {
    mountAreas(ctx, '#888');
    ctx.t = 0;
    ctx.frame = t => ({ type: 'FeatureCollection', features: d.map(f => { const p = f.properties; return { type: 'Feature', id: f.id, properties: p, geometry: { type: 'Point', coordinates: [p.x + (p.dx - p.x) * t, p.y + (p.dy - p.y) * t] } }; }) });
    ctx.geojson('bubbles', ctx.frame(0));
    ctx.layer({ id: 'bubbles', type: 'circle', source: 'bubbles', paint: { 'circle-radius': 0, 'circle-stroke-color': ctx.theme === 'dark' ? '#16181b' : '#fff', 'circle-stroke-width': 1 } });
    ctx.layer({ id: 'bubble-names', type: 'symbol', source: 'bubbles', minzoom: 11.3, layout: { 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 11, 'text-max-width': 7 }, paint: { 'text-color': ctx.theme === 'dark' ? '#fff' : '#17181a', 'text-halo-color': ctx.theme === 'dark' ? '#16181b' : '#fff', 'text-halo-width': 1.4 } }, 'top');
    ctx.hover(['bubbles', 'areas'], f => { const p = f.properties, m = metric(ctx.state.m); return { big: m.fmt(p[m.id]), title: p.name, sub: `${fmt.int(p.pop)} residents on ${fmt.one(p.sqmi)} sq mi` }; }, 2);
    ctx.sizeLegendFollowsZoom();
    ctx.onDispose(() => cancelAnimationFrame(ctx.raf));
  },
  update(ctx, d, s, patch) {
    if (patch?.m) s.only = null;
    const b = breaks(d.map(f => f.properties[s.m]), 6), v = ['get', s.m], col = stepColor(ctx.theme, v, b, ramps.blue[ctx.theme]);
    ctx.paint('areas', { 'fill-color': col }); ctx.paint('bubbles', { 'circle-color': col });
    const only = isolate(classExpr(v, b), s.only, 1, .12);
    const draw = t => {
      ctx.t = t; ctx.map.getSource('bubbles').setData(ctx.frame(t));
      // Fade the land out first, then grow the circles, so each step is easy to follow.
      const land = Math.max(.06, 1 - t * 2.2), grow = Math.min(1, t * 1.6);
      ctx.paint('areas', { 'fill-opacity': s.only == null ? .92 * land : ['*', land, only] });
      ctx.paint('areas-none', { 'fill-opacity': .7 * land });
      ctx.paint('bubbles', { 'circle-radius': groundRadius(['*', ['get', 'dr'], grow]), 'circle-opacity': t === 0 ? 0 : only, 'circle-stroke-opacity': t === 0 ? 0 : 1 });
      ctx.paint('bubble-names', { 'text-opacity': t === 1 ? 1 : 0 });
    };
    const goal = s.shape === 'people' ? 1 : 0, from = ctx.t;
    cancelAnimationFrame(ctx.raf);
    if (goal === from || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return draw(goal);
    const t0 = performance.now(), run = now => { const k = Math.min(1, (now - t0) / 1300); draw(from + (goal - from) * ease(k)); if (k < 1) ctx.raf = requestAnimationFrame(run); };
    ctx.raf = requestAnimationFrame(run);
  },
  legend(ctx, d, s) {
    const m = metric(s.m), px = n => 2 * Math.sqrt(n) * 4.4 * pxPerMetre(ctx.map.getZoom());
    return [ramp(m.long, ramps.blue[ctx.theme], breaks(d.map(f => f.properties[s.m]), 6).map(m.tick), { only: s.only, pick: only => ctx.set({ only }) }),
      s.shape === 'people' && bubbles('Circle size is population', [10000, 50000, 100000].map(n => ({ px: px(n), label: fmt.short(n) })).filter(d => d.px < 110))];
  },
  table: (ctx, d, s) => { const m = metric(s.m); return { title: 'Population, land, and the chosen measure', columns: [{ key: 'name', label: 'Neighborhood' }, { key: 'pop', label: 'Residents', fmt: fmt.int }, { key: 'sqmi', label: 'Square miles', fmt: fmt.one }, { key: m.id, label: m.label, fmt: m.fmt }, { key: 'boro', label: 'Borough' }], rows: d.map(f => f.properties) }; },
  read: 'In “People” view every neighborhood becomes a circle whose area matches its population, nudged so that none overlap but kept near its real location. Equal areas now mean equal numbers of people, so the colors show how common each value is among New Yorkers.',
  caveats: ['Circles move away from their true locations, so do not use this view for distance or directions.', 'Homeless residents and people in shelters are often undercounted.', 'Areas with under 1,000 residents are left out.'],
  sources: s => [{ name: 'American Community Survey tables by census tract, via Census Reporter', url: 'https://censusreporter.org/', when: s.acs }, { name: '2020 Neighborhood Tabulation Areas, Department of City Planning', url: 'https://data.cityofnewyork.us/d/9nt8-h7nd' }],
};
