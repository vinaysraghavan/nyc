import { noData, ramps } from '../core/colors.js';
import { fmt, metres } from '../core/util.js';
import { keys, ramp } from '../core/legend.js';
import { columns } from '../core/charts.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', FEW = 20;
const KINDS = [6, 10, 14, 18, 24], SHARE = [2, 10, 25, 50, 75];          // where the colors change
const now = s => s.month - 1;
/** The share of checklists, 0 to 100, that report bird `b` at place `p` in month `m` (0 to 11). */
export const share = (d, b, p, m) => 100 * (LETTERS.indexOf(d.birds[b].s[p * 12 + m]) / 63) ** 2;
const pick = (d, s) => s.bird === 'all' ? -1 : d.birds.findIndex(b => b.name === s.bird);
const often = v => v < 1 ? 'fewer than 1%' : fmt.pct(v), some = v => v >= .5;
const value = (d, b, p, m) => d.places[p].lists[m] < FEW ? null : b < 0 ? d.places[p].kinds[m] : share(d, b, p, m);
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
/** An average place, with every place counting the same, so Central Park does not decide the answer. */
const city = (d, b, m) => mean(d.places.map((_, p) => value(d, b, p, m)).filter(v => v != null));
const typical = v => `about ${Math.round(v)} kinds of birds`;

/** The birds reported most often at a place in a month, and those much more common there than at an average place. */
export function usual(d, p, m, n = 6) {
  if (d.places[p].lists[m] < FEW) return { common: [], special: [] };
  const all = d.birds.map((b, i) => ({ name: b.name, v: share(d, i, p, m), i })).filter(x => x.v >= 5).sort((a, b) => b.v - a.v), common = all.slice(0, n);
  const special = all.slice(n).filter(x => x.v >= 10).map(x => ({ ...x, lift: x.v / Math.max(1, city(d, x.i, m)) })).filter(x => x.lift >= 2).sort((a, b) => b.lift * Math.sqrt(b.v) - a.lift * Math.sqrt(a.v)).slice(0, 4);
  return { common, special };
}
const nearest = (d, ll) => d.places.map((x, p) => ({ p, m: metres(ll, x.ll) })).sort((a, b) => a.m - b.m);
const chosen = (d, place) => { const n = place && nearest(d, place.ll)[0]; return n && n.m < 1600 ? n.p : -1; };

export default {
  id: 'birds', icon: 'bird', topic: 'environment',
  question: 'Where can I go birdwatching?', form: 'Parks and shores, month by month, for all birds or just one', placeZoom: 12.5,
  controls: [
    { id: 'bird', type: 'select', label: 'Bird', default: 'all', options: [{ value: 'all', label: 'All birds' }] },
    { id: 'month', type: 'time', label: 'Month', min: 1, max: 12, default: 5, speed: 1300, loop: true, fmt: v => MONTHS[v - 1] },
  ],
  async load(ctx) {
    const d = await ctx.data('birds');
    this.controls[0].options = [{ value: 'all', label: 'All birds' }, ...d.birds.map(b => ({ value: b.name, label: b.name, group: d.groups[b.g], g: b.g })).sort((a, b) => a.g - b.g || a.label.localeCompare(b.label))];
    return d;
  },
  guess: (d, { birds: b }) => ({ prompt: 'How many kinds of birds did people report in New York City’s parks and along its shores from 2021 through 2025?', min: 0, max: 600, step: 10, start: 100, close: 40, answer: Math.round(b.kinds / 10) * 10, fmt: v => fmt.int(v) }),
  finding: (d, { birds: b }) => { const best = b.month.indexOf(Math.max(...b.month)), low = b.month.indexOf(Math.min(...b.month)); return `Birdwatchers reported ${fmt.int(b.kinds)} kinds of birds at ${b.places} places in the city from 2021 through 2025. Many are only passing through: the city is on the Atlantic Flyway, a route birds follow between north and south. ${MONTHS[best]} is the best month. A typical visit then finds ${typical(b.month[best])}, compared with ${Math.round(b.month[low])} in ${MONTHS[low]}. Press play to watch the year go by.`; },
  mount(ctx, d) {
    const dark = ctx.theme === 'dark', edge = dark ? '#16181b' : '#fff', ink = dark ? '#fff' : '#17181a';
    ctx.geojson('birds', { type: 'FeatureCollection', features: d.places.map((x, i) => ({ type: 'Feature', id: i, properties: { i, t: x.name, rank: -x.all }, geometry: { type: 'Point', coordinates: x.ll } })) }, { buffer: 64, tolerance: 0 });
    ctx.layer({ id: 'birds', type: 'circle', source: 'birds', paint: { 'circle-stroke-color': edge, 'circle-stroke-width': 1.2, 'circle-opacity': .92 } });
    ctx.layer({ id: 'bird-names', type: 'symbol', source: 'birds', minzoom: 10.6, layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Bold'], 'text-size': 11.5, 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-max-width': 9, 'symbol-sort-key': ['get', 'rank'] }, paint: { 'text-color': ink, 'text-halo-color': edge, 'text-halo-width': 1.6 } }, 'top');
    ctx.hover(['birds'], f => {
      const { i } = f.properties, x = d.places[i], s = ctx.state, m = now(s), b = pick(d, s), n = x.lists[m];
      if (n < FEW) return { title: x.name, sub: `Only ${n} ${n === 1 ? 'visit' : 'visits'} reported in ${MONTHS[m]}, too few to say what is usual.` };
      if (b >= 0) { const v = share(d, b, i, m); return { title: x.name, big: some(v) ? `On ${often(v)} of visits` : 'Rarely or never reported', sub: `${d.birds[b].name} in ${MONTHS[m]}, from ${fmt.int(n)} visits` }; }
      return { title: x.name, big: `${Math.round(x.kinds[m])} kinds on a typical visit`, sub: `In ${MONTHS[m]}. ${fmt.int(x.seen[m])} kinds in all, over five years. Often seen: ${usual(d, i, m, 4).common.map(c => c.name).join(', ')}.` };
    }, 4);
  },
  update(ctx, d, s) {
    if (pick(d, s) < 0 && s.bird !== 'all') s.bird = 'all';                 // an old link to a bird that is no longer listed
    const b = pick(d, s), m = now(s), c = ramps.green[ctx.theme], cuts = b < 0 ? KINDS : SHARE, none = noData[ctx.theme], v = d.places.map((_, p) => value(d, b, p, m));
    const shown = x => x == null || b >= 0 && !some(x), at = x => shown(x) ? none : c[cuts.filter(k => x >= k).length], size = x => shown(x) ? 3 : 4 + 9 * Math.sqrt(Math.min(1, b < 0 ? x / 34 : x / 100));
    const each = f => ['match', ['get', 'i'], ...v.flatMap((x, i) => i ? [i, f(x)] : []), f(v[0])];
    ctx.paint('birds', { 'circle-color': each(at), 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, ['*', .75, each(size)], 13, ['*', 1.5, each(size)]] });
    ctx.map.setLayoutProperty('birds', 'circle-sort-key', each(x => x ?? -1));
  },
  answer(ctx, d, place, s) {
    const m = now(s), b = pick(d, s), near = nearest(d, place.ll), { p, m: away } = near[0], x = d.places[p], month = MONTHS[m], { common, special } = usual(d, p, m);
    const around = near.filter(n => n.m < 8047 && value(d, b, n.p, m) != null).sort((a, c) => value(d, b, c.p, m) - value(d, b, a.p, m))[0], list = [];
    const say = v => b < 0 ? typical(v) : some(v) ? `reported on ${often(v)} of visits` : 'rarely or never reported';
    if (b < 0) {
      if (common.length) list.push([`Seen most often in ${month}`, common.map(c => `${c.name} (${fmt.pct(c.v)} of visits)`).join(', ')]);
      if (special.length) list.push(['More common here than elsewhere', special.map(c => c.name).join(', ')]);
    }
    if (around && around.p !== p && (b < 0 || some(value(d, b, around.p, m)))) list.push([b < 0 ? 'Most kinds within 5 miles' : 'Best chance within 5 miles', `${d.places[around.p].name}, ${say(value(d, b, around.p, m))}, ${fmt.miles(around.m)} away`]);
    list.push(['Bird walks and advice', 'NYC Bird Alliance', 'https://nycbirdalliance.org/events-birding']);
    const v = value(d, b, p, m);
    return { headline: `${x.name} is the closest birding place, ${fmt.miles(away)} away`, text: v == null ? `Too few people reported visits there in ${month} to say what is usual.` : b < 0 ? `A typical visit in ${month} finds ${typical(v)}.` : `In ${month}, the ${d.birds[b].name} is ${say(v)} there.`, list };
  },
  legend(ctx, d, s) {
    const b = pick(d, s), c = ramps.green[ctx.theme];
    return [ramp(b < 0 ? `Kinds of birds on a typical visit in ${MONTHS[now(s)]}` : `Visits in ${MONTHS[now(s)]} that found one`, c, b < 0 ? KINDS.map(String) : SHARE.map(fmt.pct), { ends: b < 0 ? ['Fewer kinds', 'More kinds'] : ['Lucky find', 'Almost sure'] }),
      keys(null, [{ label: b < 0 ? 'Too few visits to say' : 'Not found, or too few visits to say', color: noData[ctx.theme], shape: 'dot' }], b < 0 ? {} : { hint: d.birds[b].latin })];
  },
  chart(ctx, d, s, place) {
    const p = chosen(d, place), b = pick(d, s), where = p < 0 ? 'at an average place' : `at ${d.places[p].name}`;
    return columns(b < 0 ? `Kinds of birds on a typical visit ${where}` : `Visits that found the ${d.birds[b].name} ${where}`, MONTHS.map((_, m) => (p < 0 ? city(d, b, m) : value(d, b, p, m)) || 0),
      { label: m => MONTHS[m], fmt: v => b < 0 ? fmt.int(v) : v > 0 && v < 1 ? 'Under 1%' : fmt.pct(v), at: now(s), ticks: [0, 4, 8, 11], onpick: m => ctx.set({ month: m + 1 }) });
  },
  table: (ctx, d, s) => {
    const m = now(s), b = pick(d, s);
    return { title: `Birding places in ${MONTHS[m]}`, columns: [{ key: 'name', label: 'Place' }, { key: 'kinds', label: 'Kinds on a typical visit', fmt: v => v ? fmt.int(v) : 'Too few visits' }, ...(b < 0 ? [] : [{ key: 'one', label: `Visits that found the ${d.birds[b].name}`, fmt: v => v < 0 ? 'Too few visits' : fmt.pct(v) }]), { key: 'seen', label: 'Kinds in all, five years', fmt: fmt.int }, { key: 'lists', label: 'Visits', fmt: fmt.int }],
      rows: d.places.map((x, p) => ({ name: x.name, kinds: x.kinds[m], one: value(d, b, p, m) ?? -1, seen: x.seen[m], lists: x.lists[m] })) };
  },
  findLabel: 'Find a bird, park, or address',
  find(d, text) {
    const q = text.toLowerCase(), first = v => +!v.toLowerCase().startsWith(q);
    return [...d.birds.filter(b => b.name.toLowerCase().includes(q)).sort((a, b) => first(a.name) - first(b.name)).slice(0, 4).map(b => ({ name: b.name, sub: 'Show where and when it is seen', set: { bird: b.name } })),
      ...d.places.filter(x => x.name.toLowerCase().includes(q)).slice(0, 4).map(x => ({ name: x.name, sub: 'Birding place', ll: x.ll }))].slice(0, 6);
  },
  views: [
    { label: 'Central Park in May', text: 'A typical May visit finds about 23 kinds of birds, more than twice as many as in July. Tired migrants drop into the one big patch of green they can see.', camera: { center: [-73.965, 40.782], zoom: 12.6 }, state: { bird: 'all', month: 5 } },
    { label: 'Least Terns in June', text: 'These small seabirds nest on open sand. About eight in ten June visits to Breezy Point find them. Stay outside the fences around nests.', camera: { center: [-73.89, 40.58], zoom: 11.6 }, state: { bird: 'Least Tern', month: 6 } },
    { label: 'Sandpipers in August', text: 'Fall migration starts in summer. Semipalmated Sandpipers stop to feed on the mud at Plumb Beach and Jamaica Bay on their way south.', camera: { center: [-73.87, 40.6], zoom: 11.6 }, state: { bird: 'Semipalmated Sandpiper', month: 8 } },
    { label: 'Hummingbirds in September', text: 'Ruby-throated Hummingbirds pass through on the way to Central America. The gardens at Fort Tryon Park are the best bet, with sightings on more than half of visits.', camera: { center: [-73.9, 40.85], zoom: 11.6 }, state: { bird: 'Ruby-throated Hummingbird', month: 9 } },
    { label: 'Brant in January', text: 'These small geese nest in the Arctic and spend the winter in the city’s harbor and bays. By July they are gone.', camera: { center: [-73.95, 40.62], zoom: 10.8 }, state: { bird: 'Brant', month: 1 } },
    { label: 'Wild parrots all year', text: 'Monk Parakeets come from South America. A colony lives at Green-Wood Cemetery in Brooklyn, even through the winter.', camera: { center: [-73.95, 40.68], zoom: 10.8 }, state: { bird: 'Monk Parakeet', month: 1 } },
  ],
  read: 'Each circle is a park, shore, cemetery, or island where people record the birds they see. Bigger and darker circles mean more kinds of birds on a typical visit. Move the slider or press play to change the month. Choose a bird to see where and when it is found, or click the map to see what to look for nearby.',
  caveats: [
    'A “visit” is one checklist that a birdwatcher sent to eBird. Some last ten minutes and some last all day, and experts notice more than beginners. Places popular with experts look richer, so treat small differences as ties.',
    'These are averages over five years, not a report of what is there today. For recent sightings, look up the place on eBird.',
    'Places appear only if people go there and report what they see. A park that is missing may still have plenty of birds. Months with fewer than 20 visits are gray.',
    'Each circle gathers every sighting in one park or shore, and sits on the spot with the most sightings. Distances are measured to that spot, so a big park’s edge may be closer. Birds are not spread evenly within it.',
    'Locations used by fewer than 30 people are left out, because they may be someone’s home. Sightings not tied to one of these places are not counted.',
    'Owls count toward the totals but cannot be looked up. They rest in one spot all day, and crowds can harm them. eBird hides the locations of many owls for the same reason.',
    'The menu lists birds that turn up regularly at three places or more. The total also counts rare strays and a few escaped or released birds.',
    'Some places charge admission or limit access, such as the Bronx Zoo, the botanical gardens, and Freshkills Park. Check before you go.',
  ],
  sources: () => [
    { name: 'eBird Observation Dataset, Cornell Lab of Ornithology, via GBIF', url: 'https://doi.org/10.15468/aomfnb', when: '2021 through 2025. Shared under a Creative Commons Attribution license (CC BY 4.0). Totals by place and month were made for this map' },
    { name: 'Parks Properties, NYC Parks', url: 'https://data.cityofnewyork.us/d/enfh-gkve', when: 'Used to group sightings by park' },
    { name: 'Sensitive species in eBird, Cornell Lab of Ornithology', url: 'https://ebird.org/news/sensitive_species', when: 'Why owls are not on this map' },
  ],
};
