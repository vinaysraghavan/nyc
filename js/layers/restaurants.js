import { categories, other, ramps } from '../core/colors.js';
import { fmt, h, metres } from '../core/util.js';
import { keys } from '../core/legend.js';
import { bars } from '../core/charts.js';

const BOROS = ['Manhattan', 'Brooklyn', 'Queens', 'Bronx', 'Staten Island'];
const amber = i => t => ramps.amber[t][i], heat = i => t => ramps.heat[t][i], hue = i => t => categories[t][i], gray = t => other[t];
/** What each choice in the menu shows. `of` gives a restaurant's step in the key, or -1 to leave it out. Strongest first. */
const LISTS = {
  all: { label: 'All five lists', key: 'How many lists each is on', of: r => r.lists > 2 ? 0 : 3 - r.lists,
    steps: [['Three or more', amber(5), 1.5], ['Two', amber(3), 1.2], ['One', amber(2), .85]] },
  michelin: { label: 'Michelin Guide', key: 'Michelin’s rating', of: r => r.michelin == null ? -1 : 3 - r.michelin,
    steps: [['Three stars', heat(4), 1.7], ['Two stars', heat(3), 1.4], ['One star', heat(2), 1.15], ['Bib Gourmand: good food, good value', hue(0), 1], ['Recommended', gray, .75]] },
  nyt: { label: 'New York Times top 100', key: 'Place on the Times list', of: r => r.nyt == null ? -1 : r.nyt <= 10 ? 0 : r.nyt <= 50 ? 1 : 2,
    steps: [['1 to 10', amber(5), 1.6], ['11 to 50', amber(3), 1.2], ['51 to 100', amber(2), 1]] },
  fifty: { label: 'North America’s 50 Best', key: 'On the 50 Best list', of: r => r.fifty == null ? -1 : 0, steps: [['Among the 50', hue(3), 1.4]] },
  beard: { label: 'James Beard awards', key: 'Kind of James Beard award', of: r => !r.beard ? -1 : r.beard.some(b => b[1] !== CLASSIC) ? 0 : 1,
    steps: [['Won in 2026', hue(1), 1.4], ['America’s Classics: loved local places', hue(2), 1.4]] },
  eater: { label: 'Eater 38', key: 'On the Eater list', of: r => r.eater == null ? -1 : 0, steps: [['Among the 38', hue(2), 1.4]] },
};
const CLASSIC = 'America’s Classic', IDS = Object.keys(LISTS);
const STARS = ['Recommended by Michelin', 'Michelin Bib Gourmand', 'One Michelin star', 'Two Michelin stars', 'Three Michelin stars'];
const plain = t => t.toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/[^a-z0-9 ]/g, '');
const honors = r => [r.michelin != null && STARS[r.michelin + 1], r.nyt && `No. ${r.nyt} on the Times list`, r.fifty && `No. ${r.fifty} on North America’s 50 Best`,
  ...(r.beard || []).map(([y, what]) => `James Beard award, ${y}: ${what}`), r.eater && 'Eater 38'].filter(Boolean);
const cost = r => r.price ? '$'.repeat(r.price) : '';
/** The chosen step, if the list on show has it. An old link may ask for one it lacks. */
const picked = s => s.only != null && s.only < LISTS[s.list].steps.length ? s.only : null;
const shown = (d, s) => d.filter(r => { const v = LISTS[s.list].of(r); return v >= 0 && (picked(s) == null || picked(s) === v); });

export default {
  id: 'restaurants', icon: 'fork', topic: 'arts',
  question: 'Where are the city’s most praised places to eat?', form: 'Michelin, the Times top 100, and three more lists', placeZoom: 14.5,
  controls: [{ id: 'list', type: 'select', label: 'Show', default: 'all', options: IDS.map(value => ({ value, label: LISTS[value].label })) }, { id: 'only', type: 'hidden', default: null }],
  load: ctx => ctx.data('restaurants'),
  findLabel: 'Find an address or restaurant',
  /** Restaurants whose name has the typed words, for the search box. */
  find: (d, q) => d.filter(r => plain(r.name).includes(plain(q))).slice(0, 5).map(r => ({ name: r.name, sub: `${r.cuisine}, ${r.boro}`, ll: r.ll })),
  guess: (d, s) => ({ prompt: 'Only about one in eight of the city’s Michelin-starred restaurants is outside Manhattan. How many of the New York Times top 100 are?', min: 0, max: 100, step: 1, start: 15, answer: s.restaurants.nyt_outside, close: 6, fmt: v => `${v} of 100` }),
  finding: (d, { restaurants: r }) => `The critics’ lists disagree about where good food is. Of ${fmt.int(r.starred)} restaurants with Michelin stars, only ${fmt.int(r.starred_outside)} are outside Manhattan. Of the 100 the New York Times likes best, ${fmt.int(r.nyt_outside)} are. ${fmt.int(r.nyt_no_michelin)} of the Times 100 are not in the Michelin Guide at all, such as spots for momos in Queens, tamales in Harlem, and doubles in Brooklyn. Only ${fmt.int(r.several)} of the ${fmt.int(r.n)} restaurants on this map are on more than one list.`,
  mount(ctx, d) {
    const t = ctx.theme, dark = t === 'dark', edge = dark ? '#16181b' : '#fff';
    ctx.geojson('restaurants', { type: 'FeatureCollection', features: d.map((r, i) => ({ type: 'Feature', properties: { i, t: r.name, ...Object.fromEntries(IDS.map(k => [k, LISTS[k].of(r)])) }, geometry: { type: 'Point', coordinates: r.ll } })) });
    ctx.layer({ id: 'restaurants', type: 'circle', source: 'restaurants', paint: { 'circle-stroke-color': dark ? '#16181b' : '#4a3a2c', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9, .5, 14, 1.2] } });
    ctx.layer({ id: 'restaurant-names', type: 'symbol', source: 'restaurants', minzoom: 13.5, layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Regular'], 'text-size': 11.5, 'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': .9, 'text-max-width': 9 },
      paint: { 'text-color': dark ? '#dfe3e8' : '#3a3f45', 'text-halo-color': edge, 'text-halo-width': 1.5 } });
    ctx.hover(['restaurants'], f => { const r = d[f.properties.i]; return { title: r.name, sub: `${[r.cuisine, cost(r)].filter(Boolean).join(', ')}. ${honors(r).join('. ')}.${r.more ? ' Has more than one location.' : ''}` }; });
  },
  update(ctx, d, s, patch) {
    if (patch?.list && !('only' in patch)) s.only = null;          // a step in one list means nothing in another
    const { steps } = LISTS[s.list], v = ['get', s.list], by = f => ['match', v, ...steps.slice(1).flatMap((x, i) => [i + 1, f(x)]), f(steps[0])];
    const color = steps.length > 1 ? by(x => x[1](ctx.theme)) : steps[0][1](ctx.theme), size = n => steps.length > 1 ? by(x => x[2] * n) : steps[0][2] * n;
    ctx.map.setPaintProperty('restaurants', 'circle-color', color);
    ctx.map.setPaintProperty('restaurants', 'circle-radius', ['interpolate', ['linear'], ['zoom'], 9, size(2.9), 12, size(4.6), 16, size(8.5)]);
    ctx.map.setLayoutProperty('restaurants', 'circle-sort-key', ['-', 0, v]);        // the strongest on top
    ctx.map.setLayoutProperty('restaurant-names', 'symbol-sort-key', v);
    for (const id of ['restaurants', 'restaurant-names']) ctx.map.setFilter(id, picked(s) == null ? ['>=', v, 0] : ['==', v, picked(s)]);
  },
  answer(ctx, d, place, s) {
    const near = shown(d, s).map(r => ({ ...r, m: metres(place.ll, r.ll) })).sort((a, b) => a.m - b.m), walk = near.filter(r => r.m <= 804).length;
    return {
      headline: walk ? `${walk === 1 ? 'One praised restaurant' : `${fmt.int(walk)} praised restaurants`} within half a mile` : `The closest praised restaurant is ${fmt.miles(near[0].m)} away`,
      text: s.list === 'all' && s.only == null ? 'The closest ones on any of the five lists, in a straight line.' : 'The closest ones of those now on the map, in a straight line.',
      list: near.slice(0, 6).map(r => [r.name, `${r.cuisine}. ${honors(r)[0]}, ${fmt.miles(r.m)}`, r.web]),
    };
  },
  legend(ctx, d, s) {
    const { key, steps, of } = LISTS[s.list];
    const top = s.list === 'nyt' && h('div', { class: 'legend' }, h('div', { class: 't' }, 'The Times top ten'), h('ul', { class: 'spots' }, d.filter(r => r.nyt <= 10).sort((a, b) => a.nyt - b.nyt).map(r =>
      h('li', {}, h('button', { onclick: () => ctx.flyTo({ center: r.ll, zoom: 15.5 }) }, `${r.nyt}. ${r.name}, ${r.hood}`)))));
    return [keys(key, steps.map(([label, color], i) => ({ label, color: color(ctx.theme), shape: 'dot', n: fmt.int(d.filter(r => of(r) === i).length) })),
      steps.length > 1 ? { only: picked(s), pick: only => ctx.set({ only }), hint: 'Click one to see it alone.' } : {}), top].filter(Boolean);
  },
  chart(ctx, d, s) {
    const on = shown(d, { ...s, only: null });
    return bars(`${s.list === 'all' ? 'Restaurants on any list' : LISTS[s.list].label}, by borough`, BOROS.map(b => ({ label: b, value: on.filter(r => r.boro === b).length })), fmt.int);
  },
  table: (ctx, d) => ({ title: 'Praised restaurants', columns: [{ key: 'name', label: 'Restaurant' }, { key: 'cuisine', label: 'Cuisine' }, { key: 'boro', label: 'Borough' }, { key: 'price', label: 'Price, from Michelin' }, { key: 'michelin', label: 'Michelin' }, { key: 'nyt', label: 'Times rank' }, { key: 'fifty', label: '50 Best rank' }, { key: 'beard', label: 'James Beard award' }, { key: 'eater', label: 'Eater 38' }],
    rows: d.map(r => ({ ll: r.ll, name: r.name, cuisine: r.cuisine, boro: r.boro, price: cost(r) || 'Not listed', michelin: r.michelin == null ? 'Not listed' : STARS[r.michelin + 1], nyt: r.nyt || 'Not listed', fifty: r.fifty || 'Not listed', beard: r.beard ? r.beard.map(b => b.join(' ')).join('; ') : 'None', eater: r.eater ? 'Yes' : 'No' })) }),
  views: [
    { label: 'Stars in Manhattan', text: 'Nearly all the city’s starred restaurants are below Central Park’s north end in Manhattan. All five with three stars are there.', camera: { center: [-73.985, 40.745], zoom: 12.1 }, state: { list: 'michelin', only: null } },
    { label: 'Jackson Heights and Elmhurst', text: 'Twelve of the Times 100 are within about a mile and a half: momos, Thai, Malaysian, Indonesian, Taiwanese, and more. None of the twelve has a Michelin star.', camera: { center: [-73.884, 40.743], zoom: 13.8 }, state: { list: 'nyt', only: null } },
    { label: 'Good food for less', text: 'Bib Gourmand is Michelin’s award for good food at a good price. Nearly half of the 76 are outside Manhattan.', camera: { center: [-73.96, 40.71], zoom: 11.2 }, state: { list: 'michelin', only: 3 } },
    { label: 'The old favorites', text: 'The James Beard Foundation honors local places that have lasted, from Peter Luger, open since 1887, to Sylvia’s in Harlem.', camera: { center: [-73.95, 40.72], zoom: 10.4 }, state: { list: 'beard', only: 1 } },
    { label: 'Where the critics agree', text: 'Le Bernardin, Kabawa, Lei, and Le Veau d’Or are each on four of the five lists. No restaurant is on all five.', camera: { center: [-73.98, 40.735], zoom: 12 }, state: { list: 'all', only: 0 } },
  ],
  read: 'Each dot is a restaurant on at least one of five well-known lists. Use the menu to see one list at a time. Larger, stronger dots have more praise. Search for a restaurant by name, or for an address to find what is closest.',
  caveats: [
    'These lists are opinions. They reflect what a few critics and inspectors ate, and they miss thousands of good places. A blank area on this map does not mean the food there is bad.',
    'Michelin’s stars and Bib Gourmands are from December 14, 2026. The “Recommended” ones are from just before that date, so a few may have changed. Restaurants that lost a star or a Bib Gourmand this year are left out unless they are on another list.',
    'A restaurant with several locations is shown once, at the one the list names. Two are street vendors, Amdo Momo and Chalupas Poblanas El Tlecuile, so their spots are approximate.',
    'Dollar signs come from Michelin, so places it does not list have none. Restaurants close and move often, so check before you go.',
    'The James Beard list has only restaurants that won in 2026, and every New York City winner of America’s Classics that is still open.',
  ],
  sources: () => [
    { name: 'The 100 Best Restaurants in New York City, The New York Times', url: 'https://www.nytimes.com/interactive/2026/dining/best-nyc-restaurants.html', when: 'May 2026' },
    { name: 'Michelin stars and Bib Gourmands, as reported by Eater New York and Around the Glass', url: 'https://www.aroundtheglass.com/world/michelin-star-restaurants-new-york', when: 'December 2026' },
    { name: 'Michelin restaurant addresses, prices, and recommendations, collected by Jerry Ng', url: 'https://github.com/ngshiheng/michelin-my-maps', when: 'December 2, 2026' },
    { name: 'North America’s 50 Best Restaurants', url: 'https://www.theworlds50best.com/stories/News/north-americas-50-best-restaurants-2026-1-50-list.html', when: 'May 2026' },
    { name: 'James Beard awards, James Beard Foundation', url: 'https://www.jamesbeard.org/stories/james-beard-award-winners-2026', when: '1998 to 2026' },
    { name: 'The 38 Best Restaurants in New York City, Eater', url: 'https://ny.eater.com/maps/best-new-york-restaurants-38-map', when: 'October 2026' },
    { name: 'Other addresses, restaurant inspections, Health Department', url: 'https://data.cityofnewyork.us/d/43nn-pn8j', when: 'December 2026' },
    { name: 'A few addresses, © OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright', when: 'December 2026. Open Database License' },
  ],
};
