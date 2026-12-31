import { noData, ramps } from '../core/colors.js';
import { fmt, metres } from '../core/util.js';
import { keys, ramp } from '../core/legend.js';
import { columns } from '../core/charts.js';
import { FEW, MONTHS, at, calendar, flock, gallery, hero, kindsOf, mean, often, photo, quiz, share, some, star, usual } from '../core/bird-cards.js';

const CUTS = { all: [6, 10, 14, 18, 24], group: [.5, 1, 2, 4, 7], bird: [2, 10, 25, 50, 75] };       // where the colors change
const TOP = { all: 34, group: 12, bird: 100 };                                                        // the value with the biggest circle
const now = s => s.month - 1;
/** What is picked: one bird (`b`), one group (`g`), or neither (-1 for both). */
const pick = (d, s) => { const g = /^group-(\d)$/.exec(s.bird)?.[1]; return g != null ? { b: -1, g: +g, kind: 'group' } : s.bird === 'all' ? { b: -1, g: -1, kind: 'all' } : { b: d.birds.findIndex(b => b.name === s.bird), g: -1, kind: 'bird' }; };
const value = (d, { b, g, kind }, p, m) => d.places[p].lists[m] < FEW ? null : kind === 'all' ? d.places[p].kinds[m] : kind === 'group' ? kindsOf(d, g, p, m) : share(d, b, p, m);
const city = (d, sel, m) => mean(d.places.map((_, p) => value(d, sel, p, m)).filter(v => v != null));
const group = (d, g) => d.groups[g].toLowerCase(), count = v => v < .95 ? 'less than one kind' : `about ${Math.round(v)} ${Math.round(v) === 1 ? 'kind' : 'kinds'}`;
const say = (d, { g, kind }, v) => kind === 'all' ? `about ${Math.round(v)} kinds of birds` : kind === 'group' ? `${count(v)} of ${group(d, g)}` : some(v) ? `reported on ${often(v)} of visits` : 'rarely or never reported';
const nearest = (d, ll) => d.places.map((x, p) => ({ p, m: metres(ll, x.ll) })).sort((a, b) => a.m - b.m);
const chosen = (d, place) => { const n = place && nearest(d, place.ll)[0]; return n && n.m < 1600 ? n.p : -1; };
let spot = -1;                                                           // the birding place that was clicked, or -1

/** Round photo with a ring in the map's color, as an image the map can draw. */
const pins = new Map();
function pin(ctx, d, b, color) {
  const id = `bird-${b}-${color}`, src = photo(d.birds[b]);
  if (ctx.map.hasImage?.(id)) return id;
  if (typeof Image === 'undefined' || !src || pins.get(id) === ctx) return '';
  pins.set(id, ctx);
  const img = new Image();
  img.onload = () => {
    pins.delete(id);
    if (!ctx.alive || ctx.map.hasImage(id)) return;
    const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }), S = 104, R = S / 2; c.width = c.height = S;
    g.fillStyle = color; g.beginPath(); g.arc(R, R, R - 1, 0, 7); g.fill();
    g.beginPath(); g.arc(R, R, R - 8, 0, 7); g.clip(); g.drawImage(img, 8, 8, S - 16, S - 16);
    ctx.map.addImage(id, g.getImageData(0, 0, S, S), { pixelRatio: 2 });
    cancelAnimationFrame(ctx.birdFrame); ctx.birdFrame = requestAnimationFrame(() => ctx.alive && drawPins(ctx, d));
  };
  img.onerror = () => pins.delete(id);
  img.src = src;
  return '';
}
function look(ctx, d, s, m) {
  const sel = pick(d, s), c = ramps.green[ctx.theme], cuts = CUTS[sel.kind], v = d.places.map((_, p) => value(d, sel, p, m));
  const empty = x => x == null || (sel.kind === 'bird' ? !some(x) : sel.kind === 'group' && x < .05);
  return { sel, v, empty, color: x => empty(x) ? noData[ctx.theme] : c[cuts.filter(k => x >= k).length], size: x => empty(x) ? .25 : .45 + .75 * Math.sqrt(Math.min(1, x / TOP[sel.kind])) };
}
const each = (v, f) => ['match', ['get', 'i'], ...v.flatMap((x, i) => i ? [i, f(x, i)] : []), f(v[0], 0)];
function drawPins(ctx, d) {
  const s = ctx.state, on = s.photos, load = m => { const { sel, v, empty, color } = look(ctx, d, s, m); return v.map((x, p) => { const b = empty(x) || !on ? -1 : sel.b >= 0 ? sel.b : star(d, p, m, sel.g); return b < 0 ? '' : pin(ctx, d, b, color(x)); }); };
  const ids = load(now(s)), { v, size } = look(ctx, d, s, now(s)), set = (k, x) => ctx.map.setLayoutProperty('bird-photos', k, x);
  set('icon-image', each(v, (_, i) => ids[i])); set('icon-size', ['interpolate', ['linear'], ['zoom'], 9, ['*', .68, each(v, size)], 13, ['*', 1.25, each(v, size)]]);
  load((now(s) + 1) % 12);                                               // have next month's photos ready for the play button
  set('text-offset', ['step', ['zoom'], ['literal', [0, on ? 1.7 : 1.1]], 12.5, ['literal', [0, on ? 2.4 : 1.5]]]);
}

export { share, usual };
export default {
  id: 'birds', icon: 'bird', topic: 'environment',
  question: 'Where can I go birdwatching?', form: 'Photos of the birds to look for, park by park and month by month', placeZoom: 12.5,
  controls: [
    { id: 'bird', type: 'select', label: 'Choose a bird', default: 'all', options: [] },
    { id: 'photos', type: 'toggle', label: 'Show bird photos on the map', default: true },
    { id: 'month', type: 'time', label: 'Month', min: 1, max: 12, default: 5, speed: 1700, loop: true, fmt: v => MONTHS[v - 1] },
  ],
  async load(ctx) {
    const d = await ctx.data('birds');
    this.controls[0].options = [{ value: 'all', label: 'All birds' }, ...d.groups.map((label, i) => ({ value: `group-${i}`, label: `All ${label.toLowerCase()}`, group: 'Groups' })), ...d.birds.map(b => ({ value: b.name, label: b.name, group: d.groups[b.g], g: b.g })).sort((a, b) => a.g - b.g || a.label.localeCompare(b.label))];
    if (!this.controls[0].options.some(o => o.value === ctx.state.bird)) ctx.state.bird = 'all';      // an old link to a bird that is no longer listed
    return d;
  },
  guess: (d, { birds: b }) => ({ prompt: 'How many kinds of birds did people report in New York City’s parks and along its shores from 2021 through 2025?', min: 0, max: 600, step: 10, start: 100, close: 40, answer: Math.round(b.kinds / 10) * 10, fmt: v => fmt.int(v) }),
  finding: (d, { birds: b }) => { const best = b.month.indexOf(Math.max(...b.month)), low = b.month.indexOf(Math.min(...b.month)); return `Birdwatchers reported ${fmt.int(b.kinds)} kinds of birds at ${b.places} places in the city from 2021 through 2025. Many are only passing through: the city is on the Atlantic Flyway, a route birds follow between north and south. ${MONTHS[best]} is the best month. A typical visit then finds about ${Math.round(b.month[best])} kinds of birds, compared with ${Math.round(b.month[low])} in ${MONTHS[low]}. Press play to watch the birds change through the year.`; },
  mount(ctx, d) {
    const dark = ctx.theme === 'dark', edge = dark ? '#16181b' : '#fff', ink = dark ? '#fff' : '#17181a'; spot = -1;
    ctx.geojson('birds', { type: 'FeatureCollection', features: d.places.map((x, i) => ({ type: 'Feature', id: i, properties: { i, t: x.name }, geometry: { type: 'Point', coordinates: x.ll } })) }, { buffer: 64, tolerance: 0 });
    ctx.layer({ id: 'birds', type: 'circle', source: 'birds', paint: { 'circle-stroke-color': edge, 'circle-stroke-width': 1.2, 'circle-opacity': .92 } });
    // Photos sit over the circles. Where they would collide, the place with more to see keeps its photo and the other keeps its circle.
    ctx.layer({ id: 'bird-photos', type: 'symbol', source: 'birds', layout: { 'icon-padding': 0, 'text-optional': true, 'icon-optional': false, 'text-field': ['step', ['zoom'], '', 10.6, ['get', 't']], 'text-font': ['Noto Sans Bold'], 'text-size': 11.5, 'text-anchor': 'top', 'text-max-width': 9 }, paint: { 'text-color': ink, 'text-halo-color': edge, 'text-halo-width': 1.6 } }, 'top');
    ctx.hover(['birds', 'bird-photos'], f => {
      const { i } = f.properties, x = d.places[i], s = ctx.state, m = now(s), sel = pick(d, s), n = x.lists[m], v = value(d, sel, i, m);
      if (v == null) return { title: x.name, sub: `Only ${n} ${n === 1 ? 'visit' : 'visits'} reported in ${MONTHS[m]}, too few to say what is usual.` };
      if (sel.b >= 0) return { img: photo(d.birds[sel.b]), title: x.name, big: some(v) ? `On ${often(v)} of visits` : 'Rarely or never reported', sub: `${d.birds[sel.b].name} in ${MONTHS[m]}, from ${fmt.int(n)} visits` };
      const b = star(d, i, m, sel.g), look = b >= 0 ? `Look for the ${d.birds[b].name}, found on ${often(share(d, b, i, m))} of visits. Click for more.` : '';
      return { img: b >= 0 ? photo(d.birds[b]) : null, title: x.name, big: sel.g >= 0 ? `${v < .95 ? 'Less than one kind' : fmt.int(v) + (Math.round(v) === 1 ? ' kind' : ' kinds')} on a typical visit` : `${Math.round(v)} kinds on a typical visit`, sub: `${sel.g >= 0 ? `${d.groups[sel.g]} in` : 'In'} ${MONTHS[m]}. ${look}`.trim() };
    }, 4);
  },
  /** A click on a photo picks that place, even when zoomed out so far that the click lands a mile away. */
  onClick(ctx, d, e) { const f = ctx.pick(e.point, ['birds', 'bird-photos'], 3); if (!f) return false; const x = d.places[f.properties.i]; ctx.setPlace(x.ll, x.name, false); return true; },
  compares: true,
  onPlace(ctx, d, place) { spot = chosen(d, place); },
  update(ctx, d, s) {
    const { v, color, size } = look(ctx, d, s, now(s)), r = x => 11 * size(x);
    ctx.paint('birds', { 'circle-color': each(v, color), 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, ['*', .75, each(v, r)], 13, ['*', 1.5, each(v, r)]] });
    ctx.map.setLayoutProperty('birds', 'circle-sort-key', each(v, x => x ?? -1));
    ctx.map.setLayoutProperty('bird-photos', 'symbol-sort-key', each(v, x => -(x ?? -1)));
    drawPins(ctx, d);
  },
  answer(ctx, d, place, s) {
    const m = now(s), sel = pick(d, s), near = nearest(d, place.ll), { p, m: away } = near[0], x = d.places[p], month = MONTHS[m], { common, special } = usual(d, p, m, { n: 5, g: sel.g });
    const good = near.filter(n => n.m < 8047 && value(d, sel, n.p, m) != null).sort((a, c) => value(d, sel, c.p, m) - value(d, sel, a.p, m))[0], list = [], v = value(d, sel, p, m);
    if (sel.b < 0) {
      if (special.length) list.push(['More common here than elsewhere', special.map(c => c.name).join(', ')]);
      if (common.length) list.push([special.length ? 'Also easy to find' : `Seen most often in ${month}`, common.map(c => c.name).join(', ')]);
    }
    if (good && good.p !== p && (sel.b < 0 || some(value(d, sel, good.p, m)))) list.push([sel.b < 0 ? 'Most kinds within 5 miles' : 'Best chance within 5 miles', `${d.places[good.p].name}, ${say(d, sel, value(d, sel, good.p, m))}, ${fmt.miles(good.m)} away`]);
    list.push(['Bird walks and advice', 'NYC Bird Alliance', 'https://nycbirdalliance.org/events-birding']);
    return { headline: away < 60 ? x.name : `${x.name} is the closest birding place, ${fmt.miles(away)} away`, text: v == null ? `Too few people reported visits there in ${month} to say what is usual.` : sel.b < 0 ? `A typical visit in ${month} finds ${say(d, sel, v)}.` : `In ${month}, the ${d.birds[sel.b].name} is ${say(d, sel, v)} there.`, list };
  },
  legend(ctx, d, s) {
    const sel = pick(d, s), m = now(s), c = ramps.green[ctx.theme], b = sel.b;
    return [flock(ctx, d, sel), b >= 0 ? hero(ctx, d, b) : gallery(ctx, d, sel, spot, m),
      ramp(b >= 0 ? `Visits in ${MONTHS[m]} that found one` : `${sel.g >= 0 ? d.groups[sel.g] : 'Birds'}: kinds on a typical visit in ${MONTHS[m]}`, c, b >= 0 ? CUTS.bird.map(fmt.pct) : CUTS[sel.kind].map(String), { ends: b >= 0 ? ['Lucky find', 'Almost sure'] : ['Fewer kinds', 'More kinds'] }),
      keys(null, [{ label: b >= 0 || sel.g >= 0 ? 'Not found, or too few visits to say' : 'Too few visits to say', color: noData[ctx.theme], shape: 'dot' }], s.photos && b < 0 ? { hint: sel.g >= 0 ? 'Each photo is the one from this group seen most often there. Its ring uses the colors above.' : 'Each photo is a bird that stands out there this month. Its ring uses the colors above.' } : {})];
  },
  chart(ctx, d, s) {
    const p = spot, sel = pick(d, s), where = p < 0 ? 'at an average place' : `at ${d.places[p].name}`, one = v => v > 0 && v < .95 ? 'Under 1' : fmt.int(v);
    return [calendar(ctx, d, sel, p, now(s)),
      columns(sel.b >= 0 ? `Visits that found the ${d.birds[sel.b].name} ${where}` : `${sel.g >= 0 ? d.groups[sel.g] : 'Birds'}: kinds on a typical visit ${where}`, MONTHS.map((_, m) => (p < 0 ? city(d, sel, m) : value(d, sel, p, m)) || 0),
        { label: m => MONTHS[m], fmt: v => sel.b < 0 ? one(v) : v > 0 && v < 1 ? 'Under 1%' : fmt.pct(v), at: now(s), ticks: [0, 4, 8, 11], onpick: m => ctx.set({ month: m + 1 }) }),
      quiz(ctx, d, now(s))].filter(Boolean);
  },
  table: (ctx, d, s) => {
    const m = now(s), sel = pick(d, s);
    return { title: `Birding places in ${MONTHS[m]}`, columns: [{ key: 'name', label: 'Place' }, { key: 'kinds', label: 'Kinds on a typical visit', fmt: v => v ? fmt.int(v) : 'Too few visits' }, ...(sel.kind === 'all' ? [] : [{ key: 'one', label: sel.b >= 0 ? `Visits that found the ${d.birds[sel.b].name}` : d.groups[sel.g], fmt: v => v < 0 ? 'Too few visits' : sel.b >= 0 ? fmt.pct(v) : fmt.one(v) }]), { key: 'star', label: 'Look for' }, { key: 'seen', label: 'Kinds in all, five years', fmt: fmt.int }, { key: 'lists', label: 'Visits', fmt: fmt.int }],
      rows: d.places.map((x, p) => ({ name: x.name, kinds: x.kinds[m], one: value(d, sel, p, m) ?? -1, star: d.birds[star(d, p, m, sel.g)]?.name || 'Too few visits', seen: x.seen[m], lists: x.lists[m] })) };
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
    { label: 'Brant in January', text: 'These small geese nest in the Arctic and spend the winter in the city’s harbor and bays. By July only a few are left.', camera: { center: [-73.95, 40.62], zoom: 10.8 }, state: { bird: 'Brant', month: 1 } },
    { label: 'Wild parrots all year', text: 'Monk Parakeets come from South America. A colony lives at Green-Wood Cemetery in Brooklyn, even through the winter.', camera: { center: [-73.95, 40.68], zoom: 10.8 }, state: { bird: 'Monk Parakeet', month: 1 } },
  ],
  read: 'Each photo or circle is a park, shore, cemetery, or island where people record the birds they see. Bigger ones mean more kinds of birds on a typical visit. The photo shows a bird that stands out there that month. Click a place to see its birds, or click a bird to see where it goes. Press play to run through the year.',
  caveats: [
    'A “visit” is one checklist that a birdwatcher sent to eBird. Some last ten minutes and some last all day, and experts notice more than beginners. Places popular with experts look richer, so treat small differences as ties.',
    'These are averages over five years, not a report of what is there today. For recent sightings, look up the place on eBird.',
    'Places appear only if people go there and report what they see. A park that is missing may still have plenty of birds. Months with fewer than 20 visits are gray.',
    'Each circle gathers every sighting in one park or shore, and sits on the spot with the most sightings. Distances are measured to that spot, so a big park’s edge may be closer. Birds are not spread evenly within it.',
    'Locations used by fewer than 30 people are left out, because they may be someone’s home. Sightings not tied to one of these places are not counted.',
    'Owls count toward the totals but cannot be looked up. They rest in one spot all day, and crowds can harm them. eBird hides the locations of many owls for the same reason.',
    'The menu lists birds that turn up regularly at three places or more. The total also counts rare strays and a few escaped or released birds.',
    'Photos show one bird of each kind, often a male in spring colors. Females, young birds, and birds in winter can look quite different.',
    'Some places charge admission or limit access, such as the Bronx Zoo, the botanical gardens, and Freshkills Park. Check before you go.',
  ],
  sources: () => [
    { name: 'eBird Observation Dataset, Cornell Lab of Ornithology, via GBIF', url: 'https://doi.org/10.15468/aomfnb', when: '2021 through 2025. Shared under a Creative Commons Attribution license (CC BY 4.0). Totals by place and month were made for this map' },
    { name: 'Bird photos, Wikimedia Commons', url: 'https://commons.wikimedia.org/', when: 'By many photographers, under open licenses. Choose a bird to see who took its photo' },
    { name: 'Parks Properties, NYC Parks', url: 'https://data.cityofnewyork.us/d/enfh-gkve', when: 'Used to group sightings by park' },
    { name: 'Sensitive species in eBird, Cornell Lab of Ornithology', url: 'https://ebird.org/news/sensitive_species', when: 'Why owls are not on this map' },
  ],
};
