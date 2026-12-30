import { categories, ramps } from '../core/colors.js';
import { fmt, metres } from '../core/util.js';
import { bubbles, keys } from '../core/legend.js';
import { columns } from '../core/charts.js';

const boroughs = { BX: 'The Bronx', BK: 'Brooklyn', MN: 'Manhattan', QN: 'Queens', SI: 'Staten Island' }, order = ['BX', 'BK', 'MN', 'QN'];
const top = b => Object.keys(b).reduce((x, y) => b[x] >= b[y] ? x : y);
const per = [[9, .24], [12, .5], [16, 1.5]];              // pixels of radius for each square root of homes, by zoom
const least = [[9, .6], [12, 1.4], [16, 4]];
const at = (stops, z) => { const i = stops.findIndex(s => z <= s[0]); if (i === 0) return stops[0][1]; if (i < 0) return stops.at(-1)[1]; const [a, b] = [stops[i - 1], stops[i]]; return a[1] + (b[1] - a[1]) * (z - a[0]) / (b[0] - a[0]); };
const sum = a => a.reduce((x, y) => x + y, 0), homes = n => `${fmt.int(n)} ${n === 1 ? 'home' : 'homes'}`;
const tidy = s => s.split(' ').map(w => /^\d/.test(w) ? w.toLowerCase() : w[0] + w.slice(1).toLowerCase()).join(' ');
const HALF = 805;

export default {
  id: 'housing', icon: 'house-plus', topic: 'people',
  question: 'Where is housing being built?', form: 'New homes since 2010, and those on the way', placeZoom: 14,
  controls: [
    { id: 'show', type: 'segmented', label: 'Show', default: 'done', options: [{ value: 'done', label: 'Finished' }, { value: 'soon', label: 'Being built now' }] },
    { id: 'year', type: 'time', label: 'Year', min: 2010, max: 2026, default: 2026, speed: 900, when: s => s.show === 'done', fmt: v => `Through ${v}` },
  ],
  async load(ctx) {
    const d = await ctx.data('housing'), p = d.points, t = this.controls[1]; t.min = d.from; t.max = d.to;
    return { ...d, fc: { type: 'FeatureCollection', features: p.lon.map((x, i) => ({ type: 'Feature', properties: { i, h: p.homes[i], y: p.year[i] }, geometry: { type: 'Point', coordinates: [x / 1e5, p.lat[i] / 1e5] } })) } };
  },
  guess: (d, s) => ({ prompt: 'Which borough has gained the most homes since 2010?', options: order.map(k => boroughs[k]), answer: order.indexOf(top(s.housing.boroughs)) }),
  finding: (d, s) => `New York gained about ${fmt.int(Math.round(s.housing.net / 1000) * 1000)} homes between 2010 and mid-2026, after subtracting those torn down or merged. ${fmt.pct(100 * s.housing.boroughs[top(s.housing.boroughs)] / s.housing.net)} of them are in ${boroughs[top(s.housing.boroughs)]}. Just ten neighborhoods took ${fmt.pct(s.housing.top10_pct)}. About ${fmt.int(Math.round(s.housing.soon / 1000) * 1000)} more have permits and are not finished.`,
  mount(ctx, d) {
    const edge = ctx.theme === 'dark' ? '#16181b' : '#fff', root = ['sqrt', ['get', 'h']];
    ctx.geojson('housing', d.fc, { buffer: 64, tolerance: 0 });
    ctx.layer({ id: 'housing', type: 'circle', source: 'housing', layout: { 'circle-sort-key': ['-', 0, ['get', 'h']] }, paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], ...per.flatMap(([z, k], i) => [z, ['max', least[i][1], ['*', k, root]]])],
      'circle-color': '#888', 'circle-opacity': .8, 'circle-stroke-color': edge, 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9, .15, 14, 1] } });
    ctx.sizeLegendFollowsZoom();
    ctx.hover(['housing'], f => { const { i, h, y } = f.properties; return { big: `${homes(h)} added`, title: tidy(d.points.addr[i]), sub: `${d.points.new[i] ? 'New building' : 'Changes to an existing building'}, ${y ? `finished in ${y}` : 'not finished yet'}` }; }, 4);
  },
  update(ctx, d, s) {
    const c = categories[ctx.theme], old = ramps.blue[ctx.theme][2], y = ['get', 'y'];
    ctx.map.setFilter('housing', s.show === 'soon' ? ['==', y, 0] : ['all', ['>', y, 0], ['<=', y, s.year]]);
    ctx.paint('housing', { 'circle-color': s.show === 'soon' ? c[2] : ['case', ['==', y, s.year], c[1], old] });
  },
  near(d, ll, s) {
    const p = d.points, out = [];
    for (let i = 0; i < p.lon.length; i++) if (s.show === 'soon' ? !p.year[i] : p.year[i] && p.year[i] <= s.year) { const m = metres(ll, [p.lon[i] / 1e5, p.lat[i] / 1e5]); if (m < HALF) out.push(i); }
    return out.sort((a, b) => p.homes[b] - p.homes[a]);
  },
  answer(ctx, d, place, s) {
    const n = this.near(d, place.ll, s), p = d.points, total = sum(n.map(i => p.homes[i])), soon = s.show === 'soon', a = d.areas[place.nta?.properties.nta];
    const area = a ? `Counting homes lost too, ${place.nta.properties.name} ${sum(a.net) < 0 ? 'lost' : 'gained'} ${homes(Math.abs(sum(a.net)))} since ${d.from}, and has ${homes(a.soon)} under way.` : '';
    return { headline: n.length ? `${homes(total)} ${soon ? 'on the way' : 'added'} within half a mile` : `No new homes ${soon ? 'on the way' : 'finished'} within half a mile`, text: `${n.length && !soon ? `Finished from ${d.from} through ${s.year}. ` : ''}${area}`,
      list: n.slice(0, 3).map(i => [tidy(p.addr[i]), `${homes(p.homes[i])}${p.year[i] ? `, ${p.year[i]}` : ''}`]) };
  },
  legend(ctx, d, s) {
    const t = ctx.theme, c = categories[t], z = ctx.map.getZoom(), size = n => 2 * Math.max(at(least, z), at(per, z) * Math.sqrt(n));
    return [s.show === 'soon' ? keys(null, [{ label: 'Permitted, and not finished', color: c[2], shape: 'dot' }]) : keys(null, [{ label: `Finished in ${s.year}`, color: c[1], shape: 'dot' }, s.year > d.from && { label: 'Finished earlier', color: ramps.blue[t][2], shape: 'dot' }].filter(Boolean)),
      bubbles('Homes in one project', [10, 100, 500, 1000].map(n => ({ px: Math.round(size(n)), label: fmt.int(n) })))];
  },
  chart(ctx, d, s, place) {
    const a = d.areas[place?.nta?.properties.nta], v = (a?.net || d.total).map(x => Math.max(0, x));
    return columns(`Homes gained each year, ${a ? place.nta.properties.name : 'citywide'}`, v, { label: i => i === v.length - 1 ? `${d.from + i} so far` : String(d.from + i), fmt: fmt.int, at: s.show === 'done' ? s.year - d.from : undefined, ticks: [0, 5, 10, v.length - 1], onpick: i => ctx.set({ show: 'done', year: d.from + i }) });
  },
  table: (ctx, d) => ({ title: 'Homes gained by neighborhood', columns: [{ key: 'name', label: 'Neighborhood' }, { key: 'net', label: `Net homes since ${d.from}`, fmt: fmt.int }, { key: 'soon', label: 'Being built', fmt: fmt.int }], rows: ctx.ntas.features.filter(f => d.areas[f.properties.nta]).map(f => ({ name: f.properties.name, net: sum(d.areas[f.properties.nta].net), soon: d.areas[f.properties.nta].soon })) }),
  views: [
    { label: 'Long Island City, Queens', text: 'This waterfront gained more homes than any other neighborhood: about 23,000.', camera: { center: [-73.948, 40.746], zoom: 13.8 }, state: { show: 'done', year: 2026 } },
    { label: 'Gowanus, Brooklyn', text: 'Thousands of homes are going up around the canal.', camera: { center: [-73.989, 40.677], zoom: 14.2 }, state: { show: 'soon' } },
    { label: 'Upper East Side, Manhattan', text: 'The blocks near Central Park lost more homes than they gained, as apartments were merged or torn down.', camera: { center: [-73.963, 40.776], zoom: 14 }, state: { show: 'done', year: 2026 } },
  ],
  read: 'Each circle is a project that added homes: a new building, or changes to an old one. Bigger circles mean more homes. Move the slider, or press play, to watch them appear. Orange marks the year you picked.',
  caveats: ['Circles show only projects that added homes. Those that removed homes are subtracted in the totals, the chart, and the neighborhood figures.', 'The latest year covers only part of 2026, so it looks low.', 'A permit is not a promise. Some projects stall for years, and some are never finished.', 'This counts homes, not what they cost or who can afford them. For that, see the map of affordable housing.'],
  sources: () => [{ name: 'Housing Database, Department of City Planning', url: 'https://data.cityofnewyork.us/d/br6q-ssj3', when: 'Updated September 2026. Built from Department of Buildings permits' }],
};
