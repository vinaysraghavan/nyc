import { metrics, metric } from '../core/metrics.js';
import { ramps } from '../core/colors.js';
import { breaks, fmt } from '../core/util.js';
import { ramp } from '../core/legend.js';
import { bars } from '../core/charts.js';
import { mountAreas, stepColor, isolate, classExpr, settled, noDataKey } from './areas.js';

const vals = (ctx, id) => settled(ctx).map(f => f.properties[id]).filter(v => v != null);
export default {
  id: 'neighborhoods', icon: 'compare', topic: 'people',
  question: 'How does my neighborhood compare?', form: `Shaded map with ${metrics.length} measures`,
  controls: [
    { id: 'm', type: 'select', label: 'Measure', default: 'income', options: metrics.map(m => ({ value: m.id, label: m.long, group: m.group })) },
    { id: 'only', type: 'hidden', default: null },
  ],
  load: async ctx => settled(ctx),
  guess: d => {
    const s = d.map(f => f.properties.income).filter(Boolean).sort((a, b) => a - b), q = Math.round(s.at(-10) / s[9]);
    return { prompt: 'Take a typical household in the tenth-richest neighborhood and one in the tenth-poorest. How many times more does the richer one earn?', min: 1, max: 12, step: 1, start: 2, answer: q, close: 1, fmt: v => `${v} times` };
  },
  finding: (d, s) => {
    const a = d.filter(f => f.properties.income).sort((x, y) => x.properties.income - y.properties.income), lo = a[9].properties, hi = a.at(-10).properties;
    return `Half of households in ${hi.name} earn more than ${fmt.usd(hi.income)}. In ${lo.name} the halfway mark is ${fmt.usd(lo.income)}. For the whole city it is ${fmt.usd(s.city.income)}.`;
  },
  mount(ctx) {
    mountAreas(ctx, '#888');
    ctx.hover(['areas', 'areas-none'], f => { const p = f.properties, m = metric(ctx.state.m); return p.ok ? { big: p[m.id] != null ? m.fmt(p[m.id]) : 'No estimate', title: p.name, sub: m.long } : { title: p.name, sub: 'Too few residents to estimate' }; });
  },
  update(ctx, d, s, patch) {
    if (patch?.m) s.only = null;
    const b = breaks(vals(ctx, s.m), 6), v = ['get', s.m];
    ctx.paint('areas', { 'fill-color': stepColor(ctx.theme, v, b, ramps.blue[ctx.theme]), 'fill-opacity': isolate(classExpr(v, b), s.only) });
  },
  legend(ctx, d, s) {
    const m = metric(s.m);
    return [ramp(m.long, ramps.blue[ctx.theme], breaks(vals(ctx, s.m), 6).map(m.tick), { only: s.only, pick: only => ctx.set({ only }) }), noDataKey()];
  },
  chart(ctx, d, s) {
    const m = metric(s.m), a = d.filter(f => f.properties[m.id] != null).sort((x, y) => y.properties[m.id] - x.properties[m.id]), pick = f => ({ label: f.properties.name, value: f.properties[m.id] });
    const city = { label: 'New York City', value: ctx.summary.city[m.id], color: 'var(--axis)' };
    return bars('Highest, citywide, and lowest', [...a.slice(0, 3).map(pick), city, ...a.slice(-3).map(pick)], m.fmt);
  },
  table: (ctx, d, s) => ({ title: 'Neighborhood measures', columns: [{ key: 'name', label: 'Neighborhood' }, ...[...metrics].sort((a, b) => (b.id === s.m) - (a.id === s.m)).map(m => ({ key: m.id, label: m.label, fmt: m.fmt })), { key: 'boro', label: 'Borough' }], rows: d.map(f => f.properties) }),
  views: [
    { label: 'South Bronx to the Upper East Side', text: 'Two miles and a river apart, with some of the widest income differences in the city.', camera: { center: [-73.935, 40.797], zoom: 12.2 }, state: { m: 'income' } },
    { label: 'Born abroad, in Queens and Brooklyn', text: 'In Flushing and Brighton Beach, about seven in ten residents were born outside the United States. Citywide it is more than one in three.', camera: { center: [-73.9, 40.66], zoom: 10.6 }, state: { m: 'foreign' } },
    { label: 'The longest commutes', text: 'In Spring Creek, and around Arverne in the Rockaways, about half of those who travel to work take an hour or more each way. Near Midtown it is about one in twenty.', camera: { center: [-73.86, 40.64], zoom: 10.8 }, state: { m: 'longtrip' } },
    { label: 'The edge of the subway', text: 'Switch to homes without a car and watch ownership rise where the trains stop.', camera: { center: [-73.79, 40.71], zoom: 11 }, state: { m: 'nocar' } },
  ],
  read: 'Each shape is a neighborhood as defined by the Department of City Planning. Darker means more in light mode; brighter means more in dark mode. Each color holds about the same number of neighborhoods. Click a color in the key to see only those places, or click a neighborhood for its full profile.',
  caveats: ['These are survey estimates with margins of error, shown as ± in each profile. Two places with similar numbers may not truly differ.', 'One color covers everyone in a neighborhood. Large differences between blocks, or between households, are hidden.', 'Large shapes draw the eye, but they often hold fewer people. The map Who lives where? shows where people actually live.'],
  sources: s => [{ name: 'American Community Survey tables by census tract, via Census Reporter', url: 'https://censusreporter.org/', when: s.acs }, { name: '2020 Neighborhood Tabulation Areas, Department of City Planning', url: 'https://data.cityofnewyork.us/d/9nt8-h7nd' }, { name: 'Forestry Tree Points, NYC Parks', url: 'https://data.cityofnewyork.us/d/hn5i-inap' }],
};
