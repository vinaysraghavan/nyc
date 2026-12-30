import { ramps } from '../core/colors.js';
import { contains, fmt, metres } from '../core/util.js';
import { keys, ramp } from '../core/legend.js';
import { columns } from '../core/charts.js';
import { stepColor, isolate, classExpr } from './areas.js';

const RESULTS = ['Passed', 'Signs of rats', 'Other problem, such as garbage'], breaks = [10, 20, 35, 50], BLOCK = 80;     // metres, about a short block
const colors = t => t === 'dark' ? ['#3f78b5', '#ff6b52', '#e8c13a'] : ['#84b9f3', '#bd1f2d', '#d9a400'];
const near = (ctx, d) => ctx.map.getZoom() >= d.close;
/** Months are packed as steps from the first one in the data. */
export const month = (d, m) => { const [y, mo] = d.from.split('-').map(Number); return new Date(y, mo - 1 + m).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }); };
/** Share of first visits that found rat signs in each twelve months, oldest first. */
export const yearly = d => [0, 12, 24].map(i => { const y = d.months.slice(i, i + 12); return 100 * y.reduce((a, m) => a + m[1], 0) / y.reduce((a, m) => a + m[0], 0); });

export default {
  id: 'rats', icon: 'rat', topic: 'services',
  question: 'Are there rats on my block?', form: 'Three years of rat inspections, lot by lot', placeZoom: 16.5,
  controls: [{ id: 'only', type: 'hidden', default: null }, { id: 'step', type: 'hidden', default: null }],
  load: async ctx => ({ ...await ctx.data('rats'), close: 14, mine: null }),
  guess: (d, { rats: s }) => ({ prompt: 'When a City inspector first visits a property to check for rats, how often do they find signs of them?', min: 0, max: 100, step: 1, start: 50, close: 5, answer: Math.round(s.pct), fmt: v => `${v}%` }),
  finding(d, { rats: s }) { const y = yearly(d), n = s.year.reduce((a, b) => a + b, 0); return `In the latest twelve months, inspectors made about ${fmt.int(Math.round(n / 1000) * 1000)} first visits and found signs of rats on ${fmt.pct(y[2])} of them. Two years earlier it was ${fmt.pct(y[0])}. Rates vary widely from one block to the next, so zoom in to see the latest result for each property.`; },
  mount(ctx, d) {
    const t = ctx.theme, cs = colors(t), z = d.close;
    ctx.geojson('rat-hex', d.hex); ctx.tiles('rats', 'rats', d.zoom, d.tiles);
    ctx.layer({ id: 'rat-hex', type: 'fill', source: 'rat-hex', maxzoom: z + .3, paint: { 'fill-color': '#888', 'fill-opacity': .9 } }, 'roads');
    ctx.layer({ id: 'rat-lots', type: 'circle', source: 'rats', 'source-layer': 'rats', minzoom: z, layout: { 'circle-sort-key': ['match', ['get', 'r'], 1, 2, 2, 1, 0] }, paint: {
      'circle-color': ['match', ['get', 'r'], 1, cs[1], 2, cs[2], cs[0]], 'circle-radius': ['interpolate', ['exponential', 1.6], ['zoom'], z, 2.2, 16, 5, 18, 10], 'circle-stroke-color': t === 'dark' ? '#16181b' : '#fff', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], z, .3, 16, 1.2] } });
    ctx.layer({ id: 'rat-here', type: 'line', source: 'rat-hex', maxzoom: z, filter: ['==', ['id'], -1], paint: { 'line-color': t === 'dark' ? '#fff' : '#17181a', 'line-width': 2.5 } });
    ctx.hover(['rat-lots', 'rat-hex'], f => {
      const p = f.properties;
      return f.layer.id === 'rat-lots' ? { title: RESULTS[p.r], sub: `Latest first visit: ${month(d, p.m)}` } : { big: fmt.pct(100 * p.r / p.n), title: 'of first visits found signs of rats', sub: `${fmt.int(p.r)} of ${fmt.int(p.n)} visits here in three years` };
    }, 2);
    let was = near(ctx, d); ctx.on('zoomend', () => { if (near(ctx, d) !== was) { was = near(ctx, d); ctx.refresh(true); } });
  },
  update(ctx, d, s) {
    const v = ['*', 100, ['/', ['get', 'r'], ['get', 'n']]], z = d.close;
    ctx.paint('rat-hex', { 'fill-color': stepColor(ctx.theme, v, breaks, ramps.heat[ctx.theme]), 'fill-opacity': ['interpolate', ['linear'], ['zoom'], z, isolate(classExpr(v, breaks), s.step, .9), z + .3, 0] });
    ctx.map.setFilter('rat-lots', s.only == null ? null : ['==', ['get', 'r'], s.only]);
  },
  /** Once the map settles, collect the inspected properties within a short block of the chosen spot. */
  onPlace(ctx, d, place) {
    d.mine = null; d.asked = place;
    const hex = place && d.hex.features.find(f => contains(f.geometry, place.ll)); ctx.map.setFilter('rat-here', ['==', ['id'], hex ? hex.id : -1]);
    if (!place) return;
    ctx.map.once('idle', () => {
      if (!ctx.alive || d.asked !== place || !near(ctx, d)) return;
      const seen = new Map(ctx.map.querySourceFeatures('rats', { sourceLayer: 'rats' }).filter(f => metres(place.ll, f.geometry.coordinates) <= BLOCK).map(f => [f.geometry.coordinates.join(), f.properties]));
      d.mine = [...seen.values()]; ctx.updatePlace();
    });
  },
  answer(ctx, d, place) {
    const p = d.hex.features.find(f => contains(f.geometry, place.ll))?.properties, m = d.mine;
    const area = p ? `Within about two blocks, ${fmt.pct(100 * p.r / p.n)} of ${fmt.int(p.n)} first visits in three years found signs of rats, compared with ${fmt.pct(100 * d.months.reduce((a, x) => a + x[1], 0) / d.months.reduce((a, x) => a + x[0], 0))} citywide.` : 'Too few inspections in the blocks around here to give a rate.';
    if (!m) return p ? { headline: `Signs of rats on ${fmt.pct(100 * p.r / p.n)} of visits near here`, text: area } : { headline: 'Few inspections near here', text: area };
    if (!m.length) return { headline: 'No inspections this close', text: `The City has not inspected a property within about 260 feet since ${month(d, 0)}. That does not mean there are no rats. ${area}` };
    const bad = m.filter(x => x.r === 1), last = Math.max(...bad.map(x => x.m)), n = m.length;
    return { headline: bad.length ? `Signs of rats at ${bad.length} of ${n} ${n === 1 ? 'property' : 'properties'} close by` : `No signs of rats at the ${n === 1 ? 'one property' : `${n} properties`} checked close by`,
      text: `This is the latest first visit to each property within about 260 feet${bad.length ? `, most recently in ${month(d, last)}` : ''}. ${area}` };
  },
  legend(ctx, d, s) {
    if (near(ctx, d)) return keys('Latest first visit to each property', [1, 2, 0].map(i => ({ label: RESULTS[i], color: colors(ctx.theme)[i], shape: 'dot' })), { only: s.only == null ? null : [1, 2, 0].indexOf(s.only), pick: i => ctx.set({ only: i == null ? null : [1, 2, 0][i] }), hint: 'Properties with no dot were not inspected. Point at a dot to see when it was.' });
    return [ramp('First visits that found signs of rats', ramps.heat[ctx.theme], breaks.map(b => `${b}%`), { only: s.step, pick: step => ctx.set({ step }) }), keys(null, [], { hint: 'Blank areas had fewer than 20 visits in three years. Zoom in, or search for an address, to see each property.' })];
  },
  chart: (ctx, d) => columns('Share of first visits that found signs of rats, by month', d.months.map(([n, r]) => 100 * r / n), { label: i => month(d, i), fmt: fmt.pct, ticks: [0, 18, 35] }),
  table: (ctx, d) => ({ title: 'First rat inspections by neighborhood, latest twelve months', columns: [{ key: 'name', label: 'Neighborhood' }, { key: 'n', label: 'First visits', fmt: fmt.int }, { key: 'r', label: 'Found signs of rats', fmt: fmt.int }, { key: 'o', label: 'Other problem', fmt: fmt.int }, { key: 'pct', label: 'Signs of rats (percent, 50 visits or more)', fmt: fmt.pct, blank: true }, { key: 'boro', label: 'Borough' }],
    rows: ctx.ntas.features.filter(f => d.by_nta[f.properties.nta]).map(({ properties: { nta, name, boro } }) => { const [a, r, o] = d.by_nta[nta], n = a + r + o; return { name, boro, n, r, o, pct: n >= 50 ? 100 * r / n : null }; }) }),
  views: [
    { label: 'Bushwick', text: 'Among the most inspected parts of the city. About one in four first visits found signs of rats, and the rate changes from block to block.', camera: { center: [-73.921, 40.699], zoom: 13.2 }, state: { only: null, step: null } },
    { label: 'Norwood, the Bronx', text: 'About one in three first visits found signs of rats, one of the highest rates among well-checked neighborhoods.', camera: { center: [-73.879, 40.877], zoom: 14.6 }, state: { only: null, step: null } },
    { label: 'Crown Heights, south of Eastern Parkway', text: 'Inspectors made thousands of first visits here and found signs of rats on fewer than one in ten.', camera: { center: [-73.944, 40.6655], zoom: 14.4 }, state: { only: null, step: null } },
  ],
  read: 'From far out, color shows how often a first visit found signs of rats, such as droppings, burrows, or gnaw marks, over three years. Zoom in and each dot is one property, colored by its latest first visit. Inspectors look only at the outside of a property. If it fails, the owner is told to fix the problem and the City comes back, but those follow-up visits are not counted here.',
  caveats: [
    'Inspections are not a survey. Some answer a complaint to 311. Others check every property in areas the City has chosen, so coverage is heavy in some neighborhoods and thin in others.',
    'Where only complaints are checked, rates can look higher, because someone had already seen a problem. Most of Queens and Staten Island gets few visits. Compare neighborhoods with care.',
    'Passing means no signs were found outside on that day. It does not prove there are no rats.',
    'A failed visit may be old, and the owner may have fixed the problem since. The City’s Rat Information Portal has the full history of each address.',
    'The citywide rate can fall because there are fewer rats, or because inspectors went to different places.',
  ],
  sources: s => [
    { name: 'Rodent Inspection, Department of Health and Mental Hygiene', url: 'https://data.cityofnewyork.us/d/p937-wjvj', when: `December 2023 through November 2026. ${fmt.int(s.rats.n)} first visits` },
    { name: 'How inspections work, Health Department', url: 'https://a816-dohbesp.nyc.gov/IndicatorPublic/data-stories/rat-inspections/' },
    { name: 'Look up one address: Rat Information Portal', url: 'https://www.nyc.gov/rats' },
  ],
};
