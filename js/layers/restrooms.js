import { categories, other } from '../core/colors.js';
import { fmt, metres } from '../core/util.js';
import { keys } from '../core/legend.js';
import { bars } from '../core/charts.js';

const water = t => categories[t][2], tap = f => [f.n > 1 ? `${f.n} drinking fountains` : 'Drinking fountain', f.fill && 'with a bottle filler', f.dog && 'with a bowl for dogs'].filter(Boolean).join(' ').replace(' with a bowl', f.fill ? ' and a bowl' : ' with a bowl');
const states = ['Open all year', 'Open part of the year', 'Closed for now'], STEP_FREE = 'Fully Accessible';
const kinds = { Park: 'Parks', Library: 'Libraries', 'Public Plaza': 'Plazas', Transit: 'Transit hubs', 'Privately Owned Public Space': 'Privately owned public spaces', EDC: 'Other City sites' };
const colors = t => [categories[t][0], categories[t][1], other[t]];
const fits = (r, s) => (s.show !== 'new' || r.new) && (!s.ada || r.ada === STEP_FREE) && (!s.baby || r.baby);
const hours = r => r.hours ? r.hours.replace(/\s*;\s*/g, '; ') : 'Hours not listed';
const brief = r => { const t = hours(r); return t.length > 60 ? 'Hours vary by day' : t; };
const OPEN = 'Free. Open the door by text message, app, or entry card.';
const access = { [STEP_FREE]: 'Wheelchair accessible', 'Partially Accessible': 'Partly wheelchair accessible', 'Limited Accessibility': 'Limited wheelchair access', 'Not Accessible': 'Not wheelchair accessible' };

export default {
  id: 'restrooms', icon: 'restroom', topic: 'services',
  question: 'Where can I find a restroom?', form: 'Public restrooms and drinking fountains', placeZoom: 15,
  controls: [
    { id: 'show', type: 'segmented', label: 'Show', default: 'all', options: [{ value: 'all', label: 'All restrooms' }, { value: 'new', label: 'New modular units' }] },
    { id: 'ada', type: 'toggle', label: 'Only fully wheelchair accessible', default: false },
    { id: 'baby', type: 'toggle', label: 'Only with a changing table', default: false },
    { id: 'water', type: 'toggle', label: 'Show drinking fountains', default: false },
    { id: 'only', type: 'hidden', default: null },
  ],
  load: async ctx => { const [d, taps] = await Promise.all([ctx.data('restrooms'), ctx.data('fountains')]); return Object.assign([...d], { taps }); },
  guess: (d, s) => { const v = s.restrooms.near_pct; return { prompt: 'How many of the city’s homes are within a quarter mile of a working public restroom?', options: ['About a quarter', 'Fewer than half', 'About two thirds', 'Nearly all'], answer: v < 33 ? 0 : v < 50 ? 1 : v < 80 ? 2 : 3 }; },
  finding: (d, s) => `The City lists ${fmt.int(s.restrooms.working)} working public restrooms, and ${fmt.pct(100 * s.restrooms.parks / s.restrooms.working)} are in parks. ${fmt.pct(s.restrooms.near_pct)} of homes have one within a quarter mile. Some ${fmt.int(s.restrooms.seasonal)} restrooms open for only part of the year, and another ${fmt.int(s.restrooms.closed)} are closed for now.`,
  mount(ctx, d) {
    const c = colors(ctx.theme), edge = ctx.theme === 'dark' ? '#16181b' : '#fff', v = ['get', 's'], z = (a, b) => ['interpolate', ['linear'], ['zoom'], 9, a, 15, b];
    ctx.geojson('restrooms', { type: 'FeatureCollection', features: d.map((r, i) => ({ type: 'Feature', properties: { i, s: r.s, ada: +(r.ada === STEP_FREE), baby: r.baby, new: r.new }, geometry: { type: 'Point', coordinates: r.ll } })) });
    // Drinking fountains sit underneath, as smaller dots, so restrooms stay easy to find.
    ctx.geojson('fountains', { type: 'FeatureCollection', features: d.taps.map((f, i) => ({ type: 'Feature', properties: { i }, geometry: { type: 'Point', coordinates: f.ll } })) });
    ctx.layer({ id: 'fountains', type: 'circle', source: 'fountains', layout: { visibility: 'none' }, paint: { 'circle-radius': z(1.1, 5), 'circle-color': water(ctx.theme), 'circle-stroke-color': edge, 'circle-stroke-width': z(0, 1) } }, 'top');
    // Closed ones are hollow, so the difference does not rest on color alone.
    ctx.layer({ id: 'restrooms', type: 'circle', source: 'restrooms', layout: { 'circle-sort-key': ['-', 0, v] }, paint: { 'circle-radius': z(['match', v, 2, 2, 2.8], ['match', v, 2, 7, 9]), 'circle-color': ['match', v, 0, c[0], 1, c[1], edge], 'circle-stroke-color': ['match', v, 2, c[2], edge], 'circle-stroke-width': z(.7, 2.2) } }, 'top');
    ctx.hover(['restrooms', 'fountains'], f => { if (f.layer.id === 'fountains') { const t = d.taps[f.properties.i]; return { title: t.name, sub: `${tap(t)}. Usually off in winter.` }; } const r = d[f.properties.i]; return { big: r.s === 2 ? r.why : states[r.s], title: r.name, sub: r.s === 2 ? '' : [brief(r), access[r.ada]].filter(Boolean).join('. ') }; });
  },
  update(ctx, d, s) {
    ctx.map.setLayoutProperty('fountains', 'visibility', s.water ? 'visible' : 'none');
    // With only a few on the map, the dots can be larger.
    const grow = s.show === 'new' ? 2 : 1, v = ['get', 's']; ctx.paint('restrooms', { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, ['match', v, 2, 2 * grow, 2.8 * grow], 15, ['match', v, 2, 7, 9]] });
    ctx.map.setFilter('restrooms', ['all', ...(s.only == null ? [] : [['==', ['get', 's'], s.only]]), ...(s.show === 'new' ? [['==', ['get', 'new'], 1]] : []), ...(s.ada ? [['==', ['get', 'ada'], 1]] : []), ...(s.baby ? [['==', ['get', 'baby'], 1]] : [])]);
  },
  answer(ctx, d, place, s) {
    const near = d.filter(r => r.s < 2 && fits(r, s)).map(r => ({ ...r, m: metres(place.ll, r.ll) })).sort((a, b) => a.m - b.m).slice(0, 4), r = near[0];
    const t = s.water && d.taps.map(f => ({ ...f, m: metres(place.ll, f.ll) })).sort((a, b) => a.m - b.m)[0], drink = t ? `The closest drinking fountain is in ${t.name}, ${fmt.miles(t.m)} away${t.fill ? ', with a bottle filler' : ''}. ` : '';
    if (!r) return null;
    return { headline: `${r.name}, ${fmt.miles(r.m)} away`, text: `${hours(r)}. ${r.s === 1 ? 'Open only part of the year. ' : ''}${access[r.ada] ? `${access[r.ada]}. ` : ''}${r.baby ? 'Has a changing table. ' : ''}${r.new ? `${OPEN} ` : ''}${drink}${drink ? 'More restrooms:' : 'Next closest:'}`, list: near.slice(1).map(r => [r.name, fmt.miles(r.m).replace(' ', '\u00a0')]) };
  },
  legend: (ctx, d, s) => [keys(null, states.map((label, i) => ({ label, color: colors(ctx.theme)[i], shape: i === 2 ? 'ring' : 'dot', n: fmt.int(d.filter(r => r.s === i && fits(r, s)).length) })), { only: s.only, pick: only => ctx.set({ only }), hint: s.show === 'new' ? `These ${ctx.summary.restrooms.modular} ready-made units began going in on plazas and streets in September 2026, as a test. ${OPEN} Each visit is limited to 10 minutes.` : 'Click a kind to see it alone.' }),
    s.water && keys('Drinking fountains in parks', [{ label: 'Drinking fountain', color: water(ctx.theme), shape: 'dot', n: fmt.int(d.taps.length) }], { hint: `${fmt.pct(ctx.summary.fountains.near_pct)} of homes have one within a quarter mile. At least ${fmt.int(ctx.summary.fountains.fill)} can fill a bottle. Most are turned off for the winter, so the pipes don’t freeze.` })].filter(Boolean),
  chart(ctx, d, s) { if (s.show === 'new') return null; const n = {}; for (const r of d) if (r.s < 2 && fits(r, s)) n[r.kind] = (n[r.kind] || 0) + 1; return bars('Working restrooms, by place', Object.entries(n).sort((a, b) => b[1] - a[1]).map(([k, value]) => ({ label: kinds[k] || k, value })), fmt.int); },
  table: (ctx, d) => ({ title: 'Public restrooms', columns: [{ key: 'name', label: 'Name' }, { key: 'kind', label: 'Place' }, { key: 'modular', label: 'New modular unit' }, { key: 'state', label: 'Status' }, { key: 'when', label: 'Hours' }, { key: 'step', label: 'Wheelchair access' }], rows: d.map(r => ({ ll: r.ll, name: r.name, kind: r.kind || 'Not listed', modular: r.new ? 'Yes' : 'No', state: states[r.s], when: hours(r), step: access[r.ada] || 'Not listed' })) }),
  views: [
    { label: 'The new modular units', text: 'Seventeen self-contained restrooms, with at least one in every borough.', camera: { center: [-73.96, 40.73], zoom: 10.2 }, state: { show: 'new', only: null, ada: false, baby: false, water: false } },
    { label: 'Central Park', text: 'Twenty working restrooms are spread through the park.', camera: { center: [-73.9665, 40.7815], zoom: 13.2 }, state: { show: 'all', only: null, ada: false, baby: false, water: false } },
    { label: 'Rockaway Beach', text: 'Along the boardwalk, look for the ones that open only part of the year.', camera: { center: [-73.815, 40.588], zoom: 12.8 }, state: { show: 'all', only: null, ada: false, baby: false, water: false } },
    { label: 'Water in Prospect Park', text: 'About 50 drinking fountains are spread through the park. Nine of them can also fill a bottle.', camera: { center: [-73.9695, 40.6605], zoom: 13.9 }, state: { show: 'all', only: null, ada: false, baby: false, water: true } },
    { label: 'Closed for now', text: 'Restrooms the City lists as broken, being rebuilt, or not open yet.', camera: { center: [-73.95, 40.71], zoom: 10.2 }, state: { show: 'all', only: 2, ada: false, baby: false, water: false } },
  ],
  read: 'Each dot is a public restroom on the City’s list. Hollow dots are closed. Search for an address, or click the map, to see the closest ones that are working, with their hours. Turn on drinking fountains to see where to get water in City parks.',
  caveats: ['This is a list, not a live feed. A restroom can be locked or out of order on the day you go.', 'Many park restrooms close at 4 pm for much of the year and stay open later in warm months.', 'The drinking fountain list dates from 2024 and covers outdoor fountains in City parks. It does not say which are broken or turned off today, and it leaves out fountains indoors and in other places.', 'Distances are straight lines. The walk is usually longer.', 'The modular filter shows the test run by the Department of Transportation and Throne Labs. Five steel units that the Parks Department added in 2025 count as ordinary park restrooms here.', 'Cafes, stores, and most subway station restrooms are not on the City’s list.'],
  sources: s => [{ name: 'Public Restrooms, City of New York', url: 'https://data.cityofnewyork.us/d/i7jb-7jku', when: `November 2026. ${fmt.int(s.restrooms.n)} places` }, { name: 'NYC Parks Drinking Fountains', url: 'https://data.cityofnewyork.us/d/qnv7-p7a2', when: `July 2024. ${fmt.int(s.fountains.n)} outdoor locations` }, { name: 'Modular Public Restrooms Pilot, NYC311', url: 'https://portal.311.nyc.gov/article/?kanumber=KA-03748', when: 'How the new units work' }, { name: 'PLUTO residential lots, Department of City Planning', url: 'https://data.cityofnewyork.us/d/64uk-42ks', when: 'Number of homes on each lot' }],
};
