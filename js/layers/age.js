import { noData, ramps } from '../core/colors.js';
import { contains, fmt, h } from '../core/util.js';
import { keys, ramp } from '../core/legend.js';
import { columns } from '../core/charts.js';
import { stepColor } from './areas.js';
import { nearest } from './streets-plan/shared.js';

const pct = [20, 40, 60, 80, 95], yrs = [1910, 1925, 1940, 1960, 1980];
const start = dec => dec === 0 ? 0 : 1890 + 10 * dec, end = dec => 1900 + 10 * dec;   // first year of a step, and the year after it
const close = ctx => ctx.map.getZoom() >= ctx.closeZoom;
/** City records pile up on round years before the 1960s, which marks them as estimates. */
const rounded = y => y % 5 === 0 && y < 1965;
export const builtIn = y => !y ? 'Year not recorded' : rounded(y) ? `Built around ${y}` : `Built in ${y}`;
const kind = p => p.n || (p.g === 1 ? 'Garage' : p.g ? 'Other structure' : 'Building');
const standing = t => [ramps.amber[t][2], ramps.amber[t][5]];

export default {
  id: 'age', bullet: 'L', topic: 'buildings',
  question: 'When was my block built?', form: 'Every building in the city, by year built', placeZoom: 16,
  controls: [
    { id: 'show', type: 'segmented', label: 'Show', default: 'grow', options: [{ value: 'grow', label: 'Built by a given decade' }, { value: 'typical', label: 'Year built' }] },
    { id: 'dec', type: 'time', label: 'Decade', min: 0, max: 13, default: 4, speed: 1000, when: s => s.show === 'grow', fmt: v => v === 0 ? 'Before 1900' : `By ${1900 + 10 * v - 1}` },
  ],
  load: async ctx => ({ ...await ctx.data('age'), mine: null }),
  guess: d => ({ prompt: 'Which decade gave New York the most of the buildings still standing today?', options: ['1900s', '1920s', '1950s', '2000s'], answer: ['1900s', '1920s', '1950s', '2000s'].indexOf(d.decades[d.hist.indexOf(Math.max(...d.hist))]) }),
  finding(d, s) { const i = d.hist.indexOf(Math.max(...d.hist)); return `${fmt.pct(100 * d.hist[i] / s.age.total)} of today’s dated buildings went up in the ${d.decades[i]} alone, as new subway lines opened up farmland in Brooklyn, Queens, and the Bronx. Half of all buildings were finished by ${s.age.median}.`; },
  mount(ctx, d) {
    const z = ctx.closeZoom = d.zoom;
    ctx.geojson('age', d.hex); ctx.tiles('buildings', 'buildings', z, d.tiles);
    ctx.hideBasemapBuildings();
    ctx.layer({ id: 'age', type: 'fill', source: 'age', maxzoom: z + .2, paint: { 'fill-color': '#888', 'fill-opacity': .88 } }, 'roads');
    ctx.layer({ id: 'age-each', type: 'fill', source: 'buildings', 'source-layer': 'buildings', minzoom: z, paint: { 'fill-color': '#888', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], z, 0, z + .2, 1] } }, 'roads');
    // Thin gaps between row houses, only once there is room for them.
    ctx.layer({ id: 'age-edge', type: 'line', source: 'buildings', 'source-layer': 'buildings', minzoom: z + 1.5, paint: { 'line-color': ctx.theme === 'dark' ? '#16181b' : '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], z + 1.5, .3, z + 4, 1.5] } }, 'roads');
    ctx.layer({ id: 'age-mine', type: 'line', source: 'buildings', 'source-layer': 'buildings', minzoom: z, filter: ['==', ['id'], -1], layout: { 'line-join': 'round' }, paint: { 'line-color': ctx.theme === 'dark' ? '#fff' : '#17181a', 'line-width': 3 } });
    ctx.hover(['age-each', 'age'], f => {
      const p = f.properties, k = ctx.state.dec;
      if (f.layer.id === 'age-each') return { big: builtIn(p.y), title: kind(p), sub: p.y && rounded(p.y) ? 'Round years are often estimates' : '' };
      return ctx.state.show === 'grow' ? { big: fmt.pct(100 * p['c' + k] / p.n), title: `of ${fmt.int(p.n)} buildings here`, sub: k === 0 ? 'were built before 1900' : `were standing by ${1900 + 10 * k - 1}` } : { big: String(p.med), title: 'Typical year built', sub: `${fmt.int(p.n)} buildings here` };
    }, 0);
    // The key changes when hexagons give way to buildings.
    let was = close(ctx); ctx.on('zoomend', () => { if (close(ctx) !== was) { was = close(ctx); ctx.refresh(true); } });
  },
  update(ctx, d, s) {
    const c = ramps.amber[ctx.theme], none = noData[ctx.theme], z = d.zoom, y = ['get', 'y'], [old, fresh] = standing(ctx.theme);
    const fade = v => ['interpolate', ['linear'], ['zoom'], z, v, z + .2, 0];
    if (s.show === 'grow') {
      ctx.paint('age', { 'fill-color': stepColor(ctx.theme, ['*', 100, ['/', ['get', 'c' + s.dec], ['get', 'n']]], pct, c), 'fill-opacity': fade(['case', ['==', ['get', 'c' + s.dec], 0], 0, .88]) });
      ctx.paint('age-each', { 'fill-color': ['case', ['==', y, 0], none, ['<', y, start(s.dec)], old, ['<', y, end(s.dec)], fresh, ctx.theme === 'dark' ? '#262a2f' : '#e6e8ea'] });
    } else {
      const ramp = v => ['step', v, c[5], ...yrs.flatMap((t, i) => [t, c[4 - i]])];
      ctx.paint('age', { 'fill-color': ramp(['get', 'med']), 'fill-opacity': fade(.88) });
      ctx.paint('age-each', { 'fill-color': ['case', ['==', y, 0], none, ramp(y)] });
    }
  },
  /** Once the map settles, find the building at (or nearest to) the chosen spot, outline it, and say when it was built. */
  onPlace(ctx, d, place) {
    d.mine = null; d.asked = place; ctx.map.setFilter('age-mine', ['==', ['id'], -1]);
    if (!place) return;
    ctx.map.once('idle', () => {
      if (!ctx.alive || d.asked !== place || !close(ctx)) return;
      const p = ctx.map.project(place.ll), px = 35 / (78271.5 * Math.cos(place.ll[1] * Math.PI / 180) / 2 ** ctx.map.getZoom());   // 35 metres, about a street's width
      const near = ctx.map.queryRenderedFeatures([[p.x - px, p.y - px], [p.x + px, p.y + px]], { layers: ['age-each'] });
      const lines = f => ({ f, geometry: { type: 'MultiLineString', coordinates: f.geometry.type === 'Polygon' ? f.geometry.coordinates : f.geometry.coordinates.flat() } });
      const best = fs => { const r = nearest(fs.map(lines), place.ll); return r.m <= 35 ? r.f.f : null; };
      const f = near.find(f => contains(f.geometry, place.ll)) || best(near.filter(f => !f.properties.g)) || best(near);
      if (!f) return;
      d.mine = f.properties; ctx.map.setFilter('age-mine', ['==', ['id'], f.id]); ctx.updatePlace();
    });
  },
  answer(ctx, d, place) {
    const f = d.hex.features.find(f => contains(f.geometry, place.ll)), p = f?.properties, m = d.mine; if (!p && !m) return null;
    const around = p ? `${fmt.pct(100 * p.c4 / p.n)} of the ${fmt.int(p.n)} buildings within about two blocks were standing by 1939. ` : '';
    return m ? { headline: builtIn(m.y), text: `${m.n ? `${m.n}. ` : ''}${around}${p ? `The typical one dates from ${p.med}.` : ''}` } : { headline: `Typically built around ${p.med}`, text: around.trim() };
  },
  legend(ctx, d, s) {
    const t = ctx.theme, near = close(ctx), [old, fresh] = standing(t), unknown = { label: 'Year not recorded', color: noData[t] };
    const note = h('p', { class: 'hint' }, near ? 'Point at a building to see its year.' : 'Zoom in, or search for an address, to see every building.');
    if (s.show === 'typical') return [ramp(near ? 'Year built' : 'Typical year built', [...ramps.amber[t]].reverse(), yrs.map(String)), near && keys(null, [unknown]), note].filter(Boolean);
    if (!near) return [ramp('Share of today’s buildings already standing', ramps.amber[t], pct.map(fmt.pct)), note];
    return [keys(null, [s.dec > 0 && { label: 'Already standing', color: old }, { label: s.dec === 0 ? 'Built before 1900' : `Built in the ${d.decades[s.dec]}`, color: fresh }, { label: 'Not built yet', color: t === 'dark' ? '#262a2f' : '#e6e8ea' }, unknown].filter(Boolean)), note];
  },
  chart: (ctx, d, s) => columns('Buildings standing today, by decade built', d.hist, { label: i => i === 0 ? 'Pre-1900' : d.decades[i], fmt: fmt.int, upTo: s.show === 'grow' ? s.dec : d.hist.length, ticks: [0, 5, 9, 13], onpick: dec => ctx.set({ dec, show: 'grow' }) }),
  views: [
    { label: 'Midtown, building by building', text: 'Small buildings from before 1910 stand beside towers from the 1920s and 1930s.', camera: { center: [-73.9857, 40.7484], zoom: 15.4 }, state: { show: 'typical' } },
    { label: 'Along the elevated lines', text: 'Set the slider to 1909, then 1929, and watch Queens and the Bronx fill in.', camera: { center: [-73.89, 40.79], zoom: 11 }, state: { show: 'grow', dec: 3 } },
    { label: 'Staten Island', text: 'Much of it was built after the Verrazzano-Narrows Bridge opened in 1964.', camera: { center: [-74.15, 40.58], zoom: 11.2 }, state: { show: 'typical' } },
  ],
  read: 'From afar, the city is divided into equal hexagons about two blocks wide, colored by the buildings inside them. Zoom in and each building appears with its own year. Move the slider, or press play, to watch them go up.',
  caveats: ['Only buildings standing today are shown. Anything demolished is invisible, so older periods look emptier than they really were.', 'Many dates before about 1965 are City estimates, often rounded to years such as 1920 or 1930. Where the year is round, this map says “around”.', 'The year is when a building was first finished. Later additions and gut renovations are not shown.', 'Garages and sheds are drawn but not counted in the hexagons, the chart, or the totals.'],
  sources: s => [{ name: 'Building Footprints, City of New York', url: 'https://data.cityofnewyork.us/d/5zhs-2jue', when: `${fmt.int(s.age.drawn)} outlines. ${fmt.int(s.age.total)} main buildings have a year, and ${fmt.int(s.age.undated)} do not` }],
};
