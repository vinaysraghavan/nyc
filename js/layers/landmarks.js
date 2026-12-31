import { categories, other, ramps } from '../core/colors.js';
import { classOf, contains, fmt, metres } from '../core/util.js';
import { keys, ramp } from '../core/legend.js';
import { bars, columns } from '../core/charts.js';
import { buildingAt } from './buildings.js';
import { colors as hues } from './parks.js';

const KINDS = ['In a historic district', 'A landmark on its own', 'A landmark park or parkway'], YEARS = [1970, 1980, 1990, 2010], BOROS = ['Manhattan', 'Bronx', 'Brooklyn', 'Queens', 'Staten Island'];
const kindColors = t => [categories[t][3], categories[t][1], categories[t][2]];
const yearColors = t => ramps.blue[t].slice(t === 'dark' ? 0 : 1).slice(0, 5);
const styleColors = t => [...[2, 0, 1, 3, 5, 6].map(i => hues(t)[i]), t === 'dark' ? '#5cc7c9' : '#0d7f86', t === 'dark' ? '#f0a3c0' : '#c2447a', other[t]];
const close = (ctx, d) => ctx.map.getZoom() >= d.zoom;
/** The Commission's report: number "00125E" is filed as 0125E. One, 00005A, is filed without its letter. */
export const report = lp => `http://s-media.nyc.gov/agencies/lpc/lp/${lp === '00005A' ? '0005' : lp.replace(/^\d+/, n => String(+n).padStart(4, '0'))}.pdf`;
const middle = g => { const r = g.type === 'Polygon' ? g.coordinates[0] : g.coordinates.reduce((a, b) => b[0].length > a[0].length ? b : a)[0], x = r.map(p => p[0]), y = r.map(p => p[1]); return [(Math.min(...x) + Math.max(...x)) / 2, (Math.min(...y) + Math.max(...y)) / 2]; };
/** Why a building is protected, in a few words. k: 0 in a district, 1 on its own, 2 a scenic landmark. */
export const why = p => p.k === 2 ? `Part of ${p.n || 'a scenic landmark'}` : p.k === 1 ? `A landmark on its own${p.h ? `, and in the ${p.h}` : ''}` : `In the ${p.h}`;

export default {
  id: 'landmarks', icon: 'column', topic: 'buildings',
  question: 'Is my building a landmark?', form: 'Every protected building, with its style, age, and architect', placeZoom: 16.3,
  controls: [
    { id: 'by', type: 'segmented', label: 'Color by', default: 'kind', options: [{ value: 'kind', label: 'Kind' }, { value: 'year', label: 'Year protected' }, { value: 'style', label: 'Style' }] },
    { id: 'only', type: 'hidden', default: null },
  ],
  async load(ctx) {
    const d = await ctx.data('landmarks');
    d.sites ||= d.areas.features.filter(f => f.properties.k === 1).map(f => ({ ...f.properties, at: middle(f.geometry) }));
    return { ...d, mine: null };
  },
  findLabel: 'Find an address or a landmark',
  find(d, q) {
    const w = q.trim().toLowerCase(); if (w.length < 2) return [];
    return d.areas.features.filter(f => f.properties.n.toLowerCase().includes(w)).sort((a, b) => b.properties.n.toLowerCase().startsWith(w) - a.properties.n.toLowerCase().startsWith(w)).slice(0, 5).map(f => ({ name: f.properties.n, sub: `Protected in ${f.properties.y}`, ll: middle(f.geometry) }));
  },
  guess: (d, { landmarks: s }) => ({ prompt: 'Out of every 100 buildings in the city, how many are protected as landmarks?', min: 0, max: 60, step: 1, start: 20, close: 2, answer: Math.round(s.pct), fmt: v => `${v} of 100` }),
  finding: (d, { landmarks: s }) => `About ${fmt.pct(s.pct)} of the city’s buildings are protected, or ${fmt.int(Math.round(s.buildings / 100) * 100)} of them. In Manhattan it is ${fmt.pct(s.boro_pct[0])}. Few are famous. Most are everyday buildings that count because of the group they belong to: ${s.districts} historic districts hold ${fmt.pct(100 * (s.buildings - s.own) / s.buildings)} of protected buildings. Owners can still make changes, but they need the City’s permission to alter the outside.`,
  mount(ctx, d) {
    const z = d.zoom, dark = ctx.theme === 'dark', edge = dark ? '#16181b' : '#fff', ink = dark ? '#fff' : '#17181a', src = { source: 'landmarks', 'source-layer': 'landmarks' };
    ctx.geojson('landmark-areas', d.areas); ctx.tiles('landmarks', 'landmarks', z, d.tiles); ctx.tiles('buildings', 'buildings', z, d.all); ctx.hideBasemapBuildings();
    ctx.geojson('landmark-dots', { type: 'FeatureCollection', features: d.sites.map(p => ({ type: 'Feature', properties: { k: 1, n: p.n, y: p.y }, geometry: { type: 'Point', coordinates: p.at } })) });
    ctx.geojson('landmark-styles', { type: 'FeatureCollection', features: d.x.map((x, i) => ({ type: 'Feature', properties: { s: d.s[i] }, geometry: { type: 'Point', coordinates: [x, d.y[i]] } })) });
    ctx.layer({ id: 'landmark-rest', type: 'fill', source: 'buildings', 'source-layer': 'buildings', minzoom: z, filter: ['!', ['has', 'g']], paint: { 'fill-color': dark ? '#33383e' : '#dfe2e5' } }, 'roads');
    ctx.layer({ id: 'landmark-areas', type: 'fill', source: 'landmark-areas', paint: { 'fill-color': '#888', 'fill-opacity': ['interpolate', ['linear'], ['zoom'], z - .5, .7, z + .5, .18] } }, 'roads');
    ctx.layer({ id: 'landmark-each', type: 'fill', ...src, minzoom: z, paint: { 'fill-color': '#888' } }, 'roads');
    ctx.layer({ id: 'landmark-edge', type: 'line', ...src, minzoom: z + 1, paint: { 'line-color': edge, 'line-width': ['interpolate', ['linear'], ['zoom'], z + 1, .3, z + 4, 1.5] } }, 'roads');
    ctx.layer({ id: 'landmark-lines', type: 'line', source: 'landmark-areas', filter: ['!=', ['get', 'k'], 1], paint: { 'line-color': '#888', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, .5, 15, 2] } });
    ctx.layer({ id: 'landmark-mine', type: 'line', source: 'buildings', 'source-layer': 'buildings', minzoom: z, filter: ['==', ['id'], -1], layout: { 'line-join': 'round' }, paint: { 'line-color': ink, 'line-width': 3 } });
    ctx.layer({ id: 'landmark-styles', type: 'circle', source: 'landmark-styles', maxzoom: z, paint: { 'circle-color': '#888', 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, .9, 12, 1.8, 13, 2.6] } });
    ctx.layer({ id: 'landmark-dots', type: 'circle', source: 'landmark-dots', maxzoom: z + 1, paint: { 'circle-color': '#888', 'circle-stroke-color': edge, 'circle-stroke-width': .8, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 2, 13, 4.5] } });
    ctx.layer({ id: 'landmark-names', type: 'symbol', source: 'landmark-dots', minzoom: 14.5, layout: { 'text-field': ['get', 'n'], 'text-font': ['Noto Sans Bold'], 'text-size': 11.5, 'text-max-width': 9 }, paint: { 'text-color': ink, 'text-halo-color': edge, 'text-halo-width': 1.6 } }, 'top');
    ctx.hover(['landmark-each', 'landmark-dots', 'landmark-areas'], f => {
      const p = f.properties; if (f.layer.id !== 'landmark-each') return { title: p.n, sub: `Protected in ${p.y}` };
      return { title: p.n || p.a || 'Protected building', sub: [p.n && p.a, p.d && `Built ${p.d}`, p.z, p.r && `Architect: ${p.r}`, why(p)].filter(Boolean).join('. ') };
    }, 0);
    let was = close(ctx, d); ctx.on('zoomend', () => { if (close(ctx, d) !== was) { was = close(ctx, d); ctx.refresh(true); } });
  },
  update(ctx, d, s, patch) {
    if (patch?.by && !('only' in patch)) s.only = null;
    const t = ctx.theme, year = yearColors(t), kind = kindColors(t), style = styleColors(t), m = (key, c) => ['match', ['get', key], ...c.slice(0, -1).flatMap((x, i) => [i, x]), c.at(-1)], step = ['step', ['coalesce', ['get', 'y'], 0], year[0], ...YEARS.flatMap((y, i) => [y, year[i + 1]])];
    const color = s.by === 'year' ? step : m('k', kind), quiet = t === 'dark' ? '#454b52' : '#c4c8cc', st = s.by === 'style';
    const keep = s.only == null ? null : s.by === 'year' ? ['==', ['step', ['coalesce', ['get', 'y'], 0], 0, ...YEARS.flatMap((y, i) => [y, i + 1])], s.only] : ['==', ['get', st ? 's' : 'k'], s.only];
    ctx.paint('landmark-areas', { 'fill-color': st ? quiet : color, 'fill-opacity': st ? .25 : ['interpolate', ['linear'], ['zoom'], d.zoom - .5, .7, d.zoom + .5, .18] });
    ctx.paint('landmark-lines', { 'line-color': st ? quiet : color }); ctx.paint('landmark-dots', { 'circle-color': color });
    ctx.paint('landmark-each', { 'fill-color': st ? m('s', style) : color }); ctx.paint('landmark-styles', { 'circle-color': m('s', style) });
    ctx.map.setFilter('landmark-each', keep); ctx.map.setFilter('landmark-edge', keep); ctx.map.setFilter('landmark-styles', st ? keep : null);
    ctx.map.setFilter('landmark-areas', st ? null : keep); ctx.map.setFilter('landmark-lines', ['all', ['!=', ['get', 'k'], 1], ...(keep && !st ? [keep] : [])]);
    for (const id of ['landmark-dots', 'landmark-names']) { ctx.map.setFilter(id, st ? null : keep); ctx.map.setLayoutProperty(id, 'visibility', st ? 'none' : 'visible'); }
    ctx.map.setLayoutProperty('landmark-styles', 'visibility', st ? 'visible' : 'none');
  },
  /** Once the map settles, find the building at the spot, then see whether that same building is on the protected list. */
  onPlace(ctx, d, place) {
    d.mine = null; d.asked = place; ctx.map.setFilter('landmark-mine', ['==', ['id'], -1]);
    if (!place) return;
    ctx.map.once('idle', () => {
      if (!ctx.alive || d.asked !== place || !close(ctx, d)) return;
      const f = buildingAt(ctx, 'landmark-rest', place.ll); if (!f) return;
      const c = middle(f.geometry), at = contains(f.geometry, place.ll) ? place.ll : c, p = ctx.map.project(at);
      const hit = ctx.map.queryRenderedFeatures([[p.x - 2, p.y - 2], [p.x + 2, p.y + 2]], { layers: ['landmark-each'] }).find(x => { const m = middle(x.geometry); return metres(m, c) < 4; });
      d.mine = hit ? hit.properties : false; ctx.map.setFilter('landmark-mine', ['==', ['id'], f.id]); ctx.updatePlace();
    });
  },
  answer(ctx, d, place) {
    const areas = d.areas.features.filter(f => contains(f.geometry, place.ll)).map(f => f.properties), m = d.mine, near = d.sites.map(p => [metres(place.ll, p.at), p]).sort((a, b) => a[0] - b[0]).filter(x => x[1].n !== m?.n && !areas.includes(x[1])).slice(0, 3).map(([w, p]) => [p.n, fmt.miles(w), report(p.lp)]);
    const rule = 'The owner needs a permit from the Landmarks Preservation Commission before changing the outside.', area = areas.find(p => p.k !== 1) || areas[0], room = d.inside.filter(r => metres(place.ll, [r[1], r[2]]) < 40).map(r => ['Protected inside, too', r[0]]);
    if (m) return { headline: 'Yes, this building is protected', text: `${why(m)}. ${rule}`, list: [m.n && ['Name', m.n], m.a && ['Address', m.a], m.d && ['Built', m.d], m.r && ['Architect or builder', m.r], m.z && ['Style', m.z], m.y && ['Protected since', String(m.y)], ...room, ...areas.slice(0, 2).map(p => ['Read the City’s report', p.n, report(p.lp)])].filter(Boolean) };
    if (area && m === null) return { headline: `Inside ${area.k ? '' : 'the '}${area.n}`, text: `Protected since ${area.y}. Zoom in and click a building to see its own record.`, list: [['Read the City’s report', area.n, report(area.lp)], ...near] };
    if (area) return { headline: 'This building is not on the protected list', text: `It stands inside ${area.k ? '' : 'the '}${area.n}, though, so the land is covered. Check with the City before starting work.`, list: [['Read the City’s report', area.n, report(area.lp)], ...near] };
    return { headline: m === false ? 'No, this building is not a landmark' : 'Not in a historic district', text: 'The closest landmarks:', list: near };
  },
  legend(ctx, d, s) {
    const t = ctx.theme, o = { only: s.only, pick: only => ctx.set({ only }) }, S = ctx.summary.landmarks;
    if (s.by === 'year') return ramp('Year the City protected it', yearColors(t), YEARS.map(String), o);
    if (s.by === 'style') return keys('Main style of the building', d.styles.map((label, i) => ({ label, color: styleColors(t)[i], shape: 'dot', n: fmt.int(S.styles[i]) })), { ...o, hint: 'Click a style to see it alone.' });
    return keys('Why it is protected', KINDS.map((label, i) => ({ label, color: kindColors(t)[i], n: [`${fmt.int(S.districts)} districts`, fmt.int(S.sites), fmt.int(S.scenic)][i] })), { ...o, hint: 'Zoom in to see every building.' });
  },
  chart(ctx, d, s) {
    const S = ctx.summary.landmarks;
    if (s.by === 'year') { const y = Object.keys(S.decades); return columns('Districts, landmarks, and parks protected, by decade', y.map(k => S.decades[k].reduce((a, b) => a + b)), { label: i => `${y[i]}s`, fmt: fmt.int, ticks: y.map((_, i) => i).filter(i => i % 2 === 0) }); }
    if (s.by === 'style') return bars('Protected buildings, by style', d.styles.slice(0, -1).map((label, i) => ({ label, set: { only: i }, value: S.styles[i], color: styleColors(ctx.theme)[i] })).sort((a, b) => b.value - a.value), fmt.int);
    return bars('Share of buildings that are protected', BOROS.map((label, i) => ({ label, value: S.boro_pct[i], color: kindColors(ctx.theme)[0] })).sort((a, b) => b.value - a.value), v => `${fmt.one(v)}%`);
  },
  table: (ctx, d) => ({ title: 'Landmarks and historic districts', columns: [{ key: 'name', label: 'Name' }, { key: 'kind', label: 'Kind' }, { key: 'year', label: 'Protected in' }], rows: d.areas.features.map(({ geometry, properties: p }) => ({ ll: middle(geometry), name: p.n, kind: ['Historic district', 'Individual landmark', 'Scenic landmark'][p.k], year: p.y })).sort((a, b) => a.name.localeCompare(b.name)) }),
  views: [
    { label: 'Brooklyn Heights', text: 'The city’s first historic district, protected in 1965.', camera: { center: [-73.995, 40.6965], zoom: 14.8 }, state: { by: 'year', only: null } },
    { label: 'A block of styles', text: 'On the Upper West Side, Renaissance and Beaux-Arts buildings lead by far, with Romanesque and Queen Anne row houses second.', camera: { center: [-73.9765, 40.783], zoom: 15 }, state: { by: 'style', only: null } },
    { label: 'Sunnyside Gardens', text: 'Low brick houses around shared gardens, built in the 1920s. It is one of the few large districts in Queens.', camera: { center: [-73.9165, 40.7485], zoom: 15 }, state: { by: 'kind', only: null } },
    { label: 'The newest', text: 'Districts and landmarks protected since 2010.', camera: { center: [-73.95, 40.72], zoom: 10.6 }, state: { by: 'year', only: 4 } },
  ],
  read: 'From afar, shapes show historic districts and landmark parks, and dots show single landmarks. Zoom in to see each protected building, then click one for its age, architect, and style. Pale buildings are not protected.',
  caveats: [
    'A landmark is not frozen. The Landmarks Preservation Commission approves most changes, as long as they suit the building. Its rules cover the outside, plus the inside of a small number of public rooms.',
    'Being on this list says nothing about zoning, rent, or whether a building is open to visitors.',
    'Being old or beautiful does not make a building a landmark. The Commission must vote to protect it.',
    'Ditmas Park West and Beverley Square West, in Brooklyn, were protected in November 2025. Their buildings are here, but the City has not yet published the districts’ outlines.',
    'The style is the main one the Commission recorded, sorted into families by us. Many buildings mix several, and about a quarter fall outside these families or have none on record.',
    'Bridges, clocks, lampposts, and other landmarks that are not buildings appear as dots only.',
    'This map covers the City’s own list. The State and National Registers of Historic Places are separate, and follow different rules.',
  ],
  sources: ({ landmarks: s }) => [
    { name: 'Individual Landmark and Historic District Building Database, Landmarks Preservation Commission', url: 'https://data.cityofnewyork.us/d/gpmc-yuvp', when: `${fmt.int(s.buildings)} buildings, updated December 2026` },
    { name: 'Historic Districts', url: 'https://data.cityofnewyork.us/d/skyk-mpzq' }, { name: 'Individual Landmark Sites', url: 'https://data.cityofnewyork.us/d/buis-pvji' }, { name: 'Scenic Landmarks', url: 'https://data.cityofnewyork.us/d/qexa-qpj6' }, { name: 'Designated Buildings and Sites, for interiors', url: 'https://data.cityofnewyork.us/d/ncre-qhxs' },
    { name: 'When owners need a permit', url: 'https://www.nyc.gov/site/lpc/applications/applications.page' }, { name: 'Building Footprints, City of New York', url: 'https://data.cityofnewyork.us/d/5zhs-2jue', when: 'Outlines' },
  ],
};
