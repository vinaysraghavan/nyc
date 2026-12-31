import { categories, diverging, noData, other, ramps } from '../core/colors.js';
import { classOf, contains, fmt, metres } from '../core/util.js';
import { keys, ramp } from '../core/legend.js';
import { bars } from '../core/charts.js';

const RATE = [5, 8, 12, 20], TIMES = [.5, .8, 1.25, 2], TIMES_NAMES = ['Less than half as common', 'Less common', 'About average', 'More common', 'More than twice as common'];
const LEAD = ['Poodle', 'Shih tzu', 'Labrador retriever', 'Yorkshire terrier', 'Chihuahua', 'Pit bull'];     // every breed that comes first in more than two ZIP codes
const leads = t => [categories[t][0], t === 'dark' ? '#e8c13a' : '#d9a400', categories[t][2], categories[t][3], categories[t][1], t === 'dark' ? '#f28ba8' : '#8c1d40'];
const greens = t => ramps.green[t].slice(t === 'dark' ? 1 : 0, t === 'dark' ? 6 : 5);
const ENOUGH = 3;                                                              // the fewest dogs of a breed we would expect in a ZIP code before comparing it
const vague = b => b.endsWith('unspecified');
const boro = z => ({ 100: 'Manhattan', 101: 'Manhattan', 102: 'Manhattan', 103: 'Staten Island', 104: 'Bronx', 112: 'Brooklyn' })[z.slice(0, 3)] || 'Queens';
const plural = b => b === 'Shih tzu' || b === 'Shiba inu' || b === 'Maltese' || b === 'Havanese' ? b : /(poo|frise)$/.test(b) ? `${b}s` : b.endsWith('y') && !/[aeo]y$/.test(b) ? `${b.slice(0, -1)}ies` : `${b}s`;
const PROPER = /^(Labrador|Yorkshire|French|Australian|Pomeranian|German|Cavalier|Havanese|Jack|Maltese|Chihuahua|Siberian|Shih|Shiba|Jindo|Boston|Bernese|English|American)/;
const inText = b => PROPER.test(b) ? b : b[0].toLowerCase() + b.slice(1);
/** How common a breed is among one ZIP code's dogs, next to the whole city: 2 means twice the share. Null if there are too few dogs to say. */
export const times = (z, i, share) => !z.breeds || share * z.known < ENOUGH ? null : z.breeds[i] / z.known / share;
/** The breeds most common in a ZIP code, as [index, dogs], leaving out mixes with no breed given. */
export const leaders = (z, breeds, n = 3) => z.breeds.map((c, i) => [i, c]).filter(([i, c]) => c && !vague(breeds[i])).sort((a, b) => b[1] - a[1]).slice(0, n);

export default {
  id: 'dogs', icon: 'paw', topic: 'people',
  question: 'What dogs live in my neighborhood?', form: 'Licensed dogs by ZIP code, with their breeds and names', placeZoom: 12.8,
  controls: [
    { id: 'show', type: 'segmented', label: 'Show', default: 'breed', options: [{ value: 'breed', label: 'Breeds' }, { value: 'name', label: 'Names' }, { value: 'many', label: 'How many' }] },
    { id: 'breed', type: 'select', label: 'Breed', default: 'top', options: [], when: s => s.show === 'breed' },
    { id: 'name', type: 'select', label: 'Name', default: 'top', options: [], when: s => s.show === 'name' },
    { id: 'runs', type: 'toggle', label: 'Show dog runs in city parks', default: false },
    { id: 'only', type: 'hidden', default: null },
  ],
  async load(ctx) {
    const d = await ctx.data('dogs'), Z = d.zips.features.map(f => f.properties), B = d.breeds.map(b => b[0]), N = d.names.map(n => n[0]);
    const picks = B.slice(0, 28).filter(b => !vague(b)).sort((a, b) => a.localeCompare(b));
    this.controls[1].options = [{ value: 'top', label: 'Most common in each ZIP code' }, ...picks.map(b => ({ value: b, label: b }))];
    this.controls[2].options = [{ value: 'top', label: 'Most popular in each ZIP code' }, ...[...N].sort((a, b) => a.localeCompare(b)).map(n => ({ value: n, label: n }))];
    for (const c of [this.controls[1], this.controls[2]]) if (!c.options.some(o => o.value === ctx.state[c.id])) ctx.state[c.id] = 'top';
    const known = ctx.summary.dogs.known;
    for (const z of Z) if (z.breeds) z.first = leaders(z, B, 1)[0][0];
    return { ...d, Z, B, N, share: d.breeds.map(b => b[1] / known), first: LEAD.map(b => Z.filter(z => z.breeds && B[z.first] === b).length) };
  },
  guess: d => { const options = ['Bella', 'Coco', 'Luna', 'Max']; return { prompt: 'What is the most common name for a licensed dog in New York City?', options, answer: options.indexOf(d.N[0]) }; },
  finding: (d, { dogs: s }) => `About ${fmt.int(Math.round(s.n / 1000) * 1000)} dogs had a city license in ${s.year}, or ${fmt.int(s.rate)} for every 1,000 people. ${d.N[0]} is the most common name, then ${d.N[1]} and ${d.N[2]}. Poodles, Shih tzu, and Labradors are the most common breeds, but the favorite changes from one neighborhood to the next. Many dogs have no license, so this is only part of the pack.`,
  mount(ctx, d) {
    const dark = ctx.theme === 'dark', ink = dark ? '#fff' : '#17181a', edge = dark ? '#16181b' : '#fff';
    ctx.geojson('dogs', d.zips); ctx.geojson('dog-names', { type: 'FeatureCollection', features: [] });
    ctx.geojson('dog-runs', { type: 'FeatureCollection', features: d.runs.map(([t, x, y]) => ({ type: 'Feature', properties: { t }, geometry: { type: 'Point', coordinates: [x, y] } })) });
    ctx.layer({ id: 'dogs-few', type: 'fill', source: 'dogs', paint: { 'fill-pattern': ctx.hatch(), 'fill-opacity': .7 } }, 'roads');
    ctx.layer({ id: 'dogs', type: 'fill', source: 'dogs', paint: { 'fill-color': '#888', 'fill-opacity': .8 } }, 'roads');
    ctx.layer({ id: 'dogs-edges', type: 'line', source: 'dogs', paint: { 'line-color': edge, 'line-width': .8 } });
    ctx.layer({ id: 'dogs-mine', type: 'line', source: 'dogs', filter: ['==', ['get', 'zip'], ''], paint: { 'line-color': ink, 'line-width': 2.5 } });
    ctx.layer({ id: 'dog-names', type: 'circle', source: 'dog-names', paint: { 'circle-color': categories[ctx.theme][1], 'circle-opacity': .85, 'circle-stroke-color': edge, 'circle-stroke-width': 1, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, ['*', 2.3, ['sqrt', ['get', 'n']]], 13, ['*', 6, ['sqrt', ['get', 'n']]]] } });
    ctx.layer({ id: 'dog-runs', type: 'circle', source: 'dog-runs', paint: { 'circle-color': ink, 'circle-stroke-color': edge, 'circle-stroke-width': 1.5, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 3, 13, 7] } });
    ctx.layer({ id: 'dog-words', type: 'symbol', source: 'dog-names', layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 9, 10, 13, 16], 'text-max-width': 7, 'text-padding': 1, 'symbol-sort-key': ['-', 0, ['get', 'n']] }, paint: { 'text-color': ink, 'text-halo-color': edge, 'text-halo-width': 1.8 } }, 'top');
    ctx.hover(['dog-runs', 'dog-names', 'dogs'], f => {
      if (!f.properties.zip) return { title: f.properties.t, sub: 'Dog run in a city park' };
      const z = d.Z.find(x => x.zip === f.properties.zip), s = ctx.state, title = `ZIP code ${z.zip}`;
      if (s.show === 'many') return { big: z.rate == null ? null : `${fmt.one(z.rate)} for every 1,000 people`, title, sub: `${fmt.int(z.n)} licensed dogs` };
      if (!z.breeds) return { title, sub: 'Too few licensed dogs to compare' };
      if (s.show === 'name') { if (s.name === 'top') return { big: z.top[0][0], title, sub: z.top.map(([x, n]) => `${x} ${n}`).join(', ') }; const n = z.names[d.N.indexOf(s.name)]; return { big: `${n} named ${s.name}`, title, sub: `Of ${fmt.int(z.n)} licensed dogs` }; }
      if (s.breed === 'top') return { big: d.B[z.first], title, sub: leaders(z, d.B).map(([i, n]) => `${d.B[i]} ${n}`).join(', ') };
      const i = d.B.indexOf(s.breed), x = times(z, i, d.share[i]); return { big: `${z.breeds[i]} ${z.breeds[i] === 1 ? inText(s.breed) : inText(plural(s.breed))}`, title, sub: x == null ? 'Too few dogs to compare' : `${fmt.one(100 * z.breeds[i] / z.known)}% of dogs here, ${fmt.one(100 * d.share[i])}% citywide` };
    }, 5);
  },
  /** The legend step a ZIP code belongs to, or null if there is not enough to go on. */
  step(d, z, s) {
    if (s.show === 'many') return z.rate == null ? null : classOf(z.rate, RATE);
    if (!z.breeds || s.show === 'name') return null;
    if (s.breed === 'top') { const i = LEAD.indexOf(d.B[z.first]); return i < 0 ? LEAD.length : i; }
    const i = d.B.indexOf(s.breed), x = times(z, i, d.share[i]); return x == null ? null : classOf(x, TIMES);
  },
  colors: (t, s) => s.show === 'many' ? greens(t) : s.breed === 'top' ? [...leads(t), other[t]] : diverging[t],
  update(ctx, d, s, patch) {
    if (patch && !('only' in patch) && ('show' in patch || 'breed' in patch || 'name' in patch)) s.only = null;
    const t = ctx.theme, c = this.colors(t, s), names = s.show === 'name', steps = d.Z.map(z => this.step(d, z, s)), i = d.N.indexOf(s.name), dim = noData[t];
    const each = (fn, rest) => ['match', ['get', 'zip'], ...d.Z.flatMap((z, k) => [z.zip, fn(steps[k], z)]), rest];
    ctx.paint('dogs', { 'fill-color': each(k => names || k == null ? dim : c[k], dim), 'fill-opacity': each((k, z) => names ? (z.top ? .25 : 0) : k == null ? 0 : s.only != null && k !== s.only ? .1 : .8, 0) });
    ctx.map.setFilter('dogs-few', ['in', ['get', 'zip'], ['literal', d.Z.filter((z, k) => names ? !z.names : steps[k] == null).map(z => z.zip)]]);
    const words = names ? (s.name === 'top' ? z => z.top?.[0][1] >= 4 ? z.top[0][0] : null : () => null) : () => null;
    ctx.map.getSource('dog-names')?.setData({ type: 'FeatureCollection', features: d.Z.filter(z => names && z.names && (s.name === 'top' ? words(z) : z.names[i])).map(z => ({ type: 'Feature', properties: { zip: z.zip, n: s.name === 'top' ? z.n : z.names[i], t: words(z) || '' }, geometry: { type: 'Point', coordinates: z.at } })) });
    const show = (id, on) => ctx.map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    show('dog-names', names && s.name !== 'top'); show('dog-words', names && s.name === 'top'); show('dog-runs', s.runs);
  },
  compares: true,
  onPlace(ctx, d, place) { const z = place && d.zips.features.find(f => contains(f.geometry, place.ll)); ctx.map.setFilter('dogs-mine', ['==', ['get', 'zip'], z ? z.properties.zip : '']); },
  answer(ctx, d, place, s) {
    const z = d.zips.features.find(f => contains(f.geometry, place.ll))?.properties, run = d.runs.map(r => [metres(place.ll, [r[1], r[2]]), r[0]]).sort((a, b) => a[0] - b[0])[0], near = ['Closest dog run in a city park', `${run[1]}, ${fmt.miles(run[0])}`];
    if (!z) return { headline: 'No ZIP code with homes here', text: 'Dog licenses are listed by the owner’s ZIP code.', list: [near] };
    const many = ['Licensed dogs', `${fmt.int(z.n)}${z.rate == null ? '' : `, or ${fmt.one(z.rate)} for every 1,000 people. Citywide: ${fmt.one(ctx.summary.dogs.rate)}`}`];
    if (!z.breeds) return { headline: `Few licensed dogs live in ${z.zip}`, text: 'There are too few to compare breeds or names.', list: [many, near] };
    const top = leaders(z, d.B), more = d.B.slice(0, 28).map((b, i) => [b, times(z, i, d.share[i]), z.breeds[i]]).filter(([b, x, n]) => x >= 1.5 && n >= 8 && !vague(b)).sort((a, b) => b[1] - a[1])[0], names = z.top.filter(x => x[1] >= 3).slice(0, 3);
    const picked = s.show === 'name' && s.name !== 'top' ? ['Named ' + s.name, fmt.int(z.names[d.N.indexOf(s.name)])] : s.show === 'breed' && s.breed !== 'top' ? [s.breed, `${fmt.int(z.breeds[d.B.indexOf(s.breed)])} dogs`] : null;
    const tie = top[1] && top[1][1] === top[0][1];
    return { headline: tie ? `${plural(d.B[top[0][0]])} and ${inText(plural(d.B[top[1][0]]))} are the top dogs in ${z.zip}` : `${plural(d.B[top[0][0]])} are the top dogs in ${z.zip}`,
      text: more ? `${plural(more[0])} stand out here. Their share of dogs is ${more[1] >= 1.95 ? `about ${fmt.one(Math.round(more[1] * 2) / 2)} times` : 'more than one and a half times'} the city’s.` : 'The mix of breeds here is close to the city’s.',
      list: [picked, ['Most common breeds', top.map(([i, n]) => `${d.B[i]} (${n})`).join(', ')], names.length && ['Most popular names', names.map(([x, n]) => `${x} (${n})`).join(', ')], many, near].filter(Boolean) };
  },
  legend(ctx, d, s) {
    const t = ctx.theme, c = this.colors(t, s), pick = only => ctx.set({ only }), few = { label: 'Too few dogs to compare', color: '', shape: 'hatch', fixed: true }, runs = s.runs ? [{ label: 'Dog run in a city park', color: 'var(--ink)', shape: 'dot', fixed: true }] : [];
    if (s.show === 'many') return [ramp('Licensed dogs for every 1,000 people', c, RATE.map(String), { only: s.only, pick }), ...(runs.length ? [keys(null, runs)] : [])];
    if (s.show === 'name') return keys(null, s.name === 'top' ? [{ label: 'Each word is the most popular dog name in that ZIP code', color: noData[t] }, few, ...runs] : [{ label: `Dogs named ${s.name}`, color: categories[t][1], shape: 'dot', n: fmt.int(d.names[d.N.indexOf(s.name)][1]) }, few, ...runs], { hint: s.name === 'top' ? 'Zoom in for more names. Pick one from the menu to see where those dogs live.' : 'Bigger circles mean more dogs.' });
    if (s.breed === 'top') return keys('Most common breed, by number of ZIP codes', [...LEAD.map((label, i) => ({ label, color: c[i], n: fmt.int(d.first[i]) })), { label: 'Another breed', color: c.at(-1), n: fmt.int(d.Z.filter(z => z.breeds && !LEAD.includes(d.B[z.first])).length) }, few, ...runs], { only: s.only, pick });
    return keys(`${plural(s.breed)}, compared with the city’s average`, [...TIMES_NAMES.map((label, i) => ({ label, color: c[i] })), few, ...runs], { only: s.only, pick });
  },
  chart(ctx, d, s) {
    const col = categories[ctx.theme][0], i = d.B.indexOf(s.breed);
    if (s.show === 'many') return bars('ZIP codes with the most licensed dogs for every 1,000 people', d.Z.filter(z => z.rate && z.n >= 300).sort((a, b) => b.rate - a.rate).slice(0, 8).map(z => ({ ll: z.at, label: `${z.zip}, ${boro(z.zip)}`, value: z.rate, color: greens(ctx.theme)[3] })), fmt.one);
    if (s.show === 'name') return bars('Most common names for licensed dogs', d.names.slice(0, 10).map(([label, value]) => ({ label, value, color: categories[ctx.theme][1] })), fmt.int);
    if (i < 0) return bars('Most common breeds, including mixes', d.breeds.filter(b => !vague(b[0])).slice(0, 10).map(([label, value]) => ({ label, value, color: col })), fmt.int);
    return bars(`Where ${inText(plural(s.breed))} are most common, as a share of dogs`, d.Z.filter(z => times(z, i, d.share[i]) != null).sort((a, b) => b.breeds[i] / b.known - a.breeds[i] / a.known).slice(0, 8).map(z => ({ ll: z.at, label: `${z.zip}, ${boro(z.zip)}`, value: 100 * z.breeds[i] / z.known, color: col })), v => `${fmt.one(v)}%`);
  },
  table: (ctx, d) => ({ title: 'Licensed dogs by ZIP code', columns: [{ key: 'zip', label: 'ZIP code' }, { key: 'boro', label: 'Borough' }, { key: 'n', label: 'Licensed dogs', fmt: fmt.int }, { key: 'rate', label: 'For every 1,000 people', fmt: fmt.one }, { key: 'breed', label: 'Most common breed' }, { key: 'name', label: 'Most popular name' }],
    rows: d.Z.filter(z => z.breeds && z.rate != null).map(z => ({ ll: z.at, zip: z.zip, boro: boro(z.zip), n: z.n, rate: z.rate, breed: d.B[z.first], name: z.top[0][0] })) }),
  views: [
    { label: 'Shiba Inus in Flushing', text: 'This Japanese breed is about four times as common in Flushing as in the city as a whole.', camera: { center: [-73.825, 40.76], zoom: 12 }, state: { show: 'breed', breed: 'Shiba inu', only: null } },
    { label: 'Jindos in Greenpoint', text: 'This is a Korean breed. Its share is highest in Greenpoint, Williamsburg, and Long Island City.', camera: { center: [-73.945, 40.727], zoom: 12 }, state: { show: 'breed', breed: 'Jindo', only: null } },
    { label: 'Labradors in Park Slope', text: 'Near Prospect Park, Labradors lead. In ZIP code 11215, about one licensed dog in nine is a Lab or a Lab mix.', camera: { center: [-73.982, 40.667], zoom: 12.4 }, state: { show: 'breed', breed: 'Labrador retriever', only: null } },
    { label: 'Luna, Luna, Luna', text: 'Zoom around and look for the ZIP codes where Luna is not the favorite.', camera: { center: [-73.95, 40.72], zoom: 10.8 }, state: { show: 'name', name: 'top', only: null } },
  ],
  read: 'Every dog in the city is supposed to have a license, and owners list the dog’s name and breed. Choose a breed to see where it makes up more or less of the local dogs than usual, or a name to see where those dogs live. Comparing shares instead of counts keeps crowded ZIP codes from winning every time.',
  caveats: [
    'Many dogs have no license. The Health Department says the number of licensed dogs has been falling and probably does not reflect how many dogs there really are. A low count can mean fewer dogs, or fewer licenses.',
    'Owners name the breed themselves, and many dogs are mixes. We count a breed and its mixes together, and poodles of every size as one. Named crosses such as goldendoodles are counted on their own.',
    '“Pit bull” covers several similar breeds, such as the American Staffordshire terrier, and their mixes.',
    'About one license in twelve gives no breed. Those dogs count in the totals but not in the breed shares.',
    'In many ZIP codes a few dogs separate first place from second, for breeds and even more for names.',
    'The list covers licenses active at any time in 2025. We removed likely repeats, where a license was renewed during the year. Some dogs on it may have died or moved.',
    'Dog runs are the fenced ones run by the Parks Department. Many parks also allow dogs off leash early and late in the day.',
  ],
  sources: s => [{ name: 'Dog licenses, Health Department', url: 'https://data.cityofnewyork.us/d/nu7n-tubp', when: `Active in ${s.dogs.year}` }, { name: 'Dog runs, Parks Department', url: 'https://data.cityofnewyork.us/d/hxx3-bwgv' }, { name: 'ZIP code areas and residents, Health Department', url: 'https://data.cityofnewyork.us/d/pri4-ifjk' },
    { name: 'Dog bite report, for what licenses can and cannot show', url: 'https://www.nyc.gov/assets/doh/downloads/pdf/survey/dog-bites-2026.pdf', when: '2026' }, { name: 'How to license a dog, Health Department', url: 'https://www.nyc.gov/site/doh/services/dog-licenses.page' }],
};
