import { categories, noData, ramps } from '../core/colors.js';
import { contains, fmt, h } from '../core/util.js';
import { keys, ramp } from '../core/legend.js';
import { bars } from '../core/charts.js';
import { stepColor } from './areas.js';

const uses = ['Homes', 'Commercial', 'Industry', 'Industry and homes', 'Parks'];
const colors = t => { const [blue, orange, green, purple] = categories[t]; return [blue, orange, purple, purple, green]; };
const brks = [1, 2, 3, 5, 10];
const SHOPS_ZOOM = 12.5, LOT = 2500;      // a common small city lot, in square feet: 25 by 100 feet
const striped = (a, b) => `repeating-linear-gradient(45deg, ${a} 0 3px, ${b} 3px 6px)`;
const close = ctx => ctx.map.getZoom() >= SHOPS_ZOOM;

/** What a district code means, in plain words. `c` is [code, use, homes limit, commercial limit, industry limit, square miles]. */
export function meaning([code, use]) {
  if (use === 5) return 'Battery Park City, which has rules of its own';
  if (use === 4) return 'Public park';
  if (use === 3) return 'Light industry and homes, side by side';
  const n = +code.match(/\d+/)[0];
  if (use === 0) return n <= 2 ? 'Lower-density homes, mostly detached houses' : n <= 5 ? 'Lower-density homes: houses, row houses, and small apartment buildings' : n <= 7 ? 'Medium-density homes, mostly apartment buildings' : 'High-density homes: large apartment buildings and towers';
  if (use === 2) return ['', 'Light industry, warehouses, and offices', 'Medium industry', 'Heavy industry, such as power plants and recycling'][n];
  return ['', 'Local shops, usually with homes above', 'Local shops and services, usually with homes above', 'Waterfront recreation, such as marinas', 'Shopping and office centers', 'Central business district: offices and large stores', 'Dense offices, hotels, and homes', 'Large entertainment and commercial sites', 'Car repair, showrooms, and warehouses'][n];
}
export const limit = c => Math.max(c[2], c[3], c[4]);
const times = f => `${+f.toFixed(2)} times the lot’s area`;
const homes = c => c[2] > 0 ? 'New homes can be allowed' : 'New homes are generally not allowed';

export default {
  id: 'zoning', icon: 'blocks', topic: 'buildings',
  question: 'What can be built on my block?', form: 'Every zoning district, by use and size', placeZoom: 15.5,
  controls: [
    { id: 'show', type: 'segmented', label: 'Color by', default: 'use', options: [{ value: 'use', label: 'Use' }, { value: 'size', label: 'Building size allowed' }] },
    { id: 'only', type: 'hidden', default: null },
  ],
  load: ctx => ctx.data('zoning'),
  guess: (d, s) => ({ prompt: 'How much of the land zoned for homes is kept for lower-density housing, such as houses and small apartment buildings?', options: ['About a quarter', 'About half', 'About three quarters'], answer: s.zoning.low_pct < 37.5 ? 0 : s.zoning.low_pct < 62.5 ? 1 : 2 }),
  finding: (d, s) => `${fmt.pct(s.zoning.low_pct)} of the land zoned for homes is in lower-density districts (R1 to R5). Leaving out parks, ${fmt.pct(s.zoning.homes_only_pct)} of the city is in residential districts, and ${fmt.pct(s.zoning.no_homes_pct)} is in districts where new homes are generally not allowed.`,
  mount(ctx, d) {
    const t = ctx.theme, c = colors(t), dark = t === 'dark', edge = dark ? '#16181b' : '#fff';
    ctx.geojson('zones', d.zones); ctx.geojson('zone-shops', d.shops);
    ctx.geojson('zone-special', { type: 'FeatureCollection', features: [] });
    ctx.hideBasemapBuildings();
    ctx.layer({ id: 'zones', type: 'fill', source: 'zones', paint: { 'fill-color': '#888', 'fill-opacity': .72, 'fill-antialias': false } }, 'roads');
    // Stripes mean "and": industry and homes, or homes and shops.
    ctx.layer({ id: 'zones-mixed', type: 'fill', source: 'zones', paint: { 'fill-pattern': ctx.stripes(c[0]) } }, 'roads');
    ctx.layer({ id: 'zone-shops', type: 'fill', source: 'zone-shops', minzoom: SHOPS_ZOOM, paint: { 'fill-pattern': ctx.stripes(c[1]) } }, 'roads');
    ctx.layer({ id: 'zones-edge', type: 'line', source: 'zones', minzoom: 12, paint: { 'line-color': dark ? '#fff' : '#17181a', 'line-opacity': .55, 'line-width': ['interpolate', ['linear'], ['zoom'], 12, .3, 16, 1.6] } }, 'roads');
    ctx.layer({ id: 'zones-mine', type: 'line', source: 'zones', filter: ['==', ['id'], -1], layout: { 'line-join': 'round' }, paint: { 'line-color': dark ? '#fff' : '#17181a', 'line-width': 3 } });
    ctx.layer({ id: 'zones-name', type: 'symbol', source: 'zones', minzoom: 14, layout: { 'text-field': ['to-string', ['at', ['get', 'z'], ['literal', d.codes.map(x => x[1] === 4 ? '' : x[0])]]], 'text-font': ['Noto Sans Bold'], 'text-size': 13 },
      paint: { 'text-color': dark ? '#fff' : '#17181a', 'text-halo-color': edge, 'text-halo-width': 1.8 } }, 'top');
    ctx.hover(['zones'], f => { const c = d.codes[f.properties.z]; return { big: c[1] === 4 ? 'Park' : c[0], title: meaning(c), sub: c[1] < 4 ? `Floors can add up to ${times(limit(c))}` : '' }; }, 0);
    let was = close(ctx); ctx.on('zoomend', () => { if (close(ctx) !== was) { was = close(ctx); ctx.refresh(true); } });
  },
  update(ctx, d, s) {
    const t = ctx.theme, byUse = s.show === 'use', u = ['get', 'u'], see = v => v ? 'visible' : 'none';
    ctx.paint('zones', { 'fill-color': byUse ? ['match', u, ...colors(t).flatMap((c, i) => [i, c]), noData[t]]
      : ['case', ['==', ['get', 'f'], 0], noData[t], stepColor(t, ['get', 'f'], brks, ramps.amber[t])] });
    const only = byUse ? s.only : null;
    for (const id of ['zones', 'zones-name']) ctx.map.setFilter(id, only == null ? null : ['==', u, only]);
    ctx.map.setFilter('zones-mixed', ['==', u, only == null || only === 3 ? 3 : -1]);
    ctx.map.setLayoutProperty('zones-mixed', 'visibility', see(byUse));
    ctx.map.setLayoutProperty('zone-shops', 'visibility', see(byUse && only == null));
  },
  holding: (d, ll) => d.zones.features.find(f => contains(f.geometry, ll)),
  compares: true,
  onPlace(ctx, d, place) { ctx.map.setFilter('zones-mine', ['==', ['id'], (place && this.holding(d, place.ll)?.id) ?? -1]); },
  answer(ctx, d, place) {
    const f = this.holding(d, place.ll); if (!f) return null;
    const c = d.codes[f.properties.z], special = d.special.filter(x => contains(x.geometry, place.ll)).map(x => x.properties.n);
    if (c[1] === 4) return { headline: 'This is parkland', text: 'Zoning limits do not apply here. Parks have rules of their own.' };
    const shops = contains(d.shops.geometry, place.ll) ? ' Shops are allowed here too.' : '', extra = special.length ? ` Extra rules apply: ${special.join('; ')}.` : '';
    if (c[1] === 5) return { headline: 'Battery Park City', text: `This area has rules of its own.${extra}` };
    return { headline: `${c[0]}: ${meaning(c)}`, text: `${homes(c)}.${shops} On a ${fmt.int(LOT)}-square-foot lot, a building’s floors can add up to ${fmt.int(limit(c) * LOT)} square feet.${extra}` };
  },
  legend(ctx, d, s) {
    const t = ctx.theme, c = colors(t), note = text => h('p', { class: 'hint' }, text);
    if (s.show === 'size') return [ramp('Floor space allowed, as a multiple of the lot’s area', ramps.amber[t], brks.map(String)), keys(null, [{ label: 'Parks and Battery Park City', color: noData[t] }]), note('A 2 means floors can add up to twice the area of the lot.')];
    return [keys(null, uses.map((label, i) => ({ label, color: i === 3 ? striped(c[0], c[2]) : c[i] })), { only: s.only, pick: only => ctx.set({ only }), hint: 'Click a use to see it alone.' }),
      close(ctx) ? s.only == null && keys(null, [{ label: 'Homes, with shops allowed', color: striped(c[1], c[0]) }]) : note('Zoom in to see district names, and where shops are allowed on residential streets.')].filter(Boolean);
  },
  chart(ctx, d) { const total = d.uses.reduce((a, b) => a + b), c = colors(ctx.theme); return bars('Share of the city’s land, streets included', uses.map((label, i) => ({ label, value: 100 * d.uses[i] / total, color: c[i] })), v => v < 1 ? 'under 1%' : fmt.pct(v)); },
  table: (ctx, d) => ({ title: 'Zoning districts', columns: [{ key: 'code', label: 'District' }, { key: 'area', label: 'Square miles', fmt: v => v < .01 ? 'under 0.01' : v.toFixed(2) }, { key: 'homes', label: 'Homes limit', fmt: String }, { key: 'com', label: 'Commercial limit', fmt: String }, { key: 'ind', label: 'Industry limit', fmt: String }, { key: 'what', label: 'What it means' }],
    rows: d.codes.filter(c => c[1] < 4).map(c => ({ code: c[0], area: c[5], homes: c[2], com: c[3], ind: c[4], what: meaning(c) })) }),
  views: [
    { label: 'Midtown Manhattan', text: 'Some of the city’s highest limits are here, in the middle of the island. They step down toward the Upper East Side.', camera: { center: [-73.978, 40.757], zoom: 13.6 }, state: { show: 'size', only: null } },
    { label: 'Long Island City, Queens', text: 'Industry and homes share blocks here, next to a dense commercial center.', camera: { center: [-73.943, 40.749], zoom: 14 }, state: { show: 'use', only: null } },
    { label: 'Park Slope, Brooklyn', text: 'Side streets are for homes only. Shops are allowed along Fifth and Seventh Avenues, and Fourth Avenue is zoned commercial.', camera: { center: [-73.982, 40.671], zoom: 14.6 }, state: { show: 'use', only: null } },
  ],
  read: 'Zoning is the City’s rulebook for land. Each district has a code. The letter gives the main use: R for residential, C for commercial, M for manufacturing. A higher number usually means larger buildings, or heavier industry. Striped areas allow two uses.',
  caveats: ['Zoning says what may be built now, not what is there. Many buildings are older than the rules and would not be allowed today.', 'This is a simplified guide, not legal advice. Height limits, yards, landmarks, and other rules also apply. Check the City’s ZoLa map before making plans.', 'Size limits leave out bonuses, such as the extra space given for affordable housing. Schools, hospitals, and other community buildings have limits of their own.', 'Many commercial districts allow homes too. Search for an address to see whether its district does.'],
  sources: s => [{ name: 'Zoning districts, overlays, and special districts, Department of City Planning', url: 'https://www.nyc.gov/site/planning/data-maps/open-data/dwn-gis-zoning.page', when: `Updated ${new Date(s.zoning.edited + 'T12:00').toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}. ${s.zoning.districts} kinds of district` }, { name: 'PLUTO, Department of City Planning', url: 'https://data.cityofnewyork.us/d/64uk-42ks', when: 'Size limits for each district' }],
};
