// Runs every map in every setting with a stand-in page and map, so it needs no browser. Run with ./tests/run.sh
// Catches broken settings, missing data, bad colors, wrong map calls, and text with gaps in it. It cannot judge how things look.
const out = globalThis.print || console.log, read = globalThis.readFile || (await import('node:fs')).readFileSync;
const json = f => JSON.parse(globalThis.readFile ? read(`data/${f}.json`) : read(`data/${f}.json`, 'utf8'));
class El {
  constructor(tag) { this.tagName = tag; this.children = []; this.attrs = {}; this.on = {}; this.style = { setProperty() {} }; this.dataset = {}; this.classList = { add() {}, remove() {}, toggle() {} }; }
  setAttribute(k, v) { this.attrs[k] = String(v); } getAttribute(k) { return this.attrs[k]; } removeAttribute(k) { delete this.attrs[k]; }
  append(...k) { this.children.push(...k); } insertBefore(k) { this.children.push(k); } querySelector() { return null; } remove() {} replaceChildren(...k) { this.children = k; } addEventListener(t, f) { this.on[t] = f; }
  get textContent() { return this.children.map(c => c instanceof El ? c.textContent : String(c)).join(' '); } set textContent(v) { this.children = [v]; }
  all(f, o = []) { if (f(this)) o.push(this); for (const c of this.children) if (c instanceof El) c.all(f, o); return o; }
  getContext() { return { beginPath() {}, closePath() {}, arc() {}, fill() {}, moveTo() {}, lineTo() {}, stroke() {}, getImageData: () => ({}), setTransform() {}, clearRect() {} }; } after() {}
}
globalThis.document = { createElement: t => new El(t), createElementNS: (_, t) => new El(t), getElementById: () => new El('div'), documentElement: new El('html'), querySelector: () => null, body: new El('body'), head: new El('head') };
globalThis.window ??= globalThis; globalThis.requestAnimationFrame ??= () => 0; globalThis.cancelAnimationFrame ??= () => {}; globalThis.matchMedia ??= () => ({ matches: true }); globalThis.clearInterval ??= () => {}; globalThis.setInterval ??= () => 0;
globalThis.atob ??= s => { const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; const o = []; let b = 0, n = 0; for (const c of s) { const v = abc.indexOf(c); if (v < 0) break; b = b << 6 | v; if ((n += 6) >= 8) { n -= 8; o.push(String.fromCharCode(b >> n & 255)); } } return o.join(''); };
// Citi Bike's live feed, as three stations: one empty, one low, one full.
const feed = { station_information: [['a', '6140.05', 'W 21 St & 6 Ave', -73.9941, 40.7417], ['b', 'JC110', 'JC Medical Center', -74.0497, 40.7154], ['c', 'new', 'Brand New St', -73.95, 40.68]].map(([station_id, short_name, name, lon, lat]) => ({ station_id, short_name, name, lon, lat, capacity: 20 })),
  station_status: [['a', 0, 0, 20], ['b', 1, 1, 19], ['c', 20, 7, 0]].map(([station_id, num_bikes_available, num_ebikes_available, num_docks_available]) => ({ station_id, is_installed: 1, num_bikes_available, num_ebikes_available, num_docks_available })) };
const online = globalThis.fetch; globalThis.fetch = async u => { const k = Object.keys(feed).find(k => String(u).includes(k)); if (!k) return online(u); return { ok: true, json: async () => ({ last_updated: 1.79e9, data: { stations: feed[k] } }) }; }; globalThis.innerWidth = 1200; globalThis.innerHeight = 800;

const { layers, collections } = await import('../js/layers/index.js');
const { renderCollection } = await import('../js/core/collection.js');
const { contains } = await import('../js/core/util.js');
const { target } = await import('../js/core/links.js');
/** What a bar or a table row leads to must be a real setting or a real spot. */
const leads = (l, x, state) => {
  if (!x) return true;
  if (x.set) return Object.entries({ ...x.set, ...x.first }).every(([k, v]) => v !== undefined && (l.controls || []).some(c => c.id === k && (!c.options?.length || c.options.some(o => o.value === v))));
  const ll = x.view ? x.view.center : x.ll; return x.boro || ll?.length === 2 && ll.every(Number.isFinite) && (x.view || ll[0] > -74.3 && ll[0] < -73.65 && ll[1] > 40.45 && ll[1] < 40.95);
};
const linked = new Set(); let n = 0, failed = 0; const t = (name, ok, info = '') => { n++; if (!ok) { failed++; out(`FAIL ${name} ${info}`); } };
const bad = /NaN|undefined|null|Infinity|\[object|\.\s*\.(?!\.)/;
const walk = (x, f) => { f(x); if (Array.isArray(x)) x.forEach(y => walk(y, f)); else if (x && typeof x === 'object' && !(x instanceof El)) Object.values(x).forEach(y => walk(y, f)); };

const nta = json('nta'), summary = json('summary');
const places = [[-73.9442, 40.6782], [-73.9857, 40.7484], [-74.15, 40.58], [-73.9654, 40.7829]].map(ll => ({ ll, label: null, nta: nta.features.find(f => contains(f.geometry, ll)) || null }));
const asked = (globalThis.arguments || globalThis.process?.argv || []).filter(x => x === 'light' || x === 'dark');       // name one theme to run half the checks
for (const theme of asked.length ? asked : ['light', 'dark']) for (const l of layers.filter(l => collections.some(c => c.id === l.topic) || ['people', 'growth', 'enclaves', 'street-trees', 'lead', 'housing', 'bus-speed', 'bikes', 'restrooms', 'school-finder', 'groceries', 'libraries', 'streets', 'represent', 'votes', 'safety', 'pollution', 'museums', 'parks', 'randel', 'utilities', 'art', 'venues', 'restaurants', 'inspections', 'land', 'waterfront', 'bridges', 'affordable', 'birds', 'flooding', 'jobs', 'rats', 'heat', 'sheds', 'energy', 'sun', 'upkeep', 'trash', 'dogs', 'honors', 'landmarks', 'tickets', 'sales', 'night'].includes(l.id))) {
  const id = `${theme} ${l.id}`, sources = {}, drawn = {}, images = new Set(), hovers = [];
  // As in MapLibre: zoom may appear once, and only as the input of a top-level interpolate or step.
  const zooms = v => Array.isArray(v) ? (v.length === 1 && v[0] === 'zoom' ? 1 : v.reduce((n, x) => n + zooms(x), 0)) : 0;
  const zoomOk = (i, k, v) => { const n = zooms(v); if (n && !(n === 1 && ((v[0] === 'interpolate' && v[2]?.[0] === 'zoom') || (v[0] === 'step' && v[1]?.[0] === 'zoom')))) throw new Error(`${i} ${k}: zoom must be at the top of the expression`); };
  const map = { setPaintProperty: (i, k, v) => { if (!drawn[i]) throw new Error(`no layer ${i}`); zoomOk(i, k, v); walk(v, x => { if (x === undefined || Number.isNaN(x)) throw new Error(`bad ${i} ${k}`); }); drawn[i].paint[k] = v; },
    setLayoutProperty: (i, k, v) => { if (!drawn[i]) throw new Error(`no layer ${i}`); (drawn[i].layout ??= {})[k] = v; }, setFilter: i => { if (!drawn[i]) throw new Error(`no layer ${i}`); }, once() {}, setTerrain() {}, easeTo() {}, jumpTo() {}, getPitch: () => 0, getSource: i => sources[i] && { setData: d => { sources[i].data = d; } }, getLayer: i => drawn[i], hasImage: i => images.has(i), addImage: i => images.add(i), getZoom: () => 11, getCenter: () => ({ toArray: () => [-73.98, 40.74] }),
    getContainer: () => new El('div'), getCanvas: () => new El('canvas'), on() {}, off() {}, project: ([x, y]) => ({ x: (x + 74) * 4000, y: (41 - y) * 5000 }), getBounds: () => ({ getWest: () => -74.05, getEast: () => -73.9, getNorth: () => 40.83, getSouth: () => 40.7 }) };
  const ctx = { map, theme, summary, ntas: nta, alive: true, place: null, state: Object.fromEntries((l.controls || []).map(c => [c.id, c.default])), data: async f => json(f), set() {}, refresh() {}, status() {}, flyTo() {}, flyToAll() {}, on() {}, onDispose() {}, hideStreetNames() {}, hideBasemapBuildings() {}, stripes: c => { images.add(c); return c; }, tiles: i => { sources[i] = { data: { type: 'FeatureCollection', features: [] } }; }, heights(i) { this.tiles(i); this.tiles(`${i}-3d`); }, heightAt: async () => 50, sizeLegendFollowsZoom() {},
    source: (i, s) => { sources[i] = s; }, geojson: (i, d) => { if (!d?.type) throw new Error(`source ${i} is not GeoJSON`); sources[i] = { data: d }; },
    layer: s => { if (!sources[s.source]) throw new Error(`no source ${s.source}`); if (drawn[s.id]) throw new Error(`layer ${s.id} twice`); for (const [k, v] of Object.entries({ ...s.paint, ...s.layout })) zoomOk(s.id, k, v); drawn[s.id] = { ...s, paint: { ...s.paint } }; },
    paint: (i, p) => { for (const [k, v] of Object.entries(p)) map.setPaintProperty(i, k, v); }, hover: (ls, f) => hovers.push([ls, f]), hatch: () => 'hatch', pick: () => null };
  ctx.geojson('nta', nta);
  const sets = {}, tiles = ctx.tiles; ctx.tiles = (i, name, z, have) => { sets[i] = z; return tiles.call(ctx, i, name, z, have); };
  try {
    const d = await l.load(ctx); ctx.mounted = true; l.mount(ctx, d);
    // A map drawn only from tiles is blank when zoomed out past the first set, which a phone does to fit the whole city.
    if (Object.keys(sets).length && Object.keys(sources).every(i => i === 'nta' || i in sets)) t(`${id} has something to show at its farthest zoom`, Math.min(...Object.values(sets)) <= (l.limits?.minZoom ?? 8), JSON.stringify(sets));
    const states = [{}];
    for (const c of l.controls || []) for (const v of c.options?.map(o => o.value) || (c.type === 'toggle' ? [true, false] : c.id === 'only' ? [0, 1, 2, null] : [])) states.push({ [c.id]: v });
    for (const v of l.views || []) states.push(v.state || {});
    for (const patch of states) {
      Object.assign(ctx.state, patch); l.update?.(ctx, d, ctx.state, patch);
      for (let k = 0; k < 8; k++) await null;                 // let data a setting asks for arrive, as the page would
      const nodes = [l.legend(ctx, d, ctx.state), l.chart?.(ctx, d, ctx.state)].flat().filter(Boolean), text = nodes.map(x => x.textContent).join(' ');
      t(`${id} ${JSON.stringify(patch)} has a legend`, nodes.length); t(`${id} ${JSON.stringify(patch)} text`, !bad.test(text), text.match(bad)?.input.slice(0, 200));
      t(`${id} ${JSON.stringify(patch)} marks`, nodes.every(x => x.all(e => Object.values(e.attrs).some(v => /NaN|undefined/.test(v))).length === 0));
      for (const b of nodes.flatMap(x => x.all(e => e.bar)).map(e => e.bar)) { const x = target(b, b.label, { def: l, state: ctx.state, ntas: nta }); t(`${id} ${JSON.stringify(patch)} bar “${b.label}” leads somewhere real`, leads(l, x), JSON.stringify(x)?.slice(0, 160)); if (x) linked.add(l.id); }
      t(`${id} ${JSON.stringify(patch)} shows something`, Object.values(drawn).some(x => x.layout?.visibility !== 'none') || ctx._draw?.count > 0);
      for (const p of places) { const a = l.answer?.(ctx, d, p, ctx.state); t(`${id} answer`, a === null || a === undefined || a.headline && !bad.test(`${a.headline} ${a.text} ${(a.list || []).flat().join(' ')}`), a && `${a.headline} ${a.text}`); }
      for (const [ls, f] of hovers) for (const i of ls) { const x = drawn[i], fc = sources[x.source].data, fs = fc.features || [fc]; if (fs.length) for (const g of [fs[0], fs.at(-1), fs[Math.floor(fs.length / 2)]]) { const tip = f({ ...g, layer: { id: i }, properties: Object.fromEntries(Object.entries(g.properties).map(([k, v]) => [k, v && typeof v === 'object' ? JSON.stringify(v) : v])) }, { lng: -73.9857, lat: 40.7484 }); t(`${id} tip on ${i}`, tip === null || tip.title && !bad.test(Object.values(tip).join(' ')), JSON.stringify(tip)); } }
    }
    for (const x of Object.values(drawn)) walk(x.paint, v => { if (typeof v === 'string' && v[0] === '#') t(`${id} color`, /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v), v); });
    if (l.table) { const b = l.table(ctx, d, ctx.state), wrong = b.rows.find(r => !leads(l, target(r, r[b.columns[0].key], { def: l, state: ctx.state, ntas: nta }))); t(`${id} table rows lead somewhere real`, !wrong, JSON.stringify(wrong)?.slice(0, 200)); t(`${id} table is full`, b.rows.length && b.rows.every(r => b.columns.every(c => c.blank || r[c.key] != null && r[c.key] !== '')), JSON.stringify(b.rows.find(r => b.columns.some(c => r[c.key] == null || r[c.key] === '')))); }
    // The search box calls find with whatever has been typed so far.
    for (const q of ['a', 'park', 'East 9', '\'(', 'zoning']) { const r = l.find?.(d, q) || []; t(`${id} finds “${q}”`, Array.isArray(r) && r.every(x => x.name && (x.set || x.ll)), JSON.stringify(r).slice(0, 200)); }
    const g = l.guess?.(d, summary); if (g) t(`${id} quiz answer is on the scale`, g.options ? g.options[g.answer] : g.answer >= g.min && g.answer <= g.max && (g.answer - g.min) % g.step === 0, g.answer);
    t(`${id} finding`, !bad.test(l.finding(d, summary))); t(`${id} sources`, l.sources(summary).every(s => s.name && /^https:/.test(s.url) && !bad.test(`${s.name} ${s.when ?? ""}`)));
    const urls = Object.values(drawn).filter(x => x.paint['fill-pattern']).map(x => x.paint['fill-pattern']); t(`${id} patterns`, urls.every(u => u === 'hatch' || images.has(u)), urls);
  } catch (e) { t(`${id} runs`, false, e.stack || e); }
}
t('most charts can be clicked', linked.size > 30, linked.size);
for (const c of collections) {
  const page = new El('div'); page.append(...renderCollection(c, json(c.facts), new El('ul')).flat());
  t(`${c.id} page text`, !bad.test(page.textContent), page.textContent.match(bad)?.[0]);
  const s = page.all(e => e.tagName === 'select')[0]; for (const o of s.children) { s.on.change({ target: { value: o.attrs.value } }); t(`${c.id} compares ${o.attrs.value}`, !bad.test(page.textContent)); }
}
out(`${n - failed} of ${n} map checks passed`);
if (failed) throw new Error(`${failed} failed`);
