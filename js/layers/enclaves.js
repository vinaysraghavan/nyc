import { categories, other, ramps } from '../core/colors.js';
import { contains, fmt, h, metres } from '../core/util.js';
import { keys, ramp } from '../core/legend.js';
import { bars } from '../core/charts.js';

const REGIONS = ['Asia', 'Latin America', 'Black America, the Caribbean, and Africa', 'Europe and the Middle East'];
/** The menu, by region. A test checks these against the data. */
const GROUPS = [
  'Bangladeshi, Burmese, Chinese, Filipino, Indian, Indonesian, Japanese, Korean, Nepali, Pakistani, Sri Lankan, Thai, Uzbek, Vietnamese',
  'Brazilian, Colombian, Cuban, Dominican, Ecuadorian, Guatemalan, Honduran, Mexican, Peruvian, Puerto Rican, Salvadoran, Spanish, Venezuelan',
  'African American, Barbadian, Ghanaian, Guyanese, Haitian, Jamaican, Nigerian, Trinidadian, West African',
  'Albanian, Arab, Egyptian, Georgian, German, Greek, Hungarian, Irish, Israeli, Italian, Polish, Russian, Turkish, Ukrainian, Yemeni, Yiddish-speaking',
];
/** The well-known names, by how far the group's share near there is above its share of the city. */
const FITS = [['At least twice the group’s share of the city', t => categories[t][0]], ['Less than twice its share of the city', t => categories[t][1]], ['The community faded long ago', t => other[t]]];
const fit = p => p.from === 'past' ? 2 : p.times >= 2 ? 0 : 1;
const plain = t => t.toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, '');
const pct = v => v < 1 ? 'under 1%' : `${Math.round(v)}%`;
const list = a => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')}${a.length > 2 ? ',' : ''} and ${a.at(-1)}`;
/** City Planning's area names join several places with hyphens. The first two are enough to recognize one. */
const area = e => list(e.where.slice(0, 2).map(w => w.replace(/ \((North|South|East|West|Central)\)/g, '').split('-')[0]).filter((w, i, a) => a.indexOf(w) === i));
const picked = (d, s) => d.groups.findIndex(g => g.name === s.group);
/** Four steps for one group, set by where it is most concentrated, so a small group shows as clearly as a large one. */
const steps = (d, g) => {
  const v = d.tracts.features.map(f => f.properties[`g${g}`] || 0).sort((a, b) => a - b), top = v[Math.floor(v.length * .99)];
  return [.12, .3, .55, .8].map(x => x * top).map(x => x < 2 ? Math.max(.5, Math.round(x * 2) / 2) : Math.round(x)).filter((x, i, a) => !i || x > a[i - 1]);
};
const shades = (t, n) => ramps.amber[t].slice(0, n + 1);
/** The groups that stand out in one tract, largest first. */
const here = (d, p) => d.groups.map((g, i) => ({ ...g, share: p[`g${i}`] || 0 })).filter(g => g.share >= 3 && g.share >= Math.min(2 * g.city, g.city + 12)).sort((a, b) => b.share - a.share);

export default {
  id: 'enclaves', icon: 'globe', topic: 'people',
  question: 'Where are the city’s ethnic enclaves?', form: 'Chinatowns, Little Haiti, Borough Park, and more', placeZoom: 13.5,
  controls: [
    { id: 'show', type: 'segmented', label: 'Show', default: 'now', options: [{ value: 'now', label: 'Who lives here now' }, { value: 'names', label: 'Well-known names' }] },
    { id: 'group', type: 'select', label: 'Group', default: 'all', options: [{ value: 'all', label: 'All groups' }, ...GROUPS.flatMap((names, r) => names.split(', ').map(value => ({ value, label: value, group: REGIONS[r] })))] },
    { id: 'only', type: 'hidden', default: null },
  ],
  load: ctx => ctx.data('enclaves'),
  findLabel: 'Find an address or enclave',
  /** Well-known names, for the search box. */
  find: (d, q) => d.named.filter(p => plain(`${p.name} ${d.groups[p.g].name}`).includes(plain(q))).slice(0, 5).map(p => ({ name: p.name, sub: `${d.groups[p.g].name} enclave`, ll: p.ll })),
  guess: (d, { enclaves: e }) => ({ prompt: `About ${e.italian_city}% of New Yorkers have Italian ancestry. What is the share around Manhattan’s Little Italy?`, min: 0, max: 60, step: 1, start: 30, answer: e.little_italy, close: 4, fmt: v => `${v}%` }),
  finding: (d, { enclaves: e }) => {
    const top = d.each.filter(x => d.groups[x.g].name === 'Italian')[0];
    return `Manhattan’s Little Italy is now about ${e.little_italy}% Italian, ${e.little_italy === e.italian_city ? 'the same as the city as a whole' : `and the city is ${e.italian_city}%`}. The largest Italian community now covers much of Staten Island. About ${fmt.int(top.n)} people there, ${top.share}% of residents, have Italian ancestry. But most names still fit. Leaving out five that faded long ago, the group’s share is at least twice its share of the city in ${fmt.int(e.still)} of ${fmt.int(e.named)} well-known enclaves.`;
  },
  mount(ctx, d) {
    const t = ctx.theme, dark = t === 'dark', edge = dark ? '#16181b' : '#fff', ink = dark ? '#eef1f4' : '#26292d';
    const poly = (list, extra) => ({ type: 'FeatureCollection', features: list.map((e, i) => ({ type: 'Feature', properties: { i, g: e.g, r: d.groups[e.g].region, s: e.share, ...extra(e) }, geometry: e.shape })) });
    const point = (list, f) => ({ type: 'FeatureCollection', features: list.map((e, i) => ({ type: 'Feature', properties: { i, g: e.g, r: d.groups[e.g].region, ...f(e) }, geometry: { type: 'Point', coordinates: e.ll } })) });
    ctx.geojson('tracts', d.tracts);
    ctx.geojson('enclaves', poly(d.main, () => ({}))); ctx.geojson('enclave-each', poly(d.each, () => ({})));
    ctx.geojson('enclave-labels', point(d.main, e => ({ t: d.groups[e.g].name, n: e.n })));
    ctx.geojson('enclave-each-labels', point(d.each, e => ({ t: `${area(e)}\n${e.share}%`, n: e.n })));
    ctx.geojson('enclave-names', point(d.named, p => ({ t: p.name, f: fit(p) })));
    ctx.layer({ id: 'tracts', type: 'fill', source: 'tracts', paint: { 'fill-color': '#888', 'fill-opacity': 0 } }, 'roads');
    const hue = ['match', ['get', 'r'], ...[1, 2, 3].flatMap(r => [r, categories[t][r]]), categories[t][0]];
    ctx.layer({ id: 'enclaves', type: 'fill', source: 'enclaves', paint: { 'fill-color': hue, 'fill-opacity': ['interpolate', ['linear'], ['get', 's'], 8, .32, 45, .78] } }, 'roads');
    ctx.layer({ id: 'enclave-edges', type: 'line', source: 'enclaves', paint: { 'line-color': edge, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, .8, 14, 2] } });
    ctx.layer({ id: 'enclave-each', type: 'line', source: 'enclave-each', paint: { 'line-color': ink, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1, 14, 2.2] } });
    const text = { 'text-font': ['Noto Sans Regular'], 'text-max-width': 8 }, halo = { 'text-color': ink, 'text-halo-color': edge, 'text-halo-width': 1.6 };
    for (const id of ['enclave-labels', 'enclave-each-labels']) ctx.layer({ id, type: 'symbol', source: id, layout: { ...text, 'text-field': ['get', 't'], 'symbol-sort-key': ['-', 0, ['get', 'n']], 'text-padding': 3,
      'text-size': ['interpolate', ['linear'], ['zoom'], 9, 10.5, 13, 14] }, paint: halo }, 'top');
    ctx.layer({ id: 'enclave-dots', type: 'circle', source: 'enclave-names', paint: { 'circle-color': ['match', ['get', 'f'], 1, FITS[1][1](t), 2, FITS[2][1](t), FITS[0][1](t)], 'circle-stroke-color': edge,
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 4, 14, 8], 'circle-stroke-width': 1.4 } });
    ctx.layer({ id: 'enclave-names', type: 'symbol', source: 'enclave-names', layout: { ...text, 'text-field': ['get', 't'], 'text-size': ['interpolate', ['linear'], ['zoom'], 9, 10.5, 13, 13], 'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': .8 }, paint: halo }, 'top');
    ctx.hover(['enclave-dots', 'tracts'], f => {
      if (f.layer?.id === 'enclave-dots' || f.properties.f != null) {
        const p = d.named[f.properties.i], g = d.groups[p.g];
        return { title: p.name, sub: `${p.note} ${g.name}: ${pct(p.share)} of residents nearby, ${pct(g.city)} of the city.` };
      }
      const p = f.properties, g = picked(d, ctx.state);
      if (g >= 0) return { title: p.where, sub: `${d.groups[g].name}: about ${pct(p[`g${g}`] || 0)} of residents around here, ${pct(d.groups[g].city)} of the city` };
      const top = here(d, p).slice(0, 4);
      return { title: p.where, sub: top.length ? `Groups that stand out: ${top.map(x => `${x.name} ${pct(x.share)}`).join(', ')}` : 'No group stands out here' };
    });
  },
  update(ctx, d, s, patch) {
    if (patch?.group && !('only' in patch)) s.only = null;
    const g = picked(d, s), names = s.show === 'names', one = g >= 0, m = ctx.map, see = (id, on) => m.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    const region = s.only != null && !one ? ['==', ['get', names ? 'f' : 'r'], s.only] : null, mine = one ? ['==', ['get', 'g'], g] : null;
    see('enclaves', !one && !names); see('enclave-edges', !one && !names); see('enclave-labels', !one && !names);
    see('enclave-each', one); see('enclave-each-labels', one && !names); see('enclave-dots', names); see('enclave-names', names);
    for (const id of ['enclaves', 'enclave-edges', 'enclave-labels']) m.setFilter(id, names ? null : region);
    for (const id of ['enclave-each', 'enclave-each-labels']) m.setFilter(id, mine);
    for (const id of ['enclave-dots', 'enclave-names']) m.setFilter(id, mine || (names ? region : null));
    if (one) {
      const cut = steps(d, g), c = shades(ctx.theme, cut.length);
      m.setPaintProperty('tracts', 'fill-color', ['step', ['coalesce', ['get', `g${g}`], 0], c[0], ...cut.flatMap((x, i) => [x, c[i + 1]])]);
    }
    m.setPaintProperty('tracts', 'fill-opacity', one ? .82 : 0);
  },
  answer(ctx, d, place, s) {
    const f = d.tracts.features.find(x => contains(x.geometry, place.ll));
    if (!f) return { headline: 'Few or no people live right here', text: 'Try a spot on a residential block.' };
    const top = here(d, f.properties), g = picked(d, s), near = d.named.map(p => ({ ...p, m: metres(place.ll, p.ll) })).filter(p => p.m <= 1200).sort((a, b) => a.m - b.m);
    const rows = (g >= 0 && !top.some(x => x.name === s.group) ? [{ ...d.groups[g], share: f.properties[`g${g}`] || 0 }] : []).concat(top.slice(0, 6));
    return {
      headline: f.properties.best >= 0 ? `${d.groups[f.properties.best].name} residents stand out most here` : top.length ? 'No enclave right here, but a mix of groups' : 'No one group stands out here',
      text: top.length ? 'These groups are a larger share of people around here than of the city. People can be counted in more than one.' : 'Every group’s share around here is close to its share of the city, or small.',
      list: [...rows.map(x => [x.name, `${pct(x.share)} here, ${pct(x.city)} citywide`]), ...near.slice(0, 2).map(p => [p.name, `${fmt.miles(p.m)} away. ${p.note}`])],
    };
  },
  legend(ctx, d, s) {
    const g = picked(d, s), t = ctx.theme;
    if (s.show === 'names') {
      const on = d.named.filter(p => g < 0 || p.g === g);
      return keys('Well-known enclaves', FITS.map(([label, c], i) => ({ label, color: c(t), shape: 'dot', n: fmt.int(on.filter(p => fit(p) === i).length) })), g < 0 ? { only: s.only, pick: only => ctx.set({ only }), hint: 'Click one to see it alone.' } : {});
    }
    if (g < 0) return keys('The group that stands out most', REGIONS.map((label, r) => ({ label, color: categories[t][r] })), { only: s.only, pick: only => ctx.set({ only }), hint: 'Stronger color means a larger share of residents. Pick one group above to see all of its communities, including where they overlap with others.' });
    const mine = d.each.filter(e => e.g === g), cut = steps(d, g);
    return [ramp(`${s.group}, share of residents`, shades(t, cut.length), cut.map(x => `${x}%`)),
      h('div', { class: 'legend' }, h('div', { class: 't' }, mine.length ? 'Largest communities, outlined' : 'No area passes the test for an enclave'),
        mine.length ? h('ul', { class: 'spots' }, mine.slice(0, 6).map(e => h('li', {}, h('button', { onclick: () => ctx.flyToAll([[e.box[0], e.box[1]], [e.box[2], e.box[3]]]) }, `${area(e)}, ${e.boro}: about ${fmt.int(e.n)}`))))
          : h('p', { class: 'hint' }, 'This group is spread out, or too small for the survey to place with confidence.'))];
  },
  chart(ctx, d, s) {
    const g = picked(d, s);
    if (g < 0) return bars('Largest groups in the city', d.groups.slice().sort((a, b) => b.n - a.n).slice(0, 10).map(x => ({ label: x.name, value: x.n })), fmt.int);
    const mine = d.each.filter(e => e.g === g).slice(0, 5);
    return bars(`${s.group}, share of residents`, [...mine.map(e => ({ ll: e.ll, label: `${area(e)}, ${e.boro}`, value: e.share })), { label: 'New York City', value: d.groups[g].city, color: other[ctx.theme] }], pct);
  },
  table: (ctx, d) => ({ title: 'Ethnic communities, by size', columns: [{ key: 'name', label: 'Group' }, { key: 'where', label: 'Centered on' }, { key: 'boro', label: 'Borough' }, { key: 'n', label: 'People in the group', fmt: fmt.int }, { key: 'moe', label: 'Margin of error', fmt: fmt.int }, { key: 'share', label: 'Share of residents', fmt: fmt.pct }, { key: 'city', label: 'Share of the city', fmt: fmt.pct }],
    rows: d.each.map(e => ({ ll: e.ll, name: d.groups[e.g].name, where: area(e), boro: e.boro, n: e.n, moe: e.moe, share: e.share, city: d.groups[e.g].city })) }),
  views: [
    { label: 'Flushing, Queens', text: 'The city’s largest Chinese community, about 130,000 people in and around Flushing. Korean New Yorkers are concentrated just to the east.', camera: { center: [-73.812, 40.757], zoom: 12.6 }, state: { show: 'now', group: 'Chinese', only: null } },
    { label: 'Little Guyana, Queens', text: 'Richmond Hill and South Ozone Park are home to many Guyanese New Yorkers. Many have roots in India, so the Indian and Guyanese maps overlap here.', camera: { center: [-73.818, 40.686], zoom: 12.8 }, state: { show: 'now', group: 'Guyanese', only: null } },
    { label: 'Two Little Italys', text: 'Both the one on Mulberry Street and the one on Arthur Avenue in the Bronx kept their restaurants after most Italian families moved away.', camera: { center: [-73.94, 40.79], zoom: 11 }, state: { show: 'names', group: 'Italian', only: null } },
    { label: 'Southern Brooklyn', text: 'Within a few miles are Chinese, Arab, Italian, Yiddish-speaking, Ukrainian, and Russian communities, side by side.', camera: { center: [-73.985, 40.61], zoom: 12 }, state: { show: 'now', group: 'all', only: null } },
    { label: 'Elmhurst and Jackson Heights', text: 'One of the most mixed parts of the city. Chinese, Mexican, Ecuadorian, Colombian, Bangladeshi, Filipino, and Indian communities all stand out within about two miles.', camera: { center: [-73.882, 40.743], zoom: 13 }, state: { show: 'now', group: 'all', only: null } },
  ],
  read: 'An enclave here is a place where a group’s share of residents is far above its share of the city. The first map gives each area to the one group that stands out most. Choose a group to see everywhere it is concentrated. Switch to “Well-known names” to compare names like Little Italy with who lives there now.',
  caveats: [
    'Most people in an enclave are usually not from the group it is named for. Little Haiti, for example, is about one-fifth Haitian.',
    'The rule is the same for every group: at least 3 times its share of the city, or 15 points above it, with at least 3% of residents and 1,000 people (500 for small groups). The first map is stricter, with 4 times or 12 points above, and at least 8%. Other rules would draw other lines.',
    'These are survey estimates from 2020 to 2024. Each area is averaged with its neighbors to steady them, but small groups can still be well off. Areas where the margin of error is over half the count are left out.',
    'Origins come from different questions. Hispanic and Asian groups name an origin. European, Caribbean, and most African groups come from a question about ancestry, which many people skip. Uzbek, Yemeni, Georgian, and West African count only people born there, so they miss children born here.',
    'The Census does not ask about religion. “Yiddish-speaking” counts people who speak Yiddish, German, Dutch, or a related language at home. It shows Hasidic areas well, but misses most other Jewish New Yorkers.',
    '“African American” is an estimate: people who are Black and not Hispanic, minus those who give a West Indian or African ancestry.',
    'Some enclaves are places to shop, eat, and worship more than to live. Few people live in Manhattan’s Koreatown. Dots mark a rough center, and “nearby” means within 500 meters. Tibetan New Yorkers have no line of their own in this survey.',
  ],
  sources: s => [
    { name: 'American Community Survey tables B03001, B02018, B04006, B05006, C16001, and B03002, via Census Reporter', url: 'https://censusreporter.org/tables/B04006/', when: s.acs },
    { name: 'New York City ethnic enclaves, Wikipedia: names, places, and history', url: 'https://en.wikipedia.org/wiki/New_York_City_ethnic_enclaves', when: 'December 2026. CC BY-SA' },
    { name: 'New York City Immigrant Enclaves, the City’s map of 30 enclaves, as listed by KnoEdg.NYC', url: 'https://knoedg.nyc/inside-the-map-of-30-immigrant-enclaves/', when: '2026' },
    { name: 'Census tracts and neighborhood names, Department of City Planning', url: 'https://data.cityofnewyork.us/d/63ge-mke6', when: '2020 boundaries' },
  ],
};
