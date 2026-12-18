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
const close = ctx => ctx.map.getZoom() >= ctx.closeZoom;

export default {
  id: 'lead', icon: 'drop', topic: 'buildings',
  question: 'Is there a lead pipe into my building?', form: 'The water pipe serving every building', placeZoom: 16.5,
  controls: [
    { id: 'show', type: 'segmented', label: 'From afar, show', default: 'bad', options: [{ value: 'bad', label: 'Lead pipes' }, { value: 'unk', label: 'Unknown pipes' }] },
    { id: 'only', type: 'hidden', default: null },
  ],
  load: async ctx => ({ ...await ctx.data('lead'), mine: null }),
  guess: (d, s) => ({ prompt: 'Out of every 100 water pipes into New York buildings, how many are known to be lead, or steel that must be replaced?', min: 0, max: 60, step: 1, start: 30, close: 3, answer: Math.round(s.lead.bad_pct), fmt: v => `${v} of 100` }),
  finding: (d, s) => `The City lists ${fmt.int(s.lead.lead)} lead pipes, plus ${fmt.int(s.lead.galvanized)} of galvanized steel that must also be replaced. Together they are ${fmt.pct(s.lead.bad_pct)} of all the pipes on record. For another ${fmt.int(s.lead.unknown)}, the City does not know yet.`,
  mount(ctx, d) {
    const z = ctx.closeZoom = d.zoom, dark = ctx.theme === 'dark';
    ctx.geojson('lead', d.hex); ctx.tiles('buildings', 'buildings', z, d.tiles);
    ctx.hideBasemapBuildings();
    ctx.layer({ id: 'lead', type: 'fill', source: 'lead', maxzoom: z + .2, paint: { 'fill-color': '#888', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], z, .88, z + .2, 0] } }, 'roads');
    ctx.layer({ id: 'lead-each', type: 'fill', source: 'buildings', 'source-layer': 'buildings', minzoom: z, filter: ['!', ['has', 'g']], paint: { 'fill-color': '#888', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], z, 0, z + .2, 1] } }, 'roads');
    ctx.layer({ id: 'lead-edge', type: 'line', source: 'buildings', 'source-layer': 'buildings', minzoom: z + 1.5, filter: ['!', ['has', 'g']], paint: { 'line-color': dark ? '#16181b' : '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], z + 1.5, .3, z + 4, 1.5] } }, 'roads');
    ctx.layer({ id: 'lead-mine', type: 'line', source: 'buildings', 'source-layer': 'buildings', minzoom: z, filter: ['==', ['id'], -1], layout: { 'line-join': 'round' }, paint: { 'line-color': dark ? '#fff' : '#17181a', 'line-width': 3 } });
    ctx.hover(['lead-each', 'lead'], f => {
      const p = f.properties;
      if (f.layer.id === 'lead-each') return { big: what[material(p.l)], title: p.n || 'Building', sub: p.l ? basis(p.l) : '' };
      const k = ctx.state.show; return { big: fmt.pct(100 * p[k] / p.n), title: k === 'bad' ? 'lead, or steel to be replaced' : 'made of something unknown', sub: `${fmt.int(p[k])} of ${fmt.int(p.n)} pipes here` };
    }, 0);
    let was = close(ctx); ctx.on('zoomend', () => { if (close(ctx) !== was) { was = close(ctx); ctx.refresh(true); } });
  },
  update(ctx, d, s) {
    const t = ctx.theme, [bad, unk, ok] = colors(t), m = ['%', ['coalesce', ['get', 'l'], 0], 10], see = i => s.only == null || s.only === i;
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
  answer(ctx, d, place) {
    const f = d.hex.features.find(f => contains(f.geometry, place.ll)), p = f?.properties, m = d.mine; if (!p && !m) return null;
    const around = p ? `Within about two blocks, ${fmt.int(p.bad)} of ${fmt.int(p.n)} pipes are lead or steel to be replaced, and ${fmt.int(p.unk)} are unknown.` : '';
    if (!m) return { headline: 'Pipes around here', text: around };
    const k = material(m.l), tip = k && k < 4 ? ' The City will send a free kit to test your tap water. Call 311 to ask.' : '';
    return { headline: what[k], text: `${k ? `${basis(m.l)}. ` : ''}${around}${tip}` };
  },
  legend(ctx, d, s) {
    const t = ctx.theme, c = colors(t), n = d.counts;
    if (!close(ctx)) return [ramp(s.show === 'bad' ? 'Share of pipes that are lead or must be replaced' : 'Share of pipes of unknown material', ramps[s.show === 'bad' ? 'amber' : 'blue'][t], brks.map(fmt.pct)), h('p', { class: 'hint' }, 'Zoom in, or search for an address, to see every building.')];
    return keys('The pipe into each building', [{ label: 'Lead, or steel to be replaced', color: c[0], n: fmt.int(n[0] + n[1]) }, { label: 'Unknown', color: c[1], n: fmt.int(n[2]) }, { label: 'Not lead', color: c[2], n: fmt.int(n[3]) }, { label: 'No record', color: noData[t] }], { only: s.only, pick: only => ctx.set({ only }), hint: 'Click a kind to see it alone. Numbers are citywide.' });
  },
  chart: (ctx, d, s) => { const k = s.show === 'bad' ? 0 : 1; return bars(k ? 'Share of pipes of unknown material' : 'Share of pipes that are lead or must be replaced', boroughs.map((label, i) => ({ label, value: 100 * d.boroughs[i][k] / d.boroughs[i][2], color: colors(ctx.theme)[k] })).sort((a, b) => b.value - a.value), fmt.pct); },
  views: [
    { label: 'Southeast Queens', text: 'In Hollis and Queens Village, more than a third of pipes are listed as lead.', camera: { center: [-73.758, 40.712], zoom: 12.4 }, state: { show: 'bad', only: null } },
    { label: 'East Flatbush and Marine Park', text: 'The biggest gaps in what the City knows. In some of these neighborhoods, more than a third of pipes are unknown.', camera: { center: [-73.925, 40.628], zoom: 12.2 }, state: { show: 'unk', only: null } },
    { label: 'Ridgewood, house by house', text: 'Lead, unknown, and lead-free pipes sit side by side on the same block.', camera: { center: [-73.9045, 40.7035], zoom: 15.6 }, state: { show: 'bad', only: null } },
  ],
  read: 'A service line is the pipe that carries water from the main under the street into a building. From afar, hexagons show how common lead ones are. Zoom in and each building takes the color of its own pipe.',
  caveats: ['This is about the pipe into the building. Pipes and faucets inside can also contain lead, whatever this map says.', 'A lead pipe does not prove there is lead in the water. City water is treated to form a coating inside pipes. Only a test can tell you what comes out of your tap.', 'Not every answer comes from looking at the pipe. Most come from records, and some are computer estimates. Search for an address to see which.', 'The City’s records follow tax lots, so several buildings on one lot share one answer.'],
  sources: s => [{ name: 'Lead Service Line Locations, NYC Department of Environmental Protection', url: 'https://data.cityofnewyork.us/d/jqfp-uff7', when: `January 2026. ${fmt.int(s.lead.total)} pipes, ${fmt.int(s.lead.guessed)} of them estimated by computer` }, { name: 'Building Footprints, City of New York', url: 'https://data.cityofnewyork.us/d/5zhs-2jue', when: 'Building outlines' }],
};
