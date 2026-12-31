import { categories } from '../core/colors.js';
import { fmt, metres } from '../core/util.js';
import { keys } from '../core/legend.js';
import { bars } from '../core/charts.js';

const SYSTEMS = ['New York Public Library', 'Brooklyn Public Library', 'Queens Public Library'];
const SHORT = ['NYPL', 'Brooklyn', 'Queens'];
const color = (t, i) => categories[t][[0, 3, 1][i]];
const away = t => t === 'dark' ? '#4a4e53' : '#c3c6c9';
const ink = { light: '#3a3f45', dark: '#dfe3e8' };
const shop = b => [b.campus ? 'Campus bookstore' : b.comics ? 'Comics shop' : 'Bookstore', b.used && 'sells used books'].filter(Boolean).join(' that ');
const lends = b => !b.research && !b.mobile;
const what = b => b.research ? 'Research library: most of its collection is read on site, not borrowed' : b.mobile ? 'A library in a van, on a schedule' : 'Branch library';
const where = b => `${SYSTEMS[b.sys]}. ${what(b)}.${b.at ? ` ${b.at}.` : ''}`;

export default {
  id: 'libraries', icon: 'book', topic: 'arts',
  question: 'How close is my library?', form: 'Every public library branch, and the homes far from one', placeZoom: 14.5,
  controls: [{ id: 'far', type: 'toggle', label: 'Shade homes more than half a mile from a branch', default: true }, { id: 'books', type: 'toggle', label: 'Show bookstores', default: false }, { id: 'only', type: 'hidden', default: null }],
  load: async ctx => { const [libs, far, books] = await Promise.all([ctx.data('libraries'), ctx.data('libraries_far'), ctx.data('bookstores')]); return { libs, far, books, lending: libs.filter(lends) }; },
  guess: (d, s) => ({ prompt: 'How many separate public library systems serve New York City?', options: ['One', 'Two', 'Three', 'Five, one for each borough'], answer: s.libraries.by_system.filter(Boolean).length - 1 }),
  finding: (d, { libraries: l }) => `The city has three public library systems, not one. The New York Public Library runs ${fmt.int(l.lending_by_system[0])} branches in Manhattan, the Bronx, and Staten Island. Brooklyn and Queens each run their own, with ${fmt.int(l.lending_by_system[1])} and ${fmt.int(l.lending_by_system[2])}. ${fmt.pct(l.half_pct)} of homes are within half a mile of a branch that lends books, in a straight line, and ${fmt.pct(l.quarter_pct)} are within a quarter mile. Bookstores are far scarcer: the Bronx has ${fmt.int(l.per_boro.Bronx.n)} branch libraries but only ${l.per_boro.Bronx.bookstores === 1 ? 'one mapped bookstore' : `${fmt.int(l.per_boro.Bronx.bookstores)} mapped bookstores`}.`,
  mount(ctx, d) {
    const t = ctx.theme, edge = t === 'dark' ? '#16181b' : '#fff', fill = ['match', ['get', 's'], 0, color(t, 0), 1, color(t, 1), color(t, 2)];
    ctx.geojson('library-far', d.far);
    ctx.layer({ id: 'library-far', type: 'fill', source: 'library-far', paint: { 'fill-color': away(t), 'fill-opacity': t === 'dark' ? .55 : .6, 'fill-antialias': false } }, 'roads');
    ctx.geojson('libraries', { type: 'FeatureCollection', features: d.libs.map((b, i) => ({ type: 'Feature', properties: { i, s: b.sys, r: b.research ? 1 : 0 }, geometry: { type: 'Point', coordinates: b.ll } })) });
    const z = (a, b, c) => ['interpolate', ['linear'], ['zoom'], 9, a, 12, b, 16, c];
    ctx.geojson('bookstores', { type: 'FeatureCollection', features: d.books.map((b, i) => ({ type: 'Feature', properties: { i }, geometry: { type: 'Point', coordinates: b.ll } })) });
    // Smaller and in plain ink, so bookstores read as a second, lesser layer under the colored libraries.
    ctx.layer({ id: 'bookstores', type: 'circle', source: 'bookstores', layout: { visibility: 'none' }, paint: { 'circle-color': ink[t], 'circle-radius': z(2, 3.2, 6.5), 'circle-stroke-color': edge, 'circle-stroke-width': z(.6, 1, 1.8) } });
    // Map styles allow zoom only at the top of an expression, so research libraries, drawn hollow, get a layer of their own.
    ctx.layer({ id: 'libraries', type: 'circle', source: 'libraries', filter: ['==', ['get', 'r'], 0], paint: { 'circle-color': fill, 'circle-radius': z(3, 5, 10), 'circle-stroke-color': edge, 'circle-stroke-width': z(1, 1.5, 2.5) } });
    ctx.layer({ id: 'libraries-research', type: 'circle', source: 'libraries', filter: ['==', ['get', 'r'], 1], paint: { 'circle-color': edge, 'circle-radius': z(3, 5, 10), 'circle-stroke-color': fill, 'circle-stroke-width': z(1.6, 2.4, 3.5) } });
    ctx.hover(['libraries', 'libraries-research', 'bookstores'], f => {
      if (f.layer.id === 'bookstores') { const b = d.books[f.properties.i]; return { title: b.name, sub: `${shop(b)}.` }; }
      const b = d.libs[f.properties.i]; return { title: b.name, sub: where(b) };
    });
  },
  update(ctx, d, s) {
    for (const [id, r] of [['libraries', 0], ['libraries-research', 1]]) ctx.map.setFilter(id, ['all', ['==', ['get', 'r'], r], ...(s.only == null ? [] : [['==', ['get', 's'], s.only]])]);
    ctx.map.setLayoutProperty('library-far', 'visibility', s.far ? 'visible' : 'none');
    ctx.map.setLayoutProperty('bookstores', 'visibility', s.books ? 'visible' : 'none');
  },
  answer(ctx, d, place, s) {
    const near = d.lending.map(b => ({ ...b, m: metres(place.ll, b.ll) })).sort((a, b) => a.m - b.m), r = near[0];
    // The shading is drawn in 100-metre squares, so the distance itself decides.
    const bk = s.books && d.books.map(b => ({ ...b, m: metres(place.ll, b.ll) })).sort((a, b) => a.m - b.m)[0];
    const extra = bk ? ` The closest bookstore on the map is ${bk.name}, ${fmt.miles(bk.m)} away.` : '';
    return { headline: r.m > 805 ? 'More than half a mile from a library' : `${r.name}, ${fmt.miles(r.m)} away`,
      text: `${r.m > 805 ? `The closest branch is ${r.name}, ${fmt.miles(r.m)} away in a straight line. ` : ''}It belongs to the ${SYSTEMS[r.sys]}. Library cards from all three systems are free for anyone who lives in New York State.${extra} Next closest branches:`,
      list: near.slice(1, 4).map(x => [x.name, fmt.miles(x.m).replace(' ', '\u00a0')]) };
  },
  legend: (ctx, d, s) => [
    keys('Library systems', SYSTEMS.map((label, i) => ({ label, color: color(ctx.theme, i), n: fmt.int(d.libs.filter(b => b.sys === i).length) })),
      { only: s.only, pick: only => ctx.set({ only }), hint: 'Click a system to see it alone. Hollow dots are research libraries, where most books are read on site.' }),
    s.books && keys(null, [{ label: 'Bookstore', color: ink[ctx.theme], shape: 'dot', n: fmt.int(d.books.length) }], { hint: 'Mapped by OpenStreetMap volunteers. Some shops are missing, and bookstores do not change the shading.' }),
    s.far && keys(null, [{ label: 'Homes more than half a mile from a branch', color: away(ctx.theme) }])].filter(Boolean),
  chart: (ctx, d, s) => { const p = ctx.summary.libraries.per_boro; return s.books ? bars('Mapped bookstores, by borough', Object.entries(p).map(([b, v]) => ({ label: b, value: v.bookstores, color: ink[ctx.theme] })), fmt.int) : bars('Residents per branch library, by borough', Object.entries(p).map(([b, v]) => ({ label: b, value: v.people / v.n, color: 'var(--mark)' })), v => fmt.int(Math.round(v / 100) * 100)); },
  table: (ctx, d) => ({ title: 'Public libraries', columns: [{ key: 'name', label: 'Name' }, { key: 'sys', label: 'System' }, { key: 'boro', label: 'Borough' }, { key: 'at', label: 'Address' }],
    rows: d.libs.map(b => ({ ll: b.ll, name: b.name, sys: SHORT[b.sys], boro: b.boro, at: b.at || 'Not listed' })) }),
  views: [
    { label: 'Park Hill, Staten Island', text: 'Most homes on the hills above the North Shore are more than half a mile from a branch.', camera: { center: [-74.075, 40.612], zoom: 13.6 }, state: { far: true, books: false, only: null } },
    { label: 'Sunset Park and Borough Park', text: 'A dense stretch of Brooklyn between two branches, where most homes are beyond half a mile.', camera: { center: [-74.0, 40.638], zoom: 13.6 }, state: { far: true, books: false, only: null } },
    { label: 'Where the systems meet', text: 'Washington Irving, in Brooklyn, and Ridgewood, in Queens, are less than a mile apart across the borough line, but belong to different systems.', camera: { center: [-73.912, 40.698], zoom: 14 }, state: { far: true, books: false, only: null } },
    { label: 'Bookstores in the Bronx', text: 'More than thirty library branches, and only a couple of bookstores on the map. For many Bronx readers, the library is the bookshop.', camera: { center: [-73.88, 40.85], zoom: 11.8 }, state: { far: false, books: true, only: null } },
    { label: 'Manhattan', text: 'Forty branches, one of them on Roosevelt Island. More than nine in ten homes are within half a mile of one.', camera: { center: [-73.965, 40.78], zoom: 12.2 }, state: { far: true, books: false, only: null } },
  ],
  read: 'Each dot is a public library, colored by the system that runs it. Hollow dots are research libraries. Gray shading marks homes more than half a mile from a branch that lends books. Search for an address to find the closest branch.',
  caveats: ['Distances are straight lines, not walks. Rivers, highways, and rail yards can make a real trip longer.', 'Research libraries and the Queens library van are shown but left out of the distances, because most of what they hold cannot be borrowed or they are open only on a schedule.', 'Branches close for repairs, sometimes for years. This map uses the City’s list of facilities and does not show hours or closures: check the library’s own website.', 'Being close to a branch says nothing about its size, its hours, or how many computers it has.', 'Bookstores come from OpenStreetMap, where volunteers add shops by hand. Some, especially newer and smaller ones, are missing. Shops that mainly sell something else are left out.', 'The shading is drawn in squares 100 metres across, so its edges are rough. Click a place for its own distance.'],
  sources: s => [{ name: 'Facilities Database, Department of City Planning', url: 'https://data.cityofnewyork.us/d/ji82-xba5', when: `July 2026. ${fmt.int(s.libraries.n)} public libraries` },
    { name: 'Bookstores, © OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright', when: `December 2026. ${fmt.int(s.libraries.bookstores)} shops tagged as bookstores. Open Database License` },
    { name: `American Community Survey, Census Bureau`, url: 'https://data.census.gov/', when: `${s.acs}. Population by borough` },
    { name: 'PLUTO residential lots, Department of City Planning', url: 'https://data.cityofnewyork.us/d/64uk-42ks', when: 'Number of homes on each lot' }],
};
