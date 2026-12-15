import { ramps } from '../../core/colors.js';
import { keys, ramp } from '../../core/legend.js';
import { lines } from '../../core/charts.js';
import { h, fmt } from '../../core/util.js';
import { mountAreas, isolate } from '../areas.js';
import { PLAN, planPage } from './shared.js';

// Classes run from low to high, as shaded in the report. `say` puts one class in words.
const fifth = w => i => `${['Lowest', 'Second lowest', 'Middle', 'Second highest', 'Highest'][i]} fifth for ${w}`;
const measures = [
  { id: 'tier', label: 'Priority tier', n: 3, page: 82, ends: ['Tier 3', 'Tier 1, first in line'], say: i => `Tier ${3 - i}`, note: 'The tier combines four things: how many people and jobs an area has, how vulnerable its residents are, how little the City has spent there, and how many people are hurt on its streets.' },
  { id: 'inhouse', label: 'Street redesigns, past 15 years', n: 5, page: 85, ends: ['More investment', 'Less investment'], say: i => ['Most', 'More than most', 'Middle', 'Less than most', 'Least'][i] + ' investment', note: 'In-house projects: paint, islands, signals, and bike lanes. Deeper color means less was spent.' },
  { id: 'capital', label: 'Major construction, past 15 years', n: 5, page: 85, ends: ['More investment', 'Less investment'], say: i => ['Most', 'More than most', 'Middle', 'Less than most', 'Least'][i] + ' investment', note: 'Capital projects: full rebuilding of streets, sidewalks, and drains. Deeper color means less was spent.' },
  { id: 'gain', label: 'More projects since 2022', n: 6, page: 84, ends: ['Little or none', 'Biggest increase'], say: i => i ? ['Smallest', 'Small', 'Medium', 'Large', 'Biggest'][i - 1] + ' increase in projects' : 'Little or no increase in projects', note: 'Where the number of street projects grew between 2022 and 2026.' },
  { id: 'density', label: 'People per square mile', n: 5, page: 86, ends: ['Fewer', 'More'], say: fifth('people per square mile'), real: p => `${fmt.int(p.density)} per square mile`, note: 'The report titles this “Population”, but its shading follows people per square mile, not the number of people.' },
  { id: 'lowincome', label: 'Low-income residents', n: 5, page: 86, ends: ['Lower share', 'Higher share'], say: fifth('low-income residents'), real: (p, a) => `${a.poverty}% below the poverty line`, note: 'The report does not define low income. Its shading closely follows the share below the federal poverty line.' },
  { id: 'nonwhite', label: 'People of color', n: 5, page: 87, ends: ['Lower share', 'Higher share'], say: fifth('people of color'), real: p => `${fmt.pct(100 - p.race[1])} people of color`, note: 'Everyone except people who are white and not Hispanic.' },
];
const get = id => measures.find(m => m.id === id);
const shades = (t, n) => ({ 3: [0, 2, 4], 5: [0, 1, 2, 3, 5], 6: [0, 1, 2, 3, 4, 5] })[n].map(i => ramps.amber[t][i]);
export default {
  id: 'priority', bullet: '6', topic: 'streets-plan',
  question: 'Which neighborhoods come first?', form: 'Priority tiers and what is behind them',
  controls: [{ id: 'm', type: 'select', label: 'Show', default: 'tier', options: measures.map(m => ({ value: m.id, label: m.label })) }, { id: 'only', type: 'hidden', default: null }],
  load: async ctx => ({ ...await ctx.data('plan_areas'), facts: await ctx.data('plan_facts') }),
  guess: () => ({ prompt: 'The plan ranks every neighborhood by need and puts a third in each of three tiers. At least how much of the street work must go to the top two?', min: 10, max: 100, step: 5, start: 50, close: 5, answer: 80, fmt: v => `${v}%` }),
  finding: () => 'At least 80% of street project miles must go to Tiers 1 and 2. About 3.35 million people live in Tier 1, and on average 25% of residents there have low incomes. In Tier 3 it is 9%.',
  mount(ctx, d) {
    mountAreas(ctx, '#888');
    ctx.geojson('nycha', d.nycha);
    ctx.layer({ id: 'nycha', type: 'fill', source: 'nycha', paint: { 'fill-color': ctx.theme === 'dark' ? '#fff' : '#17181a', 'fill-opacity': .8 } });
    ctx.hover(['areas', 'areas-none'], f => { const p = f.properties, a = d.areas[p.nta], m = get(ctx.state.m); return a ? { big: m.say(a[m.id]), title: p.name, sub: m.real && p.ok ? `Census estimate: ${m.real(p.race && typeof p.race === 'string' ? { ...p, race: JSON.parse(p.race) } : p, a)}` : '' } : { title: p.name, sub: 'Not rated in the plan' }; });
  },
  update(ctx, d, s, patch) {
    if (patch?.m) s.only = null;
    const m = get(s.m), c = shades(ctx.theme, m.n), v = ['match', ['get', 'nta'], ...Object.entries(d.areas).flatMap(([k, a]) => [k, a[m.id]]), 0];
    ctx.paint('areas', { 'fill-color': ['match', v, ...c.slice(0, -1).flatMap((x, i) => [i, x]), c.at(-1)], 'fill-opacity': isolate(v, s.only) });
    ctx.map.setLayoutProperty('nycha', 'visibility', s.m === 'tier' ? 'visible' : 'none');
  },
  answer(ctx, d, place, s) {
    const p = place.nta?.properties, a = d.areas[p?.nta]; if (!a) return null;
    return s.m === 'tier' ? { headline: `Tier ${3 - a.tier}`, text: `${['Last in line for street projects.', 'Second in line. Tiers 1 and 2 get at least 80% of project miles.', 'First in line for street projects.'][a.tier]}` } : { headline: get(s.m).say(a[s.m]), text: `This neighborhood is in Tier ${3 - a.tier}.` };
  },
  legend(ctx, d, s) {
    const m = get(s.m);
    return [ramp(m.label, shades(ctx.theme, m.n), null, { only: s.only, pick: only => ctx.set({ only }), ends: m.ends, names: Array.from({ length: m.n }, (_, i) => m.say(i)) }),
      s.m === 'tier' && keys(null, [{ label: 'Public housing (NYCHA)', color: 'var(--ink)' }]), h('p', { class: 'hint' }, m.note)].filter(Boolean);
  },
  chart(ctx, d, s) {
    if (s.m !== 'tier') return null;
    const k = d.facts.ksi, t = d.facts.tiers;
    return [lines('People killed or severely injured, per 1,000 residents', k.years, [{ label: 'Tier 1', values: k.tier1, color: 'var(--mark-2)' }, { label: 'Whole city', values: k.city, color: 'var(--mark)' }], v => v.toFixed(2)),
      h('div', { class: 'chart' }, h('div', { class: 't' }, 'Who lives in each tier'), h('table', { class: 'mini' }, h('thead', {}, h('tr', {}, h('th', {}, h('span', { class: 'sr' }, 'Measure')), [1, 2, 3].map(i => h('th', { class: 'num' }, `Tier ${i}`)))), h('tbody', {}, t.rows.map(([n, ...v]) => h('tr', {}, h('th', { scope: 'row' }, n), v.map(x => h('td', { class: 'num' }, x)))))))];
  },
  table: (ctx, d) => ({ title: 'How the plan rates each neighborhood', columns: [{ key: 'name', label: 'Neighborhood' }, { key: 'boro', label: 'Borough' }, { key: 'tier', label: 'Tier', fmt: String }, ...measures.slice(1).map(m => ({ key: m.id, label: m.label }))],
    rows: ctx.ntas.features.filter(f => d.areas[f.properties.nta]).map(f => { const a = d.areas[f.properties.nta]; return { name: f.properties.name, boro: f.properties.boro, tier: 3 - a.tier, ...Object.fromEntries(measures.slice(1).map(m => [m.id, m.say(a[m.id]).replace(/ (fifth for|investment|increase in projects).*/, '')])) }; }) }),
  views: [
    { label: 'Tier 1 in the Bronx and Upper Manhattan', text: 'In the Bronx, 27 of 37 rated neighborhoods are in Tier 1.', camera: { center: [-73.915, 40.84], zoom: 11.5 }, state: { m: 'tier' } },
    { label: 'Where past redesigns skipped', text: 'Much of Staten Island, southern Brooklyn, and eastern Queens saw the least street work.', camera: { center: [-73.95, 40.65], zoom: 9.9 }, state: { m: 'inhouse' } },
  ],
  read: 'Deeper color in light mode, or brighter in dark mode, means more need or a higher rank. Use the menu to see the pieces behind the tiers. Tier 1 comes first. Each tier holds a third of the city’s neighborhoods.',
  caveats: ['The report shades these maps without printing numbers. Where the Census Bureau has a matching figure, it is shown when you point at a neighborhood.', 'The report names the four ingredients of the tiers but not how much each one counts.', 'One tier covers a whole neighborhood, which can hide blocks with very different needs.', 'Yearly values in the line chart were read off the printed chart, so the last digit is approximate.'],
  sources: s => [planPage('82 to 87'), { ...PLAN, when: 'Page 83. Deaths and severe injuries by year. Page 82. Who lives in each tier.' }, { name: 'American Community Survey, via Census Reporter', url: 'https://censusreporter.org/', when: s.acs }, { name: 'NYCHA Public Housing Developments', url: 'https://data.cityofnewyork.us/d/phvi-damg' }],
};
export { measures };
