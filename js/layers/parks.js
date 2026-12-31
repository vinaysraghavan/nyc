import { middle } from '../core/links.js';
import { categories, other } from '../core/colors.js';
import { contains, fmt } from '../core/util.js';
import { keys } from '../core/legend.js';
import { bars } from '../core/charts.js';
import { UNITS, about, short, site } from './park-sites.js';
import { cap, far, nearest } from './streets-plan/shared.js';

const kinds = ['Parks', 'Playgrounds and sports', 'Nature areas and beaches', 'Community gardens', 'Plazas, medians, and other', 'National parks and sites', 'State parks'];
const NATIONAL = 5, STATE = 6;
export const colors = t => [categories[t][2], categories[t][1], categories[t][0], categories[t][3], other[t], ...{ light: ['#782800', '#e8b400'], dark: ['#a02828', '#e8c13a'] }[t]];
const shade = { light: '#3a3f45', dark: '#dfe3e8' };
const types = { 'Flagship Park': 'Major park', 'Jointly Operated Playground': 'Schoolyard playground', 'Recreational Field/Courts': 'Sports fields or courts', 'Waterfront Facility': 'Beach or waterfront', Garden: 'Community garden',
  'Triangle/Plaza': 'Plaza or traffic triangle', Mall: 'Planted median', Strip: 'Planted strip', 'Managed Sites': 'Other City land', 'Buildings/Institutions': 'Building or institution', Undeveloped: 'Undeveloped land', Operations: 'Parks work site' };
const type = p => types[p.t] || cap((p.t || 'City land').toLowerCase());
const acres = a => a < .1 ? 'under 0.1 acres' : a < 10 ? `${fmt.one(a)} ${fmt.one(a) === '1' ? 'acre' : 'acres'}` : `${fmt.int(a)} acres`;
const edges = f => ({ f, geometry: { type: 'MultiLineString', coordinates: f.geometry.type === 'Polygon' ? f.geometry.coordinates : f.geometry.coordinates.flat() } });

export default {
  id: 'parks', icon: 'park', topic: 'environment',
  question: 'Can I walk to a park?', form: 'Every city, state, and national park, and the homes far from one', placeZoom: 14.5,
  was: { 'national-parks': s => ({ gap: false, only: s.only == null ? null : +s.only + NATIONAL }) },       // the old map of national and state parks
  controls: [{ id: 'gap', type: 'toggle', label: 'Shade neighborhoods beyond a walk to a park', default: true }, { id: 'only', type: 'hidden', default: null }],
  load: async ctx => {
    const [d, n] = await Promise.all([ctx.data('parks'), ctx.data('nps')]);
    n.units.features.forEach(f => { const p = f.properties; Object.assign(p, { k: p.agency === 'state' ? STATE : NATIONAL, n: p.name, a: p.acres, big: p.acres > 200 ? 1 : 0 }); });
    return { ...d, ...n };
  },
  guess: (d, s) => { const v = s.parks.homes_near_pct; return { prompt: 'How many of the city’s homes are within a short walk of a park?', options: ['About half', 'About two in three', 'More than four in five', 'Nearly all'], answer: v < 58 ? 0 : v < 78 ? 1 : v < 93 ? 2 : 3 }; },
  finding: (d, s) => `${fmt.pct(s.parks.homes_near_pct)} of homes are within the City’s walking distance of a park: a quarter mile for a small one, or a half mile for a large one. Land run by the City’s Parks Department covers ${fmt.pct(s.parks.land_pct)} of New York. The National Park Service runs ${fmt.int(s.parks_federal.units.length)} more sites, from Gateway’s ${fmt.int(Math.round(s.parks_federal.gateway_acres / 1000) * 1000)} acres of beach, marsh, and bay to single buildings like Federal Hall. New York State runs ${fmt.int(s.parks_federal.state.length)} parks, most of them on the waterfront.`,
  mount(ctx, d) {
    const t = ctx.theme, dark = t === 'dark', edge = dark ? '#16181b' : '#fff', ink = dark ? '#fff' : '#17181a';
    const fill = ['match', ['get', 'k'], ...colors(t).flatMap((c, i) => i === 4 ? [] : [i, c]), other[t]];
    ctx.geojson('park-gap', d.gap); ctx.geojson('parks', d.parks);
    ctx.layer({ id: 'park-gap', type: 'fill', source: 'park-gap', paint: { 'fill-color': shade[t], 'fill-opacity': t === 'dark' ? .2 : .24, 'fill-antialias': false } }, 'roads');
    // Gateway and the largest state parks lie under the city's parks and are lighter, since much of Gateway is water. Small sites go on top.
    ctx.geojson('nps', d.units);
    ctx.layer({ id: 'nps-big', type: 'fill', source: 'nps', paint: { 'fill-color': fill, 'fill-opacity': dark ? .3 : .35 } }, 'roads');
    ctx.layer({ id: 'parks', type: 'fill', source: 'parks', paint: { 'fill-color': fill, 'fill-opacity': .85 } }, 'roads');
    // An outline in the same color keeps tiny gardens and playgrounds visible from afar.
    ctx.layer({ id: 'parks-edge', type: 'line', source: 'parks', layout: { 'line-join': 'round' }, paint: { 'line-color': fill, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, .9, 12, 1.6, 15, 1] } }, 'roads');
    ctx.layer({ id: 'nps', type: 'fill', source: 'nps', paint: { 'fill-color': fill, 'fill-opacity': .85 } }, 'roads');
    ctx.layer({ id: 'nps-edge', type: 'line', source: 'nps', layout: { 'line-join': 'round' }, paint: { 'line-color': fill, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, .8, 15, 2.4] } }, 'roads');
    for (const [id, source] of [['parks-mine', 'parks'], ['nps-mine', 'nps']]) ctx.layer({ id, type: 'line', source, filter: ['==', ['id'], -1], layout: { 'line-join': 'round' }, paint: { 'line-color': ink, 'line-width': 3 } });
    // Most national sites are a single building, too small to see from afar, so each also gets a dot that fades as its outline grows.
    ctx.geojson('nps-dots', { type: 'FeatureCollection', features: d.units.features.flatMap(({ id: i, properties: { k, big, name, at, parts } }) => (parts || [[short(name), at]])
      .map(([t, at]) => ({ type: 'Feature', properties: { i, k, t, big }, geometry: { type: 'Point', coordinates: at } }))) });
    ctx.layer({ id: 'nps-dots', type: 'circle', source: 'nps-dots', paint: { 'circle-color': fill, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 4, 13, 7, 16, 0], 'circle-stroke-color': edge, 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 15, 1.6, 16, 0] } });
    ctx.layer({ id: 'nps-names', type: 'symbol', source: 'nps-dots', minzoom: 11, layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-max-width': 8 }, paint: { 'text-color': ink, 'text-halo-color': edge, 'text-halo-width': 1.6 } }, 'top');
    ctx.geojson('gateway', { type: 'FeatureCollection', features: d.gateway.map(g => ({ type: 'Feature', properties: { t: g.name }, geometry: { type: 'Point', coordinates: g.ll } })) });
    ctx.layer({ id: 'gateway', type: 'symbol', source: 'gateway', minzoom: 11, layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Italic'], 'text-size': 11.5, 'text-max-width': 7 }, paint: { 'text-color': dark ? '#f0b8a8' : colors(t)[NATIONAL], 'text-halo-color': edge, 'text-halo-width': 1.6 } }, 'top');
    ctx.hover(['nps-dots', 'nps', 'parks', 'nps-big'], f => {
      if (f.layer.id === 'parks') return { title: f.properties.n, sub: `${type(f.properties)}, ${acres(f.properties.a)}` };
      const u = d.units.features[f.layer.id === 'nps-dots' ? f.properties.i : f.id].properties;
      return { title: u.name, sub: about(u) };
    }, 0);
  },
  update(ctx, d, s) {
    const f = s.only == null ? null : ['==', ['get', 'k'], s.only];
    for (const id of ['parks', 'parks-edge']) ctx.map.setFilter(id, f);
    const all = (...x) => ['all', ...x.filter(Boolean)], big = ['==', ['get', 'big'], 1], small = ['==', ['get', 'big'], 0];
    ctx.map.setFilter('nps-edge', f); ctx.map.setFilter('nps-names', f);
    ctx.map.setFilter('nps-big', all(big, f)); ctx.map.setFilter('nps', all(small, f)); ctx.map.setFilter('nps-dots', all(small, f));
    ctx.map.setLayoutProperty('gateway', 'visibility', s.only == null || s.only === NATIONAL ? 'visible' : 'none');
    ctx.map.setLayoutProperty('park-gap', 'visibility', s.gap ? 'visible' : 'none');
  },
  /** The closest place to spend time outdoors. Gardens, medians, and parkways are left out, as in the City's own count, and so are national sites that are buildings or need a ferry. */
  near(d, ll) {
    const city = d.parks.features.filter(f => f.properties.k < 3), open = [...city, ...d.units.features.filter(f => f.properties.k === STATE || f.properties.code === 'GATE')];
    const inside = [...city, ...d.units.features].filter(f => contains(f.geometry, ll)).sort((a, b) => a.properties.a - b.properties.a)[0];   // the smallest, if several overlap
    if (inside) return { f: inside, m: 0 };
    const r = nearest(open.map(edges), ll); return { f: r.f.f, m: r.m };
  },
  compares: true,
  onPlace(ctx, d, place) {
    const f = place && this.near(d, place.ll).f, unit = f?.properties.k >= NATIONAL;
    ctx.map.setFilter('parks-mine', ['==', ['id'], f && !unit ? f.id : -1]); ctx.map.setFilter('nps-mine', ['==', ['id'], unit ? f.id : -1]);
  },
  answer(ctx, d, place) {
    const { f, m } = this.near(d, place.ll), p = f.properties;
    const list = [[NATIONAL, 'Closest national site'], [STATE, 'Closest state park']].map(([k, label]) => {
      const r = d.units.features.filter(x => x.properties.k === k).map(x => ({ u: x.properties, m: contains(x.geometry, place.ll) ? 0 : nearest([edges(x)], place.ll).m })).sort((a, b) => a.m - b.m)[0];
      return [label, `${short(r.u.name)}, ${r.m ? fmt.miles(r.m) : 'here'}`, site(r.u)];
    });
    if (!m) return { headline: `This is ${p.n}`, text: p.k >= NATIONAL ? about(p) : `${type(p)}, ${acres(p.a)}.`, list };
    const beyond = contains(d.gap.geometry, place.ll), lived = ctx.ntas.features.some(a => a.properties.ok && contains(a.geometry, place.ll));
    return { headline: beyond ? 'Beyond a short walk to a park' : lived ? 'Within a walk of a park' : 'No homes to measure from here', text: `The nearest is ${p.n} (${type(p).toLowerCase()}, ${acres(p.a)}), ${far(m)} away in a straight line.`, list };
  },
  legend: (ctx, d, s) => [
    keys(null, kinds.map((label, i) => ({ label, color: colors(ctx.theme)[i], n: fmt.int(d.kinds[i] ?? d.units.features.filter(f => f.properties.k === i).length) })), { only: s.only, pick: only => ctx.set({ only }), hint: 'Click a kind to see it alone. Numbers count places, not acres.' }),
    s.gap && keys(null, [{ label: 'Homes beyond a walk to a park', color: ctx.theme === 'dark' ? '#4a4e53' : '#c3c6c9' }])].filter(Boolean),
  chart: (ctx, d, s) => s.only === NATIONAL && bars('Year each was made a national site', d.units.features.map(f => f.properties).filter(u => UNITS[u.code]).sort((a, b) => UNITS[a.code].since - UNITS[b.code].since)
    .map(u => ({ ll: u.at, label: short(u.name), value: UNITS[u.code].since - 1900, color: colors(ctx.theme)[NATIONAL] })), v => String(1900 + v)),
  table: (ctx, d) => ({ title: 'City, state, and national parks', columns: [{ key: 'n', label: 'Name' }, { key: 'a', label: 'Acres', fmt: fmt.one }, { key: 'kind', label: 'Kind' }, { key: 'who', label: 'Run by' }],
    rows: [...d.units.features.map(({ properties: p }) => ({ ll: p.at, n: p.name, a: p.acres, kind: p.type.replace(/s$/, ''), who: p.k === STATE ? 'New York State' : 'National Park Service' })), ...d.parks.features.map(f => ({ ...f.properties, ll: middle(f.geometry), kind: type(f.properties), who: 'City of New York' }))] }),
  views: [
    { label: 'Southern Brooklyn', text: 'In Bensonhurst, Borough Park, and Midwood, close to half of all homes are beyond a walk to a park.', camera: { center: [-73.978, 40.622], zoom: 12.6 }, state: { gap: true, only: null } },
    { label: 'Gardens of the East Village', text: 'Dozens of community gardens fill small lots between buildings.', camera: { center: [-73.98, 40.7235], zoom: 14.8 }, state: { gap: true, only: null } },
    { label: 'Co-op City, the Bronx', text: 'Nearly all of it counts as beyond a walk, though the towers stand on lawns of their own. Private open space is not counted.', camera: { center: [-73.828, 40.872], zoom: 13.6 }, state: { gap: true, only: null } },
    { label: 'Lower Manhattan’s national sites', text: 'Castle Clinton, Federal Hall, and the African Burial Ground lie within a mile of one another, with the Statue of Liberty and Governors Island across the water.', camera: { center: [-74.02, 40.698], zoom: 12.6 }, state: { gap: false, only: 5 } },
    { label: 'Jamaica Bay', text: 'The heart of Gateway: a wildlife refuge in the middle of the city, where hundreds of kinds of birds stop on their migrations. On its north shore, Shirley Chisholm State Park sits on two old landfills.', camera: { center: [-73.86, 40.615], zoom: 11.2 }, state: { gap: false, only: null } },
    { label: 'State parks on the rivers', text: 'Most of the state’s parks in the city line the water: Hudson River Park along Manhattan’s west side, Gantry Plaza and Marsha P. Johnson on the East River, Riverbank in Harlem.', camera: { center: [-73.975, 40.77], zoom: 11.6 }, state: { gap: false, only: 6 } },
  ],
  read: 'Each shape is a park or other land run by the Parks Department, New York State, or the National Park Service, or a schoolyard open to the public outside school hours. City land is colored by what it is for. Small state and national sites also get a dot until you zoom in. Gray shading marks residential areas outside the City’s walking distance of a park. Search for an address to find the nearest one.',
  caveats: ['The City’s walking areas reach around state parks and Gateway as well as its own. Distances to the nearest park leave out national sites that are buildings or need a ferry.', 'The walking areas were drawn by the City in 2023. Parks opened or closed since then are not reflected.', 'Being close to a park says nothing about its size, its condition, or whether the walk there is safe.', 'Schoolyards open only outside school hours, and community gardens keep their own hours. Some land shown here, such as parkways, is not open to visitors.',
    'Gateway’s legal boundary takes in the water of Jamaica Bay, and Hudson River Park’s takes in the water between its piers, so their acres are not all land. Gateway’s Sandy Hook unit and part of Ellis Island are in New Jersey; Sandy Hook is left off.',
    'Places that use the Park Service’s name but are run by others, such as the Tenement Museum, are not shown. Neither is Saint Paul’s Church, just over the city line in Mount Vernon.',
    'The Park Service’s file draws a third piece of Hamilton Grange, on a state-owned lot at West 130th Street with no tie to the house. It is left off as an error. State outlines may lag behind the newest parks or renamings.'],
  sources: s => [{ name: 'Parks Properties, NYC Parks', url: 'https://data.cityofnewyork.us/d/enfh-gkve', when: `${fmt.int(s.parks.n)} properties` }, { name: 'Schoolyards to Playgrounds, NYC Parks', url: 'https://data.cityofnewyork.us/d/bbtf-6p3c', when: `${fmt.int(s.parks.schoolyards)} schoolyards` }, { name: 'Walk to a Park Service Area, NYC Parks', url: 'https://data.cityofnewyork.us/d/99ii-hwh9', when: 'July 2023' }, { name: 'PLUTO residential lots, Department of City Planning', url: 'https://data.cityofnewyork.us/d/64uk-42ks', when: 'Number of homes on each lot' },
    { name: 'Land Resources Division boundaries, National Park Service', url: 'https://www.nps.gov/subjects/gisandmapping/', when: `December 2026. ${fmt.int(s.parks_federal.units.length)} sites in the city` },
    { name: 'Each site’s page, National Park Service', url: 'https://www.nps.gov/state/ny/' },
    { name: 'Gateway place names, located with the City’s address search (GeoSearch)', url: 'https://geosearch.planninglabs.nyc/' },
    { name: 'State park boundaries, Office of Parks, Recreation and Historic Preservation, as served by the Department of Environmental Conservation', url: 'https://gisservices.dec.ny.gov/arcgis/rest/services/hvnrm/hvnrm_scenic_and_recreation/MapServer/4', when: `December 2026. ${fmt.int(s.parks_federal.state.length)} parks in the city` }],
};
