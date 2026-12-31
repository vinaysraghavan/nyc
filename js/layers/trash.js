import { categories, other } from '../core/colors.js';
import { arc, contains, fmt } from '../core/util.js';
import { keys } from '../core/legend.js';
import { bars } from '../core/charts.js';

const EAST = [[-88.5, 31.8], [-72.5, 43.6]], CITY = [[-74.26, 40.492], [-73.695, 40.918]];
const BOROS = ['', 'Manhattan', 'Bronx', 'Brooklyn', 'Queens', 'Staten Island'];
const WHAT = { refuse: 'Trash', paper: 'Paper and cardboard', mgp: 'Metal, glass, and plastic', food: 'Food scraps and yard waste' };
const NEXT = {
  paper: 'Much of the city’s paper is made into new cardboard at a mill on Staten Island. Circular Services, a recycling company once called Sims, handles the rest.',
  mgp: 'Circular Services, a recycling company once called Sims, sorts it by material and sells it to be made into new things.',
  food: 'It becomes compost for gardens, or a slurry that makes gas for heating and electricity, depending on where it goes.',
};
const tone = (t, k) => k === 'paper' ? categories[t][0] : k === 'mgp' ? categories[t][3] : k === 'food' ? categories[t][2] : null;
/** Burned for energy, then buried. */
const fates = t => [categories[t][1], t === 'dark' ? '#8d7bd6' : '#5b48a8'];
export const name = cd => `${BOROS[Math.floor(cd / 100)]} District ${cd % 100}`;
export const near = n => fmt.int(n < 200 ? Math.round(n / 10) * 10 : Math.round(n / 25) * 25);
/** "by barge, then train". The four City stations on the water send everything out by barge first. */
export const how = (stop, by) => { const on = { rail: 'train', truck: 'truck', 'truck and rail': 'truck and train' }[by]; return !on ? 'burned on site' : stop.barge ? `by barge, then ${on}` : `by ${on}`; };
export const place = town => town.split(', ').at(-1);
/** Where one station's trash ends up, in a few words: the place that takes the most. */
export function fate(d, stop) {
  const [i, share, miles] = stop.out[0], e = d.ends[i], all = share > .9 ? '' : 'mostly ', verb = stop.burn > .5 ? 'burned for energy' : 'buried';
  if (stop.burn > .5 && share < .9) return `Trash from here is mostly burned for energy, in ${[...new Set(stop.out.filter(o => d.ends[o[0]].burn).map(o => place(d.ends[o[0]].town)))].join(' and ')}`;
  return `Trash from here is ${all}${verb} in ${place(e.town)}${miles >= 50 ? `, about ${near(miles)} miles away` : ''}`;
}
const shut = 'No home trash pickup district here';
const point = (at, properties) => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: at } });
const line = (a, b, properties, bend = 0) => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates: bend ? arc(a, b, bend, 40) : [a, b] } });
const set = features => ({ type: 'FeatureCollection', features });

export default {
  id: 'trash', icon: 'bin', topic: 'services',
  question: 'Where does my trash go?', form: 'Follow a bag from your block to a landfill or a power plant', placeZoom: 11.5,
  limits: { bounds: [[-96, 24], [-52, 50]], minZoom: 3.4 },             // some of it goes as far as Alabama
  controls: [
    { id: 'what', type: 'select', label: 'What are you throwing out?', default: 'refuse', options: Object.entries(WHAT).map(([value, label]) => ({ value, label })) },
    { id: 'leg', type: 'segmented', label: 'Follow it to', default: 'first', options: [{ value: 'first', label: 'The first stop' }, { value: 'last', label: 'The end of the line' }], when: s => s.what === 'refuse' },
    { id: 'only', type: 'hidden', default: null }, { id: 'stop', type: 'hidden', default: null },
  ],
  async load(ctx) {
    const d = await ctx.data('trash'), D = d.districts.features;
    return { ...d, D, takes: Object.fromEntries(Object.keys(WHAT).map(k => [k, d.stops.map((_, i) => D.filter(f => f.properties.to[k] === i).length)])), here: null };
  },
  guess: (d, { trash: s }) => ({ prompt: 'The city buries most of its trash, but none of it here. How far does the average ton travel?', min: 0, max: 1000, step: 50, start: 50, close: 50, answer: Math.round(s.miles / 50) * 50, fmt: v => `${fmt.int(v)} miles` }),
  finding: (d, { trash: s }) => `New York City’s last landfill closed in 2001, so its trash now leaves town. The average ton travels about ${fmt.int(Math.round(s.miles / 50) * 50)} miles. About ${fmt.pct(s.burn_pct)} is burned to make energy. The rest is buried, mostly in Virginia and upstate New York. New Yorkers sort only about ${fmt.pct(s.sorted_pct)} of what the City collects for recycling or compost.`,
  mount(ctx, d) {
    const t = ctx.theme, dark = t === 'dark', ink = dark ? '#fff' : '#17181a', edge = dark ? '#16181b' : '#fff';
    ctx.geojson('trash-areas', d.districts); ctx.geojson('trash-ways', set([])); ctx.geojson('trash-stops', set([])); ctx.geojson('trash-far', set([])); ctx.geojson('trash-ends', set([]));
    ctx.layer({ id: 'trash-areas', type: 'fill', source: 'trash-areas', paint: { 'fill-color': '#888', 'fill-opacity': .5 } }, 'roads');
    ctx.layer({ id: 'trash-edges', type: 'line', source: 'trash-areas', paint: { 'line-color': edge, 'line-width': 1 } });
    ctx.layer({ id: 'trash-mine', type: 'line', source: 'trash-areas', filter: ['==', ['get', 'cd'], -1], paint: { 'line-color': ink, 'line-width': 2.5 } });
    if (ctx.map.getSource?.('openmaptiles')) ctx.layer({ id: 'trash-states', type: 'line', source: 'openmaptiles', 'source-layer': 'boundary', maxzoom: 8, filter: ['==', ['get', 'admin_level'], 4], paint: { 'line-color': dark ? '#565d66' : '#aab0b7', 'line-width': 1 } });
    ctx.layer({ id: 'trash-ways', type: 'line', source: 'trash-ways', layout: { 'line-cap': 'round' }, paint: { 'line-color': ink, 'line-opacity': ['case', ['get', 'mine'], 1, .45], 'line-width': ['case', ['get', 'mine'], 3.5, 1.3] } });
    ctx.layer({ id: 'trash-far', type: 'line', source: 'trash-far', layout: { 'line-cap': 'round', 'line-sort-key': ['get', 'k'] }, paint: { 'line-color': ['match', ['get', 'burn'], 1, fates(t)[0], fates(t)[1]], 'line-opacity': .75, 'line-width': ['+', 1, ['*', 11, ['sqrt', ['get', 'k']]]] } });
    ctx.layer({ id: 'trash-stops', type: 'circle', source: 'trash-stops', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 2.5, 8, 4, 10, 8, 13, 12], 'circle-color': ink, 'circle-stroke-color': edge, 'circle-stroke-width': 2 } });
    ctx.layer({ id: 'trash-ends', type: 'circle', source: 'trash-ends', paint: { 'circle-radius': ['+', 4, ['*', 14, ['sqrt', ['get', 'k']]]], 'circle-color': ['match', ['get', 'burn'], 1, fates(t)[0], fates(t)[1]], 'circle-stroke-color': edge, 'circle-stroke-width': 1.5 } });
    const names = { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': 1.1, 'text-justify': 'auto', 'text-max-width': 11 }, halo = { 'text-color': ink, 'text-halo-color': edge, 'text-halo-width': 1.8 };
    ctx.layer({ id: 'trash-stop-names', type: 'symbol', source: 'trash-stops', minzoom: 9.6, layout: names, paint: halo }, 'top');
    ctx.layer({ id: 'trash-end-names', type: 'symbol', source: 'trash-ends', layout: { ...names, 'symbol-sort-key': ['-', 0, ['get', 'k']] }, paint: halo }, 'top');
    ctx.hover(['trash-ends', 'trash-stops', 'trash-areas'], f => {
      const p = f.properties, s = ctx.state;
      if (p.end != null) { const e = d.ends[p.end]; return { big: `${fmt.short(e.tons)} tons in ${ctx.summary.trash.year}`, title: e.name, sub: `${e.burn ? 'Burns trash for energy' : 'Landfill'} in ${e.town}` }; }
      if (p.stop != null) { const x = d.stops[p.stop], n = d.takes[s.what][p.stop]; return { big: s.what === 'refuse' && x.tons ? `${fmt.short(x.tons)} tons in ${ctx.summary.trash.year}` : null, title: x.name, sub: n ? `First stop for ${n} ${n === 1 ? 'district' : 'districts'}. Click to see ${n === 1 ? 'it' : 'them'} alone.` : 'Takes overflow, not one district’s trash' }; }
      const q = d.D.find(x => x.properties.cd === p.cd).properties; return { title: name(q.cd), sub: `${WHAT[s.what]}: first stop is ${d.stops[q.to[s.what]].name}` };
    }, 6);
    if (ctx.state.leg === 'last' && ctx.map.getZoom() > 7.5) this.look(ctx, d, 'last');
    ctx.onDispose(() => { if (ctx.map.getZoom() < 8.5) ctx.map.fitBounds(CITY, { padding: 20, duration: 0 }); });      // the next map is about the city
  },
  /** Frame the city, or everywhere its trash goes. With a place picked, frame its own routes, clear of the card on the right. */
  look(ctx, d, leg) {
    if (leg !== 'last') return ctx.flyToAll(CITY);
    if (!d.here) return ctx.flyToAll(EAST);
    const at = [[-73.9, 40.75], ...d.stops[d.here.properties.to.refuse].out.map(o => d.ends[o[0]].at)], x = at.map(p => p[0]), y = at.map(p => p[1]), w = Math.min(...x) - .3, e = Math.max(...x) + .3;
    ctx.flyToAll([[w, Math.min(...y) - .3], [innerWidth > 760 ? e + (e - w) * .9 : e, Math.max(...y) + .3]]);
  },
  update(ctx, d, s, patch) {
    if (patch && ('what' in patch || 'only' in patch) && !('stop' in patch)) s.stop = null;
    if (patch && 'what' in patch && !('only' in patch)) s.only = null;
    if (patch && s.what !== 'refuse' && s.leg === 'last') { s.leg = patch.leg = 'first'; this.look(ctx, d, 'first'); }
    else if (patch && 'leg' in patch && !d.hold) this.look(ctx, d, s.leg);
    this.draw(ctx, d, s);
  },
  draw(ctx, d, s) {
    const t = ctx.theme, mine = d.here?.properties, k = s.what, far = k === 'refuse' && s.leg === 'last', vis = on => on ? 'visible' : 'none';
    const burns = p => d.stops[p.to.refuse].burn > .5 ? 0 : 1, shown = p => (s.stop == null || p.to[k] === s.stop) && (s.only == null || (k === 'refuse' ? burns(p) === s.only : true));
    const of = fn => ['match', ['get', 'cd'], ...d.D.flatMap(f => [f.properties.cd, fn(f.properties)]), '#888'];
    ctx.paint('trash-areas', { 'fill-color': of(p => k === 'refuse' ? fates(t)[burns(p)] : tone(t, k)), 'fill-opacity': ['match', ['get', 'cd'], ...d.D.flatMap(f => [f.properties.cd, shown(f.properties) ? .55 : .08]), 0] });
    ctx.map.setFilter('trash-mine', ['==', ['get', 'cd'], mine?.cd ?? -1]);
    const used = d.stops.map((x, i) => i).filter(i => (d.takes[k][i] || (far && d.stops[i].tons)) && (s.stop == null || s.stop === i));
    ctx.map.getSource('trash-ways')?.setData(set(d.D.filter(f => shown(f.properties)).map(({ properties: p }) => line(p === mine ? d.at : p.at, d.stops[p.to[k]].at, { mine: p === mine }))));
    ctx.map.getSource('trash-stops')?.setData(set(used.map(i => point(d.stops[i].at, { stop: i, t: d.stops[i].name }))));
    // To the end of the line: every station's routes, or only those of the station picked, or of the place picked.
    const from = s.stop ?? mine?.to.refuse, ways = d.stops.flatMap((x, i) => (x.out || []).filter(() => from == null || i === from).map(([e, share]) => ({ i, e, tons: share * x.tons }))).filter(w => s.only == null || 1 - d.ends[w.e].burn === s.only);
    const most = Math.max(...ways.map(w => w.tons), 1), sum = {}; for (const w of ways) sum[w.e] = (sum[w.e] || 0) + w.tons;
    const top = Math.max(...Object.values(sum), 1);
    ctx.map.getSource('trash-far')?.setData(set(ways.map(w => line(d.stops[w.i].at, d.ends[w.e].at, { k: w.tons / most, burn: d.ends[w.e].burn }, .14))));
    ctx.map.getSource('trash-ends')?.setData(set(Object.entries(sum).map(([e, n]) => point(d.ends[e].at, { end: +e, k: n / top, burn: d.ends[e].burn, t: `${d.ends[e].name}\n${d.ends[e].town}` }))));
    for (const id of ['trash-far', 'trash-ends', 'trash-end-names']) ctx.map.setLayoutProperty(id, 'visibility', vis(far));
    ctx.map.setLayoutProperty('trash-ways', 'visibility', vis(!far)); ctx.map.setLayoutProperty('trash-stop-names', 'visibility', vis(!far));
  },
  onClick(ctx, d, e) { const f = ctx.pick(e.point, ['trash-ends', 'trash-stops'], 8); if (!f) return ctx.state.leg === 'last';      // from this far out, a click cannot tell one block from another
    const i = f.properties.stop; if (i == null) return true; if (d.takes[ctx.state.what][i] || d.stops[i].out) ctx.set({ stop: ctx.state.stop === i ? null : i, only: null }); return true; },
  onPlace(ctx, d, place, { opening, flying } = {}) {
    const moved = place && String(place.ll) !== String(d.at);
    d.here = place ? d.D.find(f => contains(f.geometry, place.ll)) || null : null; d.at = place?.ll;
    if (place && flying && ctx.state.leg === 'last') { d.hold = true; ctx.set({ leg: 'first', stop: null }); d.hold = false; return; }      // the map moves in on the place, so start from its first stop
    if (place && ctx.state.stop != null) ctx.set({ stop: null }); else this.draw(ctx, d, ctx.state);
    if (moved && !opening && ctx.state.leg === 'last') this.look(ctx, d, 'last');      // a shared link: frame this place's own routes
  },
  answer(ctx, d, at, s) {
    const f = d.D.find(x => contains(x.geometry, at.ll)); if (!f) return { headline: shut, text: 'Large parks and airports are outside the districts the City uses to collect trash from homes.' };
    const p = f.properties, k = s.what, stop = d.stops[p.to[k]], r = d.stops[p.to.refuse], sorted = p.paper + p.mgp + p.food + (p.school || 0);
    const list = [...(k === 'refuse' ? [['First stop', stop.name], ...r.out.filter(o => o[1] >= .02).map(([e, share, miles, by]) => [`${d.ends[e].burn ? 'Burned' : 'Buried'}: ${fmt.pct(100 * share)}`, `${d.ends[e].name}, ${d.ends[e].town}${miles ? ` (${near(miles)} miles ${how(r, by)})` : ''}`])] : []),
      ...(k === 'refuse' && p.back != null ? [['Backup first stop', d.stops[p.back].name]] : []),
      ...Object.keys(WHAT).filter(x => x !== k).map(x => [WHAT[x], d.stops[p.to[x]].name]), ['Sorted for recycling or compost', `${fmt.pct(100 * sorted / (sorted + p.refuse))} of what is picked up here. Citywide: ${fmt.pct(ctx.summary.trash.sorted_pct)}`]];
    if (k !== 'refuse') return { headline: `${WHAT[k]} from here goes first to ${stop.name}`, text: NEXT[k], list };
    return { headline: fate(d, r), text: `You are in ${name(p.cd)}. City trucks take trash from homes here to ${r.name}.`, list };
  },
  legend(ctx, d, s) {
    const c = fates(ctx.theme), pick = only => ctx.set({ only }), far = s.leg === 'last', b = i => d.D.filter(f => (d.stops[f.properties.to.refuse].burn > .5 ? 0 : 1) === i).length;
    const clear = s.stop != null ? `Showing only ${d.stops[s.stop].name}. Click it again to see them all.` : null, dot = { label: s.what === 'refuse' ? 'Transfer station or plant' : 'Where it goes first', color: 'var(--ink)', shape: 'dot', fixed: true };
    if (s.what !== 'refuse') return keys(WHAT[s.what], [{ label: 'Districts the City collects from', color: tone(ctx.theme, s.what) }, dot], { hint: clear || 'Lines lead from each district to its first stop. Click a stop to see only its districts.' });
    if (far) return keys('Where trash ends up', [{ label: 'Burned to make energy', color: c[0], shape: 'dot' }, { label: 'Buried in a landfill', color: c[1], shape: 'dot' }, { ...dot, label: 'Transfer station' }], { only: s.only, pick, hint: clear || (d.here ? 'Showing the routes from the place you picked. Close its card to see them all.' : 'Thicker lines carry more trash. Lines show which places are connected, not the exact route.') });
    return keys('What happens to most of the trash', [{ label: 'Burned to make energy', color: c[0], n: `${b(0)} districts` }, { label: 'Buried in a landfill', color: c[1], n: `${b(1)} districts` }, dot], { only: s.only, pick, hint: clear || 'Lines lead from each district to its first stop. Click a stop to see only its districts.' });
  },
  chart(ctx, d, s) {
    const { trash: t } = ctx.summary, c = fates(ctx.theme);
    if (s.what === 'refuse') return bars(`Tons of city trash by final stop, ${t.year}`, [...d.ends].sort((a, b) => b.tons - a.tons).slice(0, 8).map(e => ({ view: { center: e.at, zoom: 8 }, first: { leg: 'last', only: null, stop: null }, label: `${e.name}, ${e.town}`, value: e.tons, color: c[1 - e.burn] })), fmt.short);
    return bars('Tons collected in twelve months', Object.keys(WHAT).map(k => ({ label: WHAT[k], set: { what: k }, value: t.tons[k], color: k === s.what ? tone(ctx.theme, k) : other[ctx.theme] })), fmt.short);
  },
  table: (ctx, d) => ({ title: 'Trash by Sanitation district', columns: [{ key: 'name', label: 'District' }, { key: 'stop', label: 'First stop for trash' }, { key: 'end', label: 'Most goes to' }, { key: 'tons', label: 'Tons of trash in 12 months', fmt: fmt.int }, { key: 'sorted', label: 'Sorted for recycling or compost', fmt: fmt.pct }],
    rows: d.D.map(({ properties: p }) => { const s = d.stops[p.to.refuse], e = d.ends[s.out[0][0]], r = p.paper + p.mgp + p.food + (p.school || 0); return { ll: p.at, name: name(p.cd), stop: s.name, end: `${e.name}, ${e.town}`, tons: p.refuse, sorted: 100 * r / (r + p.refuse) }; }) }),
  views: [
    { label: 'The end of the line', text: 'Trains carry containers of trash to landfills in Virginia, South Carolina, and near Rochester, New York.', camera: { center: [-78, 38.7], zoom: 5 }, state: { what: 'refuse', leg: 'last', only: null, stop: null } },
    { label: 'Burned in Newark', text: 'Trucks from eight Manhattan districts drive straight to a plant in Newark that burns trash to make electricity.', camera: { center: [-74.05, 40.77], zoom: 10.8 }, state: { what: 'refuse', leg: 'first', only: null, stop: 0 } },
    { label: 'The South Bronx', text: 'All twelve Bronx districts send their trash to one rail yard in Mott Haven. It receives more city trash than any other station.', camera: { center: [-73.88, 40.84], zoom: 11.4 }, state: { what: 'refuse', leg: 'first', only: null, stop: 6 } },
    { label: 'Paper on the water', text: 'Manhattan’s paper goes to a pier on West 59th Street. Barges take it to a mill on Staten Island that makes it into cardboard.', camera: { center: [-73.98, 40.77], zoom: 11 }, state: { what: 'paper', leg: 'first', only: null, stop: null } },
  ],
  read: 'Each district’s color shows what happens to most of its trash. The line leads to its first stop, usually a transfer station, where trucks unload and the trash is packed into containers. Four of those stations are on the water, and send the containers out by barge. Follow it to the end of the line to see the landfills, and the plants that burn trash to make energy. Choose another material to see where recycling and food scraps go.',
  caveats: [
    'This covers what the Sanitation Department collects, mainly from homes, schools, and public buildings. Shops, offices, and restaurants hire private haulers, and the City does not publish where each load goes.',
    'Each district has a usual first stop, but trucks go elsewhere when a station is full or closed.',
    'First stops are the City’s current list. Tons and final stops are for 2025, the latest full year. A station’s mix is shared out evenly among its districts, so your own bag may have gone elsewhere.',
    'Distances are the City’s, by road or rail. Most are much longer than a straight line. One trip to Alabama was listed as 24 miles, so we used the figure given for another station.',
    'Burning trash leaves ash, which still goes to a landfill. Not everything put out for recycling gets recycled, either.',
    'The sorted share includes trash from some schools and public buildings. In a few districts, such as Hunts Point, much of the trash does not come from homes.',
  ],
  sources: s => [{ name: 'First stop for each district, Department of Sanitation', url: 'https://data.cityofnewyork.us/d/fpv2-r9br', when: 'Current list' }, { name: 'Landfills and plants used, Department of Sanitation', url: 'https://data.cityofnewyork.us/d/99xv-he3n', when: String(s.trash.year) }, { name: 'Tons received by each station, Department of Sanitation', url: 'https://data.cityofnewyork.us/d/6r9j-qrwz', when: String(s.trash.year) },
    { name: 'Monthly tons collected, Department of Sanitation', url: 'https://data.cityofnewyork.us/d/ebb7-mvp5', when: 'December 2025 to November 2026' }, { name: 'Solid Waste Management Plan report, for barges, paper, and the Newark plant', url: 'https://www.nyc.gov/assets/dsny/downloads/resources/reports/solid-waste-management/2006-swmp/swmp-2006-biennial-update-reports/swmp-biennial-update-2023-2024.pdf', when: '2023 and 2024' },
    { name: 'Draft Solid Waste Management Plan, for food scraps and recycling', url: 'https://www.nyc.gov/assets/dsny/downloads/resources/reports/solid-waste-management/2026-swmp/draft-swmp-2026-revised.pdf', when: '2026' }],
};
