import { middle } from '../core/links.js';
import { categories, noData, ramps } from '../core/colors.js';
import { contains, fmt, h } from '../core/util.js';
import { keys, ramp } from '../core/legend.js';
import { bars } from '../core/charts.js';
import { stepColor } from './areas.js';
import { buildingAt } from './buildings.js';

// In the tiles, `l` is two digits: how the City knows, then what the pipe is made of. See lead_lots() in scripts/build.py.
const material = v => v ? v % 10 : 0;
const how = ['', 'City records', 'an inspection', 'digging to look at the pipe', 'a computer estimate', 'a report from the customer', 'another source', ''];
const what = ['No record for this building', 'Lead pipe', 'Galvanized steel pipe that must be replaced', 'Pipe material unknown', 'Not lead'];
const brks = [5, 10, 20, 30, 40], boroughs = ['Manhattan', 'The Bronx', 'Brooklyn', 'Queens', 'Staten Island'];
const colors = t => [categories[t][1], categories[t][3], categories[t][0]];      // lead, unknown, not lead
const basis = v => { const x = how[Math.floor(v / 10)]; return x ? `Based on ${x}` : 'Not yet checked'; };
const LEVELS = { any: ['found any lead', 'Any lead found', [15, 25, 35, 45, 55]], five: ['were above 5 parts per billion', 'Above 5 parts per billion', [3, 6, 10, 15, 25]], over: ['were above 15 parts per billion', 'Above 15 parts per billion', [1, 2, 4, 7, 12]] };
const ENOUGH = 50;      // tests in a ZIP code before we show its share
const wet = s => s.show === 'tap', share = (p, k) => p.n < ENOUGH ? null : 100 * p[k] / p.n;
/** What nearby tests of tap water found, in a sentence. */
export const tapWords = p => !p?.n ? 'No one in this ZIP code has sent in a test.' : p.n < ENOUGH ? `Only ${fmt.int(p.n)} test${p.n === 1 ? '' : 's'} came from ZIP code ${p.zip}, too few to say much.` : `Of ${fmt.int(p.n)} tests from homes in ZIP code ${p.zip}, ${fmt.pct(share(p, 'any'))} found some lead and ${share(p, 'over') < .5 ? 'fewer than 1%' : fmt.pct(share(p, 'over'))} were above 15 parts per billion.`;
const close = ctx => ctx.map.getZoom() >= ctx.closeZoom;

export default {
  id: 'lead', icon: 'drop', topic: 'buildings',
  question: 'Is there lead in my pipes or water?', form: 'The pipe into every building, and tests of tap water', placeZoom: 16.5,
  controls: [
    { id: 'show', type: 'segmented', label: 'Show', default: 'bad', options: [{ value: 'bad', label: 'Lead pipes' }, { value: 'unk', label: 'Unknown pipes' }, { value: 'tap', label: 'Tap water' }] },
    { id: 'level', type: 'select', label: 'Tests that found', default: 'any', options: Object.entries(LEVELS).map(([value, v]) => ({ value, label: value === 'any' ? 'Any lead at all' : `Lead ${v[1].toLowerCase()}` })), when: wet },
    { id: 'only', type: 'hidden', default: null },
  ],
  load: async ctx => { const [d, tap] = await Promise.all([ctx.data('lead'), ctx.data('tap')]); return { ...d, tap, mine: null }; },
  guess: (d, s) => ({ prompt: 'Out of every 100 water pipes into New York buildings, how many are known to be lead, or steel that must be replaced?', min: 0, max: 60, step: 1, start: 30, close: 3, answer: Math.round(s.lead.bad_pct), fmt: v => `${v} of 100` }),
  finding: (d, s) => `The City lists ${fmt.int(s.lead.lead)} lead pipes, plus ${fmt.int(s.lead.galvanized)} of galvanized steel that must also be replaced. Together they are ${fmt.pct(s.lead.bad_pct)} of all the pipes on record. For another ${fmt.int(s.lead.unknown)}, the City does not know yet. In home tests from ${s.tap.from} to ${s.tap.to}, ${fmt.pct(s.tap.any_pct)} found some lead in the tap water, and ${fmt.pct(s.tap.over_pct)} were above the federal action level.`,
  mount(ctx, d) {
    const z = ctx.closeZoom = d.zoom, dark = ctx.theme === 'dark';
    ctx.geojson('lead', d.hex); ctx.tiles('buildings', 'buildings', z, d.tiles);
    ctx.hideBasemapBuildings();
    ctx.layer({ id: 'lead', type: 'fill', source: 'lead', maxzoom: z + .2, paint: { 'fill-color': '#888', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], z, .88, z + .2, 0] } }, 'roads');
    ctx.layer({ id: 'lead-each', type: 'fill', source: 'buildings', 'source-layer': 'buildings', minzoom: z, filter: ['!', ['has', 'g']], paint: { 'fill-color': '#888', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], z, 0, z + .2, 1] } }, 'roads');
    ctx.layer({ id: 'lead-edge', type: 'line', source: 'buildings', 'source-layer': 'buildings', minzoom: z + 1.5, filter: ['!', ['has', 'g']], paint: { 'line-color': dark ? '#16181b' : '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], z + 1.5, .3, z + 4, 1.5] } }, 'roads');
    ctx.layer({ id: 'lead-mine', type: 'line', source: 'buildings', 'source-layer': 'buildings', minzoom: z, filter: ['==', ['id'], -1], layout: { 'line-join': 'round' }, paint: { 'line-color': dark ? '#fff' : '#17181a', 'line-width': 3 } });
    ctx.geojson('tap', d.tap.zips);
    ctx.layer({ id: 'tap-few', type: 'fill', source: 'tap', filter: ['<', ['get', 'n'], ENOUGH], paint: { 'fill-pattern': ctx.hatch(), 'fill-opacity': .7 } }, 'roads');
    ctx.layer({ id: 'tap', type: 'fill', source: 'tap', filter: ['>=', ['get', 'n'], ENOUGH], paint: { 'fill-color': '#888', 'fill-opacity': .82 } }, 'roads');
    ctx.layer({ id: 'tap-edge', type: 'line', source: 'tap', paint: { 'line-color': dark ? '#16181b' : '#fff', 'line-width': .8 } });
    ctx.hover(['tap', 'tap-few', 'lead-each', 'lead'], f => {
      const p = f.properties;
      if (p.zip) { const [say] = LEVELS[ctx.state.level], v = share(p, ctx.state.level); return v == null ? { title: `ZIP code ${p.zip}`, sub: `${fmt.int(p.n)} tests, too few to compare` } : { big: `${v < 1 && v ? 'Under 1%' : fmt.pct(v)} ${say}`, title: `ZIP code ${p.zip}`, sub: `${fmt.int(p[ctx.state.level])} of ${fmt.int(p.n)} tests` }; }
      if (f.layer.id === 'lead-each') return { big: what[material(p.l)], title: p.n || 'Building', sub: p.l ? basis(p.l) : '' };
      const k = ctx.state.show === 'unk' ? 'unk' : 'bad'; return { big: fmt.pct(100 * p[k] / p.n), title: k === 'bad' ? 'lead, or steel to be replaced' : 'made of something unknown', sub: `${fmt.int(p[k])} of ${fmt.int(p.n)} pipes here` };
    }, 0);
    let was = close(ctx); ctx.on('zoomend', () => { if (close(ctx) !== was) { was = close(ctx); ctx.refresh(true); } });
  },
  update(ctx, d, s) {
    const t = ctx.theme, [bad, unk, ok] = colors(t), m = ['%', ['coalesce', ['get', 'l'], 0], 10], see = i => s.only == null || s.only === i;
    const water = wet(s), show = (id, on) => ctx.map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    for (const id of ['tap', 'tap-few', 'tap-edge']) show(id, water);
    show('lead', !water); show('lead-edge', !water);
    ctx.paint('lead-each', { 'fill-opacity': water ? 0 : ['interpolate', ['linear'], ['zoom'], ctx.closeZoom, 0, ctx.closeZoom + .2, 1] });
    if (water) { ctx.paint('tap', { 'fill-color': stepColor(t, ['*', 100, ['/', ['get', s.level], ['max', 1, ['get', 'n']]]], LEVELS[s.level][2], ramps.amber[t]) }); return; }
    const quiet = t === 'dark' ? '#262a2f' : '#e6e8ea', pick = (i, c) => see(i) ? c : quiet;
    ctx.paint('lead', { 'fill-color': stepColor(t, ['*', 100, ['/', ['get', s.show], ['get', 'n']]], brks, s.show === 'bad' ? ramps.amber[t] : ramps.blue[t]) });
    ctx.paint('lead-each', { 'fill-color': ['match', m, 1, pick(0, bad), 2, pick(0, bad), 3, pick(1, unk), 4, pick(2, ok), see(3) ? noData[t] : quiet] });
  },
  onPlace(ctx, d, place) {
    d.mine = null; d.asked = place; ctx.map.setFilter('lead-mine', ['==', ['id'], -1]);
    if (!place) return;
    ctx.map.once('idle', () => {
      if (!ctx.alive || d.asked !== place || !close(ctx)) return;
      const f = buildingAt(ctx, 'lead-each', place.ll); if (!f) return;
      d.mine = f.properties; ctx.map.setFilter('lead-mine', ['==', ['id'], f.id]); ctx.updatePlace();
    });
  },
  answer(ctx, d, place, s) {
    const zip = d.tap.zips.features.find(f => contains(f.geometry, place.ll))?.properties, tested = ['Tap water tests nearby', tapWords(zip)];
    if (wet(s)) { const k = material(d.mine?.l); return { headline: zip && share(zip, 'any') != null ? `${fmt.pct(share(zip, 'any'))} of tests near here found some lead` : 'Too few tests near here to say', text: `${tapWords(zip)} Citywide, it is ${fmt.pct(ctx.summary.tap.any_pct)} and ${fmt.pct(ctx.summary.tap.over_pct)}. Only a test can tell you about your own tap, and the City sends free kits. Call 311 to ask.`, list: k ? [['The pipe into this building', `${what[k]}. ${basis(d.mine.l)}`]] : [] }; }
    const f = d.hex.features.find(f => contains(f.geometry, place.ll)), p = f?.properties, m = d.mine; if (!p && !m) return zip ? { headline: 'No pipes on record around here', text: '', list: [tested] } : null;
    const around = p ? `Within about two blocks, ${fmt.int(p.bad)} of ${fmt.int(p.n)} pipes are lead or steel to be replaced, and ${fmt.int(p.unk)} are unknown.` : '';
    if (!m) return { headline: 'Pipes around here', text: around, list: [tested] };
    const k = material(m.l), tip = k && k < 4 ? ' The City will send a free kit to test your tap water. Call 311 to ask.' : '';
    return { headline: what[k], text: `${k ? `${basis(m.l)}. ` : ''}${around}${tip}`, list: [tested] };
  },
  legend(ctx, d, s) {
    const t = ctx.theme, c = colors(t), n = d.counts;
    if (wet(s)) return [ramp(`Share of home tests: ${LEVELS[s.level][1].toLowerCase()}`, ramps.amber[t], LEVELS[s.level][2].map(fmt.pct)), keys(null, [{ label: `Fewer than ${ENOUGH} tests`, color: '', shape: 'hatch' }]), h('p', { class: 'hint' }, 'Each ZIP code counts all its tests from five years.')];
    if (!close(ctx)) return [ramp(s.show === 'bad' ? 'Share of pipes that are lead or must be replaced' : 'Share of pipes of unknown material', ramps[s.show === 'bad' ? 'amber' : 'blue'][t], brks.map(fmt.pct)), h('p', { class: 'hint' }, 'Zoom in, or search for an address, to see every building.')];
    return keys('The pipe into each building', [{ label: 'Lead, or steel to be replaced', color: c[0], n: fmt.int(n[0] + n[1]) }, { label: 'Unknown', color: c[1], n: fmt.int(n[2]) }, { label: 'Not lead', color: c[2], n: fmt.int(n[3]) }, { label: 'No record', color: noData[t] }], { only: s.only, pick: only => ctx.set({ only }), hint: 'Click a kind to see it alone. Numbers are citywide.' });
  },
  chart: (ctx, d, s) => { if (wet(s)) { const i = ['n', 'any', 'five', 'over'].indexOf(s.level); return bars(`Share of tests: ${LEVELS[s.level][1].toLowerCase()}`, Object.entries(d.tap.years).map(([label, y]) => ({ label: `${label} (${fmt.int(y[0])} tests)`, value: 100 * y[i] / y[0], color: ramps.amber[ctx.theme][3] })), v => `${fmt.one(v)}%`); }
    const k = s.show === 'bad' ? 0 : 1; return bars(k ? 'Share of pipes of unknown material' : 'Share of pipes that are lead or must be replaced', boroughs.map((label, i) => ({ label, value: 100 * d.boroughs[i][k] / d.boroughs[i][2], color: colors(ctx.theme)[k] })).sort((a, b) => b.value - a.value), fmt.pct); },
  table: (ctx, d) => ({ title: 'Lead in tap water by ZIP code', columns: [{ key: 'zip', label: 'ZIP code' }, { key: 'n', label: 'Tests', fmt: fmt.int }, ...Object.entries(LEVELS).map(([key, v]) => ({ key, label: v[1], fmt: v => `${fmt.one(v)}%` }))], rows: d.tap.zips.features.filter(f => f.properties.n >= ENOUGH).map(({ geometry, properties: p }) => ({ ll: middle(geometry), zip: p.zip, n: p.n, any: share(p, 'any'), five: share(p, 'five'), over: share(p, 'over') })) }),
  views: [
    { label: 'What came out of the tap', text: 'In Middle Village and Maspeth, Queens, more than 6 in 10 tests found some lead. In Central Harlem it was about 1 in 10.', camera: { center: [-73.92, 40.76], zoom: 11.2 }, state: { show: 'tap', level: 'any', only: null } },
    { label: 'Southeast Queens', text: 'In Hollis and Queens Village, more than a third of pipes are listed as lead.', camera: { center: [-73.758, 40.712], zoom: 12.4 }, state: { show: 'bad', level: 'any', only: null } },
    { label: 'East Flatbush and Marine Park', text: 'The biggest gaps in what the City knows. In some of these neighborhoods, more than a third of pipes are unknown.', camera: { center: [-73.925, 40.628], zoom: 12.2 }, state: { show: 'unk', level: 'any', only: null } },
    { label: 'Ridgewood, house by house', text: 'Lead, unknown, and lead-free pipes sit side by side on the same block.', camera: { center: [-73.9045, 40.7035], zoom: 15.6 }, state: { show: 'bad', level: 'any', only: null } },
  ],
  read: 'A service line is the pipe that carries water from the main under the street into a building. From afar, hexagons show how common lead ones are. Zoom in and each building takes the color of its own pipe. “Tap water” shows something else: what residents found when they used the City’s free test kits.',
  caveats: ['This is about the pipe into the building. Pipes and faucets inside can also contain lead, whatever this map says.', 'A lead pipe does not prove there is lead in the water. City water is treated to form a coating inside pipes. Only a test can tell you what comes out of your tap.', 'Not every answer comes from looking at the pipe. Most come from records, and some are computer estimates. Search for an address to see which.', 'The City’s records follow tax lots, so several buildings on one lot share one answer.', 'Residents choose to test their water, so tests are not a fair sample of all homes. People with old pipes or small children may be likelier to ask.', 'We compare two samples from each test: the first water out of the tap, and water after it runs for a minute or two. We count the higher one. No amount of lead is known to be safe. Above 15 parts per billion in too many homes, federal rules make a water system act.'],
  sources: s => [{ name: 'Lead Service Line Locations, NYC Department of Environmental Protection', url: 'https://data.cityofnewyork.us/d/jqfp-uff7', when: `January 2026. ${fmt.int(s.lead.total)} pipes, ${fmt.int(s.lead.guessed)} of them estimated by computer` }, { name: 'Building Footprints, City of New York', url: 'https://data.cityofnewyork.us/d/5zhs-2jue', when: 'Building outlines' }, { name: 'Free Residential At-the-tap Lead and Copper Data', url: 'https://data.cityofnewyork.us/d/k5us-nav4', when: `${s.tap.from} to ${s.tap.to}. ${fmt.int(s.tap.n)} tests` }, { name: 'Lead in drinking water, U.S. Environmental Protection Agency', url: 'https://www.epa.gov/ground-water-and-drinking-water/basic-information-about-lead-drinking-water' }],
};
