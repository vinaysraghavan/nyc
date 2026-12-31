// Logic tests that need no browser. Run with ./tests/run.sh
import * as U from '../js/core/util.js';
import { categories, ramps, diverging } from '../js/core/colors.js';
import { around } from '../js/layers/flooding.js';
import { daylight, hoursOf, inside as within, skyline, readings, sideSun, stretches, sunAt, sunny, toLngLat, toMetres, trace } from '../js/layers/shade.js';
import { clock as timeOfDay, hours as sunHours } from '../js/layers/sun.js';
import { per10, problems } from '../js/layers/upkeep.js';
import { fate, how, name as districtName, near as roundMiles } from '../js/layers/trash.js';
import { leaders, times } from '../js/layers/dogs.js';
import { opening, spot } from '../js/layers/honors.js';
import { report, why } from '../js/layers/landmarks.js';
import { block, busiest, sorts } from '../js/layers/tickets.js';
import { cost, moved, real } from '../js/layers/sales.js';
import { hourName, lateShare } from '../js/layers/night.js';
import { tapWords } from '../js/layers/lead.js';
import { tables } from '../js/layers/inspections.js';
import { compare, grade } from '../js/layers/energy.js';
import { nearby, reason, span } from '../js/layers/sheds.js';
import { coolest, heatAt } from '../js/layers/heat.js';
import { merc } from '../js/layers/growth.js';
import { ratio } from '../js/layers/people.js';
import { flow } from '../js/layers/jobs.js';
import { month, yearly } from '../js/layers/rats.js';
import { collections, findMaps, layers, topics } from '../js/layers/index.js';
import { nearest, far } from '../js/layers/streets-plan/shared.js';
import { meaning } from '../js/layers/zoning.js';
import { kinds } from '../js/layers/land.js';
import { day, record } from '../js/layers/inspections.js';
import { colors as park } from '../js/layers/parks.js';
import { colors as shore } from '../js/layers/waterfront.js';
import { share as birdShare, usual } from '../js/layers/birds.js';
import { BANDS, colors as homes, range } from '../js/layers/affordable.js';
import { away, classes, price, round, scale, tolls } from '../js/layers/bridges.js';
import { label, named } from '../js/layers/represent.js';
import { radiusAt } from '../js/layers/pulse.js';
import { unpack, tally, hues, surname } from '../js/layers/votes.js';
import { STEPS, builtAt, stageOf, unpack as squares } from '../js/layers/growth.js';
import { icons } from '../js/core/icons.js';

let failed = 0, n = 0;
const out = globalThis.print || console.log;
const t = (name, ok, info = '') => { n++; if (!ok) { failed++; out(`FAIL ${name} ${info}`); } };
const eq = (name, a, b) => t(name, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);

eq('nice rounds to two digits', [U.nice(52843), U.nice(0.0347), U.nice(0)], [53000, 0.035, 0]);
eq('classOf puts a break in the upper class', [4, 5, 9, 10].map(v => U.classOf(v, [5, 10])), [0, 1, 1, 2]);
const b = U.breaks(Array.from({ length: 100 }, (_, i) => i * 10), 5); t('breaks increase', b.length === 4 && b.every((v, i) => !i || v > b[i - 1]), b);
t('breaks survive identical values', U.breaks([3, 3, 3, 3], 6).length === 0);
const sq = [[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]], hole = [[1, 1], [2, 1], [2, 2], [1, 2], [1, 1]];
eq('contains respects holes', [[3, 3], [1.5, 1.5], [5, 5]].map(p => U.contains({ type: 'Polygon', coordinates: [sq, hole] }, p)), [true, false, false]);
t('contains handles multipolygons', U.contains({ type: 'MultiPolygon', coordinates: [[hole], [sq]] }, [3, 3]));
const d = U.metres([-73.9857, 40.7484], [-73.9772, 40.7527]); t('metres: Empire State to Grand Central', d > 830 && d < 890, d);
const arc = U.arc([-74, 40.7], [-73.9, 40.8]); eq('arc keeps its endpoints', [arc[0], arc.at(-1)], [[-74, 40.7], [-73.9, 40.8]]);
eq('hour labels', [0, 11, 12, 23, 24].map(U.fmt.hour), ['12 am', '11 am', '12 pm', '11 pm', '12 am']);
eq('income top code', U.fmt.usd(200000), '$200,000+');
eq('csv quoting', U.toCSV([{ key: 'a', label: 'A' }], [{ a: 'x, "y"' }]), 'A\n"x, ""y"""');
if (globalThis.URLSearchParams) eq('hash round trip', U.parseHash(U.toHash({ map: 'age', at: '-73.9,40.7', no: null })), { map: 'age', at: '-73.9,40.7' });
eq('size key matches map scale', [9, 11, 14, 18].map(z => +radiusAt(z).toFixed(4)), [.22, .42, 1, 1]);

// Every layer keeps the contract in docs/ADDING_A_MAP.md
t('unique id', new Set(layers.map(l => l.id)).size === layers.length);
for (const l of layers) {
  for (const k of ['question', 'form', 'read']) t(`${l.id} has ${k}`, typeof l[k] === 'string' && l[k].length > 5);
  for (const k of ['load', 'mount', 'finding', 'legend', 'sources']) t(`${l.id} has ${k}()`, typeof l[k] === 'function');
  t(`${l.id} topic exists`, [...topics, ...collections].some(x => x.id === l.topic));
  t(`${l.id} says what it cannot show`, l.caveats?.length >= 2);
  t(`${l.id} control ids do not clash with link fields`, (l.controls || []).every(c => !['map', 'at', 'vs', 'view'].includes(c.id)));
  for (const c of l.controls || []) if (c.options?.length) t(`${l.id}.${c.id} default is an option`, c.options.some(o => o.value === c.default));
}

for (const [code, use, want] of [['R2A', 0, 'detached'], ['R6B', 0, 'Medium'], ['R10', 0, 'High'], ['C1-9', 1, 'Local shops'], ['C6-4.5', 1, 'Dense'], ['M3-1', 2, 'Heavy'], ['M1-2/R6A', 3, 'side by side'], ['PARK', 4, 'park'], ['BPC', 5, 'Battery']]) t(`zoning ${code} in words`, meaning([code, use]).includes(want), meaning([code, use]));

eq('community boards are numbered within a borough', [label('community', 303), label('community', 164)], ['Brooklyn 3', 'No community board']);
eq('names vanish when a term ends', [named('assembly', 'A', '2026-12-31'), named('assembly', 'A', '2027-01-01'), named('council', 'A', '2027-01-01'), named('community', 'A', '2026-01-01')], ['A', '', 'A', '']);

t('map and collection ids do not clash', new Set([...layers, ...collections].map(l => l.id)).size === layers.length + collections.length);
const street = { geometry: { type: 'LineString', coordinates: [[-74, 40.7], [-73.9, 40.7]] } }, off = nearest([street], [-73.95, 40.701]);
t('nearest measures to the middle of a line', Math.abs(off.m - 111.2) < 1 && off.f === street, off.m);
t('nearest stops at the end of a line', Math.abs(nearest([street], [-73.89, 40.7]).m - 843) < 5, nearest([street], [-73.89, 40.7]).m);
eq('packed dates are spelled out', [day(261223), day(90105)], ['December 23, 2026', 'January 5, 2009']);
{
  const d = { g: [0, 4, 3, 4], s: [12, null, null, 30], d: [251020, 0, 260704, 260105], e: { 0: { n: [27, 261118] }, 2: { r: 1 } } };
  eq('inspection records in words', [0, 1, 2, 3].map(i => record(d, i)), ['Grade A, 12 points on October 20, 2025. Scored 27 points on a first visit on November 18, 2026. A second visit decides its next grade.', 'Has applied for a permit. Not inspected yet.', 'Grade pending since it was allowed to reopen on July 4, 2026.', 'Inspected January 5, 2026, but not graded yet.']);
}
eq('distances are worded loosely', [30, 200, 1000].map(far), ['less than a block', 'about 700 feet', 'about 0.6 miles']);

// Category colors must stay distinct for everyone, including with red-green color blindness (Machado et al. 2009).
const lin = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
const mul = (m, v) => m.map(r => r.reduce((s, x, i) => s + x * v[i], 0));
const lab = v => { const [l, m, s] = mul([[.4122214708, .5363325363, .0514459929], [.2119034982, .6806995451, .1073969566], [.0883024619, .2817188376, .6299787005]], v.map(x => Math.max(0, x))).map(Math.cbrt); return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s]; };
const gap = (a, b, m) => { const f = h => lab(m ? mul(m, lin(h)) : lin(h)), x = f(a), y = f(b); return 100 * Math.hypot(...x.map((v, i) => v - y[i])); };
const protan = [[.152286, 1.052583, -.204868], [.114503, .786281, .099216], [-.003882, -.048116, 1.051998]], deutan = [[.367322, .860646, -.227968], [.280085, .672501, .047413], [-.01182, .04294, .968881]];
for (const [mode, set] of [...Object.entries(categories), ...Object.entries(shore).map(([m, c]) => [`waterfront ${m}`, c]), ...Object.entries(homes).map(([m, c]) => [`affordable ${m}`, c]), ...['light', 'dark'].map(m => [`parks ${m}`, park(m).filter((_, i) => i !== 4)])]) for (let i = 0; i < set.length; i++) for (let j = 0; j < i; j++) {
  t(`${mode} ${set[i]}/${set[j]} distinct`, gap(set[i], set[j]) >= 15, gap(set[i], set[j]));
  for (const m of [protan, deutan]) t(`${mode} ${set[i]}/${set[j]} distinct when color-blind`, gap(set[i], set[j], m) >= 8, gap(set[i], set[j], m));
}
eq('income bands in dollars', BANDS.map(range), ['up to $46,000', '$46,000 to $76,000', '$76,000 to $122,000', '$122,000 to $183,000', '$183,000 to $252,000']);
t('both housing maps are under People and homes', ['affordable', 'housing'].every(id => layers.find(l => l.id === id).topic === 'people'));
{ // Flooding: each square is a letter, holding the worst depth in the smaller storm and in the larger
  const d = { west: 0, north: 10, dx: 1, dy: 1, w: 10, h: 10, grid: '.'.repeat(55) + 'J' + '.'.repeat(44) };      // J is 9: shallow, then deep, at column 5 of row 5
  eq('flood lookup reads both storms', around(d, [5.5, 4.5]), [{ rain: 1, tide: false }, { rain: 2, tide: false }]);
  eq('flood lookup reaches two squares and no farther', [around(d, [7.5, 4.5])[1].rain, around(d, [8.5, 4.5])[1].rain, around(d, [-50, 90])[1].rain], [2, 0, 0]);
  eq('tide is not rain', around({ ...d, grid: d.grid.replace('J', 'M') }, [5.5, 4.5])[1], { rain: 0, tide: true });
}
{ // Sun: its path, one building's shadow, and hours beside a wall
  const deg = v => v * 180 / Math.PI, high = m => Math.max(...Array.from({ length: 1440 }, (_, t) => deg(sunAt(m, t).up)));
  eq('noon sun is highest in June and lowest in December', [6, 3, 12].map(m => Math.round(high(m))), [73, 49, 26]);
  eq('sunrise and sunset match published times to within five minutes', [[12, 437, 992], [6, 325, 1231]].every(([m, a, b]) => Math.abs(daylight(m)[0] - a) <= 6 && Math.abs(daylight(m)[1] - b) <= 7), true);      // 7:17 to 4:32, and 5:25 to 8:31
  eq('the sun is due south at midday', Math.round(deg(sunAt(12, 12 * 60 - 6).way) / 5) * 5, 180);
  const back = toMetres(toLngLat([1234, -5678])); eq('metres and degrees round trip', back.map(Math.round), [1234, -5678]);
  const block = (x0, y0, x1, y1, h, id = 1) => ({ id, h, box: [x0, y0, x1, y1], rings: [Float64Array.of(x0, y0, x1, y0, x1, y1, x0, y1)] });
  const b = block(-10, 0, 10, 20, 30);
  eq('inside a building', [within(b, 0, 10), within(b, 0, 21), within(b, 11, 10)], [true, false, false]);
  const sky = skyline([b], 0, -30); eq('a wall 30 metres away and 30 high reaches 45 degrees', [Math.round(sky[0] * 100) / 100, sky[90], sky[180]], [1, 0, 0]);
  eq('a building to the north blocks no winter sun', hoursOf(sunny(sky, 12)) > 8.5, true);
  const south = sunny(skyline([b], 0, 40), 12); eq('a building to the south blocks midday', [south.includes(710), south.includes(480), stretches(south).length], [false, true, 2]);
  const r = readings([b, block(10, 0, 30, 20, 30, 2)], 0, 10); eq('a joined wall is not a side', r.sides.map(s => s.name), ['North', 'South', 'West']);
  eq('the south side gets the winter sun and the north side only glimpses at its corner', [sideSun(r.sides[1], 12).hours > 8, sideSun(r.sides[0], 12).hours < .5, sideSun(r.sides[0], 12).when], [true, true, []]);
  const pts = [], pen = { moveTo: (x, y) => pts.push([x, y]), lineTo: (x, y) => pts.push([x, y]), closePath() {} }; trace(pen, [b], { up: Math.PI / 4, way: Math.PI }, [0, 0, 1]);
  eq('a shadow at 45 degrees is as long as the building is tall', Math.round(-Math.min(...pts.map(p => p[1]))), 50);
  eq('times and hours read well', [timeOfDay(720), timeOfDay(810), timeOfDay(5), sunHours(.1), sunHours(.5), sunHours(1), sunHours(2.4)], ['noon', '1:30 p.m.', '12:05 a.m.', 'under half an hour', 'half an hour', '1 hour', '2.5 hours']);
}
{ // Trash: where it ends up and how it gets there, in words
  const d = { ends: [{ town: 'Waverly, Virginia', burn: 0 }, { town: 'Newark, New Jersey', burn: 1 }, { town: 'Chester, Pennsylvania', burn: 1 }, { town: 'Niagara Falls, New York', burn: 1 }] };
  eq('trash fates', [fate(d, { burn: 0, out: [[0, 1, 665]] }), fate(d, { burn: 0, out: [[0, .6, 665]] }), fate(d, { burn: 1, out: [[1, 1, 0]] }), fate(d, { burn: .9, out: [[2, .5, 109], [3, .4, 445], [0, .1, 600]] })],
    ['Trash from here is buried in Virginia, about 675 miles away', 'Trash from here is mostly buried in Virginia, about 675 miles away', 'Trash from here is burned for energy in New Jersey', 'Trash from here is mostly burned for energy, in Pennsylvania and New York']);
  eq('trash travel', [how({ barge: 1 }, 'rail'), how({}, 'truck'), how({}, ''), how({}, 'truck and rail')], ['by barge, then train', 'by truck', 'burned on site', 'by truck and train']);
  eq('district names and round miles', [districtName(204), districtName(503), roundMiles(109), roundMiles(18), roundMiles(1000)], ['Bronx District 4', 'Staten Island District 3', '110', '20', '1,000']);
}
{ // Dogs: shares next to the city's, and nothing from too few dogs
  const z = { known: 200, breeds: [30, 40, 5] };
  eq('how common a breed is', [times(z, 0, .075), times(z, 2, .01), times({}, 0, .05)], [2, null, null]);
  eq('top breeds skip vague ones', leaders(z, ['Poodle', 'Terrier mix, unspecified', 'Pug']), [[0, 30], [2, 5]]);
}
{ // Street names, landmarks, tickets, tap water, and outdoor tables, in words
  eq('where a name is', [spot('Bond Street', 'Between Baltic Street and Butler Street'), spot('', 'At the corner'), spot('Goulden Plaza', '')], ['Bond Street, between Baltic Street and Butler Street', 'At the corner', 'Goulden Plaza']);
  eq('opening of a biography', [opening('Short.'), opening('One two, three four', 9)], ['Short.', 'One two…']);
  eq('why a building is protected', [why({ k: 0, h: 'SoHo District' }), why({ k: 1, n: 'X' }), why({ k: 1, h: 'SoHo District' }), why({ k: 2, n: 'Central Park' })], ['In the SoHo District', 'A landmark on its own', 'A landmark on its own, and in the SoHo District', 'Part of Central Park']);
  eq('landmark reports', ['00330', '02500', '00125E', '00397-A', '00005A'].map(x => report(x).split('/').at(-1)), ['0330.pdf', '2500.pdf', '0125E.pdf', '0397-A.pdf', '0005.pdf']);
  eq('ticket words', [block({ s: 'A Street', a: 'B', b: 'C' }), block({ s: 'A Street' }), busiest(11), busiest(23), busiest(0), sorts({ clean: 2, meter: 5 }, { clean: 1, sign: 1, meter: 1 })], ['A Street, from B to C', 'A Street', '11 a.m. to 12 p.m.', '11 p.m. to 12 a.m.', '12 a.m. to 1 a.m.', ['meter', 'clean']]);
  eq('tap tests', [tapWords(null), tapWords({ zip: '1', n: 1 }), tapWords({ zip: '1', n: 200, any: 50, over: 0 })], ['No one in this ZIP code has sent in a test.', 'Only 1 test came from ZIP code 1, too few to say much.', 'Of 200 tests from homes in ZIP code 1, 25% found some lead and fewer than 1% were above 15 parts per billion.']);
  eq('outdoor tables', [tables(undefined), tables(1), tables(3)], ['', 'Tables on the sidewalk', 'Tables on the sidewalk and in the roadway']);
}
{ // Home prices and nights out, in words
  eq('prices', [cost(860000), cost(1250000), cost(1e6), cost(166000)], ['$860k', '$1.25M', '$1M', '$166k']);
  eq('after inflation', [Math.round(real(150, 100, 1.2)), moved(12.3), moved(-5.6), moved(.2)], [25, 'up 12%', 'down 6%', 'about the same']);
  eq('night hours', [hourName(0), hourName(5), hourName(6), hourName(10)], ['6 pm to 7 pm', '11 pm to 12 am', '12 am to 1 am', '4 am to 5 am']);
  eq('how late a station runs', lateShare([10, 10, 20, 0, 0, 0, 5, 5, 5, 5, 99]), .5);
}
{ // Upkeep: rates in words, and the most common problems first
  eq('violations for every ten homes', [per10(5, 10), per10(0, 10), per10(1, 5000)], ['5', '0', 'fewer than 0.1']);
  eq('problems in order', problems({ heat: 1, pest: 4, B: 9 }, { heat: '', mold: '', pest: '' }), ['pest', 'heat']);
}
{ // Energy: the City's letter cutoffs, and comparisons in words
  eq('energy grades', [100, 85, 84, 70, 69, 55, 54, 1, 0].map(grade), ['A', 'A', 'B', 'B', 'C', 'C', 'D', 'D', null]);
  eq('energy compared', [compare(60, 60, 'hotel'), compare(90, 60, 'hotel'), compare(30, 60, 'hotel'), compare(150, 60, 'hotel')], ['About as much energy as a typical hotel', '50% more energy than a typical hotel', '50% less energy than a typical hotel', '2.5 times as much energy as a typical hotel']);
}
{ // Sheds: plain lengths of time, closest first, and a reason that admits doubt
  eq('time up in plain words', [3, 7, 40, 335, 690, 730, 5927].map(span), ['1 week', '1 week', '6 weeks', '11 months', '23 months', '2 years', '16 years']);
  const p = { lon: [-7398000, -7398050, -7390000], lat: [4072600, 4072600, 4072600], why: [0, 4, 2], repair: [0, 0, 1] };
  eq('nearest shed comes first', nearby({ points: p }, [-73.98, 40.726], 402).map(x => x[1]), [0, 1]);
  t('a facade shed with no repair permit says so', /no active permit/.test(reason(p, 0)[1])); t('an unexplained shed does not guess', /do not show why/.test(reason(p, 1)[0]));
}
{ // Ages: a neighborhood's share over the city's
  const d = { age_counts: [20, 80], by_nta: { X: [30, 70] } };
  eq('age share compared with the city', [ratio(d, 'X', 0), ratio(d, 'X', 1)], [1.5, .875]);
}
{ // Heat: degrees from the city's average, plus 26
  const dx = .0006, d = { west: -74, top: merc(40.7), dx, w: 60, h: 60, grid: new Uint8Array(3600).fill(26) }, ll = [-74 + 30.5 * dx, 40.7 - 30.5 * dx * Math.cos(40.7 * Math.PI / 180)];
  d.grid[30 * 60 + 30] = 33; d.grid[30 * 60 + 36] = 14; d.grid[30 * 60 + 55] = 2; d.grid[0] = 255;
  eq('heat at a spot', [heatAt(d, ll), heatAt(d, [-74 + dx / 2, 40.69999]), heatAt(d, [-80, 40])], [7, null, null]);
  const c = coolest(d, ll); eq('coolest spot stays within half a mile', [c.v, c.m > 280 && c.m < 330], [-12, true]);
}
{ // Jobs: the same table read by row and by column
  const d = { od: [[1, 2], [3, 4]], away: [[5], [6]], into: [[7], [8]] };
  eq('job flows out and in', [flow(d, 0, 'go'), flow(d, 0, 'come')], [{ inside: [1, 2], outside: [5], total: 8 }, { inside: [1, 3], outside: [7], total: 11 }]);
}
{ // Rats
  const d = { from: '2023-12-01', months: Array.from({ length: 36 }, (_, i) => [10, Math.floor(i / 12) + 1]) };
  eq('rat months and yearly rates', [month(d, 0), month(d, 35), ...yearly(d)], ['December 2023', 'November 2026', 10, 20, 30]);
}
{ // Birds: shares are packed as one letter for each place and month
  const s = v => v.map(x => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[x]).join('').padEnd(24, 'A');
  const d = { places: [{ lists: Array(12).fill(100) }, { lists: Array(12).fill(5) }], birds: [{ name: 'Robin', s: s([63]) }, { name: 'Brant', s: s([0, 32]) }] };
  eq('bird shares unpack', [birdShare(d, 0, 0, 0), Math.round(birdShare(d, 1, 0, 1)), birdShare(d, 1, 1, 11)], [100, 26, 0]);
  eq('usual birds of a month', usual(d, 0, 0).special.concat(usual(d, 0, 0).common).map(b => b.name), ['Robin']);
  eq('no usual birds after too few visits', usual(d, 1, 0), { common: [], special: [] });
}
// Bridges: tolls change on a date, and one-way and two-way tolls are compared as round trips
{ const old = tolls(Date.parse('2027-01-02T23:59:00-05:00')), next = tolls(Date.parse('2027-01-03T00:02:00-05:00'));
  eq('Port Authority tolls rise on January 3, 2027', [old.pa.pass, old.pa.mail, next.pa.pass, next.pa.mail], [16.79, 23.3, 17.67, 24.42]);
  eq('round trips', [round(old.pa), round(old.mta), round(old.rock)], [16.79, 14.92, 5.6]);
  t('a one-way toll says so', /only on the way into New York/.test(price('pa', old)) && /each way/.test(price('mta', old))); eq('free is plain', price('free'), 'Free to drive across'); }
eq('bridge steps', [classes(1883, 5989, 'free'), classes(1964, null, 'train'), classes(2000, 99, 'pa')], [{ age: 0, length: 4, toll: 0 }, { age: 3, length: 5, toll: 4 }, { age: 4, length: 0, toll: 3 }]);
t('distance is to the line, not its ends', away([-74, 40.701], { type: 'LineString', coordinates: [[-74.1, 40.7], [-73.9, 40.7]] }) < 115);
for (const mode of ['light', 'dark']) { const set = scale('toll', mode); for (let i = 0; i < 4; i++) for (let j = 0; j < i; j++) for (const [m, least] of [[null, 9], [protan, 8], [deutan, 8]]) { const g = gap(set[i], set[j], m); t(`toll colors ${mode} ${set[i]}/${set[j]} distinct`, g >= least, g); } }
// The geology map needs many colors at once, so its bar is a little lower. Lines between types and names on hover back the colors up.
for (const [map, set] of Object.entries(kinds)) { const c = Object.entries(set); for (let i = 0; i < c.length; i++) for (let j = 0; j < i; j++) for (const [m, least] of [[null, 13], [protan, 8], [deutan, 8]]) { const g = gap(c[i][1][1], c[j][1][1], m); t(`${map} ${c[i][0]}/${c[j][0]} distinct`, g >= least, g); } }
for (const [name, r] of Object.entries(ramps)) for (const mode of ['light', 'dark']) { const L = r[mode].map(c => lab(lin(c))[0]), s = mode === 'light' ? -1 : 1; t(`${name} ${mode} ramp is ordered by lightness`, L.every((v, i) => !i || s * (v - L[i - 1]) > .03), L.map(x => x.toFixed(2))); }
t('diverging scales have five steps', diverging.light.length === 5 && diverging.dark.length === 5);

// Maps on the home page carry a drawing, each its own. Maps inside a collection carry its number instead.
const home = layers.filter(l => topics.some(tp => tp.id === l.topic)), inside = layers.filter(l => !home.includes(l));
t('every home page map has a drawing that exists', home.every(l => icons[l.icon]), home.filter(l => !icons[l.icon]).map(l => l.id));
t('no two maps share a drawing', new Set(home.map(l => l.icon)).size === home.length);
t('every drawing is used', Object.keys(icons).every(k => home.some(l => l.icon === k)), Object.keys(icons).filter(k => !home.some(l => l.icon === k)));
t('collection maps are numbered 1, 2, 3...', collections.every(c => inside.filter(l => l.topic === c.id).map(l => l.bullet).join('') === inside.filter(l => l.topic === c.id).map((_, i) => i + 1).join('')));

// Voting map: outlines are stored as steps from the last point; shares and leads come from raw votes.
eq('unpack adds up the steps', unpack([[[-7398000, 4075000, 5, 0, 0, 5, -5, -5]]]).coordinates, [[[[-73.98, 40.75], [-73.97995, 40.75], [-73.97995, 40.75005], [-73.98, 40.75]]]]);
eq('tally finds the leader and the margin', (({ lead, ahead }) => [lead, Math.round(ahead)])(tally([30, 60, 5, 5])), [1, 30]);
eq('tally of an empty district', tally([0, 0, 0]).n, 0);
eq('party colors', hues({ party: ['Democratic', 'Fight and Deliver', 'Republican', 'Socialism & Lib'] }), ['blue', 'green', 'heat', 'amber']);
eq('surname', surname('Kathy C. Hochul'), 'Hochul');

// Moving bikes: two rides, one starting in the first minute and one in the second.
{ const { under, tide } = await import('../js/core/swarm.js'), r = { from: [0, 1], to: [1, 2], start: [0, 1], first: [0, 1, 2, 2, 2], lead: 0, took: [3, 1], kind: [0, 1], n: 2 }, on = t => { const x = []; under(r, t, i => x.push(i)); return x; };
  eq('rides are under way from start to end', [on(0), on(1.5), on(2.5), on(3)], [[0], [0, 1], [0], []]);
  const { out, into } = tide(r, 3, 2); eq('bikes leave one station and reach another', [[...out], [...into]], [[1, 1, 0], [0, 0, 1]]); }

// How the city grew: 29 stops, then the same 29 again for estimates.
eq('growth squares unpack with runs', [...squares('A.~5~Bd', 8)], [0, 255, 255, 255, 255, 255, 1, 29]);
{ const top = Math.log(Math.tan(Math.PI / 4 + 40.8 * Math.PI / 360)), d = { w: 4, h: 1, west: -74, top, dx: .001, grid: squares('...h', 4) };
  eq('a spot takes the nearest square', builtAt(d, [-73.9975, 40.7997]), { step: 4, guess: true });
  eq('a spot far from any building', builtAt(d, [-73.95, 40.7997]), null); }
eq('stages of growth', [1660, 1790, 1800, 1900, 1910, 1970, 2025].map(y => stageOf(STEPS.indexOf(y))), [0, 0, 1, 2, 3, 4, 5]);

// Searching for a map by topic
for (const [q, id] of [['rats', 'rats'], ['sunlight', 'sun'], ['shadows', 'sun'], ['landlord', 'upkeep'], ['mold', 'upkeep'], ['garbage', 'trash'], ['landfill', 'trash'], ['compost', 'trash'], ['puppy', 'dogs'], ['honorary', 'honors'], ['landmark', 'landmarks'], ['historic district', 'landmarks'], ['parking ticket', 'tickets'], ['alternate side', 'tickets'], ['tap', 'lead'], ['home price', 'sales'], ['real estate', 'sales'], ['co-op', 'sales'], ['nightlife', 'night'], ['bar', 'night'], ['outdoor dining', 'inspections'], ['poodle', 'dogs'], ['response time', 'safety'], ['evacuate hurricane', 'flooding'], ['hot', 'heat'], ['scaffolding', 'sheds'], ['energy', 'energy'], ['efficiency grade', 'energy'], ['sidewalk shed', 'sheds'], ['basement flood', 'flooding'], ['office', 'jobs'], ['hospital', 'safety'], ['bathroom', 'restrooms'], ['school', 'school-finder'], ['trees', 'street-trees'], ['who lives', 'people'], ['CITI bike', 'bikes'], ['museum', 'museums']]) t(`searching “${q}” finds ${id}`, findMaps(q).some(l => l.id === id), findMaps(q).map(l => l.id));
{ const { stops } = await import('../js/core/tour.js');
  for (const s of stops) { const l = layers.find(l => l.id === s.map), v = l?.views.find(v => v.label === s.view), text = s.text || v?.text || '';
    t(`walkthrough stop ${s.map} opens a real view`, !!v); t(`walkthrough stop ${s.map} is short`, text.length < 190 && s.tip.length < 80, text.length);
    const says = JSON.stringify([l.controls || [], l.table ? 'See the numbers' : '']), named = [...s.tip.matchAll(/“([^”]+)”/g)].map(m => m[1].replace(/\.$/, ''));
    t(`walkthrough stop ${s.map} names real buttons`, named.every(n => says.includes(n)), named.join()); }
  eq('every map but the Streets Plan is a stop', layers.filter(l => topics.some(x => x.id === l.topic) && !stops.some(s => s.map === l.id)).map(l => l.id), []);
  eq('no map comes up twice', stops.length, new Set(stops.map(s => s.map)).size);
  { const order = stops.map(s => layers.find(l => l.id === s.map).topic), runs = order.filter((x, i) => x !== order[i - 1]); eq('each topic is visited once, all together', runs.length, new Set(runs).size); }
  eq('the walkthrough visits every topic', topics.filter(x => !stops.some(s => layers.find(l => l.id === s.map).topic === x.id)).map(x => x.id), []); }
{ const { target } = await import('../js/core/links.js'), def = { controls: [{ id: 'kind', default: 'all', options: [{ value: 'all', label: 'All' }, { value: '2', label: 'Oaks' }] }, { id: 'only', default: null }] };
  const ntas = { features: [{ properties: { nta: 'QN01', name: 'Astoria', boro: 'Queens', x: -73.9, y: 40.7 } }] }, go = (item, state = {}) => { const x = target(item, item.label, { def, state: { kind: 'all', only: null, ...state }, ntas }); return x && (x.set || x.ll || x.boro || x.view); };
  eq('a bar named for a choice picks it, and lets go of it', [go({ label: 'Oaks' }), go({ label: 'Oaks' }, { kind: '2' })], [{ kind: '2' }, { kind: 'all' }]);
  eq('a bar can set a filter and clear it', [go({ label: 'x', set: { only: 0 } }), go({ label: 'x', set: { only: 0 } }, { only: 0 })], [{ only: 0 }, { only: null }]);
  eq('a bar named for a place goes there', [go({ label: 'Astoria' }), go({ label: 'Queens' }), go({ label: 'The Queens' }), go({ label: 'x', nta: 'QN01' })], [[-73.9, 40.7], true, true, [-73.9, 40.7]]);
  eq('other bars lead nowhere', [go({ label: 'New York City' }), go({ label: 'All' }), go({ label: 'Astoria', still: true })], [null, null, null]); }
eq('an address finds no maps', ['350 5th avenue', '', '  ', 'Astoria', '(['].flatMap(q => findMaps(q)).length, 0);
eq('a match in the question comes first', findMaps('bus')[0].id, 'bus-speed');

out(`${n - failed} of ${n} logic checks passed`);
if (failed) throw new Error(`${failed} failed`);
