import { diverging, ramps } from '../core/colors.js';
import { contains, fmt, metres } from '../core/util.js';
import { keys, ramp } from '../core/legend.js';
import { bars } from '../core/charts.js';
import { latOf, merc, unpack } from './growth.js';

const AVERAGE = 26, breaks = [-8, -2, 2, 6], NONE = 255, WALK = 800;      // squares are packed as degrees from the city's average, plus 26. WALK is half a mile in metres.
const names = ['8° or more below average', '2° to 8° below', 'Close to the city average', '2° to 6° above', '6° or more above average'];
const RISK = ['Lowest', 'Low', 'Middle', 'High', 'Highest'];
const step = v => breaks.filter(b => v >= b).length;
const gap = v => Math.abs(v) < 1 ? 'about the city average' : `about ${Math.round(Math.abs(v))}° ${v > 0 ? 'hotter' : 'cooler'} than the city average`;
const short = v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt.one(Math.abs(v))}°`;
const cell = (d, [lon, lat]) => [Math.floor((lon - d.west) / d.dx), Math.floor((d.top - merc(lat)) / (d.dx * Math.PI / 180))];
const read = (d, x, y) => { const v = x < 0 || y < 0 || x >= d.w || y >= d.h ? NONE : d.grid[y * d.w + x]; return v === NONE ? null : v - AVERAGE; };
/** Degrees above or below the city's average at a spot, or null on water and outside the city. */
export const heatAt = (d, ll) => read(d, ...cell(d, ll));
/** The coolest square within half a mile. */
export function coolest(d, ll) {
  const [x, y] = cell(d, ll), at = (i, j) => [d.west + (i + .5) * d.dx, latOf(d.top - (j + .5) * d.dx * Math.PI / 180)], r = 22; let best = null;
  for (let j = y - r; j <= y + r; j++) for (let i = x - r; i <= x + r; i++) { const v = read(d, i, j); if (v == null || (best && v >= best.v)) continue; const m = metres(ll, at(i, j)); if (m <= WALK) best = { v, m, ll: at(i, j) }; }
  return best;
}

function draw(ctx, d, only) {
  const g = d.canvas?.getContext('2d'); if (!g?.putImageData) return;
  const look = new Uint32Array(256), rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  for (let i = 0; i < 52; i++) { const k = step(i - AVERAGE), [r, gr, b] = rgb(diverging[ctx.theme][k]); look[i] = ((only == null || only === k ? 255 : 20) << 24 | b << 16 | gr << 8 | r) >>> 0; }
  const img = g.createImageData(d.w, d.h), out = new Uint32Array(img.data.buffer);
  for (let i = 0; i < out.length; i++) out[i] = look[d.grid[i]];
  g.putImageData(img, 0, 0);
  const src = ctx.map.getSource('heat'); if (!src?.play) return;            // the map engine rereads the picture only while it is "playing"
  src.play(); ctx.map.once('render', () => ctx.alive && src.pause()); ctx.map.triggerRepaint();
}

export default {
  id: 'heat', icon: 'sun', topic: 'environment',
  question: 'How hot does my block get?', form: 'Summer heat seen from space, and who it puts at risk', placeZoom: 14.5,
  controls: [
    { id: 'show', type: 'segmented', label: 'Show', default: 'heat', options: [{ value: 'heat', label: 'Hot and cool blocks' }, { value: 'risk', label: 'Who heat puts at risk' }] },
    { id: 'only', type: 'hidden', default: null },
  ],
  async load(ctx) { const d = await ctx.data('heat'); d.grid ||= unpack(d.cells, d.w * d.h); return d; },
  guess: (d, { heat: s }) => ({ prompt: 'On a clear summer morning, how much cooler is the ground in the city’s large parks than in the city as a whole?', min: 0, max: 30, step: 1, start: 3, close: 2, answer: Math.round(-s.parks), fmt: v => `${v}°F` }),
  finding: (d, { heat: s }) => `On clear summer mornings, the city’s roofs, streets, and treetops average about ${s.mean_f}°F. Large parks are about ${Math.round(-s.parks)}° cooler, while rail yards, warehouses, and blocks with few trees can be 10° hotter. That matters, because the Health Department estimates that heat leads to about 500 deaths here in a typical year.`,
  mount(ctx, d) {
    const dark = ctx.theme === 'dark', dy = d.dx * Math.PI / 180, e = d.west + d.w * d.dx, n = latOf(d.top), s = latOf(d.top - d.h * dy);
    d.canvas = document.createElement('canvas'); d.canvas.width = d.w; d.canvas.height = d.h;
    ctx.source('heat', { type: 'canvas', canvas: d.canvas, animate: false, coordinates: [[d.west, n], [e, n], [e, s], [d.west, s]] });
    ctx.geojson('heat-areas', ctx.ntas); ctx.geojson('heat-risk', d.zips); ctx.geojson('heat-cool', { type: 'FeatureCollection', features: [] });
    ctx.layer({ id: 'heat', type: 'raster', source: 'heat', paint: { 'raster-resampling': 'nearest', 'raster-fade-duration': 0, 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 12, .92, 15, .6] } }, 'roads');
    ctx.layer({ id: 'heat-areas', type: 'fill', source: 'heat-areas', paint: { 'fill-color': '#888', 'fill-opacity': 0 } }, 'roads');         // nothing to see, but it lets the pointer read the picture
    ctx.layer({ id: 'heat-risk', type: 'fill', source: 'heat-risk', layout: { visibility: 'none' }, paint: { 'fill-color': ['match', ['get', 'risk'], ...ramps.heat[ctx.theme].flatMap((c, i) => [i + 1, c]), '#888'], 'fill-opacity': .92 } }, 'roads');
    ctx.layer({ id: 'heat-risk-line', type: 'line', source: 'heat-risk', layout: { visibility: 'none' }, paint: { 'line-color': dark ? '#16181b' : '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, .5, 14, 2] } });
    ctx.layer({ id: 'heat-cool', type: 'circle', source: 'heat-cool', paint: { 'circle-radius': 8, 'circle-color': diverging[ctx.theme][0], 'circle-stroke-color': dark ? '#16181b' : '#fff', 'circle-stroke-width': 2.5 } }, 'top');
    ctx.hover(['heat-cool', 'heat-risk', 'heat-areas'], (f, ll) => {
      const p = f.properties, id = f.layer.id;
      if (id === 'heat-cool') return { title: 'Coolest spot within half a mile', sub: `${short(p.v)} compared with the city average` };
      if (id === 'heat-risk') return { big: `${p.risk} of 5`, title: `ZIP code ${p.zip}`, sub: `${RISK[p.risk - 1]} heat risk to residents` };
      const v = ll && ctx.state.show === 'heat' ? heatAt(d, [ll.lng, ll.lat]) : null;
      return v == null ? null : { big: `${short(v)}F`, title: gap(v).replace(/^./, c => c.toUpperCase()), sub: p.name };
    }, 0);
  },
  update(ctx, d, s, patch) {
    if (patch?.show && !('only' in patch)) s.only = null;
    const heat = s.show === 'heat', see = (id, on) => ctx.map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    if (heat) draw(ctx, d, s.only);
    for (const id of ['heat', 'heat-areas', 'heat-cool']) see(id, heat);
    for (const id of ['heat-risk', 'heat-risk-line']) see(id, !heat);
    ctx.map.setFilter('heat-risk', heat || s.only == null ? null : ['==', ['get', 'risk'], s.only + 1]);
  },
  onPlace(ctx, d, place, { flying } = {}) {
    const c = place && coolest(d, place.ll);
    ctx.map.getSource('heat-cool').setData({ type: 'FeatureCollection', features: c ? [{ type: 'Feature', properties: { v: c.v }, geometry: { type: 'Point', coordinates: c.ll } }] : [] });
    if (c && flying && ctx.map.getZoom() > this.placeZoom) ctx.flyTo({ center: place.ll, zoom: this.placeZoom });      // from closer in, the blue dot could be out of view
  },
  answer(ctx, d, place) {
    const v = heatAt(d, place.ll); if (v == null) return null;
    const c = coolest(d, place.ll), n = d.by_nta[place.nta?.properties.nta], z = d.zips.features.find(f => contains(f.geometry, place.ll))?.properties, less = c ? v - c.v : 0;
    return { headline: `${gap(v).replace(/^./, x => x.toUpperCase())}`, text: `On a clear summer morning, roofs, streets, and treetops right here are typically near ${ctx.summary.heat.mean_f + v}°F. The air is usually cooler than that.`,
      list: [...(n != null ? [[`Average for ${place.nta.properties.name}`, `${short(n)} compared with the city`]] : []), ...(less >= 3 ? [['Coolest spot within half a mile', `${less}° cooler, ${fmt.miles(c.m)} away. See the blue dot`]] : []), ...(z ? [[`Heat risk to people in ${z.zip}`, `${z.risk} of 5, ${RISK[z.risk - 1].toLowerCase()}`]] : [])] };
  },
  legend(ctx, d, s) {
    const pick = only => ctx.set({ only });
    if (s.show === 'heat') return [ramp('Surface temperature, compared with the city average', diverging[ctx.theme], ['−8°', '−2°', '+2°', '+6°'], { only: s.only, pick, ends: ['Cooler', 'Hotter'], names }), keys(null, [], { hint: 'Degrees Fahrenheit. Search for an address to find the coolest spot near it.' })];
    const pop = ctx.summary.heat.risk_pop;
    return keys('Heat risk to residents, by ZIP code', RISK.map((r, i) => ({ label: `${i + 1}, ${r.toLowerCase()}`, color: ramps.heat[ctx.theme][i], n: `${fmt.short(pop[i])} people` })), { only: s.only, pick, hint: 'This is about people as well as places. See “How to read this map” below.' });
  },
  chart(ctx, d) {
    const p = Object.fromEntries(ctx.ntas.features.map(f => [f.properties.nta, f.properties])), t = Object.entries(d.by_nta).filter(([id]) => p[id].ok).sort((a, b) => b[1] - a[1]).slice(0, 8);
    return bars('Hottest neighborhoods, degrees above the city average', t.map(([id, value]) => ({ label: p[id].name, value, color: diverging[ctx.theme][4] })), v => `+${fmt.one(v)}°`);
  },
  table: (ctx, d) => ({ title: 'Typical surface temperature on clear summer mornings', columns: [{ key: 'name', label: 'Neighborhood or park' }, { key: 'v', label: 'Degrees F above or below the city average', fmt: short }, { key: 'boro', label: 'Borough' }],
    rows: ctx.ntas.features.filter(f => f.properties.nta in d.by_nta).map(({ properties: p }) => ({ name: p.name, boro: p.boro, v: d.by_nta[p.nta] })) }),
  views: [
    { label: 'Central Park and its neighbors', text: 'The park is about 11° cooler than the city average. Look how quickly that ends at its edges.', camera: { center: [-73.962, 40.783], zoom: 12.6 }, state: { show: 'heat', only: null } },
    { label: 'Southeast Queens', text: 'South Richmond Hill, South Ozone Park, and Jamaica are among the hottest neighborhoods. Low houses, wide streets, and paved yards leave little shade.', camera: { center: [-73.81, 40.688], zoom: 12.4 }, state: { show: 'heat', only: null } },
    { label: 'Maspeth and Newtown Creek', text: 'Warehouses with wide, dark roofs bake in the sun. Blocks here run 10° or more above average.', camera: { center: [-73.918, 40.722], zoom: 13.2 }, state: { show: 'heat', only: null } },
    { label: 'Risk in the South Bronx and Harlem', text: 'Harlem is only a little hotter than average, yet its heat risk is among the highest. Income and access to air conditioning matter too.', camera: { center: [-73.925, 40.825], zoom: 12 }, state: { show: 'risk', only: null } },
  ],
  read: 'Satellites measured the temperature of roofs, streets, and treetops on two dozen clear summer mornings. Red squares were usually hotter than the city’s average that day, and blue ones cooler. Trees cool a block with shade and by releasing water, while dark roofs and pavement soak up sun. The second view is the Health Department’s heat vulnerability index. It combines surface temperature with green space, home air conditioning, income, and the share of residents who are Black, a group that dies from heat more often, which the Department traces to past and present racism.',
  caveats: [
    'This is the temperature of surfaces, not of the air you feel. Air temperature varies much less from block to block.',
    'The satellite passes at about 11:30 a.m. Canyons of tall buildings, as in Midtown and the Financial District, look cool because their streets are still in shadow. They can stay hot at night.',
    'The satellite’s heat sensor sees areas about a block wide, so one roof or yard can’t be picked out. Squares along the shore look cooler than they are, because they include some water.',
    'Outdoor maps miss the heat inside homes, which can be just as deadly. About half of the people who die from heat stress in the city were exposed at home. Where records say, none of them were using air conditioning.',
    'The risk index compares ZIP codes with each other. A low score does not mean no one there is in danger.',
    'If you need to cool down, the City’s Cool Options map lists cooling centers. In an emergency, call 911.',
  ],
  sources: ({ heat: s }) => [
    { name: 'Landsat 8 and 9 surface temperature, U.S. Geological Survey, via Microsoft Planetary Computer', url: 'https://planetarycomputer.microsoft.com/dataset/landsat-c2-l2', when: `The middle value of ${s.days} clear days, June to August, 2022 to 2026` },
    { name: 'Heat Vulnerability Index, Department of Health and Mental Hygiene', url: 'https://data.cityofnewyork.us/d/4mhf-duep' },
    { name: 'ZIP code areas and population, Department of Health and Mental Hygiene', url: 'https://data.cityofnewyork.us/d/pri4-ifjk' },
    { name: '2026 NYC Heat-Related Mortality Report, Health Department', url: 'https://a816-dohbesp.nyc.gov/IndicatorPublic/data-features/heat-report/', when: 'Average for recent years' },
    { name: 'Find a place to cool down: Cool Options, City of New York', url: 'https://finder.nyc.gov/coolingcenters/' },
  ],
};
