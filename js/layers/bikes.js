import { keys } from '../core/legend.js';
import { fmt, metres } from '../core/util.js';
import { columns } from '../core/charts.js';
import { ramps } from '../core/colors.js';

const FEED = 'https://gbfs.lyft.com/gbfs/2.3/bkn/en/';
const get = async n => { const r = await fetch(`${FEED}${n}.json`); if (!r.ok) throw new Error(`Citi Bike feed: HTTP ${r.status}`); return r.json(); };
const level = n => n === 0 ? 0 : n < 4 ? 1 : 2;
const names = what => [`No ${what}`, `1 to 3 ${what}`, `4 or more ${what}`];
async function pull(info) {
  const s = await get('station_status'), st = new Map(s.data.stations.map(x => [x.station_id, x]));
  return { at: new Date(s.last_updated * 1000), st: info.flatMap(i => { const x = st.get(i.station_id); return x && x.is_installed ? [{ name: i.name, ll: [i.lon, i.lat], cap: i.capacity, bikes: x.num_bikes_available, ebikes: x.num_ebikes_available || 0, docks: x.num_docks_available }] : []; }) };
}
export default {
  id: 'bikes', icon: 'bike', topic: 'moving',
  question: 'Is there a bike near me right now?', form: 'Live Citi Bike stations', placeZoom: 15,
  controls: [{ id: 'what', type: 'segmented', label: 'I need', default: 'bikes', options: [{ value: 'bikes', label: 'Any bike' }, { value: 'ebikes', label: 'An e-bike' }, { value: 'docks', label: 'An empty dock' }] }, { id: 'only', type: 'hidden', default: null }],
  async load() { const info = (await get('station_information')).data.stations.filter(s => s.lat > 40 && s.lon < -73); return { info, ...await pull(info) }; },
  finding: d => `Right now ${fmt.int(d.st.reduce((n, s) => n + s.bikes, 0))} bikes are parked at ${fmt.int(d.st.length)} stations, and ${fmt.int(d.st.filter(s => s.bikes === 0).length)} stations have none. This map updates every minute.`,
  mount(ctx, d) {
    ctx.fc = () => ({ type: 'FeatureCollection', features: d.st.map((s, i) => ({ type: 'Feature', properties: { i, v: level(s[ctx.state.what]) }, geometry: { type: 'Point', coordinates: s.ll } })) });
    ctx.geojson('bikes', ctx.fc());
    const c = colors(ctx), z = (a, b) => ['interpolate', ['linear'], ['zoom'], 10, a, 15, b], edge = ctx.theme === 'dark' ? '#16181b' : '#fff';
    ctx.layer({ id: 'bikes', type: 'circle', source: 'bikes', layout: { 'circle-sort-key': ['get', 'v'] }, paint: { 'circle-radius': z(['match', ['get', 'v'], 0, 1.8, 2.6], ['match', ['get', 'v'], 0, 6, 9]), 'circle-color': ['match', ['get', 'v'], 0, edge, 1, c[1], c[2]], 'circle-stroke-color': ['match', ['get', 'v'], 0, c[0], edge], 'circle-stroke-width': z(.6, 2) } }, 'top');
    ctx.hover(['bikes'], f => { const s = d.st[f.properties.i]; return { big: `${s.bikes} ${s.bikes === 1 ? 'bike' : 'bikes'}`, title: s.name, sub: `${s.ebikes} electric, ${s.docks} empty docks` }; });
    const t = setInterval(async () => {
      if (document.hidden) return;
      try { const n = await pull(d.info); if (!ctx.alive) return; Object.assign(d, n); ctx.status(''); ctx.set({}, { light: true }); } catch { if (ctx.alive) ctx.status('Live updates paused. Trying again in a minute.'); }
    }, 60000);
    ctx.onDispose(() => clearInterval(t));
  },
  update(ctx, d, s) { ctx.map.getSource('bikes').setData(ctx.fc()); ctx.map.setFilter('bikes', s.only == null ? null : ['==', ['get', 'v'], s.only]); },
  answer(ctx, d, place, s) {
    const what = { bikes: ['bike', 'bikes'], ebikes: ['e-bike', 'e-bikes'], docks: ['empty dock', 'empty docks'] }[s.what];
    const n = d.st.filter(x => x[s.what] > 0).map(x => ({ ...x, m: metres(place.ll, x.ll) })).sort((a, b) => a.m - b.m)[0];
    if (!n) return null;
    return n.m > 3200 ? { headline: 'No Citi Bike nearby.', text: `The closest station with one is ${fmt.miles(n.m)} away.` } : { headline: `${n[s.what]} ${what[n[s.what] === 1 ? 0 : 1]} at ${n.name}`, text: `${fmt.miles(n.m)} away in a straight line.` };
  },
  legend(ctx, d, s) {
    const w = { bikes: 'bikes', ebikes: 'e-bikes', docks: 'empty docks' }[s.what], c = colors(ctx);
    return keys(`As of ${d.at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })} in New York`, names(w).map((label, i) => ({ label, color: c[i], shape: i ? 'dot' : 'ring', n: fmt.int(d.st.filter(x => level(x[s.what]) === i).length) })), { only: s.only, pick: only => ctx.set({ only }) });
  },
  chart(ctx, d, s) { const b = Array(11).fill(0); for (const x of d.st) if (x.cap) b[Math.min(10, Math.floor(10 * x.bikes / x.cap))]++; b[9] += b.pop(); return columns('Stations by how full they are', b, { label: i => `${i * 10} to ${i * 10 + 10}%`, fmt: n => `${fmt.int(n)} stations`, ticks: [0, 9] }); },
  table: (ctx, d) => ({ title: 'Citi Bike stations now', columns: [{ key: 'name', label: 'Station' }, { key: 'bikes', label: 'Bikes', fmt: fmt.int }, { key: 'ebikes', label: 'E-bikes', fmt: fmt.int }, { key: 'docks', label: 'Empty docks', fmt: fmt.int }], rows: d.st }),
  views: [
    { label: 'Where the stations stop', text: 'As of December 2026, there are no stations in Flushing, Jamaica, Canarsie, or Coney Island, and none on Staten Island.', camera: { center: [-73.9, 40.69], zoom: 10.7 }, state: { what: 'bikes', only: null } },
    { label: 'Across the Hudson', text: 'Jersey City and Hoboken share the system. You can check for bikes there too.', camera: { center: [-74.045, 40.73], zoom: 12.6 }, state: { what: 'bikes', only: null } },
  ],
  read: 'Each dot is a bike station. Dots that stand out most have plenty of what you chose, fainter ones are running low, and hollow ones have none. Full stations are as much a problem as empty ones, because you cannot end a trip there, so try “An empty dock” too.',
  caveats: ['Counts are sometimes wrong: broken bikes may be listed as available.', 'Places without dots have no service. Those gaps are part of the story of who the system reaches.', 'The network also covers Jersey City and Hoboken, which are included here.'],
  sources: () => [{ name: 'Citi Bike live station feed (GBFS)', url: 'https://citibikenyc.com/system-data', when: 'Live, refreshed every minute' }],
};
const colors = ctx => ctx.theme === 'dark' ? ['#8b9096', ramps.blue.dark[2], ramps.blue.dark[4]] : ['#777c83', ramps.blue.light[2], ramps.blue.light[5]];
