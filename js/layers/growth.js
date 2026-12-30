import { contains, fmt, h } from '../core/util.js';
import { keys } from '../core/legend.js';
import { bars, columns } from '../core/charts.js';

/** Years the slider stops at. The same list is in scripts/build.py, and a test compares them. */
export const STEPS = [1660, 1700, 1730, 1760, 1790, 1800, 1810, 1820, 1830, 1840, 1850, 1860, 1870, 1880, 1890, 1900, 1910, 1920, 1930, 1940, 1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020, 2025];
const SQMI = 2500 / 2589988;                                            // one square, 50 meters on a side, in square miles
const N = STEPS.length, at = y => STEPS.indexOf(y);
const STAGES = [
  { to: 1790, years: '1624 to 1790', name: 'A small port', text: 'The Lenape had lived here for thousands of years before the Dutch arrived, and were pushed off their land. The new town filled only the tip of Manhattan. Most of what is now the city was farms, woods, and marsh.' },
  { to: 1860, years: '1790 to 1860', name: 'The walking city', text: 'Trade made New York the largest city in the country. Most people walked to work, so it spread north a few blocks at a time and packed in tightly. Ferries turned Brooklyn into a city of its own.' },
  { to: 1900, years: '1860 to 1900', name: 'Rails and bridges', text: 'Elevated trains and the Brooklyn Bridge let people live farther from work. Harlem and central Brooklyn filled in. In 1898, five boroughs became one city.' },
  { to: 1930, years: '1900 to 1930', name: 'The subway city', text: 'Trains reached open fields, and builders followed. Apartments and small houses filled the Bronx, Brooklyn, and western Queens.' },
  { to: 1970, years: '1930 to 1970', name: 'The age of the car', text: 'Bridges and highways opened eastern Queens and Staten Island to new houses. In older areas, towers and roads replaced whole neighborhoods, and many thousands of people were forced to move.' },
  { to: 2025, years: '1970 to today', name: 'Filling in', text: 'Little open land was left. The city grew by filling gaps, building across Staten Island, and turning old docks, rail yards, and factories into homes.' },
];
export const stageOf = k => STAGES.findIndex(s => STEPS[k] <= s.to);
// Oldest to newest, then the squares added since the last stop.
const COLORS = { light: ['#4d1f04', '#8a3b0c', '#bd5a18', '#e0742b', '#f0a05f', '#f5bf8d'], dark: ['#fde3c8', '#f8bd87', '#ee9148', '#c9641f', '#94480f', '#6a3510'] };
const FRESH = { light: '#1b64be', dark: '#6fb4ff' }, WATER = { light: '#a9c6e4', dark: '#24486c' }, LINE = { light: '#17181a', dark: '#ffffff' };

const CODE = new Map([...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'].map((c, i) => [c, i]));
/** One number per square: 255 for never built on, else the step it was first built on, plus N if that is an estimate. */
export function unpack(text, size) {
  const out = new Uint8Array(size).fill(255); let k = 0;
  for (const [, c, run] of text.matchAll(/([A-Za-z0-9.])(?:~(\d+)~)?/g)) { const n = +run || 1; if (c !== '.') out.fill(CODE.get(c), k, k + n); k += n; }
  return out;
}
/** Latitude to the height the browser draws it at, and back. */
export const merc = lat => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)), latOf = m => (2 * Math.atan(Math.exp(m)) - Math.PI / 2) * 180 / Math.PI;
/** The step a spot was first built on, looking a square or two around it so that a street counts with its block. */
export function builtAt(d, [lon, lat]) {
  const x = Math.floor((lon - d.west) / d.dx), y = Math.floor((d.top - merc(lat)) / (d.dx * Math.PI / 180));
  for (const r of [0, 1, 2]) {
    let best = null;
    for (let j = y - r; j <= y + r; j++) for (let i = x - r; i <= x + r; i++) { const v = i < 0 || j < 0 || i >= d.w || j >= d.h ? 255 : d.grid[j * d.w + i]; if (v < 255 && (!best || v % N < best.step)) best = { step: v % N, guess: v >= N }; }
    if (best) return best;
  }
  return null;
}
const since = k => k === 0 ? 'By 1660' : `Between ${STEPS[k - 1]} and ${STEPS[k]}`;
const inCity = (d, ll) => d.limits.features.find(f => contains(f.geometry, ll))?.properties.y;
const people = (d, k) => d.people.find(p => p[0] === Math.min(2020, STEPS[k]));
const total = p => p.slice(1).reduce((a, b) => a + b, 0) * 1000;
const share = (d, k) => 100 * d.sum[k] / d.sum.at(-1);

/** Metres from a spot to a line, treating the ground as flat, which is fine across a city. */
function away(ll, g) {
  const kx = 84400, ky = 110950; let best = Infinity;
  for (const line of g.type === 'LineString' ? [g.coordinates] : g.coordinates) for (let i = 1; i < line.length; i++) {
    const ax = (line[i - 1][0] - ll[0]) * kx, ay = (line[i - 1][1] - ll[1]) * ky, bx = (line[i][0] - line[i - 1][0]) * kx, by = (line[i][1] - line[i - 1][1]) * ky;
    const t = Math.max(0, Math.min(1, -(ax * bx + ay * by) / (bx * bx + by * by || 1))); best = Math.min(best, Math.hypot(ax + t * bx, ay + t * by));
  }
  return best;
}

/** Color every square for one stop on the slider. */
function draw(ctx, d, k) {
  const g = d.canvas?.getContext('2d'); if (!g?.putImageData) return;
  const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), px = ([r, gr, b]) => (255 << 24 | b << 16 | gr << 8 | r) >>> 0;
  const look = new Uint32Array(256);
  for (let s = 0; s <= k; s++) look[s] = look[s + N] = px(rgb(s === k ? FRESH[ctx.theme] : COLORS[ctx.theme][stageOf(s)]));
  const img = g.createImageData(d.w, d.h), out = new Uint32Array(img.data.buffer);
  for (let i = 0; i < out.length; i++) out[i] = look[d.grid[i]];
  g.putImageData(img, 0, 0);
  // The map engine rereads the picture only while it is "playing", so play it for one frame.
  const src = ctx.map.getSource('growth'); if (!src?.play) return;
  src.play(); ctx.map.once('render', () => ctx.alive && src.pause()); ctx.map.triggerRepaint();
}

export default {
  id: 'growth', icon: 'growth', topic: 'buildings',
  question: 'How did the city grow?', form: 'A timelapse from 1660 to today, with train lines, landfill, and changing borders', placeZoom: 13.5,
  controls: [
    { id: 'rail', type: 'toggle', label: 'Show train lines as they open', default: true },
    { id: 'events', type: 'toggle', label: 'Show what happened, and where', default: true },
    { id: 'year', type: 'time', label: 'Years', min: 0, max: N - 1, default: N - 1, speed: 1300, fmt: v => String(STEPS[v]) },
  ],
  async load(ctx) {
    const d = await ctx.data('growth');
    if (!d.grid) { d.grid = unpack(d.cells, d.w * d.h); d.added = STEPS.map((_, k) => d.count.reduce((n, c) => n + c[k], 0)); let n = 0; d.sum = d.added.map(v => n += v); }
    return d;
  },
  guess: d => ({ prompt: 'How much of the land with buildings today was already built on by 1900?', min: 0, max: 100, step: 1, start: 50, answer: Math.round(share(d, at(1900))), close: 6, fmt: fmt.pct }),
  finding: d => `By 1900, after nearly 300 years of growth, only ${fmt.pct(share(d, at(1900)))} of the land that has buildings today had been built on. In the next 30 years, builders reached another ${fmt.pct(share(d, at(1930)) - share(d, at(1900)))} of it, as subways reached farmland. Press play to watch.`,
  mount(ctx, d) {
    const t = ctx.theme, dark = t === 'dark', edge = dark ? '#16181b' : '#fff', dy = d.dx * Math.PI / 180, e = d.west + d.w * d.dx, s = latOf(d.top - d.h * dy), n = latOf(d.top);
    ctx.hideBasemapBuildings();
    ctx.geojson('growth-limits', d.limits); ctx.geojson('growth-shore', d.shore); ctx.geojson('growth-rail', d.rail);
    ctx.geojson('growth-events', { type: 'FeatureCollection', features: d.events.map((v, i) => ({ type: 'Feature', id: i, properties: { i, k: STEPS.findIndex(y => v.y <= y), t: `${v.y}  ${v.name}` }, geometry: { type: 'Point', coordinates: v.ll } })) });
    d.canvas = document.createElement('canvas'); d.canvas.width = d.w; d.canvas.height = d.h;
    ctx.source('growth', { type: 'canvas', canvas: d.canvas, animate: false, coordinates: [[d.west, n], [e, n], [e, s], [d.west, s]] });
    ctx.layer({ id: 'growth-land', type: 'fill', source: 'growth-limits', paint: { 'fill-color': dark ? '#000000' : '#8b9096', 'fill-opacity': 0 } }, 'roads');
    ctx.layer({ id: 'growth', type: 'raster', source: 'growth', paint: { 'raster-resampling': 'nearest', 'raster-fade-duration': 0, 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 12, .95, 15, .6] } }, 'roads');
    ctx.layer({ id: 'growth-shore', type: 'fill', source: 'growth-shore', paint: { 'fill-color': WATER[t] } }, 'roads');
    ctx.layer({ id: 'growth-limits', type: 'line', source: 'growth-limits', layout: { 'line-join': 'round' }, paint: { 'line-color': LINE[t], 'line-width': 1.2, 'line-opacity': .6 } });
    ctx.layer({ id: 'growth-rail', type: 'line', source: 'growth-rail', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': dark ? '#7fe0c0' : '#00785a', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.2, 13, 3] } });
    ctx.layer({ id: 'growth-dots', type: 'circle', source: 'growth-events', paint: { 'circle-color': edge, 'circle-stroke-color': LINE[t], 'circle-stroke-width': 3, 'circle-radius': 5 } }, 'top');
    ctx.layer({ id: 'growth-names', type: 'symbol', source: 'growth-events', layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-variable-anchor': ['left', 'right', 'top', 'bottom'], 'text-radial-offset': .8, 'text-justify': 'auto', 'text-max-width': 11, 'text-padding': 1 }, paint: { 'text-color': LINE[t], 'text-halo-color': edge, 'text-halo-width': 2 } }, 'top');
    ctx.hover(['growth-dots', 'growth-names', 'growth-rail', 'growth-shore', 'growth-land'], (f, ll) => {
      const p = f.properties, k = ctx.state.year, id = f.layer.id;
      if (id === 'growth-dots' || id === 'growth-names') { const v = d.events[p.i]; return { title: `${v.y}: ${v.name}`, sub: v.text }; }
      if (id === 'growth-rail') return { title: p.n, sub: `Opened in ${p.y}${p.e < 9999 ? `, closed in ${p.e}` : ''}` };
      if (id === 'growth-shore') return { title: p.n || 'Once water', sub: `Filled in by about ${p.e}` };
      const c = ll && builtAt(d, [ll.lng, ll.lat]); if (!c || c.step > k) return null;
      return { title: 'First built on', big: c.step === 0 ? 'By 1660' : `${STEPS[c.step - 1]} to ${STEPS[c.step]}`, sub: c.guess ? 'An estimate' : '' };
    }, 0);
  },
  update(ctx, d, s) {
    const k = s.year, y = STEPS[k], show = (id, on) => ctx.map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    draw(ctx, d, k);
    ctx.paint('growth-land', { 'fill-opacity': ['case', ['<=', ['get', 'y'], y], 0, ctx.theme === 'dark' ? .4 : .22] });
    ctx.map.setFilter('growth-limits', ['<=', ['get', 'y'], y]);
    ctx.map.setFilter('growth-shore', ['>', ['get', 'e'], y]);
    ctx.map.setFilter('growth-rail', ['all', ['<=', ['get', 'y'], y], ['>', ['get', 'e'], y]]);
    for (const id of ['growth-dots', 'growth-names']) { ctx.map.setFilter(id, ['==', ['get', 'k'], k]); show(id, s.events); }
    show('growth-rail', s.rail);
  },
  answer(ctx, d, place) {
    const c = builtAt(d, place.ll), joined = inCity(d, place.ll), list = [], near = d.rail.features.filter(f => away(place.ll, f.geometry) < 805).sort((a, b) => a.properties.y - b.properties.y)[0]?.properties, wet = d.shore.features.filter(f => contains(f.geometry, place.ll)).at(-1);
    if (wet) list.push(['Once water', `Filled in by about ${wet.properties.e}`]);
    if (joined) list.push(['Part of New York City', joined === 1660 ? 'From the start' : `Since ${joined}`]);
    list.push(['First train line within half a mile', near ? `${near.n}, ${near.y}` : 'None']);
    if (!c) return { headline: 'No building on record here', text: 'This is a park, water, a road, or other open land.', list };
    return { headline: c.step === 0 ? 'First built on by 1660' : `First built on between ${STEPS[c.step - 1]} and ${STEPS[c.step]}`, text: `${c.guess ? 'This is an estimate, because no exact date survives. ' : ''}By ${STEPS[c.step]}, ${fmt.pct(share(d, c.step)).replace(/^0%$/, 'less than 1%')} of today’s built-up land had buildings.`, list };
  },
  legend(ctx, d, s) {
    const k = s.year, i = stageOf(k), g = STAGES[i], t = ctx.theme, news = d.events.filter(v => v.y <= STEPS[k] && v.y > (STEPS[k - 1] || 0)), pop = people(d, k);
    return [
      h('div', { class: 'era', c: COLORS[t][i] }, h('small', {}, g.years), h('b', {}, g.name), h('p', {}, g.text),
        h('p', { class: 'now' }, h('b', {}, String(STEPS[k])), ` ${share(d, k) < 1 ? 'Less than 1%' : fmt.pct(share(d, k))} of today’s built-up land${pop ? `, ${fmt.int(total(pop))} people${pop[0] === STEPS[k] ? '' : ` in ${pop[0]}`}` : ''}`),
        news.length > 0 && h('ul', {}, news.map(v => h('li', {}, h('b', {}, `${v.y} ${v.name}. `), v.text)))),
      h('div', { class: 'legend' }, h('div', { class: 't' }, 'Six stages of growth, by when land was first built on'), h('div', { class: 'eras' }, STAGES.map((x, j) =>
        h('button', { 'aria-pressed': String(j === i), onclick: () => ctx.set({ year: at(x.to) }) }, h('span', { class: 'sw', c: COLORS[t][j] }), h('span', {}, x.name), h('span', { class: 'n' }, x.years))))),
      keys(null, [{ label: k ? `Added from ${STEPS[k - 1]} to ${STEPS[k]}` : 'Built by 1660', color: FRESH[t] }, STEPS[k] < 1996 && { label: 'Still water then, land now', color: WATER[t] }, s.rail && k >= at(1840) && { label: 'Train lines running', color: t === 'dark' ? '#7fe0c0' : '#00785a', shape: 'line' }].filter(Boolean),
        { hint: STEPS[k] < 1898 ? 'The outline is New York City’s border at the time. Dimmed land was not part of the city yet.' : 'The outline is the city’s border.' }),
    ];
  },
  chart(ctx, d, s) {
    const k = s.year, first = at(1790), pop = people(d, k), dec = STEPS.slice(first, -1), label = i => String(dec[i]), ticks = [0, 11, dec.length - 1], onpick = i => ctx.set({ year: i + first });
    return [
      columns('People living in today’s five boroughs', d.people.map(total), { label, fmt: fmt.int, at: Math.min(k, N - 2) - first, ticks, onpick }),
      pop && bars(`People by borough, ${pop[0]}`, d.boros.map((label, i) => ({ label, value: pop[i + 1] * 1000 })), fmt.int),
      columns('Square miles first built on since the stop before', dec.map((_, i) => d.added[i + first] * SQMI), { label, fmt: fmt.one, at: k - first, ticks, onpick }),
    ].filter(Boolean);
  },
  table: (ctx, d) => ({ title: 'Growth by year', columns: [{ key: 'year', label: 'Year' }, { key: 'share', label: 'Share of today’s built-up land', fmt: v => `${v.toFixed(1)}%` }, { key: 'area', label: 'Square miles built on', fmt: fmt.one }, { key: 'pop', label: 'People', fmt: v => v ? fmt.int(v) : 'No census' }],
    rows: STEPS.map((y, k) => ({ year: String(y), share: share(d, k), area: d.sum[k] * SQMI, pop: d.people.some(p => p[0] === y) ? total(people(d, k)) : 0 })) }),
  views: [
    { label: 'The first shoreline', text: 'In 1760 the shore was a few blocks inland from where it is now. The dark or pale blue areas were still water, and were filled in later.', camera: { center: [-74.006, 40.711], zoom: 13.6 }, state: { year: at(1760) } },
    { label: 'Two cities, one river', text: 'By 1860 New York and Brooklyn were separate cities facing each other across the East River.', camera: { center: [-73.982, 40.712], zoom: 12 }, state: { year: at(1860) } },
    { label: 'Subways into the fields', text: 'Step back to 1910, then forward. Western Queens fills in around the new lines.', camera: { center: [-73.885, 40.735], zoom: 11.6 }, state: { year: at(1930) } },
    { label: 'Staten Island after the bridge', text: 'More of the island was first built on in the 1960s, when the Verrazzano-Narrows Bridge opened, than in any other decade.', camera: { center: [-74.14, 40.58], zoom: 11.2 }, state: { year: at(1970) } },
  ],
  read: 'Each small square is about half a block wide. It appears in the period when it was first built on. Blue squares are new since the last stop on the slider, and older ones fade into the color of their stage. Press play, or pick a stage. Click anywhere to learn about one spot. To see single buildings, open “When was my block built?”',
  caveats: ['Early growth is partly estimated. About one square in seven is known only from an 1800s atlas, or from a City record that says 1900 when it means “around then”. We spread those dates to match measured growth and census counts, moving outward from the oldest parts of town.',
    'A square counts from its first known building. Buildings torn down before the mid-1900s, outside the areas old atlases cover, are missing, so the outer boroughs look emptier in the 1800s than they were.',
    'Many City dates are rounded to 1910, 1920, or 1930, so growth looks more sudden in those years than it was.',
    'Land filled in from water, and its dates, come from volunteers who trace old maps. They are most complete in Manhattan, and approximate.',
    'Streets, labels, and parks in the background are today’s.'],
  sources: s => [
    { name: 'Building Footprints, City of New York', url: 'https://data.cityofnewyork.us/d/5zhs-2jue', when: 'Years built, with buildings demolished since the 1990s' },
    { name: 'Landmark and Historic District Building Database', url: 'https://data.cityofnewyork.us/d/gpmc-yuvp', when: `Researched dates for ${fmt.int(s.growth.researched)} buildings` },
    { name: 'Building Inspector, New York Public Library', url: 'https://github.com/nypl-spacetime/etl-building-inspector', when: `${fmt.int(s.growth.atlas)} buildings traced from atlases of 1855 to 1915` },
    { name: 'OpenHistoricalMap', url: 'https://www.openhistoricalmap.org/', when: 'Train lines, old shorelines, and the city’s borders' },
    { name: 'The Rise and Fall of Manhattan’s Densities, Angel and Lamson-Hall', url: 'https://marroninstitute.nyu.edu/uploads/content/Manhattan_Densities_Low_Res,_1_January_2015.pdf', when: 'How fast Manhattan spread, 1800 to 1910' },
    { name: 'Population of New York City and its boroughs, from the U.S. Census', url: 'https://web.archive.org/web/20240217132240/http://www.demographia.com/dm-nyc.htm', when: '1790 to 2020, rounded to thousands' },
  ],
};
