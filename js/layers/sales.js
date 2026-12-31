import { categories, diverging, ramps } from '../core/colors.js';
import { contains, fmt } from '../core/util.js';
import { keys, ramp } from '../core/legend.js';
import { bars, lines } from '../core/charts.js';
import { stepColor } from './areas.js';
import { buildingAt } from './buildings.js';

const NAMES = { all: 'All homes', one: 'One-family houses', two: 'Two- and three-family houses', condo: 'Condos', coop: 'Co-ops' };
const EACH = { all: 'home', one: 'one-family house', two: 'two- or three-family house', condo: 'condo', coop: 'co-op' };
const PRICE = { all: [500e3, 650e3, 800e3, 1e6, 1.4e6], one: [650e3, 750e3, 850e3, 1e6, 1.4e6], two: [850e3, 950e3, 1.1e6, 1.4e6, 1.8e6], condo: [500e3, 700e3, 900e3, 1.3e6, 2e6], coop: [250e3, 325e3, 450e3, 650e3, 900e3] };
const CHANGE = [-20, -5, 5, 20], YEARS = [6, 8, 10, 12, 16], ENOUGH = 20;      // fewer sales than this say little about a neighborhood
const BOROS = ['Manhattan', 'Bronx', 'Brooklyn', 'Queens', 'Staten Island'];
/** $860,000 as "$860k", and $1,250,000 as "$1.25M". */
export const cost = v => v >= 1e6 ? `$${+(v / 1e6).toFixed(2)}M` : `$${Math.round(v / 1000)}k`;
/** How a price changed after inflation, in percent. */
export const real = (now, then, rise) => 100 * (now / then / rise - 1);
/** "up 12%" and so on, for a change in percent. */
export const moved = c => Math.abs(c) < .5 ? 'about the same' : `${c > 0 ? 'up' : 'down'} ${fmt.pct(Math.abs(c))}`;
const month = t => new Date(`${t}-15T12:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
const close = (ctx, d) => ctx.map.getZoom() >= d.zoom, sold = n => `${fmt.int(n)} sale${n === 1 ? '' : 's'}`;
const breaks = s => s.show === 'price' ? PRICE[s.kind] : s.show === 'change' ? CHANGE : YEARS;
const tones = (t, s) => s.show === 'price' ? ramps.green[t] : s.show === 'change' ? diverging[t] : ramps.amber[t];
const field = s => `${{ price: 'm', change: 'c', income: 'i' }[s.show]}_${s.kind}`;

export default {
  id: 'sales', icon: 'tag', topic: 'people',
  question: 'What do homes sell for here?', form: 'Recent sale prices, by neighborhood and building', placeZoom: 16,
  controls: [
    { id: 'show', type: 'segmented', label: 'Color by', default: 'price', options: [{ value: 'price', label: 'Price' }, { value: 'change', label: 'Change since 2016' }, { value: 'income', label: 'Years of income' }] },
    { id: 'kind', type: 'select', label: 'Kind of home', default: 'all', options: Object.entries(NAMES).map(([value, label]) => ({ value, label })) },
    { id: 'step', type: 'hidden', default: null },
  ],
  async load(ctx) {
    const d = await ctx.data('sales');
    d.areas ||= { type: 'FeatureCollection', features: ctx.ntas.features.map(f => {
      const { nta, name, income } = f.properties, props = { nta, name };
      for (const [k, v] of Object.entries(d.hoods[nta] || {})) if (v.m && v.n >= ENOUGH) { props[`m_${k}`] = v.m; if (v.h[0]) props[`c_${k}`] = real(v.m, v.h[0], d.rise); if (income) props[`i_${k}`] = v.m / income; }
      return { ...f, properties: props };
    }) };
    return { ...d, mine: null };
  },
  guess: (d, { sales: s }) => ({ prompt: 'Of the homes sold in the city in the past year, half went for more than this price and half for less. What is it?', min: 200, max: 2000, step: 10, start: 1200, close: 80, answer: s.all.m / 1000, fmt: v => cost(v * 1000) }),
  finding: (d, { sales: s }) => { const c = k => real(s[k].m, s[k].h[0], s.rise); return `The typical home sold for $${fmt.int(s.all.m)} in the past year. That is ${fmt.pct(100 * (s.all.m / s.all.h[0] - 1))} more than in 2016, but nearly everything costs more now. After inflation, homes are ${moved(c('all'))}. One-family houses are ${moved(c('one'))}, while co-ops are ${moved(c('coop'))} and condos are ${moved(c('condo'))}.`; },
  mount(ctx, d) {
    const z = d.zoom, dark = ctx.theme === 'dark', edge = dark ? '#16181b' : '#fff', src = { source: 'sales', 'source-layer': 'sales' };
    ctx.geojson('sales-areas', d.areas); ctx.tiles('sales', 'sales', z, d.tiles); ctx.tiles('buildings', 'buildings', z, d.all); ctx.hideBasemapBuildings();
    ctx.layer({ id: 'sales-areas', type: 'fill', source: 'sales-areas', paint: { 'fill-color': '#888', 'fill-opacity': .85 } }, 'roads');
    ctx.layer({ id: 'sales-few', type: 'fill', source: 'sales-areas', paint: { 'fill-pattern': ctx.hatch(), 'fill-opacity': .7 } }, 'roads');
    ctx.layer({ id: 'sales-edge', type: 'line', source: 'sales-areas', paint: { 'line-color': edge, 'line-width': .8 } });
    ctx.layer({ id: 'sales-rest', type: 'fill', source: 'buildings', 'source-layer': 'buildings', minzoom: z, filter: ['!', ['has', 'g']], paint: { 'fill-color': dark ? '#33383e' : '#dfe2e5' } }, 'roads');
    ctx.layer({ id: 'sales-each', type: 'fill', ...src, minzoom: z, paint: { 'fill-color': '#888' } }, 'roads');
    ctx.layer({ id: 'sales-line', type: 'line', ...src, minzoom: z + 1, paint: { 'line-color': edge, 'line-width': ['interpolate', ['linear'], ['zoom'], z + 1, .3, z + 4, 1.5] } }, 'roads');
    ctx.layer({ id: 'sales-mine', type: 'line', source: 'buildings', 'source-layer': 'buildings', minzoom: z, filter: ['==', ['id'], -1], layout: { 'line-join': 'round' }, paint: { 'line-color': dark ? '#fff' : '#17181a', 'line-width': 3 } });
    ctx.hover(['sales-each', 'sales-areas', 'sales-few'], f => {
      const p = f.properties, s = ctx.state;
      if (f.layer.id === 'sales-each') return { big: cost(p.m), title: p.a, sub: p.n > 1 ? `Typical of ${sold(p.n)} in three years, from ${cost(p.lo)} to ${cost(p.hi)}` : `Sold in ${month(p.t)}` };
      const v = p[field(s)], k = d.hoods[p.nta]?.[s.kind];
      if (v == null) return { title: p.name, sub: k?.n ? `${sold(k.n)} in the past year${k.n < ENOUGH ? ', too few to compare' : ''}` : 'No sales in the past year' };
      return { big: s.show === 'price' ? cost(v) : s.show === 'change' ? moved(v) : `${fmt.one(v)} years`, title: p.name, sub: s.show === 'price' ? `Typical ${EACH[s.kind]}, from ${sold(k.n)}` : s.show === 'change' ? `since 2016, after inflation. Now ${cost(k.m)}` : `of a typical household’s income to match a price of ${cost(k.m)}` };
    }, 0);
    let was = close(ctx, d); ctx.on('zoomend', () => { if (close(ctx, d) !== was) { was = close(ctx, d); ctx.refresh(true); } });
  },
  update(ctx, d, s, patch) {
    if ((patch?.show || patch?.kind) && !('step' in patch)) s.step = null;
    const t = ctx.theme, near = s.show === 'price', v = ['get', field(s)], b = breaks(s), c = tones(t, s), vis = (id, on) => ctx.map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    ctx.paint('sales-areas', { 'fill-color': stepColor(t, v, b, c, ['has', field(s)]) });
    ctx.paint('sales-each', { 'fill-color': stepColor(t, ['get', 'm'], PRICE[s.kind], ramps.green[t]) });
    ctx.paint('sales-areas', { 'fill-opacity': near ? ['step', ['zoom'], .85, d.zoom, 0] : .85 }); for (const id of ['sales-each', 'sales-line', 'sales-rest', 'sales-mine']) vis(id, near);
    const only = x => s.step == null ? [] : [['>=', x, b[s.step - 1] ?? -1e9], ['<', x, b[s.step] ?? 1e12]];
    ctx.map.setFilter('sales-areas', ['all', ['has', field(s)], ...only(v)]); ctx.map.setFilter('sales-few', ['!', ['has', field(s)]]);
    ctx.paint('sales-few', { 'fill-opacity': near ? ['step', ['zoom'], .7, d.zoom, 0] : .7 });
    const of = s.kind === 'all' ? [] : [['==', ['get', 'k'], d.kinds.indexOf(s.kind)]], f = ['all', ...of, ...(near ? only(['get', 'm']) : [])];
    for (const id of ['sales-each', 'sales-line']) ctx.map.setFilter(id, f);
  },
  /** Once the map settles, outline the building at the spot and read its sales, if it had any. */
  onPlace(ctx, d, place) {
    d.mine = null; d.asked = place; ctx.map.setFilter('sales-mine', ['==', ['id'], -1]);
    if (!place) return;
    ctx.map.once('idle', () => {
      if (!ctx.alive || d.asked !== place || !close(ctx, d) || ctx.state.show !== 'price') return;
      const f = buildingAt(ctx, 'sales-rest', place.ll), hit = buildingAt(ctx, 'sales-each', place.ll);
      d.mine = hit && (!f || contains(hit.geometry, place.ll) || !contains(f.geometry, place.ll)) ? hit.properties : f ? false : null;
      if (f) ctx.map.setFilter('sales-mine', ['==', ['id'], f.id]);
      ctx.updatePlace();
    });
  },
  answer(ctx, d, place, s) {
    const area = d.areas.features.find(f => contains(f.geometry, place.ll))?.properties, v = area && d.hoods[area.nta], m = d.mine, a = v?.[s.kind];
    if (!v && !m) return null;
    const list = m ? [['Address', m.a], m.n > 1 && ['Range', `${cost(m.lo)} to ${cost(m.hi)}`], ['Latest sale', `${cost(m.p)}, ${month(m.t)}`], m.f && ['Size', `${fmt.int(m.f)} square feet`], m.y && ['Built', String(m.y)]].filter(Boolean) : [];
    for (const k of d.kinds) if (v?.[k]?.m) list.push([`${NAMES[k]} nearby`, `${cost(v[k].m)}, from ${sold(v[k].n)}`]);
    const c = area?.[`c_${s.kind}`], i = area?.[`i_${s.kind}`];
    const around = a?.m ? `In ${area.name}, the typical ${EACH[s.kind]} sold for ${cost(a.m)} in the past year, and the middle half sold for ${cost(a.q[0])} to ${cost(a.q[1])}.${c == null ? '' : ` After inflation, that is ${moved(c)} since 2016.`}${i == null ? '' : ` It equals about ${fmt.int(i)} years of income for a typical household there.`}` : area ? `Few ${s.kind === 'all' ? 'homes' : NAMES[s.kind].toLowerCase()} sold in ${area.name} in the past year.` : '';
    if (m) return { headline: m.n > 1 ? `${cost(m.m)} is typical in this building` : `Sold for ${cost(m.p)}`, text: `${m.n > 1 ? `It had ${sold(m.n)} in the past three years. ` : ''}${around}`, list };
    return { headline: m === false ? 'No sales in this building in three years' : a?.m ? `${cost(a.m)} is typical here` : 'Few sales here', text: around, list };
  },
  legend(ctx, d, s) {
    const t = ctx.theme, near = close(ctx, d) && s.show === 'price', o = { only: s.step, pick: step => ctx.set({ step }) };
    const main = s.show === 'price' ? ramp(near ? 'Typical sale price in each building' : `Price of a typical ${EACH[s.kind]}`, tones(t, s), breaks(s).map(cost), o)
      : s.show === 'change' ? ramp('Change in price since 2016, after inflation', tones(t, s), CHANGE.map(v => `${v > 0 ? '+' : '−'}${Math.abs(v)}%`), { ...o, ends: ['Cheaper', 'Costlier'] })
      : ramp('Price of a typical home, in years of local income', tones(t, s), YEARS.map(String), o);
    return [main, !near && keys(null, [{ label: `Fewer than ${ENOUGH} sales`, color: '', shape: 'hatch' }])].filter(Boolean);
  },
  chart(ctx, d, s) {
    const S = ctx.summary.sales, c = categories[ctx.theme], x = [...d.years, 'Past year'];
    if (s.show === 'income') return bars(`Price of a typical ${EACH[s.kind]}`, BOROS.filter(b => S[s.kind].boro[b]).map(label => ({ label, value: S[s.kind].boro[label], color: ramps.green[ctx.theme][3] })).sort((a, b) => b.value - a.value), cost);
    // As paid and in today's dollars, the lines end at the same point, so only the fair comparison is drawn.
    const today = k => [...S[k].h.map((v, i) => v * d.worth[i]), S[k].m];
    if (s.kind === 'all') return lines('Typical price, in today’s dollars', x, d.kinds.map((k, i) => ({ label: ['1-family', '2-3 family', 'Condo', 'Co-op'][i], values: today(k), color: c[i] })), cost);
    return lines(`Price of a typical ${EACH[s.kind]}, in today’s dollars`, x, [{ label: 'Past year', values: today(s.kind), color: c[d.kinds.indexOf(s.kind)] }], cost);
  },
  table: (ctx, d, s) => ({ title: `${NAMES[s.kind]}: sales by neighborhood`, columns: [{ key: 'name', label: 'Neighborhood' }, { key: 'n', label: 'Sales, past year', fmt: fmt.int }, { key: 'm', label: 'Typical price', fmt: cost }, { key: 'c', label: 'Since 2016, after inflation', fmt: v => v == null ? 'Not enough sales' : moved(v) }, { key: 'i', label: 'Years of local income', fmt: v => v == null ? 'No data' : fmt.one(v) }],
    rows: d.areas.features.map(f => f.properties).filter(p => p[`m_${s.kind}`]).map(p => ({ name: p.name, n: d.hoods[p.nta][s.kind].n, m: p[`m_${s.kind}`], c: p[`c_${s.kind}`], i: p[`i_${s.kind}`] })).sort((a, b) => b.m - a.m) }),
  views: [
    { label: 'Co-ops, high and low', text: 'A typical co-op costs about $1.9 million on the Upper East Side near Central Park. In Bedford Park, in the Bronx, it is about $166,000.', camera: { center: [-73.93, 40.82], zoom: 11.4 }, state: { show: 'price', kind: 'coop', step: null } },
    { label: 'Where prices fell', text: 'After inflation, homes in the West Village, Tribeca, and Hell’s Kitchen sell for at least a quarter less than in 2016.', camera: { center: [-73.985, 40.745], zoom: 11.6 }, state: { show: 'change', kind: 'all', step: null } },
    { label: 'Bed-Stuy, house by house', text: 'In eastern Bedford-Stuyvesant, one-family houses cost about three-quarters more than in 2016, even after inflation.', camera: { center: [-73.932, 40.684], zoom: 14.6 }, state: { show: 'price', kind: 'all', step: null } },
    { label: 'Out of reach', text: 'In Borough Park and South Williamsburg, a typical home costs 30 or more years of a typical household’s income.', camera: { center: [-73.975, 40.67], zoom: 11.2 }, state: { show: 'income', kind: 'all', step: null } },
  ],
  read: 'From afar, color shows the typical price in each neighborhood over the past year: half of homes sold for more, half for less. Zoom in to see each building with a sale in the past three years. Click one for its latest price, or pick a kind of home to compare like with like.',
  caveats: [
    'Homes differ in size, and this data gives no size for most apartments. A neighborhood of large houses will look costlier than one of studios.',
    'Lines and changes since 2016 are adjusted for inflation. The mix of homes sold also changes from year to year. A burst of new condos can raise a typical price even if no single home gained value. Choosing one kind of home helps.',
    'Buying a co-op means buying shares in the building, often with higher monthly fees. That is one reason co-ops cost less than condos.',
    'We leave out sales below $50,000, or $100,000 for houses, since most are gifts or transfers within families. We also leave out homes sold together at one price. Some discounted or below-market sales remain.',
    'Years of income compares prices with what current residents earn, most of whom rent. Buyers may earn more or less. It leaves out mortgage interest, taxes, and fees.',
    'Inflation uses consumer prices in the New York area, which include the cost of housing.',
    'A sale price is not an estimate of what your home is worth.',
  ],
  sources: ({ sales: s }) => [
    { name: 'Citywide Rolling Calendar Sales, Department of Finance', url: 'https://data.cityofnewyork.us/d/usep-8jbt', when: `Through ${month(s.to.slice(0, 7))}. ${fmt.int(s.all.n)} home sales in the past year` },
    { name: 'Citywide Annualized Calendar Sales', url: 'https://data.cityofnewyork.us/d/w2pb-icbu', when: '2016 to 2025' },
    { name: 'Consumer prices in the New York area, U.S. Bureau of Labor Statistics', url: 'https://data.bls.gov/timeseries/CUURS12ASA0' }, { name: 'Median household income, American Community Survey', url: 'https://data.census.gov/table/ACSDT5Y2024.B19013' },
    { name: 'Digital Tax Map: Condominiums', url: 'https://data.cityofnewyork.us/d/p8u6-a6it', when: 'To match apartments with buildings' }, { name: 'Building Footprints, City of New York', url: 'https://data.cityofnewyork.us/d/5zhs-2jue', when: 'Outlines' },
  ],
};
