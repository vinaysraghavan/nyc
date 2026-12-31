import { other, ramps } from '../core/colors.js';
import { data, unzip } from '../core/data.js';
import { fmt } from '../core/util.js';
import { keys, ramp } from '../core/legend.js';
import { columns } from '../core/charts.js';
import { merc, latOf, unpack } from './growth.js';
import { daylight, hoursOf, readings, readTile, sideSun, stretches, sunAt, sunny, tilesIn, toLngLat, toMetres, trace } from './shade.js';

const NEAR = 14.5, NONE = 255, breaks = [2, 4, 6, 8, 10], REACH = 1200;           // metres to look for buildings around a spot
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const day = m => `${MONTHS[m - 1]} 21`, sheet = m => Math.abs(m - 6);             // the sun takes the same path in May as in July, and so on
/** Minutes after midnight as a time of day. */
export const clock = t => { const m = Math.round(t / 5) * 5, h = Math.floor(m / 60) % 24; return m % 1440 === 720 ? 'noon' : `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'a.m.' : 'p.m.'}`; };
export const hours = v => { const r = Math.round(v * 2) / 2; return v > 0 && r === 0 ? 'under half an hour' : r === .5 ? 'half an hour' : `${Number.isInteger(r) ? r : r.toFixed(1)} hour${r === 1 ? '' : 's'}`; };
const about = v => v ? `about ${hours(v)}`.replace('about under', 'under') : 'none';
const spans = (v, w) => !v ? 'None' : `${about(v).replace(/^./, c => c.toUpperCase())}, ${w.length ? w.map(([a, b]) => `${clock(a)} to ${clock(b)}`).join(', ') : 'in short bursts'}`;
const near = ctx => ctx.map.getZoom() >= NEAR;
const shades = t => t === 'light' ? [...ramps.amber.light].reverse() : ramps.amber.dark;                  // shade is dark and sun is bright on both backgrounds
const step = v => breaks.filter(b => v >= b).length;
const LOOK = { light: { sun: '#fbe7b2', shade: '#5b6474', wall: '#e3e7ec', edge: '#a3aab4' }, dark: { sun: '#8a7440', shade: '#1a2130', wall: '#565e69', edge: '#16181b' } };

const squareAt = (d, [lon, lat]) => { const x = Math.floor((lon - d.west) / d.dx), y = Math.floor((d.top - merc(lat)) / (d.dx * Math.PI / 180)); return x < 0 || y < 0 || x >= d.w || y >= d.h ? null : y * d.w + x; };
/** Average hours of sun around a spot in the loaded month, or null on water and outside the city. */
export const hoursAt = (d, ll) => { const i = squareAt(d, ll), v = i == null || !d.grid ? NONE : d.grid[i]; return v === NONE ? null : v / 2; };

function show(ctx, id) {                                                          // the map engine rereads a picture only while it is "playing"
  const src = ctx.map.getSource(id); if (!src?.play) return;
  src.play(); ctx.map.once('render', () => ctx.alive && src.pause()); ctx.map.triggerRepaint();
}
function drawGrid(ctx, d, only) {
  const g = d.canvas?.getContext('2d'); if (!g?.putImageData || !d.grid) return;
  const look = new Uint32Array(256), rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  for (let i = 0; i < 40; i++) { const k = step(i / 2), [r, gr, b] = rgb(shades(ctx.theme)[k]); look[i] = ((only == null || only === k ? 255 : 20) << 24 | b << 16 | gr << 8 | r) >>> 0; }
  const img = g.createImageData(d.w, d.h), out = new Uint32Array(img.data.buffer);
  for (let i = 0; i < out.length; i++) out[i] = look[d.grid[i]];
  g.putImageData(img, 0, 0); show(ctx, 'sun');
}

/** Outlines and heights for every tile touching a box in metres. Tiles stay in memory once read. */
async function buildingsIn(d, box) {
  const want = tilesIn(box, d.zoom).filter(t => d.have.has(t));
  const all = await Promise.all(want.map(t => {
    if (!d.read.has(t)) {
      const [x, y] = t.split('/').map(Number), p = fetch(new URL(`../../data/buildings/${d.zoom}/${t}.pbf.gz`, import.meta.url)).then(async r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return readTile(new Uint8Array(await unzip(r)), x, y, d.zoom); });
      p.catch(() => d.read.delete(t)); d.read.set(t, p);
    }
    return d.read.get(t);
  }));
  return all.flat();
}
/** Draw this moment's shadows for the part of the city on screen. */
function drawShade(ctx, d, s) {
  const v = d.view, g = v && d.shade?.getContext('2d'); if (!g?.fill) return;
  const c = d.shade, sun = sunAt(s.month, s.time * 10), night = sun.up <= .01;
  g.clearRect(0, 0, c.width, c.height); g.fillStyle = LOOK[ctx.theme].shade;
  if (night) g.fillRect(0, 0, c.width, c.height);
  else {
    const [x0, y0, x1, y1] = v.box, lean = 1 / Math.tan(sun.up), ex = -Math.sin(sun.way) * lean, ey = -Math.cos(sun.way) * lean;
    const seen = v.buildings.filter(b => { const h = Math.min(b.h, 3000 / lean), dx = ex * h, dy = ey * h; return b.box[2] + Math.max(0, dx) > x0 && b.box[0] + Math.min(0, dx) < x1 && b.box[3] + Math.max(0, dy) > y0 && b.box[1] + Math.min(0, dy) < y1; });
    for (let i = 0; i < seen.length; i += 400) { g.beginPath(); trace(g, seen.slice(i, i + 400), sun, [x0, y1, c.width / (x1 - x0)]); g.fill(); }
  }
  show(ctx, 'sun-shade');
}
/** Load what the new view needs, then draw it. */
async function look(ctx, d) {
  if (!near(ctx)) { d.view = null; ctx.status(''); return; }
  const mine = d.turn = (d.turn || 0) + 1, b = ctx.map.getBounds(), mid = toMetres(ctx.map.getCenter().toArray()), [a, z] = [toMetres(b.getSouthWest().toArray()), toMetres(b.getNorthEast().toArray())];
  const limit = (v, i) => Math.max(mid[i] - 2400, Math.min(mid[i] + 2400, v)), pad = 150, box = [limit(a[0], 0) - pad, limit(a[1], 1) - pad, limit(z[0], 0) + pad, limit(z[1], 1) + pad];     // a tilted view can reach the horizon
  try {
    const buildings = await buildingsIn(d, [box[0] - REACH, box[1] - REACH, box[2] + REACH, box[3] + REACH]);
    if (!ctx.alive || mine !== d.turn) return;
    const w = box[2] - box[0], tall = box[3] - box[1], k = Math.min(1800 / Math.max(w, tall), 3);
    d.shade.width = Math.round(w * k); d.shade.height = Math.round(tall * k); d.view = { box, buildings };
    ctx.map.getSource('sun-shade')?.setCoordinates?.([[box[0], box[3]], [box[2], box[3]], [box[2], box[1]], [box[0], box[1]]].map(toLngLat));
    ctx.status(''); drawShade(ctx, d, ctx.state);
  } catch { if (ctx.alive && mine === d.turn) ctx.status('The buildings here did not load. Move the map to try again.'); }
}
async function loadMonth(ctx, d, month) {
  const k = d.want = sheet(month); if (d.shown === k) return;
  const g = await data(`sun-${k}`); d.grids[k] ||= unpack(g.cells, d.w * d.h);
  if (ctx.alive && d.want === k) { d.grid = d.grids[k]; d.shown = k; drawGrid(ctx, d, ctx.state.only); ctx.refresh(true); }
}
const best = d => d.mine?.sides.reduce((a, b) => b.year[11] + b.year[5] > a.year[11] + a.year[5] ? b : a);

export default {
  id: 'sun', icon: 'shadow', topic: 'environment',
  question: 'When does my block get sun?', form: 'Building shadows through the day and the year', placeZoom: 16.5,
  controls: [
    { id: 'month', type: 'range', label: 'Time of year:', min: 1, max: 12, step: 1, default: 12, fmt: day },
    { id: 'tall', type: 'toggle', label: 'Show the buildings in 3D', default: false, when: s => !!s.near },
    { id: 'time', type: 'time', label: 'Time of day', min: 30, max: 126, default: 72, speed: 140, when: s => !!s.near, fmt: v => clock(v * 10) },
    { id: 'near', type: 'hidden', default: 0 }, { id: 'only', type: 'hidden', default: null },
  ],
  async load(ctx) {
    const d = { ...await ctx.data('sun'), grids: {}, read: new Map(), mine: null }, k = sheet(ctx.state?.month || 12), g = await ctx.data(`sun-${k}`);
    d.have = new Set(d.tiles); d.grid = d.grids[k] = unpack(g.cells, d.w * d.h); d.shown = k; return d;
  },
  guess: (d, { sun: s }) => ({ prompt: `On December 21, the sun is up for about ${Math.round(s.day[6])} hours. For how many of them does it reach a typical patch of open ground in the city?`, min: 0, max: 9, step: .5, start: 7, close: .5, answer: Math.round(s.city[6] * 2) / 2, fmt: v => hours(v).replace('0 hours', 'None') }),
  finding: (d, { sun: s }) => `On December 21, the shortest day, buildings leave a typical patch of open ground about ${hours(s.city[6])} of direct sun out of a possible ${Math.round(s.day[6])}. On June 21 it gets about ${hours(s.city[0])} out of ${Math.round(s.day[0])}. The winter sun stays low, so shadows stretch much farther: close to ${Math.round(s.dark_pct[6] / 5) * 5}% of the city gets less than two hours in December, compared with ${Math.round(s.dark_pct[0])}% in June.`,
  mount(ctx, d) {
    const l = LOOK[ctx.theme], dy = d.dx * Math.PI / 180, e = d.west + d.w * d.dx, n = latOf(d.top), s = latOf(d.top - d.h * dy), B = ['*', ['coalesce', ['get', 'h'], 12], .3048];
    d.canvas = document.createElement('canvas'); d.canvas.width = d.w; d.canvas.height = d.h; d.shade = document.createElement('canvas'); d.shade.width = d.shade.height = 8; d.view = null;
    ctx.source('sun', { type: 'canvas', canvas: d.canvas, animate: false, coordinates: [[d.west, n], [e, n], [e, s], [d.west, s]] });
    ctx.source('sun-shade', { type: 'canvas', canvas: d.shade, animate: false, coordinates: [[-74, 40.7], [-73.999, 40.7], [-73.999, 40.699], [-74, 40.699]] });
    ctx.geojson('sun-land', ctx.ntas); ctx.tiles('sun-buildings', 'buildings', d.zoom, d.tiles); ctx.geojson('sun-mine', { type: 'FeatureCollection', features: [] });
    ctx.hideBasemapBuildings();
    ctx.layer({ id: 'sun', type: 'raster', source: 'sun', maxzoom: NEAR, paint: { 'raster-resampling': 'nearest', 'raster-fade-duration': 0, 'raster-opacity': .92 } }, 'roads');
    ctx.layer({ id: 'sun-land', type: 'fill', source: 'sun-land', paint: { 'fill-color': l.sun, 'fill-opacity': ['step', ['zoom'], 0, NEAR, 1] } }, 'roads');
    ctx.layer({ id: 'sun-shade', type: 'raster', source: 'sun-shade', minzoom: NEAR, paint: { 'raster-fade-duration': 0, 'raster-opacity': ctx.theme === 'dark' ? .85 : .62 } });      // over the streets, which lie in shadow too
    ctx.layer({ id: 'sun-flat', type: 'fill', source: 'sun-buildings', 'source-layer': 'buildings', minzoom: NEAR, paint: { 'fill-color': l.wall } });
    ctx.layer({ id: 'sun-edge', type: 'line', source: 'sun-buildings', 'source-layer': 'buildings', minzoom: NEAR, paint: { 'line-color': l.edge, 'line-width': .6 } });
    ctx.layer({ id: 'sun-tall', type: 'fill-extrusion', source: 'sun-buildings', 'source-layer': 'buildings', minzoom: NEAR, layout: { visibility: 'none' }, paint: { 'fill-extrusion-color': l.wall, 'fill-extrusion-height': B, 'fill-extrusion-opacity': .93 } });
    ctx.layer({ id: 'sun-mine', type: 'line', source: 'sun-mine', layout: { 'line-join': 'round' }, paint: { 'line-color': ctx.theme === 'dark' ? '#fff' : '#17181a', 'line-width': 3 } });
    ctx.hover(['sun-tall', 'sun-flat', 'sun-land'], (f, ll) => {
      if (f.layer.id !== 'sun-land') return { big: `${fmt.int(f.properties.h ?? 12)} feet tall`, title: f.properties.n || 'Building', sub: 'Click for the sun around it' };
      if (near(ctx)) return { title: 'Open ground', sub: 'Click for the hours it gets sun' };
      const v = ll && hoursAt(d, [ll.lng, ll.lat]); return v == null ? null : { big: `About ${hours(v)}`, title: `of direct sun on ${day(ctx.state.month)}`, sub: f.properties.name };
    }, 0);
    const moved = () => { const now = near(ctx) ? 1 : 0; if (now !== ctx.state.near) ctx.set({ near: now }); look(ctx, d); };
    ctx.on('moveend', moved);
    ctx.onDispose(() => { ctx.status(''); d.view = null; if (ctx.state.tall && ctx.map.getPitch()) ctx.map.jumpTo({ pitch: 0, bearing: 0 }); });      // at once: the next map's own move would cut a slow one short
    if (ctx.state.tall && ctx.map.getPitch() < 10) ctx.map.jumpTo({ pitch: 55 });      // a link, or a change of theme
    look(ctx, d);
  },
  update(ctx, d, s, patch) {
    s.near = near(ctx) ? 1 : 0;
    if (!patch || 'month' in patch) loadMonth(ctx, d, s.month).catch(() => ctx.alive && ctx.status('That month did not load. Try another.'));
    if (!patch || 'only' in patch) drawGrid(ctx, d, s.only);
    if (!patch || 'month' in patch || 'time' in patch) drawShade(ctx, d, s);
    if (!patch || 'tall' in patch) {
      for (const [id, on] of [['sun-tall', s.tall], ['sun-flat', !s.tall], ['sun-edge', !s.tall]]) ctx.map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
      if (patch) s.tall ? ctx.map.easeTo({ pitch: 55, duration: 600 }) : ctx.map.getPitch() && ctx.map.jumpTo({ pitch: 0, bearing: 0 });
    }
  },
  /** Work out the skyline around the chosen spot, or beside each wall of the building there. */
  async onPlace(ctx, d, place) {
    d.mine = null; d.asked = place; const line = features => ctx.map.getSource('sun-mine')?.setData({ type: 'FeatureCollection', features });
    line([]); if (!place) return;
    const [x, y] = toMetres(place.ll);
    try {
      const all = await buildingsIn(d, [x - REACH, y - REACH, x + REACH, y + REACH]); if (!ctx.alive || d.asked !== place) return;
      const r = readings(all, x, y);
      d.mine = { ...r, sides: r.sides.map(v => ({ ...v, year: MONTHS.map((_, i) => v.name ? sideSun(v, i + 1).hours : hoursOf(sunny(v.skies[0], i + 1))) })) };
      if (r.building) line([{ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: r.building.rings.map(c => { const o = []; for (let i = 0; i < c.length; i += 2) o.push(toLngLat([c[i], c[i + 1]])); return [...o, o[0]]; }) } }]);
      ctx.updatePlace(); ctx.refresh(true);
    } catch { /* the panel keeps the neighborhood's figures */ }
  },
  answer(ctx, d, place, s) {
    const m = d.mine; if (!m || hoursAt(d, place.ll) == null) return null;
    if (!m.sides.length) return { headline: 'No open ground beside this building', text: 'Other buildings touch it on every side, so there is no spot at street level to measure.' };
    const v = best(d), when = v => spans(v.year[s.month - 1], v.name ? sideSun(v, s.month).when : stretches(sunny(v.skies[0], s.month))), up = daylight(s.month);
    return { headline: v.name ? `The ${v.name.toLowerCase()} side gets the most sun: ${about(v.year[11])} in December, ${about(v.year[5])} in June` : `Direct sun here: ${about(v.year[11])} in December, ${about(v.year[5])} in June`,
      text: `${m.building ? 'This is at street level, just outside the walls. Higher floors usually get more.' : 'This is at ground level, at the spot you picked.'} On ${day(s.month)} the sun rises at ${clock(up[0])} and sets by ${clock(up[1]).replace(/\.$/, '')}.`,
      list: m.building ? m.sides.map(v => [`${v.name} side, ${day(s.month)}`, when(v)]) : [[`Direct sun on ${day(s.month)}`, when(v)]] };
  },
  legend(ctx, d, s) {
    const l = LOOK[ctx.theme], t = ctx.theme;
    if (near(ctx)) return keys(`${day(s.month)}, ${clock(s.time * 10)}`, [{ label: 'In the sun', color: l.sun }, { label: 'In a building’s shadow', color: t === 'dark' ? '#2b2d33' : '#97968c' }, { label: 'Building', color: l.wall }], sunAt(s.month, s.time * 10).up <= .01 ? { hint: 'The sun is down.' } : {});
    return ramp(`Hours of direct sun on ${day(s.month)}`, shades(t), breaks.map(String), { only: s.only, pick: only => ctx.set({ only }) });
  },
  chart(ctx, d, s, place) {
    const v = place && best(d), city = MONTHS.map((_, i) => ctx.summary.sun.city[sheet(i + 1)]);
    return columns(v ? `Hours of direct sun ${v.name ? `on the ${v.name.toLowerCase()} side` : 'at this spot'}, on the 21st of each month` : 'Hours of direct sun on open ground citywide, on the 21st of each month', v ? v.year : city, { label: i => MONTHS[i], fmt: hours, at: s.month - 1, ticks: [0, 5, 11], onpick: i => ctx.set({ month: i + 1 }) });
  },
  table: (ctx, d) => ({ title: 'Hours of direct sun by neighborhood', columns: [{ key: 'name', label: 'Neighborhood' }, ...[['dec', 'December 21'], ['mar', 'March 21'], ['jun', 'June 21']].map(([key, label]) => ({ key, label, fmt: fmt.one }))],
    rows: ctx.ntas.features.filter(f => d.by_nta[f.properties.nta]).map(f => { const v = d.by_nta[f.properties.nta]; return { name: f.properties.name, dec: v[6], mar: v[3], jun: v[0] }; }).sort((a, b) => a.dec - b.dec) }),
  views: [
    { label: 'Towers south of Central Park', text: 'On a December afternoon, the shadows of the thin towers on 57th Street reach deep into the park.', camera: { center: [-73.9765, 40.7672], zoom: 15 }, state: { month: 12, time: 81, tall: false, only: null } },
    { label: 'Long Island City in 3D', text: 'New towers stand beside low warehouses and open rail yards. Press play to watch their shadows sweep across.', camera: { center: [-73.9425, 40.7475], zoom: 15.3, pitch: 50, bearing: -20 }, state: { month: 3, time: 58, tall: true, only: null } },
    { label: 'The whole city in June', text: 'With the sun high, all but the densest blocks get most of the day’s light.', camera: { center: [-73.95, 40.72], zoom: 10.6 }, state: { month: 6, only: null } },
  ],
  read: 'From afar, color shows how many hours of direct sun open ground gets on the 21st of the month you pick: yards, streets, sidewalks, and parks. Zoom in, or search for an address, and the map draws the shadow of every building. Move the slider at the bottom, or press play, to watch them turn through the day. Click any building or patch of ground for its hours of sun.',
  caveats: [
    'Only buildings cast shadows here. Trees, hills, bridges, elevated trains, and scaffolding are left out, so a leafy street or park gets less sun than shown.',
    'It assumes a clear sky. Clouds hide the sun for roughly four of every ten daylight hours in New York.',
    'Each building is drawn as a simple block, as tall as its roof all the way across. Towers with setbacks cast slimmer shadows than these.',
    'Shadows are drawn on the ground, not on other buildings. Upper floors usually get more sun than the street.',
    'The City does not record how tall garages and sheds are, so each is drawn 12 feet tall. Very new buildings may be missing.',
  ],
  sources: () => [
    { name: 'Building Footprints, City of New York', url: 'https://data.cityofnewyork.us/d/5zhs-2jue', when: 'Outlines and roof heights' },
    { name: 'The sun’s position, worked out with the equations of NOAA’s Global Monitoring Laboratory', url: 'https://gml.noaa.gov/grad/solcalc/solareqns.PDF' },
  ],
};
