import { diverging } from '../core/colors.js';
import { metres, fmt } from '../core/util.js';
import { keys, bubbles } from '../core/legend.js';
import { columns } from '../core/charts.js';

const sum = a => a.reduce((x, y) => x + y, 0);
// Circle scale by zoom: [zoom, pixels of radius per square root of a rider]. The map and the size key share it.
const SCALE = [[9, .22], [11, .42], [14, 1]];
export function radiusAt(zoom) {
  const z = Math.min(14, Math.max(9, zoom)), i = z < 11 ? 0 : 1, [[a, ra], [b, rb]] = [SCALE[i], SCALE[i + 1]];
  return ra + (rb - ra) * (1.5 ** (z - a) - 1) / (1.5 ** (b - a) - 1);
}
/** Share of rush-hour entries that happen in the morning: high means people live there, low means they work there. */
const morning = s => { const am = sum(s.wk.slice(6, 10)), pm = sum(s.wk.slice(16, 20)); return am + pm ? am / (am + pm) : .5; };
// The usual pale midpoint would vanish as a small circle on a pale map, so use a firmer gray.
const tones = t => diverging[t].with(2, t === 'dark' ? '#7d848c' : '#a3a8ae');
const kind = s => { const m = morning(s); return m < .25 ? 0 : m < .4 ? 1 : m < .55 ? 2 : m < .7 ? 3 : 4; };
const names = ['Mostly evening entries: a workplace', 'More evening than morning', 'Balanced', 'More morning than evening', 'Mostly morning entries: a home'];
export default {
  id: 'pulse', icon: 'clock', topic: 'moving',
  question: 'When does each part of the city wake up?', form: 'Subway entries, hour by hour', placeZoom: 13,
  controls: [
    { id: 'day', type: 'segmented', label: 'Day', default: 'wk', options: [{ value: 'wk', label: 'Weekdays' }, { value: 'we', label: 'Weekends' }] },
    { id: 'hour', type: 'time', label: 'Hour of day', min: 0, max: 23, default: 8, loop: true, speed: 800, fmt: fmt.hour },
    { id: 'only', type: 'hidden', default: null },
  ],
  async load(ctx) { const d = await ctx.data('subway'); return { st: d.stations.map((s, i) => ({ ...s, i, kind: kind(s) })), lines: d.lines }; },
  guess: d => { const t = Array.from({ length: 24 }, (_, i) => sum(d.st.map(s => s.wk[i]))); return { prompt: 'On a weekday, which hour sees the most people enter the subway?', options: ['8 to 9 am', '12 to 1 pm', '5 to 6 pm', '10 to 11 pm'], answer: [8, 12, 17, 22].indexOf(t.indexOf(Math.max(...t))) }; },
  finding(d, s) { return `About ${fmt.short(s.subway.weekday_total)} rides begin on a typical weekday, and the busiest hour starts at ${fmt.hour(s.subway.peak_hour)}. Press play: mornings light up where people live, evenings where they work.`; },
  mount(ctx, d) {
    ctx.geojson('sub-lines', d.lines);
    ctx.layer({ id: 'sub-lines', type: 'line', source: 'sub-lines', paint: { 'line-color': ctx.theme === 'dark' ? '#555a61' : '#a9aeb4', 'line-width': 1.4 } });
    ctx.geojson('pulse', { type: 'FeatureCollection', features: d.st.map(s => ({ type: 'Feature', id: s.i, properties: { i: s.i, kind: s.kind, big: -sum(s.wk) }, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } })) });
    const r = k => ['*', k, ['sqrt', ['number', ['feature-state', 'v'], 0]]];
    ctx.layer({ id: 'pulse', type: 'circle', source: 'pulse', layout: { 'circle-sort-key': ['get', 'big'] }, paint: {
      'circle-radius': ['interpolate', ['exponential', 1.5], ['zoom'], ...SCALE.flatMap(([z, k]) => [z, r(k)])],
      'circle-color': ['match', ['get', 'kind'], ...tones(ctx.theme).flatMap((c, i) => [i, c]), '#888'], 'circle-opacity': .82, 'circle-stroke-width': 1, 'circle-stroke-color': ctx.theme === 'dark' ? '#16181b' : '#fff' } });
    ctx.now = d.st.map(() => 0);
    ctx.hover(['pulse'], f => { const s = d.st[f.properties.i]; return { big: fmt.int(s[ctx.state.day][ctx.state.hour]), title: `${s.name} (${s.routes.join(' ')})`, sub: `riders entering, ${fmt.hour(ctx.state.hour)} to ${fmt.hour(ctx.state.hour + 1)}` }; }, 6);
    ctx.sizeLegendFollowsZoom();
    ctx.onDispose(() => cancelAnimationFrame(ctx.raf));
  },
  update(ctx, d, s) {
    const to = d.st.map(x => x[s.day][s.hour]), from = [...ctx.now], t0 = performance.now();
    cancelAnimationFrame(ctx.raf);
    const draw = k => d.st.forEach((x, i) => { ctx.now[i] = from[i] + (to[i] - from[i]) * k; ctx.map.setFeatureState({ source: 'pulse', id: i }, { v: ctx.now[i] }); });
    ctx.map.setFilter('pulse', s.only == null ? null : ['==', ['get', 'kind'], s.only]);
    if (document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return draw(1);
    const run = n => { const k = Math.min(1, (n - t0) / 450); draw(k); if (k < 1) ctx.raf = requestAnimationFrame(run); };
    ctx.raf = requestAnimationFrame(run);
  },
  answer(ctx, d, place, s) {
    const n = nearest(d.st, place.ll), peak = n.wk.indexOf(Math.max(...n.wk));
    return { headline: `${n.name} is ${fmt.miles(n.m)} away.`, text: `About ${fmt.int(sum(n.wk))} riders enter on a weekday. Its busiest hour starts at ${fmt.hour(peak)}.` };
  },
  legend: (ctx, d, s) => [keys('When people enter (weekday rush hours)', names.map((label, i) => ({ label, color: tones(ctx.theme)[i], shape: 'dot' })), { only: s.only, pick: only => ctx.set({ only }) }), bubbles('Circle size is riders that hour', [500, 2500, 8000].map(n => ({ px: 2 * Math.sqrt(n) * radiusAt(ctx.map.getZoom()), label: fmt.short(n) })).filter(x => x.px < 110))],
  chart: (ctx, d, s) => columns(`Riders entering all stations, ${s.day === 'wk' ? 'average weekday' : 'average weekend day'}`, Array.from({ length: 24 }, (_, i) => sum(d.st.map(x => x[s.day][i]))), { at: s.hour, label: fmt.hour, fmt: fmt.int, ticks: [0, 6, 12, 18, 23], onpick: hour => ctx.set({ hour }) }),
  table: (ctx, d) => ({ title: 'Subway entries by station complex', columns: [{ key: 'name', label: 'Station' }, { key: 'wkd', label: 'Weekday entries', fmt: fmt.int }, { key: 'wed', label: 'Weekend day entries', fmt: fmt.int }, { key: 'am', label: 'Morning share of rush', fmt: fmt.pct }, { key: 'r', label: 'Routes' }], rows: d.st.map(x => ({ ll: [x.lon, x.lat], name: x.name, wkd: sum(x.wk), wed: sum(x.we), am: 100 * morning(x), r: x.routes.join(' ') })) }),
  views: [
    { label: 'Flushing in the morning', text: 'More people enter Flushing-Main St from 8 to 9 am than at any other hour. Its color marks a station where rush-hour riders mostly enter in the morning.', camera: { center: [-73.835, 40.758], zoom: 12.6 }, state: { day: 'wk', hour: 8, only: null } },
    { label: 'Midtown in the evening', text: 'From 5 to 6 pm, about 18,600 people enter Grand Central and 15,600 enter Times Square. It is the busiest hour of the day at both.', camera: { center: [-73.982, 40.754], zoom: 13 }, state: { day: 'wk', hour: 17, only: null } },
    { label: 'Saturday and Sunday, past midnight', text: 'Between midnight and 4 am, more than twice as many people enter the subway as on a weekday. After Times Square, the busiest stations are in and around the Village and the Lower East Side, and at Herald Square.', camera: { center: [-73.99, 40.735], zoom: 12.6 }, state: { day: 'we', hour: 1, only: null } },
  ],
  read: 'Each circle is a subway station. Its area shows how many people enter during the hour on the slider. Color stays fixed and shows whether rush-hour riders mostly enter in the morning (people leaving home) or in the evening (people leaving work).',
  caveats: ['Riders are counted when they enter. This data does not include exits, so arrivals are invisible here.', 'Fare evasion is not counted, so true ridership is higher, and by different amounts at different stations.', 'Averages cover one month. Holidays, weather, and planned track work change the pattern.'],
  sources: s => [{ name: 'MTA Subway Hourly Ridership, State of New York', url: 'https://data.ny.gov/d/5wq4-mkjj', when: `${new Date(s.periods.ride[0] + 'T12:00').toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}, average of ${s.subway.weekdays} weekdays` }, { name: 'MTA Subway Stations', url: 'https://data.ny.gov/d/39hk-dx4f' }],
};
/** Closest station to a point, with its distance in metres as `m`. */
export const nearest = (list, ll) => list.map(s => ({ ...s, m: metres(ll, [s.lon, s.lat]) })).reduce((a, b) => a.m <= b.m ? a : b);
