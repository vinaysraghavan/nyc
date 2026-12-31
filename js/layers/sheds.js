import { categories, other, ramps } from '../core/colors.js';
import { fmt, metres } from '../core/util.js';
import { keys } from '../core/legend.js';
import { bars } from '../core/charts.js';

// Reasons, in the order the data numbers them.
const WHY = ['Facade inspection law', 'New building or demolition', 'Other facade or roof repairs', 'Other construction', 'No work permit found'];
const REPORT = ['', 'Safe', 'Safe for now, repairs due', 'Unsafe', 'Not filed'];
const AGES = ['Under 6 months', '6 months to a year', '1 to 2 years', '2 to 4 years', 'Over 4 years'], FROM = [0, 183, 365, 730, 1461];
const HERE = 45, NEAR = 402;                               // metres: at this building, and a quarter mile
const ageOf = days => FROM.findLastIndex(d => days >= d);
const colors = (t, s) => s.show === 'age' ? ramps.heat[t] : [...categories[t], other[t]];
/** "5 weeks", "11 months", "16 years": rounded to what people would say. */
export const span = days => { const [n, u] = days < 60 ? [Math.max(1, Math.round(days / 7)), 'week'] : days < 700 ? [Math.round(days / 30.44), 'month'] : [Math.round(days / 365.25), 'year']; return `${n} ${u}${n === 1 ? '' : 's'}`; };
/** Sheds within reach of a spot, closest first, as [metres, index]. */
export function nearby(d, ll, reach) {
  const p = d.points, out = [];
  for (let i = 0; i < p.lon.length; i++) { const m = metres(ll, [p.lon[i] / 1e5, p.lat[i] / 1e5]); if (m <= reach) out.push([m, i]); }
  return out.sort((a, b) => a[0] - b[0]);
}
/** Why one shed is up, in a headline and a sentence. */
export function reason(p, i) {
  const repair = p.repair[i] ? 'The building has an active permit for facade or roof repairs.' : 'We found no active permit for facade or roof repairs.';
  return [
    ['This shed is here because of the facade inspection law', `Buildings taller than six stories must have their outside walls inspected regularly. A shed protects people below until any unsafe parts are fixed. ${repair}`],
    ['This shed is here for a new building or demolition', 'It protects people on the sidewalk while a building goes up or comes down.'],
    ['This shed is probably here for facade or roof repairs', 'The building has an active permit for that kind of work. The City does not list the shed under the facade inspection law.'],
    ['This shed is probably here for other construction', 'The building has an active permit for other work, such as a renovation. City records do not say for certain that the shed is for that work.'],
    ['City records do not show why this shed is here', 'We found no other active permit for work on this building. The work may be finished, not started, or filed under another address.'],
  ][p.why[i]];
}

export default {
  id: 'sheds', icon: 'scaffold', topic: 'buildings',
  question: 'Why is there scaffolding here?', form: 'Every permitted sidewalk shed, why it is up, and for how long', placeZoom: 16.5,
  controls: [
    { id: 'show', type: 'segmented', label: 'Color the sheds by', default: 'why', options: [{ value: 'why', label: 'Why they are up' }, { value: 'age', label: 'How long they have been up' }] },
    { id: 'only', type: 'hidden', default: null },
  ],
  async load(ctx) {
    const d = await ctx.data('sheds'), p = d.points;
    return { ...d, ages: FROM.map((_, k) => p.days.filter(x => ageOf(x) === k).length),
      fc: { type: 'FeatureCollection', features: p.lon.map((x, i) => ({ type: 'Feature', properties: { i, why: p.why[i], age: ageOf(p.days[i]) }, geometry: { type: 'Point', coordinates: [x / 1e5, p.lat[i] / 1e5] } })) } };
  },
  guess: (d, { sheds: s }) => ({ prompt: 'If you lined up all the city’s sidewalk sheds end to end, how far would they reach?', options: ['The length of Manhattan, 13 miles', 'New York to Philadelphia, 80 miles', 'Past Washington, D.C., over 200 miles'], answer: s.miles > 205 ? 2 : s.miles > 50 ? 1 : 0 }),
  finding: (d, { sheds: s }) => `What most people call scaffolding is often a sidewalk shed: a wooden roof that shields people from falling debris. About ${fmt.int(Math.round(s.n / 100) * 100)} have permits, enough to stretch ${fmt.int(s.miles)} miles. ${fmt.pct(100 * s.why[0] / s.n)} are tied to a law that requires regular inspections of tall buildings’ outside walls. The typical shed has been up for ${span(s.days)}, and ${fmt.pct(s.two_years_pct)} have been up for more than two years.`,
  mount(ctx, d) {
    ctx.geojson('sheds', d.fc, { buffer: 64, tolerance: 0 });
    ctx.layer({ id: 'sheds', type: 'circle', source: 'sheds', paint: { 'circle-color': '#888', 'circle-opacity': .9, 'circle-radius': ['interpolate', ['exponential', 1.5], ['zoom'], 9, 1.7, 12, 3.2, 15, 7, 18, 13],
      'circle-stroke-color': ctx.theme === 'dark' ? '#16181b' : '#fff', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 10, .2, 14, 1.2] } });
    ctx.hover(['sheds'], f => { const { i } = f.properties, p = d.points; return { big: `Up for ${span(p.days[i])}`, title: p.addr[i], sub: WHY[p.why[i]] }; }, 4);
  },
  update(ctx, d, s, patch) {
    if (patch?.show && !('only' in patch)) s.only = null;
    const key = s.show === 'age' ? 'age' : 'why';
    ctx.paint('sheds', { 'circle-color': ['match', ['get', key], ...colors(ctx.theme, s).flatMap((c, i) => [i, c]), other[ctx.theme]] });
    ctx.map.setLayoutProperty('sheds', 'circle-sort-key', key === 'age' ? ['get', 'age'] : 0);
    ctx.map.setFilter('sheds', s.only == null ? null : ['==', ['get', key], s.only]);
  },
  answer(ctx, d, place) {
    const p = d.points, all = nearby(d, place.ll, NEAR), n = all.length, first = all[0], around = `${fmt.int(n)} ${n === 1 ? 'shed' : 'sheds'}`;
    if (!first || first[0] > HERE) return { headline: 'No permitted shed at this spot', text: `${first ? `The closest is at ${p.addr[first[1]]}, about ${fmt.int(Math.round(first[0] * 3.281 / 50) * 50)} feet away.` : 'There are none within a quarter mile, either.'} If you see one here, it may be new, or its permit may have expired. You can report it to 311.`, list: first ? [['Within a quarter mile', around]] : [] };
    const i = first[1], [headline, text] = reason(p, i);
    return { headline, text, list: [['Building', p.addr[i]], ['Up for', `${span(p.days[i])}, since ${new Date(Date.parse(d.on + 'T12:00') - p.days[i] * 864e5).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}`],
      p.feet[i] && ['Length', `${fmt.int(p.feet[i])} feet`], p.report[i] && ['Latest facade report', REPORT[p.report[i]]], ['Within a quarter mile', around]].filter(Boolean) };
  },
  legend(ctx, d, s) {
    const c = colors(ctx.theme, s), age = s.show === 'age', n = age ? d.ages : ctx.summary.sheds.why;
    return keys(age ? 'Time since the first permit' : 'Why the shed is up', (age ? AGES : WHY).map((label, i) => ({ label, color: c[i], shape: 'dot', n: fmt.int(n[i]) })), { only: s.only, pick: only => ctx.set({ only }), hint: 'Click a row to see it alone. Each dot is one shed.' });
  },
  chart(ctx, d, s) {
    const c = colors(ctx.theme, s), { sheds: t } = ctx.summary;
    if (s.show !== 'age') return bars('Typical months up, by reason', WHY.map((label, i) => ({ label, set: { only: i }, value: t.why_days[i] / 30.44, color: c[i] })), v => String(Math.round(v)));
    const names = Object.fromEntries(ctx.ntas.features.map(f => [f.properties.nta, f.properties.name]));
    return bars('Neighborhoods with the most sheds up over two years', Object.entries(d.by_nta).sort((a, b) => b[1][2] - a[1][2]).slice(0, 8).map(([k, v]) => ({ label: names[k], value: v[2], color: c[3] })), fmt.int);
  },
  table: (ctx, d) => ({ title: 'Sidewalk sheds by neighborhood', columns: [{ key: 'name', label: 'Neighborhood' }, { key: 'n', label: 'Sheds', fmt: fmt.int }, { key: 'days', label: 'Typical days up', fmt: fmt.int }, { key: 'long', label: 'Up over two years', fmt: fmt.int }, { key: 'boro', label: 'Borough' }],
    rows: ctx.ntas.features.filter(f => d.by_nta[f.properties.nta]).map(({ properties: p }) => ({ name: p.name, boro: p.boro, n: d.by_nta[p.nta][0], days: d.by_nta[p.nta][1], long: d.by_nta[p.nta][2] })) }),
  views: [
    { label: 'Upper East Side, Manhattan', text: 'Old, tall apartment buildings line these avenues, so the facade inspection law brings many sheds.', camera: { center: [-73.961, 40.776], zoom: 14.2 }, state: { show: 'why', only: null } },
    { label: 'Riis and Wald Houses, Manhattan', text: 'Seventeen sheds stand at these two public housing developments, all tied to the facade inspection law.', camera: { center: [-73.975, 40.7235], zoom: 15.3 }, state: { show: 'why', only: null } },
    { label: 'East 9th Street, Manhattan', text: 'The shed at 605 East 9 Street, a former public school, has had a permit for 16 years. No other on the City’s list is older.', camera: { center: [-73.9795, 40.7263], zoom: 16 }, state: { show: 'age', only: null } },
    { label: 'Harlem, Manhattan', text: 'In northern Harlem, the typical shed has been up for about 17 months, compared with 11 citywide.', camera: { center: [-73.943, 40.817], zoom: 13.8 }, state: { show: 'age', only: null } },
  ],
  read: 'Each dot is a building with a sidewalk shed. In 1979, a piece of a building fell and killed a Barnard College student, and the City soon began requiring inspections of tall buildings’ outside walls. If a wall is unsafe, the owner must protect people below until it is fixed, so a shed can stay for years when repairs are delayed. Shed permits now last 90 days, and renewing one takes a report on progress. The City expects to start fining owners for lingering sheds in early 2027.',
  caveats: ['The City labels which sheds fall under the facade inspection law. For the rest, we matched each building’s other active permits, so the reason is a best guess. A building can have several projects at once.', '“No work permit found” does not mean the shed is illegal or unneeded. Some work needs no permit, and some records do not match up.', 'The time counts from the first permit for that shed. If an owner switched to a new permit application, the clock started over, so some sheds have been up longer than shown.', 'Sheds without a permit, or with an expired one, are not on the list. A few on the list may already be down.', 'Dots mark the building, not the exact stretch of sidewalk.'],
  sources: s => [{ name: 'Active sidewalk sheds, Department of Buildings', url: 'https://www.nyc.gov/assets/buildings/html/sidewalk-shed-map.html', when: `Permits active on ${new Date(s.sheds.on + 'T12:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}` }, { name: 'Approved work permits, Department of Buildings', url: 'https://data.cityofnewyork.us/d/rbx6-tga4', when: 'Other work under way at the same buildings' }, { name: 'Facade reports, Department of Buildings', url: 'https://data.cityofnewyork.us/d/xubg-57si', when: 'Latest report since 2020' }, { name: 'History of the facade inspection law, Department of Buildings', url: 'https://www.nyc.gov/site/buildings/dob/pr-facade-local-law-11-insp.page' }, { name: 'New shed rules, Mayor’s Office', url: 'https://www.nyc.gov/mayors-office/news/2026/08/mamdani-administration-taking-down-sidewalk-sheds-and-improving-', when: 'August 2026' }],
};
