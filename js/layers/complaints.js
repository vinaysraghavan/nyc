import { diverging } from '../core/colors.js';
import { fmt } from '../core/util.js';
import { ramp } from '../core/legend.js';
import { bars } from '../core/charts.js';
import { mountAreas, stepColor, isolate, classExpr, settled, noDataKey } from './areas.js';

const kinds = [{ value: 'noise', label: 'Loud neighbors' }, { value: 'heat', label: 'No heat or hot water' }, { value: 'parking', label: 'Illegal parking' }, { value: 'rodent', label: 'Rats and mice' }, { value: 'street', label: 'Potholes and broken streets' }, { value: 'dirty', label: 'Litter and dumping' }];
const b = [.5, .8, 1.25, 2], names = ['Less than half the city rate', 'Half to 0.8 times', 'About the city rate', '1.25 to 2 times', 'More than double'];
const times = r => r >= 1.05 || r <= .95 ? `${r.toFixed(1)} times the city rate` : 'About the city rate';
export default {
  id: 'complaints', icon: 'speech', topic: 'services',
  question: 'What do neighbors complain about?', form: '311 requests compared with the city average',
  controls: [{ id: 'k', type: 'select', label: 'Complaint', default: 'heat', options: kinds }, { id: 'only', type: 'hidden', default: null }],
  load: async ctx => settled(ctx),
  guess: (d, s) => { const t = kinds.map(k => s.city['c_' + k.value]), ix = [0, 1, 2, 3]; return { prompt: 'Which of these do New Yorkers report to 311 most often?', options: ix.map(i => kinds[i].label), answer: ix.reduce((a, i) => t[i] > t[a] ? i : a) }; },
  finding(d, s) { const top = kinds.reduce((a, k) => s.city['c_' + k.value] > s.city['c_' + a.value] ? k : a), h = [...d].sort((x, y) => y.properties.c_heat - x.properties.c_heat)[0].properties; return `The most common of these six is “${top.label.toLowerCase()}”, at ${fmt.int(s.city['c_' + top.value])} requests per 1,000 residents a year. Each problem has its own map: ${h.name} reports missing heat at ${fmt.one(h.c_heat / s.city.c_heat)} times the city rate.`; },
  mount(ctx) {
    mountAreas(ctx, '#888');
    ctx.hover(['areas'], f => { const k = 'c_' + ctx.state.k, v = f.properties[k]; return { big: times(v / ctx.summary.city[k]), title: f.properties.name, sub: `${fmt.one(v)} per 1,000 residents` }; });
  },
  update(ctx, d, s, patch) {
    if (patch?.k) s.only = null;
    const v = ['/', ['get', 'c_' + s.k], ctx.summary.city['c_' + s.k]];
    ctx.paint('areas', { 'fill-color': stepColor(ctx.theme, v, b, diverging[ctx.theme]), 'fill-opacity': isolate(classExpr(v, b), s.only) });
  },
  legend: (ctx, d, s) => [ramp('Compared with the city rate', diverging[ctx.theme], ['½×', '0.8×', '1.25×', '2×'], { only: s.only, pick: only => ctx.set({ only }), ends: ['Fewer reports', 'More reports'], names }), noDataKey()],
  answer(ctx, d, place, s) { const p = place.nta?.properties; if (!p?.ok) return null; const r = kinds.map(k => ({ k, r: p['c_' + k.value] / ctx.summary.city['c_' + k.value] })).sort((x, y) => y.r - x.r)[0]; return r.r < .95 ? { headline: 'Fewer reports than the city for all six', text: `The closest to the city rate is ${r.k.label.toLowerCase()}, at ${times(r.r)}.` } : { headline: `Stands out for: ${r.k.label.toLowerCase()}`, text: `${times(r.r)}, the highest of the six here.` }; },
  chart(ctx, d, s) { const k = 'c_' + s.k, t = [...d].sort((x, y) => y.properties[k] - x.properties[k]), c = diverging[ctx.theme][4]; return bars('Most requests per 1,000 residents', [...t.slice(0, 5).map(f => ({ label: f.properties.name, value: f.properties[k], color: c })), { label: 'New York City', value: ctx.summary.city[k], color: 'var(--axis)' }], fmt.one); },
  table: (ctx, d) => ({ title: '311 requests per 1,000 residents, one year', columns: [{ key: 'name', label: 'Neighborhood' }, ...kinds.map(k => ({ key: 'c_' + k.value, label: k.label, fmt: fmt.one })), { key: 'boro', label: 'Borough' }], rows: d.map(f => f.properties) }),
  views: [
    { label: 'No heat in the Bronx', text: 'Three of the four neighborhoods with the highest rates of heat and hot water complaints are in the Bronx. The other is Hamilton Heights, across the Harlem River.', camera: { center: [-73.915, 40.845], zoom: 11.8 }, state: { k: 'heat', only: null } },
    { label: 'Parking by the waterfront', text: 'Illegal parking stands out in Long Island City, Greenpoint, and Downtown Brooklyn, each at more than three times the city rate.', camera: { center: [-73.955, 40.72], zoom: 11.8 }, state: { k: 'parking', only: null } },
    { label: 'One neighborhood, 15 times the city rate', text: 'Wakefield and Woodlawn send in far more noise complaints than anywhere else. A few people calling often can do this, so read it with care.', camera: { center: [-73.858, 40.892], zoom: 12.3 }, state: { k: 'noise', only: null } },
  ],
  read: 'Colors compare each neighborhood with the city as a whole, after adjusting for population. Gray is close to the city rate, red is above it, and blue is below.',
  caveats: ['Complaints are not conditions. People call more when they know about 311, trust it, and have time, so quiet places may have unreported problems.', 'A few people can file many requests. One building can color a whole neighborhood.', 'Business districts look worse per resident, because visitors and workers also report problems there.'],
  sources: s => [{ name: '311 Service Requests, City of New York', url: 'https://data.cityofnewyork.us/d/erm2-nwe9', when: `${s.periods.year[0]} up to ${s.periods.year[1]}. ${s.c311_unlocated_pct}% could not be placed in a neighborhood` }],
};
