import { other } from '../core/colors.js';
import { contains, fmt } from '../core/util.js';
import { keys } from '../core/legend.js';
import { bars } from '../core/charts.js';

const colors = t => t === 'dark' ? ['#2f7fd6', '#a9d2ff', '#00a888'] : ['#6aabf1', '#0e3d7e', '#00a07f'];
/** Evacuation zones, from the first to leave to the last. */
const zoneColors = { light: ['#7f1722', '#bd3430', '#e0654c', '#ee8f66', '#f5b78f', '#f9d9bf'], dark: ['#fccb9c', '#f59a68', '#e8683f', '#bf4032', '#8c2a2a', '#5a2322'] };
const HURRICANE = 'h', LABELS = ['Heavy rain', 'Extreme rain, 2080', 'Hurricane'];
const KINDS = ['4 inches to a foot', 'A foot or more', 'Under water at high tide by 2080'];
const NEAR = 12.5, REACH = 2;      // the zoom where the detailed shapes take over, and how many 25-metre squares around an address to check
const name = (ctx, id) => ctx.ntas.features.find(f => f.properties.nta === id).properties.name;
/** The worst of each kind near a spot in both storms: 0 nothing, 1 shallow, 2 deep, 3 only tide. */
export function around(d, [lon, lat]) {
  const x = Math.floor((lon - d.west) / d.dx), y = Math.floor((d.north - lat) / d.dy), seen = [new Set(), new Set()];
  for (let j = y - REACH; j <= y + REACH; j++) for (let i = x - REACH; i <= x + REACH; i++) {
    if (i < 0 || j < 0 || i >= d.w || j >= d.h || Math.hypot(i - x, j - y) > REACH + .3) continue;
    const c = d.grid.charCodeAt(j * d.w + i); if (c === 46) continue;                                              // a dot: dry in both storms
    seen[0].add(c - 65 & 3); seen[1].add(c - 65 >> 2);
  }
  return seen.map(s => ({ rain: s.has(2) ? 2 : s.has(1) ? 1 : 0, tide: s.has(3) }));
}
const share = v => v > 0 && v < 1 ? 'under 1%' : fmt.pct(v);
const say = r => r.rain ? `${KINDS[r.rain - 1]} of water nearby` : 'No flooding expected nearby';

export default {
  id: 'flooding', icon: 'rain', topic: 'environment',
  question: 'Could my block flood?', form: 'Heavy rain, rising seas, and hurricane evacuation zones', placeZoom: 15.5,
  was: { evacuation: s => ({ storm: HURRICANE, only: s.only }) },       // the old map of evacuation zones
  controls: [{ id: 'storm', type: 'segmented', label: 'Kind of storm', default: '0', options: LABELS.map((label, i) => ({ value: ['0', '1', HURRICANE][i], label })) }, { id: 'only', type: 'hidden', default: null }],
  async load(ctx) { const [d, zones] = await Promise.all([ctx.data('flooding'), ctx.data('evac')]); return { ...d, zones, grid: d.cells.replace(/(.)~(\d+)~/g, (_, c, n) => c.repeat(+n)) }; },
  guess: (d, { flooding: s }) => ({ prompt: 'Picture nearly 4 inches of rain in an hour, in 2080. What share of the city’s streets would be under at least 4 inches of rainwater?', min: 0, max: 100, step: 1, start: 50, close: 5, answer: Math.round(s.streets[2]), fmt: fmt.pct }),
  finding: (d, { flooding: s, evac_home_pct: e }) => `Rain and the sea flood different places. About 2 inches of rain in an hour would put ${fmt.pct(s.streets[0])} of the city’s street length under at least 4 inches of water. Nearly 4 inches, by 2080, would flood ${fmt.pct(s.streets[2])}, often far from any shore. Hurricanes push seawater in from the coast instead, and about ${fmt.pct(e.reduce((a, b) => a + b))} of homes are in a zone that could be told to evacuate.`,
  mount(ctx, d) {
    const cs = colors(ctx.theme), color = ['match', ['get', 'd'], ...cs.flatMap((c, i) => [i + 1, c]), other[ctx.theme]], zs = Object.keys(d.tiles[0]).map(Number);
    d.ids = d.tiles.map((have, s) => zs.flatMap((z, i) => {
      const src = `flood-${s}-${z}`, zoom = i ? { minzoom: NEAR } : { maxzoom: NEAR }, common = { source: src, 'source-layer': 'flooding', layout: { visibility: 'none' }, ...zoom };
      ctx.tiles(src, `flooding-${s}`, z, have[z]);
      ctx.layer({ id: src, type: 'fill', ...common, paint: { 'fill-color': color, 'fill-opacity': .85 } }, 'roads');
      if (i) return [src];
      ctx.layer({ id: `${src}-edge`, type: 'line', ...common, paint: { 'line-color': color, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, ['match', ['get', 'd'], 3, 0, .9], 12.5, ['match', ['get', 'd'], 3, 0, .4]] } }, 'roads');      // thickens small patches, which would vanish from far out
      return [src, `${src}-edge`];
    }));
    ctx.geojson('evac', d.zones);
    ctx.layer({ id: 'evac', type: 'fill', source: 'evac', layout: { visibility: 'none' }, paint: { 'fill-color': ['match', ['get', 'zone'], ...zoneColors[ctx.theme].flatMap((c, i) => [i + 1, c]), '#888'], 'fill-opacity': .88 } }, 'roads');
    ctx.hover(['evac', ...d.ids.flat().filter(id => !id.endsWith('edge'))], f => f.layer.id === 'evac' ? { big: `Zone ${f.properties.zone}`, title: 'Hurricane evacuation zone', sub: f.properties.zone === 1 ? 'First to evacuate' : 'Evacuates if a hurricane is strong enough' } : ({ big: KINDS[f.properties.d - 1], sub: f.properties.d === 3 ? 'With no rain at all, on an ordinary day' : 'of water, in this storm' }), 0);
  },
  update(ctx, d, s, patch) {
    if (patch?.storm && !('only' in patch)) s.only = null;          // a step in one key means something else in the next
    ctx.map.setLayoutProperty('evac', 'visibility', s.storm === HURRICANE ? 'visible' : 'none'); ctx.map.setFilter('evac', s.only == null ? null : ['==', ['get', 'zone'], s.only + 1]);
    d.ids.forEach((ids, i) => { for (const id of ids) { ctx.map.setLayoutProperty(id, 'visibility', String(i) === s.storm ? 'visible' : 'none'); ctx.map.setFilter(id, s.only == null ? null : ['==', ['get', 'd'], s.only + 1]); } });
  },
  answer(ctx, d, place, s) {
    const zone = d.zones.features.find(f => contains(f.geometry, place.ll))?.properties.zone, spot = place.label ? 'address' : 'spot';
    const [now, later] = around(d, place.ll), worst = now.rain || later.rain;
    const head = now.rain ? `Streets near here could flood in ${now.rain === 2 ? 'about 2 inches of rain an hour, and deeply' : 'about 2 inches of rain an hour'}` : later.rain ? 'An extreme storm could flood streets near here' : later.tide ? 'Rain is not the main risk here. The tide is' : 'No flooding expected near here in either storm';
    const n = place.nta && d.by_nta[place.nta.properties.nta];
    const surge = zone ? { headline: `This ${spot} is in hurricane Zone ${zone}.`, text: zone === 1 ? 'It is among the first places told to leave. Plan now where you would go.' : `It would be told to leave if a hurricane is strong enough to flood Zones 1 to ${zone}.` }
      : { headline: 'Not in a hurricane evacuation zone.', text: 'Seawater pushed in by a hurricane is unlikely to reach here. Heavy rain can still flood streets and basements.' };
    return { ...(s.storm === HURRICANE ? surge : { headline: `${head}.`, text: `This looks within about 150 feet of the ${spot}. ${worst ? 'Basements and ground floors are most at risk.' : 'Basements can still flood, from backed-up sewers or a blocked drain.'}` }),
      list: [['Rain, about 2 inches in an hour', say(now)], ['Rain, nearly 4 inches in an hour, 2080', say(later)], ['Hurricane evacuation zone', zone ? `Zone ${zone} of 6${zone === 1 ? ', first to leave' : ''}` : 'Not in a zone'], ...(later.tide ? [['Ordinary high tide by 2080', 'Would reach land nearby']] : []), ...(n ? [[`Streets flooded in ${place.nta.properties.name}`, `${share(n[0])} in the smaller storm, ${share(n[2])} in the larger`]] : [])] };
  },
  legend(ctx, d, s) {
    if (s.storm === HURRICANE) return keys('Order of evacuation', zoneColors[ctx.theme].map((c, i) => ({ label: `Zone ${i + 1}${i === 0 ? ', first to leave' : i === 5 ? ', last to leave' : ''}`, color: c, n: `${ctx.summary.evac_home_pct[i]}% of homes` })), { only: s.only, pick: only => ctx.set({ only }), hint: 'Search for an address to find its zone.' });
    const big = s.storm === '1', { km2 } = ctx.summary.flooding;
    return keys(`Depth of water, ${big ? 'nearly 4 inches of rain' : 'about 2 inches of rain'} in an hour`, KINDS.slice(0, big ? 3 : 2).map((label, i) => ({ label, color: colors(ctx.theme)[i], n: `${fmt.one(km2[+s.storm][i] / 2.59)} sq mi` })), { only: s.only, pick: only => ctx.set({ only }), hint: `${big ? 'Green is not rain. It is where the sea would reach on ordinary days if it rises almost 5 feet. ' : ''}Search for an address to check your block.` });
  },
  chart(ctx, d, s) {
    if (s.storm === HURRICANE) return null;
    const k = s.storm === '1' ? 2 : 0, t = Object.entries(d.by_nta).filter(([id]) => ctx.ntas.features.find(f => f.properties.nta === id).properties.ok).sort((a, b) => b[1][k] - a[1][k]).slice(0, 8);
    return bars('Largest share of street length flooded by rain', [...t.map(([id, v]) => ({ label: name(ctx, id), value: v[k], color: colors(ctx.theme)[0] })), { label: 'New York City', value: ctx.summary.flooding.streets[k], color: 'var(--axis)' }], fmt.pct);
  },
  table: (ctx, d) => ({ title: 'Share of street length under water (percent)', columns: [{ key: 'name', label: 'Neighborhood' }, ...['2 inches an hour: any flooding', '2 inches an hour: a foot or more', 'Nearly 4 inches, 2080: any flooding', 'Nearly 4 inches, 2080: a foot or more', 'High tide, 2080'].map((label, i) => ({ key: 'v' + i, label, fmt: fmt.one })), { key: 'boro', label: 'Borough' }],
    rows: ctx.ntas.features.filter(f => d.by_nta[f.properties.nta]).map(({ properties: p }) => ({ name: p.name, boro: p.boro, ...Object.fromEntries(d.by_nta[p.nta].map((v, i) => ['v' + i, v])) })) }),
  views: [
    { label: 'Kissena Park, Queens', text: 'Low ground along an old creek, miles from the shore. In the larger storm, deep water would follow the creek’s path through the streets.', camera: { center: [-73.795, 40.738], zoom: 14 }, state: { storm: '1', only: null } },
    { label: 'South Williamsburg', text: 'Nearly a quarter of the street length here would flood in the smaller storm, among the most in the city.', camera: { center: [-73.957, 40.703], zoom: 14.4 }, state: { storm: '0', only: null } },
    { label: 'Midwood and Gravesend', text: 'Flat southern Brooklyn drains slowly. In the larger storm, about half of the street length would be under water.', camera: { center: [-73.965, 40.61], zoom: 12.8 }, state: { storm: '1', only: null } },
    { label: 'The Rockaways and Broad Channel', text: 'Here the sea matters more than the rain. By 2080, ordinary high tides could cover most streets on this end of the peninsula.', camera: { center: [-73.84, 40.592], zoom: 12.6 }, state: { storm: '1', only: 2 } },
    { label: 'Red Hook and Gowanus in a hurricane', text: 'Low ground that was marsh and creek before it was filled.', camera: { center: [-74.0, 40.676], zoom: 13.4 }, state: { storm: 'h', only: null } },
    { label: 'East Harlem in a hurricane', text: 'The evacuation zones here reach well inland, where creeks and marsh once ran.', camera: { center: [-73.935, 40.796], zoom: 13.4 }, state: { storm: 'h', only: null } },
  ],
  read: 'The two rain views show where the City’s computer model expects water to collect, at least 4 inches deep, over an area of a quarter acre or more. The first storm drops 2.13 inches in an hour with today’s sea level. The second drops 3.66 inches with the higher seas possible by 2080. For comparison, the remnants of Hurricane Ida dropped 3.15 inches on Central Park in one hour in September 2021. Most of the New Yorkers who died in that storm drowned in basement apartments. The hurricane view shows evacuation zones, numbered in the order they would be told to leave. Zone 1 faces the greatest risk from storm surge, the wall of seawater a hurricane pushes ashore. The City decides which zones to evacuate based on each storm’s strength and path.',
  caveats: [
    'The rain maps come from a model, not a forecast. Real storms are uneven, and a clogged drain can flood a street this map leaves dry.',
    'It does not say whether water would enter a building. That depends on doorsteps, basements, and plumbing.',
    'It is for learning, not emergencies. Before a hurricane, confirm your zone with the City’s official finder or call 311. In a flood, never walk or drive through water, and leave a basement home early. Sign up for warnings from Notify NYC.',
    'The second storm changes two things at once, more rain and higher seas, so the difference is not due to rain alone. Its sea level is a high estimate, 58 inches above today’s.',
    'The City also modeled a slightly smaller storm and one for 2050. They are left out here to keep the choice simple.',
    'Shapes are slightly simplified, and very small patches appear only as you zoom in.',
  ],
  sources: () => [
    { name: 'NYC Stormwater Flood Maps, Department of Environmental Protection', url: 'https://data.cityofnewyork.us/d/9i7c-xyvv', when: 'Published 2024' },
    { name: 'How the model was made: New York City Stormwater Resiliency Plan', url: 'https://www.nyc.gov/assets/orr/pdf/publications/stormwater-resiliency-plan.pdf' },
    { name: 'Hurricane Evacuation Zones, NYC Emergency Management', url: 'https://data.cityofnewyork.us/d/epne-qv9x' }, { name: 'Official zone finder: Know Your Zone', url: 'https://www.nyc.gov/knowyourzone' },
    { name: 'Home counts from PLUTO, Department of City Planning', url: 'https://data.cityofnewyork.us/d/64uk-42ks' },
    { name: 'Rainfall during Ida, Northeast Regional Climate Center', url: 'https://www.nrcc.cornell.edu/services/blog/2021/09/03/' },
    { name: 'Deaths during Ida in New York City, Disaster Medicine and Public Health Preparedness', url: 'https://www.cambridge.org/core/journals/disaster-medicine-and-public-health-preparedness/article/immediate-injury-deaths-related-to-the-remnants-from-hurricane-ida-in-new-york-city-september-12-2021/69BD8C527FD016A2CAC703C7023B2251' },
    { name: 'Street center lines, for the share of streets flooded', url: 'https://data.cityofnewyork.us/d/inkn-q76z' },
  ],
};
