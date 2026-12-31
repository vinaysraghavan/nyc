import { categories, other } from '../core/colors.js';
import { fmt, h, metres } from '../core/util.js';
import { keys } from '../core/legend.js';
import { bars } from '../core/charts.js';

const KINDS = ['film', 'picture', 'haunt', 'outdoor', 'transit', 'museum'];
const KIND = { film: 'Film and TV scenes', picture: 'Where a famous picture was made', haunt: 'Where artists lived, worked, or played', outdoor: 'Statues, sculptures, and murals', transit: 'Art in subway and train stations', museum: 'Museums with world-famous works' };
const ONE = { film: 'Film or TV scene', picture: 'Famous picture', haunt: 'Artists’ place', outdoor: 'Outdoor art', transit: 'Station art', museum: 'Museum' };
const HUE = { film: 1, picture: 3, haunt: 2, outdoor: 0, transit: 0 };
const color = (t, k) => k === 'museum' ? other[t] : categories[t][HUE[k]];
const FILM_SIZE = ['interpolate', ['linear'], ['zoom'], 9, 2.6, 12, 4.4, 16, 8.5];
const LABELED = ['picture', 'haunt', 'museum', 'film'];
const layersOf = k => [`art-${k}`, ...(LABELED.includes(k) ? [`art-${k}-names`] : [])];
const about = (k, x) => k === 'film' ? [x.text, x.by === 'TV series' ? 'TV series' : x.by && `Directed by ${x.by}`]
  : k === 'outdoor' ? [x.text, x.by && `By ${x.by}`] : k === 'transit' || k === 'museum' ? [x.works.slice(0, 5).map(w => w.by ? `${w.name} (${w.by})` : w.name).join('; ')] : [x.by, x.text];
const sentence = parts => parts.filter(Boolean).map(p => p.replace(/\.$/, '')).join('. ') + '.';
const plain = t => t.toLowerCase().normalize('NFD').replace(/[^a-z0-9½ ]/g, '');
const titles = d => [...new Set(d.film.map(x => x.name))].sort((a, b) => a.replace(/^(The|A|An) /, '').localeCompare(b.replace(/^(The|A|An) /, '')));
const decade = x => +x.year.slice(0, 3) * 10;

export default {
  id: 'art', icon: 'palette', topic: 'arts',
  question: 'What art and movies were made here?', form: 'Film and TV scenes, famous photos, public art, and artists’ haunts', placeZoom: 15,
  controls: [{ id: 'title', type: 'select', label: 'Find a film or show', default: '', options: [] }, { id: 'only', type: 'hidden', default: null }],
  async load(ctx) {
    const d = await ctx.data('art'), n = {}; for (const x of d.film) n[x.name] = (n[x.name] || 0) + 1;
    this.controls[0].options = [{ value: '', label: 'All of them' }, ...titles(d).map(t => ({ value: t, label: n[t] > 1 ? `${t} (${n[t]} places)` : t }))];
    if (ctx.state.title && !n[ctx.state.title]) ctx.state.title = '';
    return d;
  },
  findLabel: 'Find an address, film, or show',
  /** Films and shows whose title has the typed words, for the search box. */
  find: (d, q) => titles(d).filter(t => plain(t).includes(plain(q))).slice(0, 5).map(t => { const n = d.film.filter(x => x.name === t).length; return { name: t, sub: `Film or show, ${n} place${n > 1 ? 's' : ''}`, set: { title: t } }; }),
  guess: (d, s) => ({ prompt: 'The City once listed where well-known films and shows were shot. About what share of those spots are in Manhattan?', min: 0, max: 100, step: 5, start: 50, answer: Math.round(s.art.film_manhattan_pct / 5) * 5, close: 5, fmt: v => `${v}%` }),
  finding: (d, { art: a }) => `Films have been shot all over the city, but ${fmt.pct(a.film_manhattan_pct)} of the well-known spots on the City’s list are in Manhattan. Public art is spread wider. Of ${fmt.int(a.outdoor)} statues, sculptures, and murals outdoors, ${fmt.pct(a.outdoor_manhattan_pct)} are in Manhattan, and of ${fmt.int(a.transit)} subway and train stations with art of their own, ${fmt.pct(a.transit_manhattan_pct)}.`,
  mount(ctx, d) {
    const t = ctx.theme, dark = t === 'dark', edge = dark ? '#16181b' : '#fff', ink = dark ? '#fff' : '#17181a';
    const z = (a, b, c) => ['interpolate', ['linear'], ['zoom'], 9, a, 12, b, 16, c];
    // Small and many at the bottom, few and famous on top
    for (const k of ['outdoor', 'transit', 'film', 'haunt', 'picture', 'museum']) {
      const c = color(t, k), top = k === 'picture' || k === 'haunt' || k === 'museum';
      ctx.geojson(`art-${k}`, { type: 'FeatureCollection', features: d[k].map((x, i) => ({ type: 'Feature', properties: { i, t: x.name }, geometry: { type: 'Point', coordinates: x.ll } })) });
      ctx.layer({ id: `art-${k}`, type: 'circle', source: `art-${k}`, paint: k === 'transit'
        ? { 'circle-color': edge, 'circle-stroke-color': c, 'circle-stroke-width': z(1.1, 1.8, 3), 'circle-radius': z(1.4, 2.6, 6) }
        : { 'circle-color': c, 'circle-stroke-color': top ? ink : edge, 'circle-stroke-width': top ? z(.9, 1.5, 2.4) : z(.5, 1, 1.8), 'circle-radius': k === 'museum' ? z(5, 8, 14) : top ? z(3.4, 5.5, 10) : k === 'film' ? FILM_SIZE : z(1.7, 3.2, 7) } });
    }
    for (const k of LABELED) ctx.layer({ id: `art-${k}-names`, type: 'symbol', source: `art-${k}`, minzoom: k === 'film' ? 14.2 : 13, layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Regular'], 'text-size': 11.5, 'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': .9, 'text-max-width': 9 },
      paint: { 'text-color': dark ? '#dfe3e8' : '#3a3f45', 'text-halo-color': edge, 'text-halo-width': 1.5 } });
    ctx.hover(['art-museum', 'art-picture', 'art-haunt', 'art-film', 'art-transit', 'art-outdoor'], f => {
      const k = f.layer.id.slice(4), x = d[k][f.properties.i];
      const also = k === 'film' ? [...new Set(d.film.filter(o => o.name !== x.name && metres(o.ll, x.ll) < 30).map(o => o.name))] : [];
      return { title: x.year ? `${x.name}, ${x.year}` : x.name, sub: sentence([...about(k, x), also.length && `Also filmed here: ${also.join(', ')}`]) };
    });
  },
  update(ctx, d, s, patch) {
    for (const k of KINDS) for (const id of layersOf(k)) ctx.map.setLayoutProperty(id, 'visibility', (s.title ? k === 'film' : s.only == null || KINDS[s.only] === k) ? 'visible' : 'none');
    for (const id of layersOf('film')) ctx.map.setFilter(id, s.title ? ['==', ['get', 't'], s.title] : null);
    ctx.map.setPaintProperty('art-film', 'circle-radius', s.title ? ['interpolate', ['linear'], ['zoom'], 9, 6, 16, 11] : FILM_SIZE);
    if (!patch?.title) return;
    // Bring every place for the chosen title into view
    const [x, y] = [0, 1].map(i => d.film.filter(f => f.name === s.title).map(f => f.ll[i]));
    ctx.flyToAll([[Math.min(...x), Math.min(...y)], [Math.max(...x), Math.max(...y)]]);
  },
  answer(ctx, d, place, s) {
    const kinds = s.title ? ['film'] : KINDS.filter((k, i) => s.only == null || s.only === i), near = kinds.flatMap(k => d[k].filter(x => !s.title || x.name === s.title).map(x => ({ k, x, m: metres(place.ll, x.ll) }))).sort((a, b) => a.m - b.m), walk = near.filter(n => n.m <= 804).length;
    const row = n => [n.x.name, `${ONE[n.k]}, ${fmt.miles(n.m)}`, n.x.url || (n.k === 'transit' ? n.x.works.find(w => w.url)?.url : undefined)];
    return {
      headline: walk ? `${walk === 1 ? 'One place' : `${fmt.int(walk)} places`} within half a mile` : `The closest is ${fmt.miles(near[0].m)} away`,
      text: s.title ? `Places on this map from ${s.title}, in a straight line.` : s.only == null ? 'The closest of each kind, in a straight line.' : 'The closest ones, in a straight line.',
      list: s.only == null && !s.title ? kinds.map(k => row(near.find(n => n.k === k))) : near.slice(0, 6).map(row),
    };
  },
  legend: (ctx, d, s) => [s.title && h('div', { class: 'legend' }, h('div', { class: 't' }, `Where ${s.title} was made or set`), h('ul', { class: 'spots' }, d.film.filter(x => x.name === s.title).map(x =>
    h('li', {}, h('button', { onclick: () => ctx.flyTo({ center: x.ll, zoom: 15.5 }) }, x.text))))), keys('What you can find', KINDS.map(k => ({ label: KIND[k], color: color(ctx.theme, k), shape: k === 'transit' ? 'ring' : 'dot', n: fmt.int(d[k].length) })),
    { only: s.title ? 0 : s.only, pick: only => ctx.set({ only, title: '' }), hint: 'Click one to see it alone. The larger, outlined dots are hand-picked places and museums.' })],
  chart(ctx, d) {
    const n = {}; for (const x of d.film) n[decade(x)] = (n[decade(x)] || 0) + 1;
    return bars('Film and TV scenes on this map, by decade', Object.keys(n).sort().map(y => ({ label: `${y}s`, value: n[y], color: color(ctx.theme, 'film') })), fmt.int);
  },
  table: (ctx, d) => ({ title: 'Art, films, and artists', columns: [{ key: 'name', label: 'Name' }, { key: 'kind', label: 'Kind' }, { key: 'by', label: 'Artist or director' }, { key: 'year', label: 'Year' }, { key: 'at', label: 'About' }],
    rows: KINDS.flatMap(k => d[k].flatMap(x => (x.works || [x]).map(w => ({ ll: x.ll, name: w.name, kind: ONE[k], by: w.by || 'Not listed', year: w.year || 'Not listed', at: x.works ? x.name : x.text })))) }),
  views: [
    { label: 'Album covers downtown', text: 'Bob Dylan on Jones Street, the Ramones against a garden wall, and Led Zeppelin’s two buildings on St. Marks Place are all within a mile.', camera: { center: [-73.994, 40.729], zoom: 13.8 }, state: { only: 1, title: '' } },
    { label: 'Harlem', text: 'The stoop where 57 jazz musicians posed in 1958 is around the corner from Langston Hughes’s house. The Apollo and Minton’s Playhouse are within a mile.', camera: { center: [-73.946, 40.811], zoom: 13.6 }, state: { only: null, title: '' } },
    { label: 'Central Park', text: 'Statues, from Balto to Alice in Wonderland, share the park with scenes from decades of films.', camera: { center: [-73.971, 40.774], zoom: 14 }, state: { only: null, title: '' } },
    { label: 'Coney Island', text: 'Annie Hall, The Warriors, and Requiem for a Dream were all filmed by the boardwalk.', camera: { center: [-73.979, 40.5745], zoom: 14.7 }, state: { only: 0, title: '' } },
    { label: 'Flushing Meadows, Queens', text: 'The World’s Fair towers are flying saucers in Men in Black and Munchkinland in The Wiz. The Unisphere is in Iron Man 2. The tennis club to the south is in Strangers on a Train and The Royal Tenenbaums.', camera: { center: [-73.8455, 40.7325], zoom: 13.2 }, state: { only: 0, title: '' } },
    { label: 'Art underground', text: 'Mosaics, glass, and sculpture in stations in every borough, from a program that began in the 1980s.', camera: { center: [-73.93, 40.74], zoom: 10.6 }, state: { only: 4, title: '' } },
  ],
  read: 'Each dot is a place tied to a work of art or an artist, colored by kind. Rings are stations with art inside. The larger, outlined dots are the best-known pictures, artists’ places, and museums. Search for an address to find the closest of each.',
  caveats: [
    'Fame is a judgment. The famous pictures, the artists’ places, all the TV shows and films after 2006, and some older films were picked by hand for this map, and each location was checked against the page it links to. Many deserving ones are missing.',
    'A place on screen is often playing somewhere else, and some shows filmed only the outside here. About 180 of the film and TV scenes come from a list the City made in 2006 for its book Scenes from the City. Some spots are only approximate, and places given just as a neighborhood were left out. A few misprinted years were corrected.',
    'Many buildings have changed or are gone. Some are private homes, so please look from the sidewalk.',
    'Outdoor art is mostly what the City owns, including war memorials with sculpture. Plaques, flagpoles, and markers were left out, and so is most privately owned art and street art.',
    'Museums are those with a painting or sculpture that has pages in at least eight languages or sister sites of Wikipedia. Works travel, so check that one is on view before you go.',
  ],
  sources: () => [
    { name: 'Filming locations from Scenes from the City, Mayor’s Office of Film, Theatre and Broadcasting', url: 'https://data.cityofnewyork.us/d/qb3k-n8mm', when: '2006' },
    { name: 'Outdoor public art inventory, Public Design Commission', url: 'https://data.cityofnewyork.us/d/2pg3-gcaa', when: 'September 2026' },
    { name: 'Permanent art catalog, MTA', url: 'https://data.ny.gov/d/4y8j-9pkd', when: 'September 2026' },
    { name: 'Works in museums, Wikidata', url: 'https://www.wikidata.org/', when: 'December 2026. Public domain' },
    { name: 'Added film and TV scenes, famous pictures, and artists’ places, checked against Wikipedia', url: 'https://en.wikipedia.org/', when: 'December 2026' },
  ],
};
