import { categories, ramps, other } from '../core/colors.js';
import { contains, fmt, h, metres, percentile } from '../core/util.js';
import { ramp, keys } from '../core/legend.js';
import { bars, lines } from '../core/charts.js';

const SHOWS = {
  pm: 'Air: fine particles (PM2.5)',
  no2: 'Air: nitrogen dioxide (NO₂)',
  land: 'Ground: contaminated sites',
  water: 'Water: what it is fit for',
  superfund: 'Superfund sites',
};
const AIR = {
  pm: { name: 'Fine particles', unit: 'µg/m³', breaks: [5.5, 6, 6.5, 7, 8], what: 'Specks of soot, smoke, and dust small enough to reach deep into the lungs. They come from burning fuel in vehicles, buildings, and power plants, and from far-off fires.' },
  no2: { name: 'Nitrogen dioxide', unit: 'ppb', breaks: [11, 13, 15, 17, 20], what: 'A gas from burning fuel, mostly in traffic. It inflames the airways and makes asthma worse.' },
};
const STATUS = ['Significant threat, State Superfund', 'Cleanup under way', 'Being investigated', 'Cleanup finished', 'No further action needed'];
const PROGRAM = { HW: 'State Superfund', BCP: 'Brownfield Cleanup Program', VCP: 'Voluntary Cleanup Program', ERP: 'Environmental Restoration Program', RCRA: 'Hazardous waste facility', SP: 'Petroleum spill cleanup' };
const USE = ['Swimming', 'Fishing and boating, not swimming', 'Fish survival only'];
// deep red, light amber, purple, blue, gray: apart in lightness as well as hue, so they stay distinct for color-blind readers
const statusColor = t => [ramps.heat[t][t === 'dark' ? 2 : 3], ramps.amber[t][t === 'dark' ? 4 : 2], categories[t][3], categories[t][0], other[t]];
const useColor = t => [ramps.blue[t][t === 'dark' ? 3 : 2], ramps.blue[t][t === 'dark' ? 1 : 4], ramps.amber[t][3]];
const near = (list, ll, pt = x => x.ll) => list.map(x => [metres(ll, pt(x)), x]).sort((a, b) => a[0] - b[0]);

/** Each air cell's corners, from its row and column, with the second-order fit the build made. */
function cellCorner(a, c, r) {
  const x = c / a.w, y = r / a.h, t = [1, x, y, x * x, x * y, y * y];
  return [t.reduce((s, v, i) => s + v * a.fx[i], 0), t.reduce((s, v, i) => s + v * a.fy[i], 0)];
}
export function cells(a) {
  const out = [];
  for (let i = 0; i < a.pm.length; i++) {
    if (a.pm[i] == null) continue;
    const c = i % a.w, r = (i - c) / a.w, ring = [cellCorner(a, c, r), cellCorner(a, c + 1, r), cellCorner(a, c + 1, r + 1), cellCorner(a, c, r + 1)];
    out.push({ type: 'Feature', id: i, properties: { pm: a.pm[i], no2: a.no2[i] }, geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]]] } });
  }
  return out;
}
/** The air cell holding a spot, or null over water and beyond the survey. */
const airAt = (d, ll) => d.cells.find(f => contains(f.geometry, ll))?.properties || null;
const insideAny = (fc, ll) => fc.features.find(f => contains(f.geometry, ll));
const edgeDistance = (f, ll) => contains(f.geometry, ll) ? 0 : Math.min(...f.geometry.coordinates.flat(f.geometry.type === 'MultiPolygon' ? 2 : 1).map(p => metres(ll, p)));

export default {
  id: 'pollution', icon: 'smoke', topic: 'environment',
  question: 'How polluted is my neighborhood?', form: 'Air, ground, and water pollution, and Superfund sites', placeZoom: 14,
  controls: [
    { id: 'show', type: 'select', label: 'Show', default: 'pm', options: Object.entries(SHOWS).map(([value, label]) => ({ value, label })) },
    { id: 'only', type: 'hidden', default: null },
  ],
  load: async ctx => {
    const d = await ctx.data('pollution');
    d.cells = cells(d.air);
    d.pmAll = d.cells.map(f => f.properties.pm); d.no2All = d.cells.map(f => f.properties.no2);
    return d;
  },
  guess: (d, s) => ({ prompt: `How much did fine-particle pollution in New York’s air change between ${s.pollution.first} and ${s.pollution.last}?`,
    options: ['It roughly doubled', 'It stayed about the same', 'It fell by about a fifth', 'It fell by about two fifths'],
    answer: (() => { const c = 1 - s.pollution.pm_median / s.pollution.pm_first; return c > .3 ? 3 : c > .1 ? 2 : c > -.1 ? 1 : 0; })() }),
  finding: (d, { pollution: p }) => `The air has become much cleaner. Fine-particle pollution fell ${fmt.pct(100 * (1 - p.pm_median / p.pm_first))} between ${p.first} and ${p.last}, and nitrogen dioxide fell ${fmt.pct(100 * (1 - p.no2_median / p.no2_first))}. It is still worst in Midtown Manhattan, at about twice the level of the Rockaways, and higher along highways. The ground carries the city’s industrial past: the State lists ${fmt.int(p.sites)} contaminated sites, ${fmt.int(p.by_status[0])} of them a significant threat, and ${p.superfund.length} federal Superfund sites lie within the city. In storms, ${fmt.int(p.outfalls)} outfalls can release rain mixed with sewage into the harbor, and most of the city’s waters fall short of State standards.`,
  mount(ctx, d) {
    const t = ctx.theme, dark = t === 'dark', edge = dark ? '#16181b' : '#fff', ink = dark ? '#fff' : '#17181a';
    const z = (a, b, c) => ['interpolate', ['linear'], ['zoom'], 9, a, 12, b, 16, c];
    ctx.geojson('pol-air', { type: 'FeatureCollection', features: d.cells });
    ctx.layer({ id: 'pol-air', type: 'fill', source: 'pol-air', paint: { 'fill-color': other[t], 'fill-opacity': .78, 'fill-antialias': false } }, 'roads');
    ctx.geojson('pol-water', d.waters);
    ctx.layer({ id: 'pol-water', type: 'fill', source: 'pol-water', paint: { 'fill-color': ['match', ['get', 'use'], 0, useColor(t)[0], 1, useColor(t)[1], useColor(t)[2]], 'fill-opacity': .8 } }, 'roads');
    ctx.layer({ id: 'pol-water-edge', type: 'line', source: 'pol-water', paint: { 'line-color': edge, 'line-width': .8, 'line-opacity': .7 } }, 'roads');
    ctx.geojson('pol-outfalls', { type: 'FeatureCollection', features: d.outfalls.map((o, i) => ({ type: 'Feature', properties: { i }, geometry: { type: 'Point', coordinates: o.ll } })) });
    ctx.layer({ id: 'pol-outfalls', type: 'circle', source: 'pol-outfalls', paint: { 'circle-color': ramps.amber[t][dark ? 4 : 5], 'circle-radius': z(2, 3.4, 7), 'circle-stroke-color': edge, 'circle-stroke-width': z(.6, 1, 1.6) } });
    ctx.geojson('pol-superfund', d.superfund);
    ctx.layer({ id: 'pol-superfund', type: 'fill', source: 'pol-superfund', paint: { 'fill-color': ramps.heat[t][3], 'fill-opacity': ['case', ['==', ['get', 'listed'], 1], .4, .12] } });
    ctx.layer({ id: 'pol-superfund-edge', type: 'line', source: 'pol-superfund', paint: { 'line-color': ['case', ['==', ['get', 'listed'], 1], ramps.heat[t][dark ? 4 : 4], other[t]], 'line-width': z(1, 1.8, 3) } });
    ctx.geojson('pol-superfund-names', { type: 'FeatureCollection', features: d.superfund.features.map(f => ({ type: 'Feature', properties: { t: f.properties.name }, geometry: { type: 'Point', coordinates: f.properties.at } })) });
    ctx.layer({ id: 'pol-superfund-names', type: 'symbol', source: 'pol-superfund-names', minzoom: 11, layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-max-width': 9 }, paint: { 'text-color': ink, 'text-halo-color': edge, 'text-halo-width': 1.6 } }, 'top');
    ctx.geojson('pol-sites', { type: 'FeatureCollection', features: d.sites.map((x, i) => ({ type: 'Feature', properties: { i, st: x.st }, geometry: { type: 'Point', coordinates: x.ll } })) });
    const sc = statusColor(t);
    ctx.layer({ id: 'pol-sites', type: 'circle', source: 'pol-sites', paint: { 'circle-color': ['match', ['get', 'st'], 0, sc[0], 1, sc[1], 2, sc[2], 3, sc[3], sc[4]], 'circle-radius': z(2.2, 3.6, 7.5), 'circle-stroke-color': edge, 'circle-stroke-width': z(.5, 1, 1.6) } });
    // The worst sites, larger and on top. Map styles allow zoom only at the top of an expression, so they get a layer of their own.
    ctx.layer({ id: 'pol-threat', type: 'circle', source: 'pol-sites', filter: ['==', ['get', 'st'], 0], paint: { 'circle-color': sc[0], 'circle-radius': z(3.6, 5.5, 10), 'circle-stroke-color': edge, 'circle-stroke-width': z(1, 1.6, 2.4) } });
    ctx.hover(['pol-threat', 'pol-sites', 'pol-outfalls', 'pol-superfund', 'pol-superfund-edge', 'pol-water', 'pol-air'], f => {
      const id = f.layer.id, p = f.properties;
      if (id === 'pol-air') { const k = ctx.state.show === 'no2' ? 'no2' : 'pm'; return { big: `${fmt.one(p[k])} ${AIR[k].unit}`, title: AIR[k].name, sub: `Yearly average in this 300-metre square. Higher than ${fmt.pct(percentile(p[k], k === 'pm' ? d.pmAll : d.no2All))} of the city.` }; }
      if (id === 'pol-sites' || id === 'pol-threat') { const x = d.sites[p.i]; return { title: x.name, sub: `${STATUS[x.st]}. ${PROGRAM[x.prog]}${x.at ? `. ${x.at}` : ''}.` }; }
      if (id === 'pol-outfalls') { const o = d.outfalls[p.i]; return { title: `Sewer overflow ${o.id}`, sub: `In heavy rain, sewage mixed with stormwater can flow out here into the ${o.into}.` }; }
      if (id.startsWith('pol-superfund')) return { title: p.name, sub: p.listed ? 'Federal Superfund site, on the national list of the most contaminated places' : 'Former federal Superfund site, cleaned up and taken off the list' };
      return { title: p.name, sub: `Class ${p.cls}: meant for ${USE[p.use].toLowerCase()}. ${p.impaired ? 'The State found it falls short of that.' : 'The State did not find it impaired.'}` };
    });
  },
  update(ctx, d, s) {
    const t = ctx.theme, v = s.show, air = v === 'pm' || v === 'no2';
    const vis = (id, on) => ctx.map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    vis('pol-air', air);
    if (air) ctx.paint('pol-air', { 'fill-color': ['step', ['get', v], ...ramps.amber[t].flatMap((c, i) => i ? [AIR[v].breaks[i - 1], c] : [c])] });
    for (const id of ['pol-water', 'pol-water-edge', 'pol-outfalls']) vis(id, v === 'water');
    vis('pol-sites', v === 'land');
    vis('pol-threat', v === 'land' || v === 'superfund');
    for (const id of ['pol-superfund-edge', 'pol-superfund-names']) vis(id, v === 'superfund' || v === 'land');
    vis('pol-superfund', v === 'superfund');                 // outlines only over the site dots, which a fill would hide
    if (v === 'land') ctx.map.setFilter('pol-sites', s.only == null ? null : ['==', ['get', 'st'], s.only]);
    ctx.map.setFilter('pol-threat', v === 'land' && s.only != null && s.only !== 0 ? ['==', ['get', 'st'], -1] : ['==', ['get', 'st'], 0]);
  },
  answer(ctx, d, place, s) {
    const ll = place.ll, a = airAt(d, ll), p = ctx.summary.pollution;
    const sites = near(d.sites, ll), close = sites.filter(([m, x]) => m <= 402 && x.st < 4), worst = sites.find(([, x]) => x.st === 0);
    const sf = d.superfund.features.filter(f => f.properties.listed).map(f => [edgeDistance(f, ll), f]).sort((x, y) => x[0] - y[0])[0];
    const out = near(d.outfalls, ll)[0], water = insideAny(d.waters, ll);
    const pmPct = a && percentile(a.pm, d.pmAll), noPct = a && percentile(a.no2, d.no2All);
    const headline = s.show === 'land' || s.show === 'superfund'
      ? (close.length ? `${close.length === 1 ? 'One contaminated site' : `${close.length} contaminated sites`} within a quarter mile` : 'No open contaminated sites within a quarter mile')
      : s.show === 'water' ? (water ? `${water.properties.name}: meant for ${USE[water.properties.use].toLowerCase()}` : `The nearest sewer overflow is ${fmt.miles(out[0])} away`)
      : a ? `${s.show === 'no2' ? 'Nitrogen dioxide' : 'Fine particles'} here: higher than ${fmt.pct(s.show === 'no2' ? noPct : pmPct)} of the city` : 'Outside the City’s air survey';
    return {
      headline,
      text: 'Each measure comes from a different agency, and each describes a different risk. None of them says whether a particular home is safe.',
      list: [
        ...(a ? [['Fine particles, yearly average', `${fmt.one(a.pm)} ${AIR.pm.unit} (city: ${fmt.one(p.pm_median)})`], ['Nitrogen dioxide, yearly average', `${fmt.one(a.no2)} ${AIR.no2.unit} (city: ${fmt.one(p.no2_median)})`]] : []),
        ['State-listed sites within a quarter mile, not closed', fmt.int(close.length)],
        ...(sites[0] ? [['Nearest listed site', `${sites[0][1].name}, ${fmt.miles(sites[0][0])} away: ${STATUS[sites[0][1].st].toLowerCase()}`]] : []),
        ...(worst ? [['Nearest significant threat', `${worst[1].name}, ${fmt.miles(worst[0])} away`]] : []),
        ...(sf ? [['Nearest federal Superfund site', sf[0] ? `${sf[1].properties.name}, ${fmt.miles(sf[0])} away` : `You are inside ${sf[1].properties.name}`, sf[1].properties.url]] : []),
        ['Nearest sewer overflow', `Into the ${out[1].into}, ${fmt.miles(out[0])} away`],
      ],
    };
  },
  legend(ctx, d, s) {
    const t = ctx.theme, v = s.show, p = ctx.summary.pollution;
    if (v === 'pm' || v === 'no2') return [ramp(`${AIR[v].name}, yearly average, ${AIR[v].unit}`, ramps.amber[t], AIR[v].breaks.map(String)), h('p', { class: 'hint' }, AIR[v].what)];
    if (v === 'water') return [keys('Waters, by what the State says they should be fit for', USE.map((label, i) => ({ label, color: useColor(t)[i], n: fmt.int(d.waters.features.filter(f => f.properties.use === i).length) })),
      { hint: `The State found ${fmt.int(p.impaired)} of these ${fmt.int(p.waters)} waters fall short of what they are meant for. Hover over one for its verdict.` }),
    keys(null, [{ label: 'Sewer overflow outfall', color: ramps.amber[t][t === 'dark' ? 4 : 5], shape: 'dot', n: fmt.int(d.outfalls.length) }])];
    const fed = keys('Federal Superfund sites', [{ label: 'On the national list', color: ramps.heat[t][3], n: fmt.int(p.superfund.length) }, { label: 'Cleaned up and taken off', color: other[t], n: fmt.int(p.deleted.length) }]);
    if (v === 'superfund') return [fed, keys('State Superfund sites', [{ label: STATUS[0], color: statusColor(t)[0], shape: 'dot', n: fmt.int(p.by_status[0]) }])];
    return [keys('Sites on the State’s cleanup list', STATUS.map((label, i) => ({ label, color: statusColor(t)[i], shape: 'dot', n: fmt.int(p.by_status[i]) })), { only: s.only, pick: only => ctx.set({ only }), hint: 'Click one to see it alone.' }), fed];
  },
  chart(ctx, d, s) {
    const t = ctx.theme, v = s.show, a = d.air;
    if (v === 'pm' || v === 'no2') return lines(`${AIR[v].name} across the city, ${a.years[0]} to ${a.years.at(-1)}`, a.years, [{ label: 'Typical square', values: a.trend[v], color: ramps.amber[t][3] }], x => `${fmt.one(x)} ${AIR[v].unit}`);
    if (v === 'water') return bars('Waters the State found fall short, by intended use', USE.map((label, i) => { const w = d.waters.features.filter(f => f.properties.use === i); return { label, value: w.filter(f => f.properties.impaired).length, color: useColor(t)[i] }; }), fmt.int);
    return bars('Sites on the State’s cleanup list', STATUS.map((label, i) => ({ label, value: ctx.summary.pollution.by_status[i], color: statusColor(t)[i] })), fmt.int);
  },
  table: (ctx, d) => ({ title: 'Sites on the State’s cleanup list', columns: [{ key: 'name', label: 'Site' }, { key: 'status', label: 'Status' }, { key: 'prog', label: 'Program' }, { key: 'at', label: 'Address' }, { key: 'id', label: 'State number' }],
    rows: d.sites.map(x => ({ name: x.name, status: STATUS[x.st], prog: PROGRAM[x.prog], at: x.at || 'Not listed', id: x.id })) }),
  views: [
    { label: 'Midtown’s air', text: 'The dirtiest air in the city sits around Times Square and Bryant Park, where traffic, tall buildings, and heating plants crowd together. Fine particles there are more than twice the level at the far end of the Rockaways.', camera: { center: [-73.985, 40.754], zoom: 13 }, state: { show: 'pm' } },
    { label: 'Under an expressway', text: 'Along the Gowanus Expressway in Sunset Park, nitrogen dioxide is about a quarter higher than four avenues inland. Traffic fumes fade within a few blocks of the road.', camera: { center: [-74.0, 40.65], zoom: 13.2 }, state: { show: 'no2' } },
    { label: 'Newtown Creek and Greenpoint', text: 'A century of oil refineries, chemical plants, and factories left one of the densest clusters of contaminated sites in the city, around a creek that is itself a Superfund site.', camera: { center: [-73.935, 40.725], zoom: 13.4 }, state: { show: 'land', only: null } },
    { label: 'Gowanus Canal', text: 'Coal-tar waste from old gas plants and sewage overflows made the canal a federal Superfund site in 2010. Dredging the polluted mud began in 2020.', camera: { center: [-73.99, 40.677], zoom: 14.2 }, state: { show: 'superfund' } },
    { label: 'Swimming water, and not', text: 'The ocean beaches and much of the outer harbor are meant for swimming. Inner waterways such as Newtown Creek and the Gowanus Canal are classed for fish survival only.', camera: { center: [-73.94, 40.66], zoom: 10.8 }, state: { show: 'water' } },
  ],
  read: 'Pick what to show. Air colors each 300-metre square by its yearly average. Ground shows sites on the State’s list of contaminated places, colored by how far their cleanup has come. Water colors each waterbody by what the State says it should be fit for, with sewer overflow outfalls. Superfund shows the federal sites and the State’s worst. Click anywhere, or search for an address, for every measure at that spot.',
  caveats: [
    'Air levels are modeled from the City’s street-level monitors and the traffic, buildings, and land use around each square. They are yearly averages, so a bad day, such as the 2023 wildfire smoke, barely moves them.',
    `Yearly fine-particle levels are below the federal standard of 9 µg/m³ almost everywhere. The exception is a stretch of Manhattan from Greenwich Village to Columbus Circle. Health researchers find harm at lower levels too.`,
    'Being on the State’s list means a site was found or suspected to be contaminated, not that it is dangerous to people nearby. Most contamination is underground and harms people only through digging, vapors, or drinking water, and city tap water comes from upstate reservoirs.',
    'Many sites are listed because they are being cleaned up so buildings can go up, through the Brownfield Cleanup Program. A cluster of dots can mean a lot of new construction.',
    'Water classes say what the State intends each water to be fit for, not how clean it is today. The State’s verdict on whether it falls short is from its last full review.',
    'Sewer overflows happen only in rain. The City publishes outfall locations but not how much each one releases.',
  ],
  sources: s => [
    { name: 'New York City Community Air Survey, Department of Health and Mental Hygiene', url: 'https://data.cityofnewyork.us/d/q68s-8qxv', when: `December ${s.pollution.last - 1} to December ${s.pollution.last}, and every year from ${s.pollution.first}` },
    { name: 'Environmental Remediation Sites, Department of Environmental Conservation', url: 'https://data.ny.gov/d/c6ci-rzpg', when: `December 2026. ${fmt.int(s.pollution.sites)} sites in the city` },
    { name: 'Waterbody Inventory and Priority Waterbodies List, Department of Environmental Conservation', url: 'https://dec.ny.gov/environmental-protection/water/water-quality/waterbody-inventory-priority-waterbodies-list', when: 'Last full review, 2022' },
    { name: 'Citywide outfalls, Department of Environmental Protection', url: 'https://data.cityofnewyork.us/d/8rjn-kpsh', when: `${fmt.int(s.pollution.outfalls)} combined sewer outfalls` },
    { name: 'Superfund National Priorities List site boundaries, Environmental Protection Agency', url: 'https://www.epa.gov/superfund/search-superfund-sites-where-you-live' },
  ],
};
