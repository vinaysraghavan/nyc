import { categories, other } from '../core/colors.js';
import { fmt, metres } from '../core/util.js';
import { keys } from '../core/legend.js';
import { bars } from '../core/charts.js';
import { colors as hues } from './parks.js';

const BOROS = ['Manhattan', 'Brooklyn', 'Queens', 'Bronx', 'Staten Island'];
const GRADES = ['Grade A', 'Grade B', 'Grade C', 'Grade pending', 'No grade yet'], PENDING = 3, NONE = 4;
/** A, B, and C wear the colors of the cards in restaurant windows. */
const gradeColors = t => [categories[t][0], categories[t][2], categories[t][1], categories[t][3], other[t]];
/** One color for each family of cuisines, in the order the data lists them. Gray is for "other". */
const familyColors = t => [2, 6, 5, 1, 0, 3, 4].map(i => hues(t)[i]);
const WALK = 402;   // metres, a quarter mile
const plain = t => t.toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, '');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Dates are packed as numbers: 261223 is December 23, 2026. */
export const day = d => `${MONTHS[Math.floor(d / 100) % 100 - 1]} ${d % 100}, ${2000 + Math.floor(d / 10000)}`;
const points = n => `${fmt.int(n)} ${n === 1 ? 'point' : 'points'}`;
const cuisine = (d, i) => d.cuisines[d.c[i]][0];
/** What is known about one restaurant's inspections, in a sentence or three. */
export function record(d, i) {
  const s = d.s[i], when = d.d[i], e = d.e[i] || {}, out = [];
  if (!when) out.push('Has applied for a permit. Not inspected yet');
  else if (d.g[i] === NONE) out.push(`Inspected ${day(when)}, but not graded yet`);
  else if (e.r) out.push(`Grade pending since it was allowed to reopen on ${day(when)}`);
  else out.push(`${GRADES[d.g[i]]}, ${s == null ? '' : `${points(s)} `}on ${day(when)}`);
  if (e.n) out.push(`Scored ${points(e.n[0])} on a first visit on ${day(e.n[1])}. A second visit decides its next grade`);
  if (e.x) out.push(`The City ordered it closed on ${day(e.x)}. It may have reopened since`);
  return out.join('. ') + '.';
}
/** Outdoor tables: 1 on the sidewalk, 2 in the roadway, 3 both. */
export const tables = o => ['', 'Tables on the sidewalk', 'Tables in the roadway', 'Tables on the sidewalk and in the roadway'][o || 0];
const OUT = { any: [1, 2, 3], side: [1, 3], road: [2, 3] };
const fits = (d, s, i, step = true) => (s.outside === 'all' || OUT[s.outside].includes(d.o[i])) && (s.cuisine === 'all' || cuisine(d, i) === s.cuisine) && (!step || s.only == null || (s.show === 'grade' ? d.g[i] : d.f[i]) === s.only);
const shown = (d, s, step) => d.all.filter(i => fits(d, s, i, step));
const count = (list, of, n) => list.reduce((a, i) => { a[of[i]]++; return a; }, Array(n).fill(0));

export default {
  id: 'inspections', icon: 'grade', topic: 'arts',
  question: 'What grades did my local restaurants get?', form: 'Every restaurant, by grade, cuisine, or outdoor tables', placeZoom: 16,
  controls: [
    { id: 'show', type: 'segmented', label: 'Color by', default: 'grade', options: [{ value: 'grade', label: 'Grade' }, { value: 'cuisine', label: 'Cuisine' }] },
    { id: 'cuisine', type: 'select', label: 'Show', default: 'all', options: [] },
    { id: 'outside', type: 'select', label: 'Outdoor tables', default: 'all', options: [{ value: 'all', label: 'With or without' }, { value: 'any', label: 'Only places with outdoor tables' }, { value: 'side', label: 'On the sidewalk' }, { value: 'road', label: 'In the roadway' }] },
    { id: 'only', type: 'hidden', default: null },
  ],
  async load(ctx) {
    const d = await ctx.data('inspections');
    if (!d.all) {
      d.all = d.n.map((_, i) => i); d.f = d.c.map(c => d.cuisines[c][1]); d.plain = d.n.map(plain);
      d.at = {}; for (const i of d.all) { const k = `${d.x[i]},${d.y[i]}`; d.at[k] = (d.at[k] || 0) + 1; }
      const n = count(d.all, d.c, d.cuisines.length);
      d.menu = [{ value: 'all', label: 'All cuisines' }, ...d.families.flatMap((group, f) => d.cuisines.map(([name, of], c) => ({ value: name, label: `${name} (${fmt.int(n[c])})`, group, of, n: n[c] })).filter(o => o.of === f && o.n).sort((a, b) => b.n - a.n))];
    }
    this.controls[1].options = d.menu;
    if (ctx.state.outside !== 'all' && !OUT[ctx.state.outside]) ctx.state.outside = 'all';
    if (!d.menu.some(o => o.value === ctx.state.cuisine)) ctx.state.cuisine = 'all';
    return d;
  },
  findLabel: 'Find an address or restaurant',
  /** Restaurants by name, those closest to the middle of the map first, since many chains have dozens. */
  find(d, q) {
    const w = plain(q).trim(), c = d.center?.() || [-73.98, 40.74]; if (w.length < 2) return [];
    return d.all.filter(i => d.plain[i].includes(w)).map(i => ({ i, late: !d.plain[i].startsWith(w), m: metres(c, [d.x[i], d.y[i]]) })).sort((a, b) => a.late - b.late || a.m - b.m).slice(0, 5)
      .map(({ i }) => ({ name: d.n[i], sub: `${d.a[i]}, ${BOROS[d.b[i]]}`, ll: [d.x[i], d.y[i]] }));
  },
  guess: (d, { inspections: s }) => ({ prompt: 'Restaurants that pass inspection with few points get an A. Of those with a letter grade, what share have an A right now?', min: 0, max: 100, step: 1, start: 50, answer: Math.round(s.a_pct), close: 5, fmt: v => `${v}%` }),
  finding: (d, { inspections: s }) => `${fmt.pct(s.a_pct)} of the city’s letter grades are an A. ${fmt.int(s.grades[1])} restaurants have a B and ${fmt.int(s.grades[2])} have a C. Another ${fmt.int(s.grades[3])} have a grade pending, and ${fmt.int(s.grades[4])} have none yet, mostly because they are new. An inspector adds points for each problem, from a warm refrigerator to mice, so a lower score is better. An A means 13 points or fewer, a B means 14 to 27, and a C means 28 or more. About ${fmt.int(Math.round(s.outdoor / 100) * 100)} places are licensed for outdoor tables, and ${fmt.pct(100 * s.outdoor_boro[0] / s.outdoor)} of them are in Manhattan.`,
  mount(ctx, d) {
    const t = ctx.theme, dark = t === 'dark', edge = dark ? '#16181b' : '#fff', by = (k, cs) => ['match', ['get', k], ...cs.slice(0, -1).flatMap((c, i) => [i, c]), cs.at(-1)];
    ctx.paints = { grade: by('g', gradeColors(t)), cuisine: by('f', familyColors(t)) };
    d.center = () => ctx.map.getCenter().toArray();
    ctx.geojson('inspections', { type: 'FeatureCollection', features: d.all.map(i => ({ type: 'Feature', properties: { i, t: d.n[i], g: d.g[i], f: d.f[i], c: d.c[i], o: d.o[i] || 0 }, geometry: { type: 'Point', coordinates: [d.x[i], d.y[i]] } })) });
    ctx.layer({ id: 'inspections', type: 'circle', source: 'inspections', paint: { 'circle-stroke-color': edge, 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 12, 0, 14, .8, 17, 1.5] } });
    ctx.layer({ id: 'inspection-names', type: 'symbol', source: 'inspections', minzoom: 15.5, layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Regular'], 'text-size': 11.5, 'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': .8, 'text-max-width': 9 },
      paint: { 'text-color': dark ? '#dfe3e8' : '#3a3f45', 'text-halo-color': edge, 'text-halo-width': 1.5 } });
    ctx.hover(['inspections'], f => { const { i } = f.properties, n = d.at[`${d.x[i]},${d.y[i]}`]; return { title: d.n[i], sub: `${cuisine(d, i) === 'Not listed' ? '' : `${cuisine(d, i)}. `}${record(d, i)}${d.o[i] ? ` ${tables(d.o[i])}.` : ''}${n > 1 ? ` One of ${fmt.int(n)} at this address: click to list them.` : ''}` }; });
  },
  update(ctx, d, s, patch) {
    if (patch?.show && !('only' in patch)) s.only = null;          // a step in one key means nothing in the other
    const some = s.cuisine !== 'all' || s.outside !== 'all' || s.only != null, grade = s.show === 'grade';
    const f = ['all', ...(s.outside === 'all' ? [] : [['in', ['get', 'o'], ['literal', OUT[s.outside]]]]), ...(s.cuisine === 'all' ? [] : [['==', ['get', 'c'], d.cuisines.findIndex(c => c[0] === s.cuisine)]]), ...(s.only == null ? [] : [['==', ['get', grade ? 'g' : 'f'], s.only]])];
    for (const id of ['inspections', 'inspection-names']) ctx.map.setFilter(id, some ? f : null);
    // Fewer dots can each be larger.
    const k = some ? 1.5 : 1;
    ctx.paint('inspections', { 'circle-color': ctx.paints[s.show], 'circle-opacity': some ? .95 : .85, 'circle-radius': ['interpolate', ['exponential', 1.5], ['zoom'], 9, 1 * k, 12, 1.9 * k, 14, 3.4 * k, 17, 8] });
    // The rare grades go on top, or the A's would hide them.
    ctx.map.setLayoutProperty('inspections', 'circle-sort-key', grade ? ['match', ['get', 'g'], 2, 4, 1, 3, PENDING, 2, 0, 1, 0] : ['case', ['==', ['get', 'f'], 6], 0, 1]);
  },
  answer(ctx, d, place, s) {
    const on = shown(d, s).map(i => ({ i, m: metres(place.ll, [d.x[i], d.y[i]]) })).sort((a, b) => a.m - b.m);
    if (!on.length) return { headline: 'No restaurants match', text: 'Try another cuisine or grade.' };
    const mine = d.all.find(i => d.n[i] === place.label && metres(place.ll, [d.x[i], d.y[i]]) < 3), near = on.filter(x => x.m <= WALK), g = count(near.map(x => x.i), d.g, 5);
    const list = on.filter(x => x.i !== mine).slice(0, 8).map(({ i, m }) => [d.n[i], `${GRADES[d.g[i]]}${d.g[i] < PENDING && d.s[i] != null ? `, ${points(d.s[i])}` : ''}, ${m < 15 ? 'here' : fmt.miles(m)}`]);
    if (mine !== undefined) return { headline: `${d.n[mine]}: ${GRADES[d.g[mine]].toLowerCase().replace(/ ([abc])$/, (_, x) => ` ${x.toUpperCase()}`)}`, text: `${cuisine(d, mine) === 'Not listed' ? '' : `${cuisine(d, mine)}. `}${d.a[mine]}. ${record(d, mine)}${d.o[mine] ? ` ${tables(d.o[mine])}.` : ''} The closest others:`, list };
    const parts = [[0, 'an A'], [1, 'a B'], [2, 'a C'], [PENDING, 'a grade pending'], [NONE, 'no grade yet']].filter(([k]) => g[k]).map(([k, what]) => `${fmt.int(g[k])} with ${what}`);
    const some = s.cuisine !== 'all' || s.outside !== 'all' || s.only != null, out = near.filter(x => d.o[x.i]).length;
    return { headline: near.length ? `${fmt.int(near.length)} ${near.length === 1 ? 'restaurant' : 'restaurants'} within a quarter mile` : `The closest is ${fmt.miles(on[0].m)} away`,
      text: `${near.length ? `${parts.join(', ')}. ` : ''}${out && s.outside === 'all' ? `${fmt.int(out)} ${out === 1 ? 'has' : 'have'} a license for outdoor tables. ` : ''}${some ? 'This counts only the kinds now on the map. ' : ''}The closest:`, list };
  },
  legend(ctx, d, s) {
    const grade = s.show === 'grade', n = count(shown(d, s, false), grade ? d.g : d.f, grade ? 5 : d.families.length), cs = (grade ? gradeColors : familyColors)(ctx.theme);
    return keys(grade ? 'Latest grade' : 'Kind of food', (grade ? GRADES : d.families).map((label, i) => ({ label, color: cs[i], shape: 'dot', n: fmt.int(n[i]) })),
      { only: s.only, pick: only => ctx.set({ only }), hint: `Click one to see it alone.${s.cuisine === 'all' ? '' : ` Counts are for ${s.cuisine} only.`}${s.outside === 'all' ? '' : ' Counts include only places with those outdoor tables.'}` });
  },
  chart(ctx, d, s) {
    const on = shown(d, s);
    if (s.show === 'cuisine' && s.cuisine === 'all') {
      const n = count(on, d.c, d.cuisines.length), cs = familyColors(ctx.theme);
      return bars(`Most common cuisines${s.only == null ? '' : `: ${d.families[s.only]}`}`, d.cuisines.map(([label, f], c) => ({ label, set: { cuisine: label }, value: n[c], color: cs[f] })).filter(x => x.value && x.label !== 'Not listed').sort((a, b) => b.value - a.value).slice(0, 12), fmt.int);
    }
    if (s.cuisine === 'all' && s.only == null && s.outside === 'all') return bars('Share of letter grades that are an A', BOROS.map((label, b) => { const g = count(d.all.filter(i => d.b[i] === b), d.g, 5); return { label, value: 100 * g[0] / (g[0] + g[1] + g[2]) }; }), fmt.pct);
    const n = count(on, d.b, 5); return bars('Restaurants now on the map, by borough', BOROS.map((label, b) => ({ label, value: n[b] })), fmt.int);
  },
  table: (ctx, d, s) => ({ title: 'Restaurants and their latest grades', columns: [{ key: 'name', label: 'Restaurant' }, { key: 'cuisine', label: 'Cuisine' }, { key: 'grade', label: 'Grade' }, { key: 'score', label: 'Points', fmt: fmt.int, blank: true }, { key: 'date', label: 'Inspected' }, { key: 'outside', label: 'Outdoor tables' }, { key: 'at', label: 'Address' }, { key: 'boro', label: 'Borough' }],
    rows: shown(d, s).map(i => ({ ll: [d.x[i], d.y[i]], name: d.n[i], cuisine: cuisine(d, i), grade: GRADES[d.g[i]], score: d.s[i], date: d.d[i] ? `20${String(d.d[i]).padStart(6, '0').replace(/(..)(..)(..)/, '$1-$2-$3')}` : 'Not yet', outside: tables(d.o[i]) || 'None listed', at: d.a[i], boro: BOROS[d.b[i]] })) }),
  views: [
    { label: 'Dinner outside', text: 'Places licensed to put tables on the sidewalk or in the roadway. Most are in Manhattan and northern Brooklyn.', camera: { center: [-73.985, 40.728], zoom: 13 }, state: { show: 'grade', cuisine: 'all', outside: 'any', only: null } },
    { label: 'Only the C’s', text: 'About 500 restaurants have a C now, in every borough. The most in one neighborhood, 28, are around downtown Flushing, where some 600 restaurants crowd together.', camera: { center: [-73.94, 40.71], zoom: 10.3 }, state: { show: 'grade', cuisine: 'all', outside: 'all', only: 2 } },
    { label: 'Chinese food in Flushing', text: 'More than 250 Chinese restaurants are in and around downtown Flushing, over twice as many as in Manhattan’s Chinatown.', camera: { center: [-73.829, 40.759], zoom: 14.6 }, state: { show: 'grade', cuisine: 'Chinese', outside: 'all', only: null } },
    { label: 'Koreatown', text: 'About 70 Korean restaurants fit in a few blocks around West 32nd Street.', camera: { center: [-73.9862, 40.7475], zoom: 15.6 }, state: { show: 'cuisine', cuisine: 'Korean', outside: 'all', only: null } },
    { label: 'Flatbush and East Flatbush', text: 'More than 100 Caribbean restaurants line Church, Flatbush, Nostrand, and Utica Avenues and the streets between.', camera: { center: [-73.943, 40.647], zoom: 13.4 }, state: { show: 'cuisine', cuisine: 'Caribbean', outside: 'all', only: null } },
    { label: 'The East Village', text: 'About 800 places to eat and drink in one neighborhood, from nearly every kind of kitchen.', camera: { center: [-73.984, 40.7275], zoom: 15 }, state: { show: 'cuisine', cuisine: 'all', outside: 'all', only: null } },
  ],
  read: 'Each dot is a place with a restaurant permit, or one waiting for its first inspection: restaurants, coffee shops, bars, bakeries, and cafeterias. Color it by the latest grade or by the kind of food, and use the menu to see one cuisine. Search for a restaurant by name, or for an address to list what is closest.',
  caveats: [
    'Outdoor tables come from the City’s list of licenses. A license does not mean the tables are out today: weather, season, and the owner decide. We matched licenses to restaurants by building and name, and about 80 of 2,700 did not match.',
    'A grade describes one visit, not every day, and says nothing about taste. Points can also be changed later at a hearing.',
    'A restaurant that scores 14 or more on a first visit is not graded until a second one, at least a week later. Until then this map shows its last grade and notes the new score.',
    '“Grade pending” means a restaurant scored 14 or more on both visits and can ask for a hearing, or was closed and allowed to reopen. It may post either that card or the letter.',
    'Some grades are old. Restaurants that do well are visited about once a year, but a few hundred here were last graded before 2024.',
    'Restaurants name their own cuisine, from the City’s list, and some choices overlap: many places listed as “Spanish” are Dominican or Colombian. The families of cuisines are ours. Cuisines are not listed until the first inspection.',
    'Avoid judging a cuisine by its grades. A kitchen that cooks and cools many foods may have more to inspect than a counter that pours coffee.',
    'Places that have applied for a permit may not have opened. About 600 others are missing because the City’s file has no usable address for them.',
  ],
  sources: ({ inspections: s }) => [
    { name: 'Restaurant Inspection Results, Department of Health and Mental Hygiene', url: 'https://data.cityofnewyork.us/d/43nn-pn8j', when: `As of ${s.asof}. ${fmt.int(s.n)} places` },
    { name: 'Dining Out NYC Locations, Department of Transportation', url: 'https://data.cityofnewyork.us/d/fpeh-f7ci', when: `${fmt.int(s.sidewalk)} places with sidewalk tables, ${fmt.int(s.roadway)} with tables in the roadway` },
    { name: 'How grades and visits work, Health Department', url: 'https://www.nyc.gov/assets/doh/downloads/pdf/rii/inspection-cycle-overview.pdf' },
    { name: 'Look up a full inspection report, Health Department', url: 'https://a816-health.nyc.gov/ABCEatsRestaurants/' },
    { name: 'Missing locations, from the City’s address search (GeoSearch)', url: 'https://geosearch.planninglabs.nyc/' },
  ],
};
