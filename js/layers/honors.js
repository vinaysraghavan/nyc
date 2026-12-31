import { categories, other, ramps } from '../core/colors.js';
import { classOf, fmt, metres } from '../core/util.js';
import { keys, ramp } from '../core/legend.js';
import { bars, columns } from '../core/charts.js';

const WHO = ['A woman', 'A man', 'A group, a place, or not clear'], YEARS = [1980, 2000, 2010, 2020], WALK = 402;     // metres, a quarter mile
const whoColors = t => [categories[t][1], categories[t][0], other[t]];
const yearColors = t => ramps.green[t].slice(t === 'dark' ? 0 : 1).slice(0, 5);
const plain = s => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, '');
const has = (d, i, tag) => tag === 'all' || (d.k[i] >> d.tags.indexOf(tag)) & 1;
const group = (d, i, s) => s.by === 'who' ? d.w[i] : classOf(d.t[i], YEARS);
/** Where it is, in the words of the law: "Bond Street, between Baltic Street and Butler Street". */
export const spot = (street, limits) => !street ? limits : !limits ? street : `${street}, ${/^(Between|From|At|On|The|In|Along)\b/.test(limits) ? limits[0].toLowerCase() + limits.slice(1) : limits}`;
/** A biography cut to its opening, for a small box. */
export const opening = (b, n = 150) => b.length <= n ? b : `${b.slice(0, b.lastIndexOf(' ', n)).replace(/[,.;:]$/, '')}…`;

export default {
  id: 'honors', icon: 'sign', topic: 'arts',
  question: 'Who is my street named for?', form: 'People and groups honored on street signs, and why', placeZoom: 15,
  controls: [
    { id: 'by', type: 'segmented', label: 'Color by', default: 'who', options: [{ value: 'who', label: 'Who' }, { value: 'when', label: 'When' }] },
    { id: 'story', type: 'select', label: 'Whose story mentions', default: 'all', options: [] },
    { id: 'only', type: 'hidden', default: null },
  ],
  async load(ctx) {
    const d = await ctx.data('honors');
    if (!d.all) { d.all = d.n.map((_, i) => i); d.plain = d.n.map(plain); }
    this.controls[1].options = [{ value: 'all', label: 'Anything' }, ...d.tags.map(t => ({ value: t, label: `${t} (${fmt.int(ctx.summary.honors.tags[t])})` }))];
    if (!this.controls[1].options.some(o => o.value === ctx.state.story)) ctx.state.story = 'all';
    return d;
  },
  findLabel: 'Find an address or a name on a sign',
  find(d, q) {
    const w = plain(q).trim(); if (w.length < 2) return [];
    return d.all.filter(i => d.plain[i].includes(w)).sort((a, b) => d.plain[b].startsWith(w) - d.plain[a].startsWith(w)).slice(0, 5).map(i => ({ name: d.n[i], sub: `Named in ${d.t[i]}`, ll: [d.x[i], d.y[i]] }));
  },
  guess: (d, { honors: s }) => ({ prompt: 'Of every 100 people honored on the city’s street signs, about how many are women?', min: 0, max: 100, step: 1, start: 50, close: 5, answer: Math.round(s.she_pct), fmt: v => `${v} of 100` }),
  finding: (d, { honors: s }) => { const share = ([a, b]) => fmt.pct(100 * a / (a + b)); return `The City Council, and the Board of Aldermen before it, have put names on more than ${fmt.int(Math.floor(s.n / 100) * 100)} streets, corners, and small parks, three-quarters of them since 2000. Some are famous. Most are neighbors: teachers, pastors, shop owners, and people who died too young. About ${fmt.pct(s.she_pct)} of the people honored are women. That share was ${share(s.she_by.before)} before 2000 and is ${share(s.she_by.since)} since 2020.`; },
  mount(ctx, d) {
    const dark = ctx.theme === 'dark', edge = dark ? '#16181b' : '#fff', ink = dark ? '#fff' : '#17181a', props = i => ({ i, w: d.w[i], c: classOf(d.t[i], YEARS), t: d.n[i], ...Object.fromEntries(d.tags.map((_, k) => [`k${k}`, d.k[i] >> k & 1])) });
    ctx.geojson('honors', { type: 'FeatureCollection', features: d.all.map(i => ({ type: 'Feature', properties: props(i), geometry: { type: 'Point', coordinates: [d.x[i], d.y[i]] } })) });
    ctx.geojson('honor-lines', { type: 'FeatureCollection', features: Object.entries(d.g).map(([i, g]) => ({ type: 'Feature', properties: props(+i), geometry: { type: 'MultiLineString', coordinates: g } })) });
    ctx.layer({ id: 'honor-lines', type: 'line', source: 'honor-lines', minzoom: 11.5, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-width': ['interpolate', ['linear'], ['zoom'], 11.5, 1.5, 16, 7], 'line-opacity': .55 } });
    ctx.layer({ id: 'honors', type: 'circle', source: 'honors', paint: { 'circle-stroke-color': edge, 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 10, .3, 14, 1.5] } });
    ctx.layer({ id: 'honor-names', type: 'symbol', source: 'honors', minzoom: 13.5, layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Bold'], 'text-size': 11.5, 'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': .8, 'text-max-width': 9 }, paint: { 'text-color': ink, 'text-halo-color': edge, 'text-halo-width': 1.6 } }, 'top');
    ctx.hover(['honors', 'honor-lines'], f => { const { i } = f.properties; return { title: d.n[i], sub: `Named in ${d.t[i]}. ${opening(d.b[i]) || 'The City has not posted a biography.'}` }; });
  },
  update(ctx, d, s, patch) {
    if (patch?.by && !('only' in patch)) s.only = null;
    const t = ctx.theme, c = s.by === 'who' ? whoColors(t) : yearColors(t), k = s.by === 'who' ? 'w' : 'c', some = s.story !== 'all' || s.only != null;
    const f = ['all', ...(s.story === 'all' ? [] : [['==', ['get', `k${d.tags.indexOf(s.story)}`], 1]]), ...(s.only == null ? [] : [['==', ['get', k], s.only]])];
    for (const id of ['honors', 'honor-lines', 'honor-names']) ctx.map.setFilter(id, some ? f : null);
    const color = ['match', ['get', k], ...c.slice(0, -1).flatMap((x, i) => [i, x]), c.at(-1)], big = some ? 1.4 : 1;
    ctx.paint('honors', { 'circle-color': color, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 1.8 * big, 12, 3.6 * big, 16, 8] }); ctx.paint('honor-lines', { 'line-color': color });
  },
  answer(ctx, d, place, s) {
    const on = d.all.filter(i => has(d, i, s.story) && (s.only == null || group(d, i, s) === s.only)).map(i => ({ i, m: Math.min(metres(place.ll, [d.x[i], d.y[i]]), ...(d.g[i] || []).flat().map(p => metres(place.ll, p))) })).sort((a, b) => a.m - b.m);
    if (!on.length) return { headline: 'No names match', text: 'Try another choice in the menu.' };
    const near = on.filter(x => x.m <= WALK).length, exact = on.find(x => d.n[x.i] === place.label && x.m < 30), first = exact || on[0], { i } = first;
    return { headline: first.m < 30 ? d.n[i] : near ? `${fmt.int(near)} honorary name${near === 1 ? '' : 's'} within a quarter mile` : `The closest is ${fmt.miles(first.m)} away`,
      text: `${first.m < 30 ? '' : `The closest is ${d.n[i]}. `}${d.b[i] || 'The City has not posted a biography.'}`,
      list: [['Where', spot(d.a[i], d.l[i])], ['Named in', String(d.t[i])], ...on.filter(x => x !== first).slice(0, 6).map(x => [d.n[x.i], `${d.t[x.i]}, ${fmt.miles(x.m)}`])] };
  },
  legend(ctx, d, s) {
    const t = ctx.theme, pick = only => ctx.set({ only });
    if (s.by === 'when') return ramp('Year it was named', yearColors(t), YEARS.map(String), { only: s.only, pick });
    const n = [0, 0, 0]; for (const i of d.all) if (has(d, i, s.story)) n[d.w[i]]++;
    return keys('Who the sign honors', WHO.map((label, i) => ({ label, color: whoColors(t)[i], shape: 'dot', n: fmt.int(n[i]) })), { only: s.only, pick, hint: 'Click one to see it alone. Zoom in for the names.' });
  },
  chart(ctx, d, s) {
    const on = d.all.filter(i => has(d, i, s.story));
    if (s.by === 'who' && s.story === 'all') return bars('What the biographies mention', d.tags.map(label => ({ label, set: { story: label }, value: ctx.summary.honors.tags[label] })).sort((a, b) => b.value - a.value), fmt.int);
    const decades = Array.from({ length: 13 }, (_, i) => 1900 + 10 * i), n = decades.map(y => on.filter(i => d.t[i] >= y && d.t[i] < y + 10).length);
    return columns('Names added in each decade', n, { label: i => `${decades[i]}s`, fmt: fmt.int, ticks: [0, 4, 8, 12] });
  },
  table: (ctx, d, s) => ({ title: 'Honorary names', columns: [{ key: 'name', label: 'Name' }, { key: 'year', label: 'Year' }, { key: 'at', label: 'Where' }, { key: 'why', label: 'Why' }],
    rows: d.all.filter(i => has(d, i, s.story)).map(i => ({ ll: [d.x[i], d.y[i]], name: d.n[i], year: d.t[i], at: spot(d.a[i], d.l[i]), why: opening(d.b[i], 120) || 'Not posted' })) }),
  views: [
    { label: 'Central Harlem', text: 'Malcolm X, Ella Baker, James Baldwin, and James Brown all have signs within a few blocks of 125th Street.', camera: { center: [-73.946, 40.811], zoom: 14.6 }, state: { by: 'who', story: 'all', only: null } },
    { label: 'Women on the signs', text: 'Only the places named for women. The rest of the city’s signs show how many are missing.', camera: { center: [-73.95, 40.71], zoom: 10.4 }, state: { by: 'who', story: 'all', only: 0 } },
    { label: 'September 11', text: 'These biographies mention the attacks. Many more victims have signs. But about half the names added from 2002 to 2006 have no biography posted, so this map cannot sort them.', camera: { center: [-73.98, 40.69], zoom: 10.2 }, state: { by: 'when', story: 'September 11', only: null } },
    { label: 'Music and art', text: 'Look for Joey Ramone and the Beastie Boys downtown, Celia Cruz in the Bronx, and the Wu-Tang Clan on Staten Island.', camera: { center: [-73.96, 40.72], zoom: 10.6 }, state: { by: 'who', story: 'Music, art, and writing', only: null } },
  ],
  read: 'Each dot is a place the City Council named by law, and close up a line shows how far the name runs. Most are extra names: a second sign goes up, but the street’s real name and everyone’s address stay the same. Click a dot to read why, or search for a name.',
  caveats: [
    'The biographies come from the City and are shortened here. They were often written by family or neighbors who asked for the sign.',
    'We count a person as a woman if the biography mostly says “she,” and as a man if it mostly says “he.” The rest are groups, places, or people with no posted biography. This can be wrong in a few cases.',
    'The menu looks for words that open a biography or come up more than once, so it misses people whose story is told in other words, and may include someone who only mentions the topic.',
    'This is not every name. Streets named long ago, such as Houston or Delancey, came before this list, and City records before the 1990s have gaps.',
    'A few entries changed a street’s official name instead of adding a second one.',
  ],
  sources: ({ honors: s }) => [{ name: 'NYC Honorary Street Names Map, Department of Records, corners and parks', url: 'https://data.cityofnewyork.us/d/ig76-wwag', when: `Through ${s.to}` }, { name: 'NYC Honorary Street Names Map, stretches of street', url: 'https://data.cityofnewyork.us/d/xesp-yqsx', when: `${fmt.int(s.n)} names in all` }, { name: 'The City’s own map, with full biographies', url: 'https://streetnamesmap-nyc.hub.arcgis.com/', when: 'Biographies are read from here, because the open data files cut them short' }],
};
