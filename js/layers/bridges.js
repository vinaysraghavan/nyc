import { fmt } from '../core/util.js';
import { keys } from '../core/legend.js';
import { bars, columns } from '../core/charts.js';
import { ramps, noData } from '../core/colors.js';

/** Tolls for a car, in dollars. The Port Authority's rates go up on January 3, 2027, so its rate depends on the date. */
export function tolls(now = Date.now()) {
  const next = now >= Date.parse('2027-01-03T00:01:00-05:00');
  return {
    pa: next ? { pass: 17.67, off: 16.17, mail: 24.42, once: true } : { pass: 16.79, off: 14.79, mail: 23.3, once: true },
    mta: { pass: 7.46, mail: 12.03 }, hh: { pass: 3.42, mail: 8.87 }, rock: { pass: 2.8, mail: 6.02 }, abb: { pass: 3, cash: 4 },
  };
}
export const money = v => v % 1 ? `$${v.toFixed(2)}` : `$${v}`;
const TOLL = tolls();
export const round = t => t.once ? t.pass : 2 * t.pass;                 // there and back, with E-ZPass
/** What one crossing costs, in words. */
export function price(code, all = TOLL) {
  const t = all[code];
  if (!t) return { free: 'Free to drive across', foot: 'For walking and biking only', train: 'Trains only', shut: 'Closed' }[code];
  if (t.once) return `${money(t.off)} with E-ZPass, ${money(t.pass)} at busy times, or ${money(t.mail)} by mail. Charged only on the way into New York`;
  return `${money(t.pass)} each way with E-ZPass, or ${money(t.cash ?? t.mail)} ${t.cash ? 'in cash' : 'by mail'}`;
}

const YEARS = [1900, 1930, 1950, 1980], FEET = [100, 300, 1000, 5000];
const step = (v, edges) => edges.filter(e => v >= e).length;
/** Which color step a crossing falls in, for each of the three views. */
export const classes = (year, feet, toll) => ({ age: step(year, YEARS), length: feet == null ? 5 : step(feet, FEET), toll: { free: 0, rock: 1, abb: 1, hh: 1, mta: 2, pa: 3 }[toll] ?? 4 });
export function scale(show, theme) {
  const blue = ramps.blue[theme].slice(1), amber = ramps.amber[theme], none = noData[theme];
  if (show === 'age') return [...blue].reverse();                        // the oldest stand out most
  if (show === 'length') return [...blue, none];
  return [blue[theme === 'dark' ? 3 : 2], amber[2], amber[3], amber[5], none];
}
const pa = round(TOLL.pa), low = ['rock', 'abb', 'hh'].map(k => round(TOLL[k]));
const NAMES = {
  age: ['Before 1900', '1900 to 1929', '1930 to 1949', '1950 to 1979', '1980 and later'],
  length: ['Under 100 feet', '100 to 299 feet', '300 to 999 feet', '1,000 to 4,999 feet', '5,000 feet and longer', 'Not known'],
  toll: ['Free', `${money(Math.min(...low))} to ${money(Math.max(...low))}`, `${money(round(TOLL.mta))}, half each way`, `${money(pa)}, charged once`, 'No cars'],
};
const TITLES = { age: 'Year opened or built', length: 'Length', toll: 'Cost to drive there and back, with E-ZPass' };
const WHAT = { road: ['Road bridge', 'Road tunnel'], rail: ['Railroad bridge', 'Railroad tunnel'], subway: ['Subway bridge', 'Subway tunnel'], foot: ['Footbridge', 'Foot tunnel'] };
const long = f => `${fmt.int(f)} feet${f >= 5280 ? ` (${(f / 5280).toFixed(1)} miles)` : ''}`;
const size = b => b.f == null ? '' : `, ${long(b.f)} long${b.wet ? ' where it runs under the water' : ''}`;
const about = b => `${WHAT[b.c][b.t]}, opened in ${b.y}${size(b)}. ${price(b.toll)}.${b.note ? ` ${b.note}` : ''}`;
const plain = (d, i) => `Built in ${d.b[i]}${d.r[i] > d.b[i] ? `, rebuilt in ${d.r[i]}` : ''}, ${long(d.f[i])} long. Free to drive across.`;

/** Metres from a spot to the nearest point on a line, or lines. */
export function away(ll, g) {
  const kx = 111320 * Math.cos(ll[1] * Math.PI / 180), ky = 110950, p = c => [(c[0] - ll[0]) * kx, (c[1] - ll[1]) * ky];
  if (g.type === 'Point') return Math.hypot(...p(g.coordinates));
  let best = Infinity;
  for (const line of g.type === 'LineString' ? [g.coordinates] : g.coordinates) for (let i = 1; i < line.length; i++) {
    const [ax, ay] = p(line[i - 1]), [bx, by] = p(line[i]), dx = bx - ax, dy = by - ay, u = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(ax + u * dx, ay + u * dy));
  }
  return best;
}
const shapeOf = (d, i) => d.shapes[i] || { type: 'Point', coordinates: d.big[i].ll };
const SMALL = ['bridges-small'], LINES = ['bridges-over', 'bridges-under', 'bridges-spots'], ALL = [...SMALL, ...LINES];

export default {
  id: 'bridges', icon: 'bridge', topic: 'moving',
  question: 'How old is that bridge, and is it free?', form: 'Every road bridge, and the big tunnels and crossings, by age, length, and toll', placeZoom: 13,
  controls: [
    { id: 'show', type: 'segmented', label: 'Color by', options: [{ value: 'age', label: 'Age' }, { value: 'length', label: 'Length' }, { value: 'toll', label: 'Toll' }], default: 'age' },
    { id: 'small', type: 'toggle', label: 'Show smaller road bridges', default: true },
    { id: 'only', type: 'hidden', default: null },
  ],
  load: ctx => ctx.data('crossings'),
  guess: (d, { crossings: c }) => ({ prompt: `The city has about ${fmt.int(Math.round(c.total / 100) * 100)} road bridges and major crossings. How many of them charge drivers a toll?`, min: 0, max: 300, step: 1, start: 150, close: 8, answer: c.tolled, fmt: v => fmt.int(v) }),
  finding: (d, { crossings: c }) => `Only ${c.tolled} of the city’s ${fmt.int(c.total)} road bridges and major crossings charge a toll. Most of the rest are small: half of the city’s smaller road bridges are under ${fmt.int(Math.ceil(c.small_median / 10) * 10)} feet long. Most cross a highway, a railroad, or another street. The typical crossing dates from ${c.median}, and ${fmt.pct(100 * c.before1940 / c.total)} are from before 1940.`,
  mount(ctx, d) {
    const dark = ctx.theme === 'dark', edge = dark ? '#16181b' : '#fff', ink = dark ? '#fff' : '#17181a';
    const z = (a, b, e) => ['interpolate', ['linear'], ['zoom'], 9, a, 12, b, 16, e], fc = features => ({ type: 'FeatureCollection', features });
    const point = (i, props, ll) => ({ type: 'Feature', properties: { i, ...props }, geometry: { type: 'Point', coordinates: ll } });
    ctx.geojson('bridges-small', fc(d.n.map((_, i) => point(i, classes(d.b[i], d.f[i], 'free'), [d.x[i], d.y[i]]))));
    ctx.layer({ id: 'bridges-small', type: 'circle', source: 'bridges-small', paint: { 'circle-radius': z(1.7, 3.6, 9), 'circle-stroke-color': edge, 'circle-stroke-width': z(.3, .8, 2) } });
    const big = d.big.map((b, i) => ({ type: 'Feature', properties: { i, t: b.t, ...classes(b.y, b.f, b.toll) }, geometry: shapeOf(d, i) }));
    ctx.geojson('bridges-big', fc(big.filter(f => f.geometry.type !== 'Point')));
    ctx.geojson('bridges-spots', fc(big.filter(f => f.geometry.type === 'Point')));
    ctx.geojson('bridges-names', fc(d.big.map((b, i) => point(i, { t: b.name, size: (b.f || 500) + (b.c === 'road' ? 20000 : 0), ...classes(b.y, b.f, b.toll) }, b.ll))));
    // Tunnels are dashed, under the bridges. An edge in the map's own color keeps pale lines clear of what is behind them.
    const line = (id, t, extra) => ctx.layer({ id, type: 'line', source: 'bridges-big', filter: ['==', ['get', 't'], t], layout: { 'line-join': 'round' }, paint: { 'line-width': z(2.6, 5, 12), ...extra } });
    line('bridges-under', 1, { 'line-width': z(2.2, 4, 9), 'line-dasharray': [1.6, .8] });
    line('bridges-edge', 0, { 'line-color': edge, 'line-width': z(4.4, 8, 17) });
    line('bridges-over', 0);
    ctx.layer({ id: 'bridges-spots', type: 'circle', source: 'bridges-spots', paint: { 'circle-color': edge, 'circle-radius': z(2, 4, 9), 'circle-stroke-width': z(1.4, 2.6, 5) } });
    ctx.layer({ id: 'bridges-names', type: 'symbol', source: 'bridges-names', minzoom: 10.4, layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Bold'], 'text-size': 11.5, 'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': .8, 'text-max-width': 9, 'symbol-sort-key': ['-', 0, ['get', 'size']] }, paint: { 'text-color': ink, 'text-halo-color': edge, 'text-halo-width': 1.6 } }, 'top');
    ctx.hover([...LINES, ...SMALL], f => f.layer.id === 'bridges-small' ? { title: d.n[f.properties.i], sub: plain(d, f.properties.i) } : { title: d.big[f.properties.i].name, sub: about(d.big[f.properties.i]) });
  },
  update(ctx, d, s, patch) {
    if (patch?.show && !('only' in patch)) s.only = null;          // a step in one key means nothing in the others
    const c = scale(s.show, ctx.theme), color = ['match', ['get', s.show], ...c.slice(0, -1).flatMap((v, i) => [i, v]), c.at(-1)], pick = s.only == null ? null : ['==', ['get', s.show], s.only];
    ctx.paint('bridges-small', { 'circle-color': color, 'circle-opacity': s.show === 'toll' && s.only == null ? .45 : 1, 'circle-stroke-opacity': s.show === 'toll' ? .45 : 1 });
    ctx.paint('bridges-over', { 'line-color': color }); ctx.paint('bridges-under', { 'line-color': color }); ctx.paint('bridges-spots', { 'circle-stroke-color': color });
    for (const [id, t] of [['bridges-under', 1], ['bridges-edge', 0], ['bridges-over', 0]]) ctx.map.setFilter(id, ['all', ['==', ['get', 't'], t], ...(pick ? [pick] : [])]);
    for (const id of ['bridges-small', 'bridges-spots', 'bridges-names']) ctx.map.setFilter(id, pick);
    ctx.map.setLayoutProperty('bridges-small', 'visibility', s.small ? 'visible' : 'none');
  },
  answer(ctx, d, place) {
    const big = d.big.map((b, i) => ({ ...b, m: away(place.ll, shapeOf(d, i)) })).sort((a, b) => a.m - b.m), first = f => big.find(f);
    const small = d.n.map((_, i) => ({ i, m: away(place.ll, { type: 'Point', coordinates: [d.x[i], d.y[i]] }) })).sort((a, b) => a.m - b.m)[0];
    const far = m => m < 30 ? 'here' : `${fmt.miles(m)} away`, row = b => `${b.name}, ${b.y}, ${far(b.m)}`, asked = big.find(b => b.name === place.label), x = asked || first(b => b.c === 'road' || b.c === 'foot');
    // Someone who searched for one bridge wants that one. Anyone else wants a crossing they could use, not a train tunnel far below.
    const little = !asked && place.label === d.n[small.i] && small.m < 30;
    return {
      headline: little ? `${d.n[small.i]} is right here` : asked || x.m < 30 ? `${x.name} is right here` : `${x.name} is the closest big crossing, ${fmt.miles(x.m)} away`,
      text: `${little ? plain(d, small.i) : about(x)} Others near here, with the year each opened, in a straight line:`,
      list: [['Free to drive', row(first(b => b.c === 'road' && b.toll === 'free' && !b.t && b !== x))], ['With a toll', row(first(b => TOLL[b.toll] && b !== x))], ['Tunnel', row(first(b => b.t && b.toll !== 'shut' && b !== x))], ...(little ? [] : [['Smaller bridge', `${d.n[small.i]}, ${d.b[small.i]}, ${far(small.m)}`]])],
    };
  },
  legend(ctx, d, s) {
    const c = scale(s.show, ctx.theme), n = c.map(() => 0), add = o => n[o[s.show]]++;
    if (s.small) d.n.forEach((_, i) => add(classes(d.b[i], d.f[i], 'free')));
    d.big.forEach(b => add(classes(b.y, b.f, b.toll)));
    return [
      keys(TITLES[s.show], NAMES[s.show].map((label, i) => ({ label, color: c[i], n: fmt.int(n[i]) })), { only: s.only, pick: only => ctx.set({ only }), hint: s.show === 'toll' ? 'For a car, at the busiest hours. Click one to see it alone.' : 'Click one to see it alone.' }),
      keys(null, [{ label: 'Major bridge', color: 'var(--ink-2)', shape: 'line' }, { label: 'Major tunnel', color: 'var(--ink-2)', shape: 'dash' }, { label: 'Short road tunnel', color: 'var(--ink-2)', shape: 'ring' }, ...(s.small ? [{ label: 'Smaller road bridge', color: 'var(--ink-2)', shape: 'dot' }] : [])]),
    ];
  },
  chart(ctx, d, s) {
    if (s.show === 'length') return bars('The longest major crossings, in feet', d.big.filter(b => b.f && !b.wet).sort((a, b) => b.f - a.f).slice(0, 10).map(b => ({ ll: b.ll, label: `${b.name}, ${b.y}`, value: b.f })), fmt.int);
    if (s.show === 'toll') return bars('Driving there and back, with E-ZPass, at the busiest hours', [['Port Authority bridges and tunnels', 'pa'], ['Major MTA bridges and tunnels', 'mta'], ['Henry Hudson Bridge', 'hh'], ['Atlantic Beach Bridge', 'abb'], ['Marine Parkway and Cross Bay bridges', 'rock']].map(([label, k]) => ({ label, value: round(TOLL[k]) })).concat({ label: 'All others', value: 0 }), money);
    const decades = Array.from({ length: 14 }, () => 0);
    for (const y of [...d.b, ...d.big.map(b => b.y)]) decades[Math.max(0, Math.floor(y / 10) - 189)]++;
    return columns('Bridges and tunnels by the decade they opened', decades, { label: i => i ? `${1890 + 10 * i}s` : 'Before 1900', fmt: fmt.int, ticks: [0, 4, 7, 10, 13] });
  },
  table: (ctx, d) => ({
    title: 'Bridges and tunnels', columns: [{ key: 'name', label: 'Name' }, { key: 'kind', label: 'Kind' }, { key: 'year', label: 'Opened or built', fmt: String }, { key: 'feet', label: 'Length, feet', fmt: v => v == null ? '' : fmt.int(v), blank: true }, { key: 'toll', label: 'Toll for a car' }, { key: 'by', label: 'Run by' }],
    rows: [...d.big.map(b => ({ ll: b.ll, name: b.name, kind: WHAT[b.c][b.t], year: b.y, feet: b.f, toll: price(b.toll), by: b.by })), ...d.n.map((name, i) => ({ ll: [d.x[i], d.y[i]], name, kind: 'Smaller road bridge', year: d.b[i], feet: d.f[i], toll: price('free'), by: 'See the federal list' }))],
  }),
  findLabel: 'Find a bridge, tunnel, or address',
  find: (d, text) => {
    const q = text.toLowerCase(), hits = d.big.filter(b => `${b.name} ${b.name.includes('Kennedy') ? 'rfk' : ''}`.toLowerCase().includes(q)).map(b => ({ name: b.name, sub: `${WHAT[b.c][b.t]}, ${b.y}`, ll: b.ll }));
    // The bridge a road runs on comes before bridges that only pass over that road.
    const at = d.n.map((n, i) => [n.toLowerCase().indexOf(q), i]).filter(x => x[0] >= 0).sort((a, b) => a[0] - b[0]);
    for (const [, i] of at.slice(0, 6)) hits.push({ name: d.n[i], sub: `Smaller road bridge, ${d.b[i]}`, ll: [d.x[i], d.y[i]] });
    return hits.slice(0, 6);
  },
  views: [
    { label: 'Free bridges, toll tunnels', text: 'The Brooklyn, Manhattan, Williamsburg, and Queensboro bridges are free, and all opened between 1883 and 1909. The two road tunnels under the East River, opened in 1940 and 1950, charge a toll.', camera: { center: [-73.982, 40.725], zoom: 11.9 }, state: { show: 'toll', only: null, small: false } },
    { label: 'Nine free ways over the Harlem River', text: 'Nine bridges over the Harlem River are free to drive. At either end, the Henry Hudson and Robert F. Kennedy bridges charge a toll.', camera: { center: [-73.925, 40.836], zoom: 12.1 }, state: { show: 'toll', only: null, small: false } },
    { label: 'Leaving Staten Island', text: 'All four road bridges off the island charge a toll. Three go to New Jersey. The fourth, the Verrazzano-Narrows, is the only road to the rest of the city.', camera: { center: [-74.15, 40.582], zoom: 10.5 }, state: { show: 'toll', only: null, small: false } },
    { label: 'Subways under the East River', text: 'Ten subway tunnels run under the East River. The first, the Joralemon Street Tunnel, opened in 1908, and the last, the 63rd Street Tunnel, in 1989.', camera: { center: [-73.978, 40.728], zoom: 12 }, state: { show: 'age', only: null, small: false } },
    { label: 'Central Park’s old bridges', text: 'Several of the bridges that carry the park’s drives date from the 1860s, when the park was being built. They are among the oldest in the city.', camera: { center: [-73.966, 40.781], zoom: 13 }, state: { show: 'age', only: null, small: true } },
    { label: 'A bridge three miles long', text: 'The federal list counts most of the raised Gowanus Expressway as one bridge, about three and a half miles long. That is longer than the Verrazzano, but it is only one dot here, near its south end.', camera: { center: [-74.012, 40.65], zoom: 12.4 }, state: { show: 'length', only: null, small: true } },
  ],
  read: 'Lines are the major crossings: solid for bridges, dashed for tunnels. Each small dot is another road bridge. Switch between age, length, and toll at the top. Click a line or dot for details, or search for a bridge by name.',
  caveats: [
    'Tolls are for a car and change often, so check before you go. The E-ZPass prices shown are for accounts from New York, or from New York and New Jersey at the Port Authority. Others pay more. Residents of Staten Island and the Rockaways, and some other drivers, can get lower rates.',
    'Port Authority crossings charge more at busy times: weekdays 6 to 10 a.m. and 4 to 8 p.m., and weekends 11 a.m. to 9 p.m. These prices go up on January 3, 2027, and this map switches to the new ones that day.',
    'A free bridge can still lead to a charge. Driving on most Manhattan streets at or below 60th Street costs $9 by day and $2.25 overnight with E-ZPass, apart from any toll. Drivers with E-ZPass who enter the zone by a toll tunnel during the day get up to $3 off this charge.',
    'Lengths depend on what is counted. Most include the ramps and viaducts at each end, and some published figures disagree. For most subway tunnels, and the East River Tunnels, we measured only the part under the water. Three railroad bridges and one subway tunnel have no reliable length.',
    'For major crossings, the year is when the one there now first opened, even if much of it has been replaced since. For smaller bridges it is the year built in the federal list, which is sometimes an estimate.',
    'The federal list covers road bridges longer than 20 feet. It leaves out subway and railroad bridges, elevated tracks, and most footbridges, so only the best known of those are here. Bridges in Central Park are included because they carry roads.',
    'One long highway can count as many bridges, and one dot can stand for a bridge miles long. Names of smaller bridges are spelled out from abbreviations, and some have no readable name.',
  ],
  sources: () => [
    { name: 'National Bridge Inventory, Federal Highway Administration', url: 'https://www.fhwa.dot.gov/bridge/nbi/ascii.cfm', when: '2025' },
    { name: 'National Tunnel Inventory, Federal Highway Administration', url: 'https://www.fhwa.dot.gov/bridge/inspection/tunnel/', when: '2026. Short road tunnels' },
    { name: 'Tolls by vehicle, MTA', url: 'https://www.mta.info/fares-tolls/tolls/vehicle-types', when: 'In effect since January 4, 2026' },
    { name: 'Tolls, Port Authority of New York and New Jersey', url: 'https://www.panynj.gov/bridges-tunnels/en/tolls.html', when: 'Read December 2026' },
    { name: '2027 tolls, Port Authority of New York and New Jersey', url: 'https://www.panynj.gov/bridges-tunnels/en/tolls/2027-tolls.html', when: 'In effect from January 3, 2027' },
    { name: 'Toll schedule, Nassau County Bridge Authority', url: 'https://www.ncbaabb.com/', when: 'Atlantic Beach Bridge. Schedule dated 2024, the latest posted' },
    { name: 'Congestion Relief Zone tolls, MTA', url: 'https://www.mta.info/fares-tolls/tolls/congestion-relief-zone/about', when: 'December 2026' },
    { name: 'Bridges and tunnels in New York City, Wikipedia', url: 'https://en.wikipedia.org/wiki/List_of_bridges_and_tunnels_in_New_York_City', when: 'December 2026. Opening years and lengths of major crossings' },
    { name: 'Shapes of major crossings, © OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright', when: 'December 2026. Open Database License' },
  ],
};
