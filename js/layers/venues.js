import { categories, other } from '../core/colors.js';
import { fmt, metres } from '../core/util.js';
import { keys } from '../core/legend.js';
import { bars } from '../core/charts.js';

const KINDS = ['Broadway theaters', 'Other theaters', 'Concert halls and arts centers', 'Music clubs', 'Dance', 'Comedy and cabaret', 'Arenas and outdoor stages'];
const ONE = ['Broadway theater', 'Theater', 'Concert hall or arts center', 'Music club', 'Dance', 'Comedy or cabaret', 'Arena or outdoor stage'];
const HUE = [0, 0, 3, 1, 2, null, 1], RING = 6;   // Broadway is a larger blue dot with a dark ring; arenas and outdoor stages are open orange rings
const color = (t, k) => HUE[k] == null ? other[t] : categories[t][HUE[k]];
const BOROS = ['Manhattan', 'Brooklyn', 'Queens', 'Bronx', 'Staten Island'];
const plain = t => t.toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, '');
const about = v => [ONE[v.kind], v.seats && `${fmt.int(v.seats)} seats`].filter(Boolean).join(', ');

export default {
  id: 'venues', icon: 'music', topic: 'arts',
  question: 'Where can I see a show?', form: 'Theaters, concert halls, music clubs, dance, and comedy', placeZoom: 14,
  controls: [{ id: 'only', type: 'hidden', default: null }],
  load: ctx => ctx.data('venues'),
  findLabel: 'Find an address or venue',
  /** Venues whose name has the typed words, for the search box. */
  find: (d, q) => d.filter(v => plain(v.name).includes(plain(q))).slice(0, 5).map(v => ({ name: v.name, sub: ONE[v.kind], ll: v.ll })),
  guess: (d, s) => ({ prompt: `New York has ${s.venues.broadway} Broadway theaters. How many of them are on the street called Broadway?`, min: 0, max: s.venues.broadway, step: 1, start: 20, answer: s.venues.on_broadway, close: 2, fmt: v => `${v}` }),
  finding: (d, { venues: v }) => `Only ${fmt.int(v.on_broadway)} of the ${fmt.int(v.broadway)} Broadway theaters are on Broadway itself. The name is about size and place: a Broadway theater has about 500 seats or more and is in the Theater District, or at Lincoln Center. Together they seat about ${fmt.int(Math.round(v.broadway_seats / 1000) * 1000)} people. This map has ${fmt.int(v.n - v.broadway)} other places to see a show, and ${fmt.int(v.outside_manhattan)} of them are outside Manhattan.`,
  mount(ctx, d) {
    const t = ctx.theme, dark = t === 'dark', edge = dark ? '#16181b' : '#fff';
    const z = (a, b, c) => ['interpolate', ['linear'], ['zoom'], 9, a, 12, b, 16, c];
    ctx.geojson('venues', { type: 'FeatureCollection', features: d.map((v, i) => ({ type: 'Feature', properties: { i, k: v.kind, t: v.name }, geometry: { type: 'Point', coordinates: v.ll } })) });
    const fill = ['match', ['get', 'k'], ...KINDS.flatMap((_, k) => k ? [k, color(t, k)] : []), color(t, 0)];
    ctx.layer({ id: 'venues', type: 'circle', source: 'venues', paint: { 'circle-color': fill, 'circle-radius': z(2.8, 4.6, 9), 'circle-stroke-color': edge, 'circle-stroke-width': z(.7, 1.2, 2) } });
    ctx.layer({ id: 'venues-broadway', type: 'circle', source: 'venues', paint: { 'circle-color': color(t, 0), 'circle-radius': z(3.4, 5.6, 11), 'circle-stroke-color': dark ? '#fff' : '#17181a', 'circle-stroke-width': z(.9, 1.5, 2.6) } });
    ctx.layer({ id: 'venues-big', type: 'circle', source: 'venues', paint: { 'circle-color': edge, 'circle-radius': z(3.4, 5.4, 10), 'circle-stroke-color': color(t, RING), 'circle-stroke-width': z(1.8, 2.8, 4.5) } });
    ctx.layer({ id: 'venue-names', type: 'symbol', source: 'venues', minzoom: 13, layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Regular'], 'text-size': 11.5, 'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': .9, 'text-max-width': 9 },
      paint: { 'text-color': dark ? '#dfe3e8' : '#3a3f45', 'text-halo-color': edge, 'text-halo-width': 1.5 } });
    ctx.hover(['venues-big', 'venues-broadway', 'venues'], f => { const v = d[f.properties.i]; return { title: v.name, sub: [about(v), v.text].filter(Boolean).join('. ') + '.' }; });
  },
  update(ctx, d, s) {
    const is = k => ['==', ['get', 'k'], k], only = s.only == null ? [] : [is(s.only)];
    ctx.map.setFilter('venues', ['all', ['!=', ['get', 'k'], 0], ['!=', ['get', 'k'], RING], ...only]);
    ctx.map.setFilter('venues-broadway', ['all', is(0), ...only]);
    ctx.map.setFilter('venues-big', ['all', is(RING), ...only]);
    ctx.map.setFilter('venue-names', only.length ? only[0] : null);
  },
  answer(ctx, d, place, s) {
    const near = d.filter(v => s.only == null || v.kind === s.only).map(v => ({ ...v, m: metres(place.ll, v.ll) })).sort((a, b) => a.m - b.m), mile = near.filter(v => v.m <= 1609).length;
    return {
      headline: mile ? `${mile === 1 ? 'One place' : `${fmt.int(mile)} places`} to see a show within a mile` : `The closest place to see a show is ${fmt.miles(near[0].m)} away`,
      text: s.only == null ? 'The closest ones, in a straight line.' : `The closest ones of this kind (${KINDS[s.only].toLowerCase()}), in a straight line.`,
      list: near.slice(0, 6).map(v => [v.name, `${ONE[v.kind]}, ${fmt.miles(v.m)}`, v.web]),
    };
  },
  legend: (ctx, d, s) => [keys('What each place is for', KINDS.map((label, k) => ({ label, color: color(ctx.theme, k), shape: k === RING ? 'ring' : 'dot', n: fmt.int(d.filter(v => v.kind === k).length) })),
    { only: s.only, pick: only => ctx.set({ only }), hint: 'Click one to see it alone. Broadway theaters are the larger blue dots with a dark ring.' })],
  chart: (ctx, d) => bars('Places to see a show on this map, by borough', BOROS.map(b => ({ label: b, value: ctx.summary.venues.by_boro[b] || 0 })), fmt.int),
  table: (ctx, d) => ({ title: 'Music and performing arts venues', columns: [{ key: 'name', label: 'Venue' }, { key: 'kind', label: 'Kind' }, { key: 'boro', label: 'Borough' }, { key: 'seats', label: 'Seats' }, { key: 'text', label: 'About' }, { key: 'web', label: 'Website' }],
    rows: d.map(v => ({ ll: v.ll, name: v.name, kind: ONE[v.kind], boro: v.boro, seats: v.seats || 'Not listed', text: v.text || 'Not listed', web: v.web || 'Not listed' })) }),
  views: [
    { label: 'Broadway', text: 'Most Broadway theaters are on the side streets around Times Square. Only the Broadway, the Winter Garden, and the Palace count as being on Broadway itself.', camera: { center: [-73.9862, 40.7595], zoom: 14.7 }, state: { only: 0 } },
    { label: 'Lincoln Center', text: 'Opera, ballet, the Philharmonic, chamber music, and a Broadway theater share one campus. It was built in the 1960s, after the City cleared a neighborhood of thousands of families.', camera: { center: [-73.9838, 40.7727], zoom: 15.4 }, state: { only: null } },
    { label: 'Clubs of Greenwich Village', text: 'The Village Vanguard has been open since 1935. Smalls, Mezzrow, the Blue Note, and the Bitter End are all within about half a mile of it.', camera: { center: [-74.001, 40.7325], zoom: 14.7 }, state: { only: 3 } },
    { label: 'Harlem', text: 'Bebop grew up at Minton’s Playhouse in the 1940s. The Apollo, a jazz house that was once a speakeasy, and Dance Theatre of Harlem are all within about two miles.', camera: { center: [-73.947, 40.816], zoom: 13.2 }, state: { only: null } },
    { label: 'Brooklyn’s music clubs', text: 'Many clubs are in old factories and warehouses in Williamsburg, Bushwick, and Ridgewood, just over the Queens line.', camera: { center: [-73.935, 40.708], zoom: 12.6 }, state: { only: 3 } },
    { label: 'Grand old movie palaces', text: 'Kings Theatre in Flatbush opened for movies in 1929 and came back as a concert hall in 2015. The St. George on Staten Island, the Brooklyn Paramount, and United Palace uptown have similar stories.', camera: { center: [-73.99, 40.72], zoom: 10.3 }, state: { only: 2 } },
  ],
  read: 'Each dot is a place to see a live show, colored by what it is best known for. Larger blue dots with a dark ring are Broadway theaters, and open rings are arenas and outdoor stages. Search for a venue by name, or for an address to find what is closest.',
  caveats: [
    'This list was picked by hand, because no official list of the city’s venues exists. It leaves out many small theaters, bars with live music, churches, and schools. Venues open and close often, so check that one is open before you go.',
    'Many places do more than one thing. City Center has dance and musicals, and Union Hall has comedy and bands. Each is shown once, by what it is best known for.',
    'Off-Broadway theaters have 100 to 499 seats, and smaller ones are called off-off-Broadway. They are together here as “Other theaters.”',
    'Seat counts are given only where a source had one. They change with the stage setup, and some include standing room.',
    'The dance venues here are for watching dance, not for dancing. Nightclubs are not on this map.',
  ],
  sources: () => [
    { name: 'Venue locations, © OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright', when: 'December 2026. Open Database License' },
    { name: 'Broadway theaters, addresses, and seats, Wikipedia', url: 'https://en.wikipedia.org/wiki/Broadway_theatre', when: 'December 2026' },
    { name: 'Other seat counts, Wikidata and OpenStreetMap', url: 'https://www.wikidata.org/', when: 'December 2026' },
    { name: 'Addresses missing from OpenStreetMap, GeoSearch, Department of City Planning', url: 'https://geosearch.planninglabs.nyc/', when: 'December 2026' },
  ],
};
