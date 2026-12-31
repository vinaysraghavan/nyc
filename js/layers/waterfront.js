import { contains, fmt, metres } from '../core/util.js';
import { keys } from '../core/legend.js';
import { bars } from '../core/charts.js';

/** Six kinds of place, in the order the data numbers them. Colors were checked for color blindness (tests/unit.mjs). */
export const colors = {
  light: ['#257de0', '#e0561b', '#6f2f9a', '#e8b400', '#00a07f', '#3a3f45'],
  dark: ['#4a9cf0', '#e76624', '#a845b8', '#e8c13a', '#2fc49a', '#dfe3e8'],
};
const KINDS = ['Ferry landings', 'Kayak and boat launches', 'Marinas and yacht clubs', 'Swimming beaches', 'Public piers', 'Other fishing spots'];
const ONE = ['Ferry landing', 'Boat launch', 'Marina', 'Swimming beach', 'Public pier', 'Fishing spot'];
const FERRY = 0, MARINA = 2, BEACH = 3, FISHING = 5;
const green = { light: '#7fc3a0', dark: '#2c6b50' };
const round = v => v >= 1e6 ? `${(v / 1e6).toFixed(1)} million` : fmt.int(Math.round(v / 1000) * 1000);
const about = x => [x.note && (/[.]$/.test(x.note) ? x.note : `${x.note}.`), x.fish && 'Fishing is allowed.', x.n && (x.k === FERRY ? `About ${round(x.n)} NYC Ferry boardings in a year.` : `About ${round(x.n)} visits in 2026.`)].filter(Boolean).join(' ');
/** Distance to the nearest corner of a shape, or 0 inside it. Outlines have corners every few metres, so this is close enough. */
const near = (g, ll) => contains(g, ll) ? 0 : Math.min(...g.coordinates.flat(g.type === 'MultiPolygon' ? 2 : 1).map(p => metres(ll, p)));

export default {
  id: 'waterfront', icon: 'anchor', topic: 'environment',
  question: 'Where can I reach the water?', form: 'Ferries, boat launches, beaches, piers, and fishing spots', placeZoom: 13.5,
  controls: [{ id: 'parks', type: 'toggle', label: 'Shade parks and public walkways on the water', default: true }, { id: 'only', type: 'hidden', default: null }],
  load: ctx => ctx.data('waterfront'),
  guess: (d, s) => ({ prompt: 'New York has more than 500 miles of shoreline. What share of its homes are within half a mile of a public place on the water?', min: 0, max: 100, step: 1, start: 50, close: 6, answer: Math.round(s.waterfront.half_pct), fmt: v => `${v}%` }),
  finding: (d, { waterfront: w }) => `About ${fmt.pct(w.half_pct)} of the city’s homes are within half a mile, in a straight line, of a public place on the water. In Manhattan it is ${fmt.pct(w.per_boro.Manhattan)}. In Queens, where most homes are far inland, it is ${fmt.pct(w.per_boro.Queens)}. The map has ${fmt.int(w.kinds[1])} places to launch a kayak or boat, and at least ${['none', 'one', 'two', 'three', 'four', 'five'][w.free] ?? w.free} of them offer free kayaking on some summer days. Beaches run by the City drew about ${fmt.int(Math.round(w.beach_n / 1e6))} million visits in 2026.`,
  mount(ctx, d) {
    const t = ctx.theme, edge = t === 'dark' ? '#16181b' : '#fff', ink = t === 'dark' ? '#fff' : '#17181a', c = colors[t];
    const z = (a, b, e) => ['interpolate', ['linear'], ['zoom'], 9, a, 12, b, 16, e];
    ctx.geojson('water-parks', d.parks);
    ctx.layer({ id: 'water-parks', type: 'fill', source: 'water-parks', paint: { 'fill-color': green[t], 'fill-opacity': t === 'dark' ? .6 : .5 } }, 'roads');
    ctx.geojson('water-beaches', d.beaches);
    ctx.layer({ id: 'water-beaches', type: 'fill', source: 'water-beaches', paint: { 'fill-color': c[BEACH], 'fill-opacity': .75 } }, 'roads');
    ctx.geojson('water-lines', d.lines);
    ctx.layer({ id: 'water-lines', type: 'line', source: 'water-lines', layout: { 'line-join': 'round' }, paint: { 'line-color': c[FERRY], 'line-width': z(.8, 1.4, 2.5), 'line-opacity': .7, 'line-dasharray': [3, 2] } });
    // Boats to New Jersey and the Statue are run by other companies, so their lines are dotted, and landings outside the city's count are hollow.
    ctx.geojson('water-routes', d.routes);
    ctx.layer({ id: 'water-routes', type: 'line', source: 'water-routes', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': c[FERRY], 'line-width': z(1.1, 1.8, 3), 'line-opacity': .75, 'line-dasharray': [.1, 2.2] } });
    ctx.geojson('water-across', { type: 'FeatureCollection', features: d.across.map((x, i) => ({ type: 'Feature', properties: { i, t: x.name }, geometry: { type: 'Point', coordinates: x.ll } })) });
    ctx.layer({ id: 'water-across', type: 'circle', source: 'water-across', paint: { 'circle-color': edge, 'circle-radius': z(2.4, 4.2, 8), 'circle-stroke-color': c[FERRY], 'circle-stroke-width': z(1.4, 2.2, 3.5) } });
    ctx.geojson('water-sites', { type: 'FeatureCollection', features: d.sites.map((x, i) => ({ type: 'Feature', properties: { i, k: x.k, t: x.name }, geometry: { type: 'Point', coordinates: x.ll } })) });
    const fill = ['match', ['get', 'k'], ...c.slice(0, -1).flatMap((v, i) => [i, v]), c.at(-1)];
    // Fishing spots are the most common and the least equipped, so they are drawn smaller and underneath.
    ctx.layer({ id: 'water-fishing', type: 'circle', source: 'water-sites', filter: ['==', ['get', 'k'], FISHING], paint: { 'circle-color': fill, 'circle-radius': z(1.8, 3.2, 7), 'circle-stroke-color': edge, 'circle-stroke-width': z(.6, 1, 2) } });
    ctx.layer({ id: 'water-sites', type: 'circle', source: 'water-sites', filter: ['!=', ['get', 'k'], FISHING], layout: { 'circle-sort-key': ['match', ['get', 'k'], FERRY, 2, BEACH, 1, 0] }, paint: { 'circle-color': fill, 'circle-radius': z(3, 5.5, 10), 'circle-stroke-color': edge, 'circle-stroke-width': z(1, 1.5, 2.5) } });
    ctx.layer({ id: 'water-names', type: 'symbol', source: 'water-sites', minzoom: 12.5, layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Bold'], 'text-size': 11.5, 'text-offset': [0, 1], 'text-anchor': 'top', 'text-max-width': 9, 'symbol-sort-key': ['get', 'k'] }, paint: { 'text-color': ink, 'text-halo-color': edge, 'text-halo-width': 1.6 } }, 'top');
    ctx.layer({ id: 'water-across-names', type: 'symbol', source: 'water-across', minzoom: 10.5, layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Regular'], 'text-size': 11.5, 'text-offset': [0, .9], 'text-anchor': 'top', 'text-max-width': 9 }, paint: { 'text-color': ink, 'text-halo-color': edge, 'text-halo-width': 1.6 } }, 'top');
    ctx.hover(['water-sites', 'water-fishing', 'water-across', 'water-beaches', 'water-lines', 'water-routes', 'water-parks'], f => {
      if (f.layer.id === 'water-across') { const x = d.across[f.properties.i]; return { title: x.name, sub: `Ferry landing served by ${x.by.join(' and ')}` }; }
      if (f.layer.id === 'water-routes') return { title: f.properties.name, sub: f.properties.summer ? 'Runs in summer only' : /Statue/.test(f.properties.name) ? 'To the Statue of Liberty and Ellis Island' : 'To New Jersey' };
      if (f.layer.id === 'water-lines') return { title: /Island Ferry/.test(f.properties.name) ? f.properties.name : `${f.properties.name} route`, sub: /Island Ferry/.test(f.properties.name) ? 'Free' : 'NYC Ferry' };
      if (f.layer.id === 'water-parks') return { title: f.properties.name, sub: 'Park or walkway on the water' };
      const x = d.sites[f.properties.i]; return { title: x.name, sub: `${ONE[x.k]}. ${about(x)}`.trim() };
    });
  },
  update(ctx, d, s) {
    const f = s.only == null ? null : ['==', ['get', 'k'], s.only], show = (id, v) => ctx.map.setLayoutProperty(id, 'visibility', v ? 'visible' : 'none');
    ctx.map.setFilter('water-fishing', ['all', ['==', ['get', 'k'], FISHING], ...(f ? [f] : [])]);
    ctx.map.setFilter('water-sites', ['all', ['!=', ['get', 'k'], FISHING], ...(f ? [f] : [])]);
    ctx.map.setFilter('water-names', f);
    show('water-parks', s.parks); for (const id of ['water-lines', 'water-routes', 'water-across', 'water-across-names']) show(id, s.only == null || s.only === FERRY); show('water-beaches', s.only == null || s.only === BEACH);
  },
  answer(ctx, d, place) {
    const sand = new Map(d.beaches.features.map(f => [f.properties.i, f.geometry]));
    const sites = d.sites.map((x, i) => ({ ...x, m: sand.has(i) ? near(sand.get(i), place.ll) : metres(place.ll, x.ll) })).sort((a, b) => a.m - b.m);
    const park = d.parks.features.map(f => ({ name: f.properties.name, m: near(f.geometry, place.ll) })).sort((a, b) => a.m - b.m)[0];
    const x = sites.find(v => v.k !== MARINA), away = m => m < 30 ? 'here' : `${fmt.miles(m)} away`;
    return {
      headline: x.m < 30 ? `${x.name} is right here` : `${x.name} is the closest, ${fmt.miles(x.m)} away`,
      text: `${ONE[x.k]}. ${about(x)} The closest of each kind, in a straight line:`.replace(/ {2,}/g, ' '),
      list: [...KINDS.map((_, k) => sites.find(v => v.k === k)).map(v => [ONE[v.k], `${v.name}, ${away(v.m)}`]), ['Waterfront park or walkway', `${park.name}, ${away(park.m)}`]],
    };
  },
  legend: (ctx, d, s) => [
    keys('Ways to reach the water', KINDS.map((label, i) => ({ label, color: colors[ctx.theme][i], shape: 'dot', n: fmt.int(ctx.summary.waterfront.kinds[i]) })), { only: s.only, pick: only => ctx.set({ only }), hint: `Click one to see it alone. Fishing is also allowed at ${fmt.int(ctx.summary.waterfront.pier_fish)} of the piers.` }),
    (s.only == null || s.only === FERRY) && keys('Ferry routes', [{ label: 'NYC Ferry and Staten Island Ferry', color: colors[ctx.theme][FERRY], shape: 'dash' }, { label: 'To New Jersey and the Statue of Liberty', color: colors[ctx.theme][FERRY], shape: 'dotted' }, { label: 'Landing in New Jersey or at the Statue', color: colors[ctx.theme][FERRY], shape: 'ring' }]),
    s.parks && keys(null, [{ label: 'Park or public walkway on the water', color: green[ctx.theme] }])].filter(Boolean),
  chart: (ctx, d, s) => {
    const c = colors[ctx.theme], top = k => d.sites.filter(x => x.k === k && x.n).sort((a, b) => b.n - a.n).map(x => ({ ll: x.ll, label: x.name, value: x.n, color: c[k] }));
    if (s.only === FERRY) return bars('NYC Ferry boardings, November 2025 to October 2026', top(FERRY).slice(0, 12), round);
    if (s.only === BEACH) return bars('Visits to City beaches, summer 2026', top(BEACH), round);
    return bars('Homes within half a mile of a public place on the water', Object.entries(ctx.summary.waterfront.per_boro).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value, color: 'var(--mark)' })), fmt.pct);
  },
  table: (ctx, d) => ({ title: 'Ways to reach the water', columns: [{ key: 'name', label: 'Place' }, { key: 'kind', label: 'Kind' }, { key: 'note', label: 'Details' }], rows: d.sites.map(x => ({ ll: x.ll, name: x.name, kind: ONE[x.k], note: about(x) || 'None listed' })) }),
  views: [
    { label: 'Hudson River Park', text: 'More than a dozen old shipping piers along Manhattan’s West Side are now lawns, playgrounds, and boathouses.', camera: { center: [-74.006, 40.742], zoom: 12.7 }, state: { only: 4, parks: true } },
    { label: 'Across the Hudson', text: 'Commuter boats link Jersey City, Hoboken, and Weehawken with Midtown and Lower Manhattan. Most crossings are short.', camera: { center: [-74.018, 40.738], zoom: 12.2 }, state: { only: 0, parks: true } },
    { label: 'The Rockaways', text: 'Rockaway is the most visited City beach. The ferry from Wall Street lands on the bay side, a few blocks from the ocean.', camera: { center: [-73.835, 40.582], zoom: 12.2 }, state: { only: null, parks: true } },
    { label: 'Paddling the Bronx River', text: 'A string of launches lets paddlers follow the city’s only freshwater river from the northern Bronx to the East River.', camera: { center: [-73.873, 40.845], zoom: 11.9 }, state: { only: 1, parks: true } },
    { label: 'Great Kills Harbor, Staten Island', text: 'Marinas line the harbor. Across the water is a National Park Service ramp for boats on trailers, and a swimming beach.', camera: { center: [-74.132, 40.542], zoom: 13.4 }, state: { only: null, parks: true } },
    { label: 'Newtown Creek and Hunters Point', text: 'Ferries, piers, and kayak launches on a stretch of the East River that was mostly industrial a generation ago.', camera: { center: [-73.957, 40.738], zoom: 13.4 }, state: { only: null, parks: true } },
  ],
  read: 'Each dot is a place to get to, onto, or into the water, colored by kind. Green areas are parks and walkways along the shore. Click a dot for details, or search for an address to find the closest of each kind.',
  caveats: [
    'Being on this map does not mean it is safe to swim. Swim only at beaches with lifeguards, while they are on duty: usually late May to early September, 10 a.m. to 6 p.m. Lifeguarded sections change, so check before you go.',
    'Nearly all the launches are for kayaks and canoes only. Launching from a City park takes a permit from NYC Parks. Some launches are run by clubs, and two in Riverside Park are closed. Tides and currents are strong: go with a group if you are new.',
    'Marinas and yacht clubs come from OpenStreetMap, and only those with a name there are shown. Many are private. They do not count toward the share of homes near the water.',
    'We found no complete public list of ramps for boats on trailers in the city. Only the one at Great Kills Park is marked. Some marinas have others.',
    'We put together the list of piers by hand, and it may miss some. Piers and walkways close for repairs.',
    'Routes to New Jersey and the Statue come from OpenStreetMap, where volunteers draw them by hand. Some boats run only at rush hour, on weekdays, or in summer, and companies change routes often, so check with them before you travel. Landings outside the city, and those on Liberty and Ellis Islands, are not in the counts or the closest places.', 'Boardings are for NYC Ferry only, counted as riders board.',
    'Some waterfront parks are marsh or bluff, with no easy way down to the water. Bird islands and other shoreline closed to the public are left out.',
    'Distances are straight lines, not walks. A highway or a river can make the real trip much longer.',
    'The City estimates beach visits by counting crowds. The same person can be counted many times.',
  ],
  sources: s => [
    { name: 'Human powered boat launches', url: 'https://data.cityofnewyork.us/d/pxkn-awzt', when: 'Updated August 2025' },
    { name: 'Boat launch sites in Richmond County, State Department of Environmental Conservation', url: 'https://dec.ny.gov/things-to-do/boating/launch-sites/richmond-county', when: 'December 2026' },
    { name: 'NYC Ferry schedule and routes', url: 'https://www.ferry.nyc/', when: 'December 2026' },
    { name: 'NYC Ferry ridership', url: 'https://data.cityofnewyork.us/d/t5n6-gx8c', when: 'November 2025 to October 2026' },
    { name: 'Staten Island Ferry schedule, Department of Transportation', url: 'https://www.nyc.gov/html/dot/html/ferrybus/staten-island-ferry.shtml', when: '2026' },
    { name: 'Beaches, NYC Parks', url: 'https://data.cityofnewyork.us/d/ijwa-mn2v', when: 'December 2026' },
    { name: 'Swimming beach attendance, NYC Parks', url: 'https://data.cityofnewyork.us/d/fxgv-ba35', when: 'Summer 2026' },
    { name: 'Beaches at Gateway, National Park Service', url: 'https://www.nps.gov/gate/planyourvisit/beaches.htm', when: 'August 2026' },
    { name: 'Saltwater fishing sites', url: 'https://data.cityofnewyork.us/d/mvte-j9h9', when: 'Updated July 2024' },
    { name: 'Waterfront public access areas, Department of City Planning', url: 'https://data.cityofnewyork.us/d/388s-pnvc', when: 'Updated August 2024. Walkways that owners must keep open' },
    { name: 'Parks properties, NYC Parks', url: 'https://data.cityofnewyork.us/d/enfh-gkve', when: 'Waterfront parks' },
    { name: 'Marinas, piers, routes to New Jersey and the Statue, and some park outlines, © OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright', when: 'December 2026. Open Database License' },
    { name: 'PLUTO residential lots, Department of City Planning', url: 'https://data.cityofnewyork.us/d/64uk-42ks', when: 'Number of homes on each lot' },
  ],
};
