import { categories, noData } from '../core/colors.js';
import { fmt, metres } from '../core/util.js';
import { bubbles, keys } from '../core/legend.js';
import { bars } from '../core/charts.js';

/** One color for each kind of housing, in the order the data numbers them. Checked for color blindness in tests/unit.mjs. */
export const colors = {
  light: ['#257de0', '#6f2f9a', '#e8b400', '#e0561b', '#00a07f'],
  dark: ['#4a9cf0', '#a845b8', '#e8c13a', '#e76624', '#2fc49a'],
};
const NYCHA = 0, PACT = 1, OTHER = 4, TAX = 5;
const KINDS = ['Public housing (NYCHA)', 'Former public housing, privately run', 'Mitchell-Lama', 'Federal rent help (Section 8)', 'Other income-limited housing', 'Tax break only'];
const MEANS = ['Run by the New York City Housing Authority', 'Public housing that NYCHA has turned over to private managers', 'Rentals and co-ops for middle-income New Yorkers', 'Privately owned, with federal help that keeps rents to a share of income', 'Income limits on some or all homes', 'A tax break that can limit rent increases. Most have no income limits'];
export const BANDS = [['extremely_low', 'Extremely low', 0, 30], ['very_low', 'Very low', 30, 50], ['low', 'Low', 50, 80], ['moderate', 'Moderate', 80, 120], ['middle', 'Middle', 120, 165]];
const MEDIAN = 152700;                                     // 2026 area median income for a family of three, in dollars
/** The income range of a band, for a family of three, rounded to the nearest thousand. */
export const range = ([, , from, to]) => { const k = p => `$${fmt.int(MEDIAN * p / 1e5)},000`; return from ? `${k(from)} to ${k(to)}` : `up to ${k(to)}`; };
const per = [[9, .2], [12, .42], [16, 1.3]], least = [[9, .8], [12, 1.7], [16, 4.5]];     // pixels of radius for each square root of homes, by zoom, and the smallest circle
const at = (stops, z) => { const i = stops.findIndex(s => z <= s[0]); if (i === 0) return stops[0][1]; if (i < 0) return stops.at(-1)[1]; const [a, b] = [stops[i - 1], stops[i]]; return a[1] + (b[1] - a[1]) * (z - a[0]) / (b[0] - a[0]); };
const homes = n => `${fmt.int(n)} ${n === 1 ? 'home' : 'homes'}`, HALF = 805, about = n => n >= 1000 ? fmt.int(Math.round(n / 100) * 100) : fmt.int(n);
const list = a => a.length < 3 ? a.join(' and ') : `${a.slice(0, -1).join(', ')}, and ${a.at(-1)}`;
const fill = c => ['match', ['get', 'k'], ...c.slice(0, -1).flatMap((v, i) => [i, v]), c.at(-1)];
const radius = by => ['interpolate', ['linear'], ['zoom'], ...per.flatMap(([z, k], i) => [z, ['max', least[i][1], ['*', k, ['sqrt', ['get', by]]]]])];

/** What is known about one lot, in a sentence or two. */
function lot(d, i) {
  const p = d.p, [n, h, k, some] = ['n', 'h', 'k', 'f'].map(c => p[c][i]), built = p.b[i] ? `Built in ${p.b[i]}. ` : '', why = d.programs[p.p[i]];
  const size = !h ? 'Many buildings share this one tax lot, so the number of homes with limits is not known' : k === TAX ? homes(h) : some ? `${homes(h)}, of which some have income limits` : n < h ? `${homes(n)} with income limits, of ${fmt.int(h)}` : homes(h);
  return `${KINDS[k]}. ${size}. ${built}${why.length && k !== PACT ? `Listed for ${list(why)}.` : ''}`.trim();
}
const estate = v => `Public housing (NYCHA)${v.old ? ', for older residents' : ''}. ${fmt.int(v.n)} apartments${v.people ? ` and about ${about(v.people)} residents` : ''}. Opened in ${v.b}.`;
const name = (d, i) => d.names[i][0] || d.names[i][1];
const nychaName = v => /\d|Houses|Homes|Rehab|Plaza|Tower|Gardens|Apartments|Addition|Manor|Village/.test(v.name) ? v.name : `${v.name} Houses`;
const sum = a => a.reduce((x, y) => x + y, 0);

export default {
  id: 'affordable', icon: 'house-key', topic: 'people',
  question: 'Where is the city’s affordable housing?', form: 'Public housing, Mitchell-Lama, Section 8, and other homes with income limits', placeZoom: 14,
  controls: [
    { id: 'show', type: 'segmented', label: 'Show', default: 'kind', options: [{ value: 'kind', label: 'All of it, by kind' }, { value: 'plan', label: 'Added or saved since 2014' }] },
    { id: 'income', type: 'select', label: 'For households with', default: 'all', when: s => s.show === 'plan', options: [{ value: 'all', label: 'Any income' }, ...BANDS.map(b => ({ value: b[0], label: `${b[1]} income` }))] },
    { id: 'tax', type: 'toggle', label: 'Also show buildings with only a tax break', default: false, when: s => s.show === 'kind' },
    { id: 'only', type: 'hidden', default: null },
  ],
  load: ctx => ctx.data('affordable'),
  guess: (d, { affordable: a }) => ({ prompt: 'What share of New York City’s homes are public housing, or have rents or prices tied to income by a government program?', min: 0, max: 100, step: 1, start: 50, close: 5, answer: Math.round(a.pct), fmt: v => `${v}%` }),
  finding: (d, { affordable: a }) => `About ${fmt.pct(a.pct)} of the city’s homes are public housing or have limits tied to income. NYCHA runs ${fmt.int(Math.round(a.homes[NYCHA] / 1000) * 1000)} of them, home to about ${fmt.int(Math.round(a.nycha_people / 10000) * 10000)} people. They are not spread evenly: they are more than a third of the homes in the Bronx, and about ${fmt.pct(100 * a.per_boro.Queens)} in Queens. Since 2014 the City has counted ${fmt.int(Math.round(a.plan / 1000) * 1000)} affordable homes, but ${fmt.pct(100 * (1 - a.plan_new / a.plan))} of those were existing homes it helped preserve, not new ones.`,
  mount(ctx, d) {
    const t = ctx.theme, dark = t === 'dark', edge = dark ? '#16181b' : '#fff', ink = dark ? '#fff' : '#17181a', c = [...colors[t], noData[t]], p = d.p, H = d.plan;
    const fc = features => ({ type: 'FeatureCollection', features }), point = (x, y, properties) => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: [x, y] } });
    ctx.geojson('aff-grounds', d.grounds);
    ctx.layer({ id: 'aff-grounds', type: 'fill', source: 'aff-grounds', paint: { 'fill-color': c[NYCHA], 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 11, .3, 14, .55] } }, 'roads');
    ctx.geojson('aff-homes', fc([...p.x.map((x, i) => point(x / 1e5, p.y[i] / 1e5, { i, k: p.k[i], h: p.n[i] || 200 })), ...d.nycha.map((v, i) => point(...v.ll, { i, k: NYCHA, h: v.n }))]), { buffer: 64, tolerance: 0 });
    const dot = { 'circle-opacity': .82, 'circle-stroke-color': edge, 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9, .2, 14, 1] };
    ctx.layer({ id: 'aff-homes', type: 'circle', source: 'aff-homes', layout: { 'circle-sort-key': ['-', 0, ['get', 'h']] }, paint: { ...dot, 'circle-radius': radius('h'), 'circle-color': fill(c) } });
    ctx.geojson('aff-plan', fc(H.x.map((x, i) => point(x / 1e5, H.y[i] / 1e5, { i, new: H.new[i], all: H.n[i], ...Object.fromEntries(BANDS.map(b => [b[0], H[b[0]][i]])) }))), { buffer: 64, tolerance: 0 });
    ctx.layer({ id: 'aff-plan', type: 'circle', source: 'aff-plan', layout: { 'circle-sort-key': ['-', 0, ['get', 'all']] }, paint: { ...dot, 'circle-radius': radius('all'), 'circle-color': ['case', ['==', ['get', 'new'], 1], categories[t][1], categories[t][0]] } });
    ctx.geojson('aff-names', fc(d.nycha.map((v, i) => point(...v.ll, { t: nychaName(v), h: v.n, k: NYCHA }))));
    ctx.layer({ id: 'aff-names', type: 'symbol', source: 'aff-names', minzoom: 13, layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Bold'], 'text-size': 11.5, 'text-max-width': 8, 'symbol-sort-key': ['-', 0, ['get', 'h']] }, paint: { 'text-color': ink, 'text-halo-color': edge, 'text-halo-width': 1.6 } }, 'top');
    ctx.sizeLegendFollowsZoom();
    ctx.hover(['aff-homes', 'aff-plan', 'aff-grounds'], f => {
      const { i, k } = f.properties;
      if (f.layer.id === 'aff-plan') { const by = BANDS.filter(b => H[b[0]][i]).map(b => `${fmt.int(H[b[0]][i])} for ${b[1].toLowerCase()} incomes`); return { big: `${fmt.int(H.n[i])} affordable ${H.n[i] === 1 ? 'home' : 'homes'}`, title: H.addr[i], sub: `${H.new[i] ? 'New building' : 'Existing homes preserved'}, begun in ${H.y0[i]}${H.done[i] ? ' and finished' : ', not finished'}. ${H.t[i] > H.n[i] ? `The building has ${homes(H.t[i])} in all. ` : ''}${by.length ? `${by.join(', ')}.` : ''}`.trim() }; }
      if (f.layer.id === 'aff-grounds' || k === NYCHA) return { title: nychaName(d.nycha[i]), sub: estate(d.nycha[i]) };
      return { title: name(d, i), sub: lot(d, i) };
    }, 3);
  },
  update(ctx, d, s, patch) {
    if (patch?.show && !('only' in patch)) s.only = null;          // a step in one key means nothing in the other
    if (s.only === TAX && !s.tax) s.only = null;
    const show = (id, v) => ctx.map.setLayoutProperty(id, 'visibility', v ? 'visible' : 'none'), kind = s.show === 'kind', by = s.income === 'all' ? 'all' : s.income;
    show('aff-homes', kind); show('aff-plan', !kind);
    for (const id of ['aff-grounds', 'aff-names']) show(id, kind && (s.only == null || s.only === NYCHA));
    if (kind) return ctx.map.setFilter('aff-homes', s.only != null ? ['==', ['get', 'k'], s.only] : s.tax ? null : ['!=', ['get', 'k'], TAX]);
    ctx.map.setFilter('aff-plan', ['all', ['>', ['get', by], 0], ...(s.only == null ? [] : [['==', ['get', 'new'], s.only === 0 ? 1 : 0]])]);
    ctx.paint('aff-plan', { 'circle-radius': radius(by) });
  },
  answer(ctx, d, place, s) {
    const n = Array(6).fill(0), near = [], add = (label, sub, k, h, ll) => { const m = metres(place.ll, ll); if (k !== TAX && m <= HALF) { n[k] += h; near.push([label, sub, h]); } };
    d.p.x.forEach((x, i) => add(name(d, i), KINDS[d.p.k[i]], d.p.k[i], d.p.n[i], [x / 1e5, d.p.y[i] / 1e5]));
    d.nycha.forEach(v => add(nychaName(v), KINDS[NYCHA], NYCHA, v.n, v.ll));
    const total = sum(n), a = d.areas[place.nta?.properties.nta], share = a && 100 * sum(a.slice(0, 5)) / a[6];
    const area = a ? `In ${place.nta.properties.name}, ${share < 1 ? 'less than 1%' : `about ${fmt.pct(share)}`} of homes are public housing or have limits tied to income, compared with ${fmt.pct(ctx.summary.affordable.pct)} citywide. ` : '';
    return { headline: total ? `About ${about(total)} affordable homes within half a mile` : 'No affordable homes listed within half a mile', text: `${area}${total ? 'The largest nearby:' : ''}`.trim(),
      list: [...near.sort((x, y) => y[2] - x[2]).slice(0, 4).map(([label, sub, h]) => [label, h ? `${sub}, ${homes(h)}` : sub]), ['Apply for an apartment', 'NYC Housing Connect', 'https://housingconnect.nyc.gov/']] };
  },
  legend(ctx, d, s) {
    const t = ctx.theme, a = ctx.summary.affordable, z = ctx.map.getZoom(), size = n => 2 * Math.max(at(least, z), at(per, z) * Math.sqrt(n)), pick = only => ctx.set({ only });
    const circles = bubbles('Homes in one place', [20, 200, 1000, 3000].map(n => ({ px: Math.round(size(n)), label: fmt.int(n) })));
    if (s.show === 'plan') {
      const H = d.plan, by = s.income === 'all' ? H.n : H[s.income], n = v => sum(by.filter((_, i) => H.new[i] === v)), band = BANDS.find(b => b[0] === s.income);
      return [keys('Affordable homes in the City’s housing plans', [{ label: 'New construction', color: categories[t][1], shape: 'dot', n: fmt.int(n(1)) }, { label: 'Existing homes, preserved', color: categories[t][0], shape: 'dot', n: fmt.int(n(0)) }], { only: s.only, pick, hint: band ? `${band[1]} income is ${range(band)} a year for a family of three in 2026.` : 'Click one to see it alone. Preserved homes got repairs or money in return for keeping rents down.' }), circles];
    }
    const items = KINDS.slice(0, s.tax ? 6 : 5).map((label, i) => ({ label, color: [...colors[t], noData[t]][i], shape: 'dot', n: fmt.int(a.homes[i]) }));
    return [keys('Kind of housing, and homes', items, { only: s.only, pick, hint: s.only == null ? 'Click one to see it alone, and what it means.' : `${MEANS[s.only]}.` }), circles];
  },
  chart(ctx, d, s) {
    const a = ctx.summary.affordable;
    if (s.show === 'plan') return bars('Affordable homes since 2014, by yearly income for a family of three', BANDS.map((b, i) => ({ set: { income: b[0] }, label: `${b[1]}: ${range(b)}`, value: a.bands[i] })), fmt.int);
    return bars('Share of homes that are public or have income limits', Object.entries(a.per_boro).sort((x, y) => y[1] - x[1]).map(([label, v]) => ({ label, value: 100 * v })), fmt.pct);
  },
  table: (ctx, d) => ({ title: 'Affordable homes by neighborhood', columns: [{ key: 'name', label: 'Neighborhood' }, { key: 'pct', label: 'Share of homes', fmt: fmt.pct }, ...KINDS.slice(0, 5).map((label, i) => ({ key: `k${i}`, label, fmt: fmt.int }))],
    rows: ctx.ntas.features.filter(f => d.areas[f.properties.nta]).map(f => { const a = d.areas[f.properties.nta]; return { name: f.properties.name, pct: 100 * sum(a.slice(0, 5)) / a[6], ...Object.fromEntries(a.slice(0, 5).map((v, i) => [`k${i}`, v])) }; }) }),
  findLabel: 'Find a development or address',
  find(d, text) {
    const q = text.toLowerCase(), hits = d.nycha.filter(v => nychaName(v).toLowerCase().includes(q)).sort((a, b) => b.n - a.n).map(v => ({ name: nychaName(v), sub: `${KINDS[NYCHA]}, ${homes(v.n)}`, ll: v.ll })), seen = new Set();
    d.names.forEach(([title], i) => { if (title && title.toLowerCase().includes(q) && !seen.has(title)) { seen.add(title); hits.push({ name: title, sub: KINDS[d.p.k[i]], ll: [d.p.x[i] / 1e5, d.p.y[i] / 1e5] }); } });
    return hits.slice(0, 6);
  },
  views: [
    { label: 'Queensbridge, Queens', text: 'Queensbridge North and South make up the largest public housing development in the country, with more than 3,100 apartments.', camera: { center: [-73.944, 40.755], zoom: 14.6 }, state: { show: 'kind', only: null } },
    { label: 'Co-op City, the Bronx', text: 'More than 15,000 homes, all Mitchell-Lama co-ops. Residents buy shares at a limited price and sell them back when they leave.', camera: { center: [-73.829, 40.873], zoom: 13.7 }, state: { show: 'kind', only: null } },
    { label: 'The Lower East Side waterfront', text: 'Public housing lines much of the East River between the Brooklyn Bridge and 13th Street. The gap near the Williamsburg Bridge is mostly housing co-ops.', camera: { center: [-73.98, 40.716], zoom: 13.6 }, state: { show: 'kind', only: 0 } },
    { label: 'The South Bronx', text: 'In Melrose, Morrisania, and Mott Haven, more than six in ten homes are public housing or have income limits.', camera: { center: [-73.912, 40.822], zoom: 13.4 }, state: { show: 'kind', only: null } },
    { label: 'Stuyvesant Town, Manhattan', text: 'In 2015 the City made a deal to keep 5,000 of the complex’s 11,000 or so apartments affordable. It counts them as preserved.', camera: { center: [-73.977, 40.732], zoom: 14.7 }, state: { show: 'plan', income: 'all', only: null } },
    { label: 'New homes for the lowest incomes', text: 'New buildings with homes for families making under about $46,000 are mostly in the Bronx, eastern Brooklyn, and the Rockaways. Few are in Manhattan or Staten Island.', camera: { center: [-73.92, 40.75], zoom: 10.6 }, state: { show: 'plan', income: 'extremely_low', only: 0 } },
  ],
  read: 'Each circle is a property, sized by how many affordable homes it has and colored by the main program behind it. Shaded blue areas are NYCHA grounds. Switch to “Added or saved since 2014” to see what the City counts toward its housing plans, by income. Search for an address to see what is nearby.',
  caveats: [
    '“Affordable” here means public housing, or a home with income limits or rents set by a government program. It does not mean the rent is low for everyone. Some of these homes are for families of three making up to about $252,000.',
    'Rent-stabilized apartments are not shown as a group. There were about 997,000 in 2023, far more than all of these together, but no public list says which apartments they are. Many homes on this map are also rent stabilized.',
    'Each property gets one color, even if several programs help pay for it. The order is NYCHA, former NYCHA, Mitchell-Lama, Section 8, then everything else.',
    'Where the City says how many homes have income limits, circles show that number. For about 330 mixed buildings it does not, so circles show every home there. In Mitchell-Lama and Section 8 buildings, all homes are counted, though a few may have no limits. One tax lot covers most of Roosevelt Island, so its homes are left out of the totals.',
    'The list of subsidized properties covers buildings with five or more homes and a program still in force. Smaller ones appear only if the City’s plans since 2014 counted them. Programs end, and new ones start, so check with the building.',
    'Buildings with only a 421-a or J-51 tax break are hidden at first. Many are market-rate apartments, condos, or co-ops, and they are not in the share of affordable homes.',
    'Families can also use a Section 8 or City voucher in ordinary apartments. Those homes are not on any map, and neither are homeless shelters or many homes with support services, whose addresses are kept private.',
    'The City’s plans count a home when its financing closes, so some are not built yet. It hides the addresses of about 1,950 homeowners it helped. A building helped twice can appear twice.',
    'NYCHA apartments and residents are from January 2025, and count only authorized residents. Developments turned over to private managers come from other lists, and a few may be missing or out of date.',
  ],
  sources: () => [
    { name: 'Affordable Housing Production by Building, Department of Housing Preservation and Development', url: 'https://data.cityofnewyork.us/d/hg8x-zxpr', when: 'January 2014 to June 2026' },
    { name: 'NYCHA public housing developments', url: 'https://data.cityofnewyork.us/d/phvi-damg', when: 'Updated December 2026' },
    { name: 'NYCHA development data book', url: 'https://data.cityofnewyork.us/d/evjd-dqpz', when: 'January 2025. Apartments and residents' },
    { name: 'NYU Furman Center’s CoreData.nyc, Subsidized Housing Database', url: 'https://furmancenter.org/coredata/userguide/data-downloads', when: 'May 2026. Mitchell-Lama, Section 8, tax credits, and other programs' },
    { name: 'Area median income, Department of Housing Preservation and Development', url: 'https://www.nyc.gov/site/hpd/services-and-information/area-median-income.page', when: '2026' },
    { name: 'New York City Housing and Vacancy Survey', url: 'https://www.nyc.gov/assets/hpd/downloads/pdfs/about/2023-nychvs-selected-initial-findings.pdf', when: '2023. Number of rent-stabilized homes' },
    { name: 'PLUTO, Department of City Planning', url: 'https://data.cityofnewyork.us/d/64uk-42ks', when: 'Number of homes in each neighborhood' },
    { name: 'Starrett City, Wikipedia', url: 'https://en.wikipedia.org/wiki/Starrett_City', when: 'Number of apartments, which tax records overcount' },
  ],
};
