import { categories } from '../core/colors.js';
import { fmt, metres } from '../core/util.js';
import { keys } from '../core/legend.js';
import { bars } from '../core/charts.js';

const SYSTEMS = ['New York Public Library', 'Brooklyn Public Library', 'Queens Public Library'];
const SHORT = ['NYPL', 'Brooklyn', 'Queens'];
const color = (t, i) => categories[t][[0, 3, 1][i]];
const away = t => t === 'dark' ? '#4a4e53' : '#c3c6c9';
const lends = b => !b.research && !b.mobile;
const what = b => b.research ? 'Research library: most of its collection is read on site, not borrowed' : b.mobile ? 'A library in a van, on a schedule' : 'Branch library';
const where = b => `${SYSTEMS[b.sys]}. ${what(b)}.${b.at ? ` ${b.at}.` : ''}`;

export default {
  id: 'libraries', bullet: 'Y', topic: 'services',
  question: 'How close is my library?', form: 'Every public library branch, and the homes far from one', placeZoom: 14.5,
  controls: [{ id: 'far', type: 'toggle', label: 'Shade homes more than half a mile from a branch', default: true }, { id: 'only', type: 'hidden', default: null }],
  load: async ctx => { const [libs, far] = await Promise.all([ctx.data('libraries'), ctx.data('libraries_far')]); return { libs, far, lending: libs.filter(lends) }; },
  guess: (d, s) => ({ prompt: 'How many separate public library systems serve New York City?', options: ['One', 'Two', 'Three', 'Five, one for each borough'], answer: s.libraries.by_system.filter(Boolean).length - 1 }),
  finding: (d, { libraries: l }) => `The city has three public library systems, not one. The New York Public Library runs ${fmt.int(l.by_system[0])} branches in Manhattan, the Bronx, and Staten Island. Brooklyn and Queens each run their own, with ${fmt.int(l.by_system[1])} and ${fmt.int(l.by_system[2])}. ${fmt.pct(l.half_pct)} of homes are within half a mile of a branch that lends books, in a straight line, and ${fmt.pct(l.quarter_pct)} are within a quarter mile.`,
  mount(ctx, d) {
    const t = ctx.theme, edge = t === 'dark' ? '#16181b' : '#fff', fill = ['match', ['get', 's'], 0, color(t, 0), 1, color(t, 1), color(t, 2)];
    ctx.geojson('library-far', d.far);
    ctx.layer({ id: 'library-far', type: 'fill', source: 'library-far', paint: { 'fill-color': away(t), 'fill-opacity': t === 'dark' ? .55 : .6, 'fill-antialias': false } }, 'roads');
    ctx.geojson('libraries', { type: 'FeatureCollection', features: d.libs.map((b, i) => ({ type: 'Feature', properties: { i, s: b.sys, r: b.research ? 1 : 0 }, geometry: { type: 'Point', coordinates: b.ll } })) });
    const z = (a, b, c) => ['interpolate', ['linear'], ['zoom'], 9, a, 12, b, 16, c];
    // Map styles allow zoom only at the top of an expression, so research libraries, drawn hollow, get a layer of their own.
    ctx.layer({ id: 'libraries', type: 'circle', source: 'libraries', filter: ['==', ['get', 'r'], 0], paint: { 'circle-color': fill, 'circle-radius': z(3, 5, 10), 'circle-stroke-color': edge, 'circle-stroke-width': z(1, 1.5, 2.5) } });
    ctx.layer({ id: 'libraries-research', type: 'circle', source: 'libraries', filter: ['==', ['get', 'r'], 1], paint: { 'circle-color': edge, 'circle-radius': z(3, 5, 10), 'circle-stroke-color': fill, 'circle-stroke-width': z(1.6, 2.4, 3.5) } });
    ctx.hover(['libraries', 'libraries-research'], f => { const b = d.libs[f.properties.i]; return { title: b.name, sub: where(b) }; });
  },
  update(ctx, d, s) {
    for (const [id, r] of [['libraries', 0], ['libraries-research', 1]]) ctx.map.setFilter(id, ['all', ['==', ['get', 'r'], r], ...(s.only == null ? [] : [['==', ['get', 's'], s.only]])]);
    ctx.map.setLayoutProperty('library-far', 'visibility', s.far ? 'visible' : 'none');
  },
  answer(ctx, d, place) {
    const near = d.lending.map(b => ({ ...b, m: metres(place.ll, b.ll) })).sort((a, b) => a.m - b.m), r = near[0];
    // The shading is drawn in 100-metre squares, so the distance itself decides.
    return { headline: r.m > 805 ? 'More than half a mile from a library' : `${r.name}, ${fmt.miles(r.m)} away`,
      text: `${r.m > 805 ? `The closest branch is ${r.name}, ${fmt.miles(r.m)} away in a straight line. ` : ''}It belongs to the ${SYSTEMS[r.sys]}. Library cards from all three systems are free for anyone who lives in New York State. Next closest branches:`,
      list: near.slice(1, 4).map(x => [x.name, fmt.miles(x.m).replace(' ', '\u00a0')]) };
  },
  legend: (ctx, d, s) => [
    keys('Library systems', SYSTEMS.map((label, i) => ({ label, color: color(ctx.theme, i), n: fmt.int(d.libs.filter(b => b.sys === i).length) })),
      { only: s.only, pick: only => ctx.set({ only }), hint: 'Click a system to see it alone. Hollow dots are research libraries, where most books are read on site.' }),
    s.far && keys(null, [{ label: 'Homes more than half a mile from a branch', color: away(ctx.theme) }])].filter(Boolean),
  chart: ctx => { const p = ctx.summary.libraries.per_boro; return bars('Residents per branch library, by borough', Object.entries(p).map(([b, v]) => ({ label: b, value: v.people / v.n, color: 'var(--mark)' })), v => fmt.int(Math.round(v / 100) * 100)); },
  table: (ctx, d) => ({ title: 'Public libraries', columns: [{ key: 'name', label: 'Name' }, { key: 'sys', label: 'System' }, { key: 'boro', label: 'Borough' }, { key: 'at', label: 'Address' }],
    rows: d.libs.map(b => ({ name: b.name, sys: SHORT[b.sys], boro: b.boro, at: b.at || 'Not listed' })) }),
  views: [
    { label: 'Park Hill, Staten Island', text: 'Most homes on the hills above the North Shore are more than half a mile from a branch.', camera: { center: [-74.075, 40.612], zoom: 13.6 }, state: { far: true, only: null } },
    { label: 'Sunset Park and Borough Park', text: 'A dense stretch of Brooklyn between two branches, where most homes are beyond half a mile.', camera: { center: [-74.0, 40.638], zoom: 13.6 }, state: { far: true, only: null } },
    { label: 'Where the systems meet', text: 'Washington Irving, in Brooklyn, and Ridgewood, in Queens, are less than a mile apart across the borough line, but belong to different systems.', camera: { center: [-73.912, 40.698], zoom: 14 }, state: { far: true, only: null } },
    { label: 'Manhattan', text: 'Forty branches on one island. Almost every home is within half a mile of one.', camera: { center: [-73.965, 40.78], zoom: 12.2 }, state: { far: true, only: null } },
  ],
  read: 'Each dot is a public library, colored by the system that runs it. Hollow dots are research libraries. Gray shading marks homes more than half a mile from a branch that lends books. Search for an address to find the closest branch.',
  caveats: ['Distances are straight lines, not walks. Rivers, highways, and rail yards can make a real trip longer.', 'Research libraries and the Queens library van are shown but left out of the distances, because most of what they hold cannot be borrowed or they are open only on a schedule.', 'Branches close for repairs, sometimes for years. This map uses the City’s list of facilities and does not show hours or closures: check the library’s own website.', 'Being close to a branch says nothing about its size, its hours, or how many computers it has.', 'The shading is drawn in squares 100 metres across, so its edges are rough. Click a place for its own distance.'],
  sources: s => [{ name: 'Facilities Database, Department of City Planning', url: 'https://data.cityofnewyork.us/d/ji82-xba5', when: `July 2026. ${fmt.int(s.libraries.n)} public libraries` },
    { name: `American Community Survey, Census Bureau`, url: 'https://data.census.gov/', when: `${s.acs}. Population by borough` },
    { name: 'PLUTO residential lots, Department of City Planning', url: 'https://data.cityofnewyork.us/d/64uk-42ks', when: 'Number of homes on each lot' }],
};
