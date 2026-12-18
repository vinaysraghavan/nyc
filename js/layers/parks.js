import { categories, other } from '../core/colors.js';
import { contains, fmt } from '../core/util.js';
import { keys } from '../core/legend.js';
import { cap, far, nearest } from './streets-plan/shared.js';

const kinds = ['Parks', 'Playgrounds and sports', 'Nature areas and beaches', 'Community gardens', 'Plazas, medians, and other'];
const colors = t => [categories[t][2], categories[t][1], categories[t][0], categories[t][3], other[t]];
const shade = { light: '#3a3f45', dark: '#dfe3e8' };
const types = { 'Flagship Park': 'Major park', 'Jointly Operated Playground': 'Schoolyard playground', 'Recreational Field/Courts': 'Sports fields or courts', 'Waterfront Facility': 'Beach or waterfront', Garden: 'Community garden',
  'Triangle/Plaza': 'Plaza or traffic triangle', Mall: 'Planted median', Strip: 'Planted strip', 'Managed Sites': 'Other City land', 'Buildings/Institutions': 'Building or institution', Undeveloped: 'Undeveloped land', Operations: 'Parks work site' };
const type = p => types[p.t] || cap((p.t || 'City land').toLowerCase());
const acres = a => a < .1 ? 'under 0.1 acres' : a < 10 ? `${fmt.one(a)} ${fmt.one(a) === '1' ? 'acre' : 'acres'}` : `${fmt.int(a)} acres`;
const edges = f => ({ f, geometry: { type: 'MultiLineString', coordinates: f.geometry.type === 'Polygon' ? f.geometry.coordinates : f.geometry.coordinates.flat() } });

export default {
  id: 'parks', icon: 'park', topic: 'environment',
  question: 'Can I walk to a park?', form: 'Every city park, and the homes far from one', placeZoom: 14.5,
  controls: [{ id: 'gap', type: 'toggle', label: 'Shade neighborhoods beyond a walk to a park', default: true }, { id: 'only', type: 'hidden', default: null }],
  load: ctx => ctx.data('parks'),
  guess: (d, s) => { const v = s.parks.homes_near_pct; return { prompt: 'How many of the city’s homes are within a short walk of a park?', options: ['About half', 'About two in three', 'More than four in five', 'Nearly all'], answer: v < 58 ? 0 : v < 78 ? 1 : v < 93 ? 2 : 3 }; },
  finding: (d, s) => `${fmt.pct(s.parks.homes_near_pct)} of homes are within the City’s walking distance of a park: a quarter mile for a small one, or a half mile for a large one. Land run by the Parks Department covers ${fmt.pct(s.parks.land_pct)} of New York. The ten largest places hold ${fmt.pct(s.parks.top10_pct)} of all the acres on this map.`,
  mount(ctx, d) {
    const t = ctx.theme, fill = ['match', ['get', 'k'], ...colors(t).slice(0, 4).flatMap((c, i) => [i, c]), other[t]];
    ctx.geojson('park-gap', d.gap); ctx.geojson('parks', d.parks);
    ctx.layer({ id: 'park-gap', type: 'fill', source: 'park-gap', paint: { 'fill-color': shade[t], 'fill-opacity': t === 'dark' ? .2 : .24, 'fill-antialias': false } }, 'roads');
    ctx.layer({ id: 'parks', type: 'fill', source: 'parks', paint: { 'fill-color': fill, 'fill-opacity': .85 } }, 'roads');
    // An outline in the same color keeps tiny gardens and playgrounds visible from afar.
    ctx.layer({ id: 'parks-edge', type: 'line', source: 'parks', layout: { 'line-join': 'round' }, paint: { 'line-color': fill, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, .9, 12, 1.6, 15, 1] } }, 'roads');
    ctx.layer({ id: 'parks-mine', type: 'line', source: 'parks', filter: ['==', ['id'], -1], layout: { 'line-join': 'round' }, paint: { 'line-color': t === 'dark' ? '#fff' : '#17181a', 'line-width': 3 } });
    ctx.hover(['parks'], f => ({ title: f.properties.n, sub: `${type(f.properties)}, ${acres(f.properties.a)}` }), 0);
  },
  update(ctx, d, s) {
    const f = s.only == null ? null : ['==', ['get', 'k'], s.only];
    for (const id of ['parks', 'parks-edge']) ctx.map.setFilter(id, f);
    ctx.map.setLayoutProperty('park-gap', 'visibility', s.gap ? 'visible' : 'none');
  },
  /** The closest place to spend time outdoors. Gardens, medians, and parkways are left out, as in the City's own count. */
  near(d, ll) {
    const open = d.parks.features.filter(f => f.properties.k < 3), inside = open.findLast(f => contains(f.geometry, ll));   // the smallest, if several overlap
    if (inside) return { f: inside, m: 0 };
    const r = nearest(open.map(edges), ll); return { f: r.f.f, m: r.m };
  },
  onPlace(ctx, d, place) { ctx.map.setFilter('parks-mine', ['==', ['id'], place ? this.near(d, place.ll).f.id : -1]); },
  answer(ctx, d, place) {
    const { f, m } = this.near(d, place.ll), p = f.properties;
    if (!m) return { headline: `This is ${p.n}`, text: `${type(p)}, ${acres(p.a)}.` };
    const beyond = contains(d.gap.geometry, place.ll), lived = ctx.ntas.features.some(a => a.properties.ok && contains(a.geometry, place.ll));
    return { headline: beyond ? 'Beyond a short walk to a park' : lived ? 'Within a walk of a park' : 'No homes to measure from here', text: `The nearest is ${p.n} (${type(p).toLowerCase()}, ${acres(p.a)}), ${far(m)} away in a straight line.` };
  },
  legend: (ctx, d, s) => [
    keys(null, kinds.map((label, i) => ({ label, color: colors(ctx.theme)[i], n: fmt.int(d.kinds[i]) })), { only: s.only, pick: only => ctx.set({ only }), hint: 'Click a kind to see it alone. Numbers count places, not acres.' }),
    s.gap && keys(null, [{ label: 'Homes beyond a walk to a park', color: ctx.theme === 'dark' ? '#4a4e53' : '#c3c6c9' }])].filter(Boolean),
  table: (ctx, d) => ({ title: 'City parks, schoolyards, and other Parks Department land', columns: [{ key: 'n', label: 'Name' }, { key: 'a', label: 'Acres', fmt: fmt.one }, { key: 'kind', label: 'Kind' }], rows: d.parks.features.map(f => ({ ...f.properties, kind: type(f.properties) })) }),
  views: [
    { label: 'Southern Brooklyn', text: 'In Bensonhurst, Borough Park, and Midwood, close to half of all homes are beyond a walk to a park.', camera: { center: [-73.978, 40.622], zoom: 12.6 }, state: { gap: true, only: null } },
    { label: 'Gardens of the East Village', text: 'Dozens of community gardens fill small lots between buildings.', camera: { center: [-73.98, 40.7235], zoom: 14.8 }, state: { gap: true, only: null } },
    { label: 'Co-op City, the Bronx', text: 'Nearly all of it counts as beyond a walk, though the towers stand on lawns of their own. Private open space is not counted.', camera: { center: [-73.828, 40.872], zoom: 13.6 }, state: { gap: true, only: null } },
  ],
  read: 'Each shape is land run by the Parks Department, or a schoolyard open to the public outside school hours, colored by what it is for. Gray shading marks residential areas outside the City’s walking distance of a park. Search for an address to find the nearest one.',
  caveats: ['State and federal parks, such as Gateway and most of Hudson River Park, are not in the City’s file, so they are not colored.', 'The walking areas were drawn by the City in 2023. Parks opened or closed since then are not reflected.', 'Being close to a park says nothing about its size, its condition, or whether the walk there is safe.', 'Schoolyards open only outside school hours, and community gardens keep their own hours. Some land shown here, such as parkways, is not open to visitors.'],
  sources: s => [{ name: 'Parks Properties, NYC Parks', url: 'https://data.cityofnewyork.us/d/enfh-gkve', when: `${fmt.int(s.parks.n)} properties` }, { name: 'Schoolyards to Playgrounds, NYC Parks', url: 'https://data.cityofnewyork.us/d/bbtf-6p3c', when: `${fmt.int(s.parks.schoolyards)} schoolyards` }, { name: 'Walk to a Park Service Area, NYC Parks', url: 'https://data.cityofnewyork.us/d/99ii-hwh9', when: 'July 2023' }, { name: 'PLUTO residential lots, Department of City Planning', url: 'https://data.cityofnewyork.us/d/64uk-42ks', when: 'Number of homes on each lot' }],
};
