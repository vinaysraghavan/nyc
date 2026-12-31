import { categories, ramps } from '../core/colors.js';
import { contains, fmt, metres } from '../core/util.js';
import { keys } from '../core/legend.js';
import { bars } from '../core/charts.js';

const WALK = { half: 'half a mile', quarter: 'a quarter mile' }, METRES = { half: 805, quarter: 402 };
const green = t => categories[t][2], small = { light: '#7c8188', dark: '#a3a9b0' };
const desert = t => t === 'dark' ? ramps.amber.dark[3] : ramps.amber.light[3], away = t => t === 'dark' ? '#4a4e53' : '#c3c6c9';
const sqft = s => s.sqft ? `${fmt.int(Math.round(s.sqft / 500) * 500)} square feet` : 'Size not listed';
const market = t => categories[t][3], DAYS = m => `${m.days}, ${m.hours}`.replace(/,\s*$/, ''), end = s => /\.$/.test(s) ? s : `${s}.`;   // hours often end in p.m.
const SMALL = 'A smaller food store, such as a corner store, deli, pharmacy, or specialty shop.';

export default {
  id: 'groceries', icon: 'cart', topic: 'services',
  question: 'Can I walk to a grocery store?', form: 'Every food store, and the food deserts between them', placeZoom: 14.5,
  controls: [
    { id: 'walk', type: 'segmented', label: 'Count as far', default: 'half', options: [{ value: 'half', label: 'Over half a mile' }, { value: 'quarter', label: 'Over a quarter mile' }] },
    { id: 'small', type: 'toggle', label: 'Show smaller food stores too', default: true },
    { id: 'markets', type: 'toggle', label: 'Show farmers markets', default: false },
  ],
  load: async ctx => { const [stores, far, markets] = await Promise.all([ctx.data('groceries'), ctx.data('groceries_far'), ctx.data('farmers_markets')]); return { stores, far, markets, big: stores.filter(s => s.big) }; },
  guess: (d, s) => { const v = s.groceries.half.away_pct; return { prompt: 'How many of the city’s homes are more than half a mile from a full-size grocery store?', options: ['Fewer than one in ten', 'About one in five', 'About a third', 'About half'], answer: v < 12 ? 0 : v < 27 ? 1 : v < 42 ? 2 : 3 }; },
  finding: (d, { groceries: g }) => `The State licenses ${fmt.int(g.stores)} food stores in the city. About ${fmt.int(Math.round(g.big / 10) * 10)} are full-size grocery stores. Half of all homes are within about ${fmt.int(g.median_ft)} feet of one, in a straight line. By one national test, half a mile, only ${fmt.pct(g.half.away_pct)} of homes are farther, and about ${fmt.int(g.half.desert_people)} people live in food deserts. Use a quarter mile, about a five-minute walk, and that becomes ${fmt.pct(g.quarter.away_pct)} of homes and about ${fmt.int(Math.round(g.quarter.desert_people / 1e4) * 1e4)} people.`,
  mount(ctx, d) {
    const t = ctx.theme, edge = t === 'dark' ? '#16181b' : '#fff';
    for (const k of ['away', 'desert']) ctx.geojson(`food-${k}`, d.far.half[k]);
    ctx.layer({ id: 'food-away', type: 'fill', source: 'food-away', paint: { 'fill-color': away(t), 'fill-opacity': t === 'dark' ? .55 : .6, 'fill-antialias': false } }, 'roads');
    ctx.layer({ id: 'food-desert', type: 'fill', source: 'food-desert', paint: { 'fill-color': desert(t), 'fill-opacity': .7, 'fill-antialias': false } }, 'roads');
    ctx.geojson('stores', { type: 'FeatureCollection', features: d.stores.map((s, i) => ({ type: 'Feature', properties: { i, big: s.big }, geometry: { type: 'Point', coordinates: s.ll } })) });
    const z = (a, b, c) => ['interpolate', ['linear'], ['zoom'], 9, a, 12, b, 16, c];
    ctx.layer({ id: 'stores-small', type: 'circle', source: 'stores', filter: ['==', ['get', 'big'], 0], minzoom: 11, paint: { 'circle-color': small[t], 'circle-radius': z(1, 1.8, 4), 'circle-opacity': z(.55, .75, .9) } });
    ctx.layer({ id: 'stores', type: 'circle', source: 'stores', filter: ['==', ['get', 'big'], 1], paint: { 'circle-color': green(t), 'circle-radius': z(2, 3.4, 8), 'circle-stroke-color': edge, 'circle-stroke-width': z(.5, 1, 2) } });
    ctx.geojson('markets', { type: 'FeatureCollection', features: d.markets.map((m, i) => ({ type: 'Feature', properties: { i }, geometry: { type: 'Point', coordinates: m.ll } })) });
    // A ring around the dot sets markets apart from stores in shape as well as color.
    ctx.layer({ id: 'markets', type: 'circle', source: 'markets', layout: { visibility: 'none' }, paint: { 'circle-color': market(t), 'circle-radius': z(3.2, 5, 10), 'circle-stroke-color': edge, 'circle-stroke-width': z(1.2, 1.8, 3) } });
    ctx.layer({ id: 'markets-ring', type: 'circle', source: 'markets', layout: { visibility: 'none' }, paint: { 'circle-color': 'transparent', 'circle-radius': z(5.2, 7.6, 14), 'circle-stroke-color': market(t), 'circle-stroke-width': z(1, 1.5, 2.5) } });
    ctx.hover(['markets', 'stores', 'stores-small'], f => {
      if (f.layer.id === 'markets') { const m = d.markets[f.properties.i]; return { title: m.name, sub: `Farmers market. ${end(DAYS(m))} ${m.all_year ? 'Open all year' : 'Open part of the year'}${m.ebt ? '. Takes SNAP' : ''}.` }; }
      const s = d.stores[f.properties.i]; return { title: s.name, sub: s.big ? `Full-size grocery store. ${sqft(s)}.` : SMALL };
    });
  },
  update(ctx, d, s) {
    for (const k of ['away', 'desert']) ctx.map.getSource(`food-${k}`)?.setData(d.far[s.walk][k]);
    ctx.map.setLayoutProperty('stores-small', 'visibility', s.small ? 'visible' : 'none');
    for (const id of ['markets', 'markets-ring']) ctx.map.setLayoutProperty(id, 'visibility', s.markets ? 'visible' : 'none');
  },
  answer(ctx, d, place, s) {
    const near = d.big.map(x => ({ ...x, m: metres(place.ll, x.ll) })).sort((a, b) => a.m - b.m), r = near[0];
    // Measure the distance itself. The shading is drawn in 100-metre squares, too coarse to decide one address. Lower-income areas include every place
    // in the quarter-mile food desert, so that shape answers the second question.
    const far = r.m > METRES[s.walk], inDesert = far && contains(d.far.quarter.desert.geometry, place.ll), inAway = far && !inDesert;
    const shops = d.stores.filter(x => !x.big && metres(place.ll, x.ll) < 402).length;
    const fm = s.markets && d.markets.map(m => ({ ...m, m: metres(place.ll, m.ll) })).sort((a, b) => a.m - b.m)[0];
    const extra = fm ? ` The closest farmers market is ${fm.name}, ${fmt.miles(fm.m)} away: ${end(DAYS(fm) + (fm.all_year ? '' : ', for part of the year'))}` : '';
    return { headline: inDesert ? 'In a food desert' : inAway ? `More than ${WALK[s.walk]} from a full grocery` : `${r.name}, ${fmt.miles(r.m)} away`,
      text: `${inDesert || inAway ? `The closest full-size grocery store is ${r.name}, ${fmt.miles(r.m)} away in a straight line. ` : ''}${inDesert ? 'At least one in five people in this census tract are below the poverty line. ' : ''}Within a quarter mile there ${shops === 1 ? 'is 1 smaller food store' : shops ? `are ${fmt.int(shops)} smaller food stores` : 'are no smaller food stores'}.${extra} Next closest full-size stores:`,
      list: near.slice(1, 4).map(x => [x.name, fmt.miles(x.m).replace(' ', '\u00a0')]) };
  },
  legend: (ctx, d, s) => [
    keys('Stores', [{ label: 'Full-size grocery store', color: green(ctx.theme), shape: 'dot', n: fmt.int(d.big.length) }, ...(s.small ? [{ label: 'Smaller food store', color: small[ctx.theme], shape: 'dot', n: fmt.int(d.stores.length - d.big.length) }] : [])],
      { hint: s.small ? 'Smaller stores appear as you zoom in.' : null }),
    s.markets && keys('Farmers markets', [{ label: 'Farmers market', color: market(ctx.theme), shape: 'ring', n: fmt.int(d.markets.length) }], { hint: `${ctx.summary.groceries.market_season} season. ${fmt.int(ctx.summary.groceries.markets_all_year)} are open all year, and ${fmt.int(ctx.summary.groceries.markets_ebt)} take SNAP benefits. Most open one or two days a week.` }),
    keys(`Homes more than ${WALK[s.walk]} from a full-size store`, [{ label: 'Food desert: also a lower-income area', color: desert(ctx.theme) }, { label: 'Other homes this far', color: away(ctx.theme) }])],
  chart: (ctx, d, s) => { const g = ctx.summary.groceries; return bars('Share of homes more than this far from a full-size grocery store', [{ label: 'Half a mile', set: { walk: 'half' }, value: g.half.away_pct, color: s.walk === 'half' ? green(ctx.theme) : 'var(--axis)' }, { label: 'A quarter mile', set: { walk: 'quarter' }, value: g.quarter.away_pct, color: s.walk === 'quarter' ? green(ctx.theme) : 'var(--axis)' }], fmt.pct); },
  table: (ctx, d) => ({ title: 'Full-size grocery stores', columns: [{ key: 'name', label: 'Name' }, { key: 'at', label: 'Address' }, { key: 'sqft', label: 'Square feet', fmt: fmt.int, blank: true }], rows: d.big.map(s => ({ ll: s.ll, name: s.name, at: s.at || 'Not listed', sqft: s.sqft ?? null })) }),
  views: [
    { label: 'St. George, Staten Island', text: 'The largest food desert at half a mile. Up the hill from the ferry, homes are more than half a mile from a full-size store.', camera: { center: [-74.088, 40.639], zoom: 13.6 }, state: { walk: 'half', small: true } },
    { label: 'The Rockaways', text: 'A long, thin strip with few big stores. At a quarter mile, much of it is orange.', camera: { center: [-73.81, 40.594], zoom: 12.6 }, state: { walk: 'quarter', small: true } },
    { label: 'Soundview, the Bronx', text: 'Corner stores on nearly every block, but at a quarter mile large parts are far from a full grocery.', camera: { center: [-73.872, 40.828], zoom: 13.6 }, state: { walk: 'quarter', small: true } },
    { label: 'Midtown Manhattan', text: 'The other extreme: about 30 full-size stores in and around Midtown. Most homes here are within a quarter mile of one.', camera: { center: [-73.985, 40.752], zoom: 13.6 }, state: { walk: 'quarter', small: false } },
  ],
  read: 'Green dots are full-size grocery stores. Gray dots are smaller food stores. Shading marks homes farther than the distance you pick from a full-size store. Orange is a food desert: homes that far away in a census tract where at least one in five people are poor. Search for an address to find the closest store.',
  caveats: ['The State’s list does not say which stores sell fresh food. Here, a full-size grocery store is a supermarket chain, or a store of at least 4,000 square feet with a grocery word in its name, such as market, grocery, or kosher. Some real supermarkets will be missed, and some large shops counted.', 'Distances are straight lines, not walks. Rivers, highways, and rail yards can make a real trip much longer.', 'The U.S. Department of Agriculture uses either half a mile or a mile in cities. Its test for a lower-income area also looks at family income. This map uses only the poverty rate, from the Census Bureau’s survey.', 'Being close to a store says nothing about its prices, its quality, or whether it takes SNAP benefits.', 'Online grocery delivery and food pantries are not counted. Farmers markets can be shown, but they do not change the shading, because most open only a day or two a week for part of the year.', 'The shading is drawn in squares 100 metres across, so its edges are rough. Click a place for its own distance.'],
  sources: s => [{ name: 'Retail Food Stores, New York State Department of Agriculture and Markets', url: 'https://data.ny.gov/d/9a8c-vfzj', when: `October 2026. ${fmt.int(s.groceries.stores)} stores in the city` },
    { name: 'NYC Farmers Markets, Department of Health and Mental Hygiene', url: 'https://data.cityofnewyork.us/d/8vwk-6iz2', when: `${s.groceries.market_season} season. ${fmt.int(s.groceries.markets)} markets` },
    { name: 'Food Access Research Atlas, U.S. Department of Agriculture', url: 'https://www.ers.usda.gov/data-products/food-access-research-atlas/documentation', when: 'The definition of a food desert' },
    { name: `American Community Survey, Census Bureau`, url: 'https://data.census.gov/', when: `${s.acs}. Poverty by census tract` },
    { name: 'PLUTO residential lots, Department of City Planning', url: 'https://data.cityofnewyork.us/d/64uk-42ks', when: 'Number of homes on each lot' }],
};
