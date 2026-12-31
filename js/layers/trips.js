import { ramps } from '../core/colors.js';
import { arc, fmt } from '../core/util.js';
import { bars } from '../core/charts.js';
import { keys } from '../core/legend.js';
import { nearest } from './pulse.js';

const ACCESS = ['Stairs required', 'Step-free', 'Step-free for only some trains or directions'];
const blueOf = t => t === 'dark' ? '#4a9cf0' : '#1b64be';
/** What each part of a station offers, for one that is only partly step-free. */
const detail = (d, s) => s.free !== 2 ? ACCESS[s.free] : `${ACCESS[2]}: ${d.parts[s.id].map(p => `${p.routes.join(' ')} ${p.ada === 1 ? 'yes' : p.ada === 2 ? (p.note || 'one way').replace(/^./, c => c.toLowerCase()) : 'no'}`).join(', ')}`;
const named = s => `${s.name} (${s.routes.join(' ')})`;
const shown = (d, s) => { const o = d.byId[s.from]; return s.free ? (o.free === 1 ? d.od[o.i].top.filter(([i]) => d.st[i].free === 1) : []) : d.od[o.i].top; };

export default {
  id: 'trips', icon: 'flow', topic: 'moving', was: { access: { all: true } },       // links to the old stair-free map open this one, with every station's access shown
  question: 'Where do people go from this station?', form: 'Subway trips from any station, and which ones avoid stairs',
  controls: [
    { id: 'from', type: 'select', label: 'Starting station', default: '611', options: [] },
    { id: 'free', type: 'toggle', label: 'Only trips without stairs', default: false },
    { id: 'all', type: 'toggle', label: 'Show every step-free station', default: false },
  ],
  async load(ctx) {
    const [d, od] = await Promise.all([ctx.data('subway'), ctx.data('od')]), st = d.stations.map((s, i) => ({ ...s, i })), parts = {};
    for (const p of d.ada) (parts[p.id] ||= []).push(p);
    this.controls[0].options = st.filter(s => od[s.i]).map(s => ({ value: s.id, label: named(s) })).sort((a, b) => a.label.localeCompare(b.label));
    if (!this.controls[0].options.some(o => o.value === ctx.state.from)) ctx.state.from = '611';
    return { st, od, parts, lines: d.lines, byId: Object.fromEntries(st.map(s => [s.id, s])) };
  },
  guess: (d, s) => ({ prompt: 'Out of every 100 subway trips, about how many both start and end at a station you can use without stairs?', min: 0, max: 100, step: 5, start: 50, close: 5, answer: Math.round(s.subway.od_free_pct / 5) * 5, fmt: v => `${v} trips` }),
  finding: (d, { subway: s }) => `Pick a station to see its 40 most common destinations. Riders leaving a busy hub scatter widely, while those from smaller stations cluster more. Half of the riders from Times Square go to ${half(d, '611')} stations. From 207 St on the 1 train, half go to just ${half(d, '298')}. Only ${fmt.int(s.free_stations)} of ${fmt.int(s.stations)} stations are fully step-free. A trip needs one at each end, and about ${fmt.pct(s.od_free_pct)} of trips have both.`,
  mount(ctx, d) {
    const t = ctx.theme, dark = t === 'dark', line = ramps.amber[t][3], edge = dark ? '#16181b' : '#fff', ink = dark ? '#fff' : '#17181a', gray = dark ? '#a3a8ae' : '#5c6066', start = ['==', ['get', 'n'], 0], free = ['==', ['get', 'free'], 1];
    const point = s => ({ type: 'Point', coordinates: [s.lon, s.lat] }), z = (a, b) => ['interpolate', ['linear'], ['zoom'], 9, a, 13, b];
    ctx.geojson('sub-lines', d.lines);
    ctx.layer({ id: 'sub-lines', type: 'line', source: 'sub-lines', paint: { 'line-color': dark ? '#4a4f56' : '#b9bdc2', 'line-width': 1.2 } });
    ctx.geojson('stops', { type: 'FeatureCollection', features: d.st.map(s => ({ type: 'Feature', properties: { i: s.i, free: s.free }, geometry: point(s) })) });
    ctx.layer({ id: 'stops', type: 'circle', source: 'stops', paint: { 'circle-radius': z(1.8, 5), 'circle-color': gray, 'circle-stroke-width': 1, 'circle-stroke-color': edge } });
    ctx.geojson('flow', { type: 'FeatureCollection', features: [] }); ctx.geojson('ends', { type: 'FeatureCollection', features: [] });
    ctx.layer({ id: 'flow', type: 'line', source: 'flow', layout: { 'line-cap': 'round', 'line-sort-key': ['get', 'n'] }, paint: { 'line-color': line, 'line-opacity': .6, 'line-width': ['*', 14, ['sqrt', ['get', 'k']]] } });
    ctx.geojson('access', { type: 'FeatureCollection', features: d.st.filter(s => s.free).map(s => ({ type: 'Feature', properties: { i: s.i, free: s.free }, geometry: point(s) })) });
    ctx.layer({ id: 'access', type: 'circle', source: 'access', layout: { visibility: 'none' }, paint: { 'circle-radius': z(3, 7), 'circle-color': ['case', free, blueOf(t), edge], 'circle-stroke-width': z(1.2, 2.4), 'circle-stroke-color': ['case', free, edge, blueOf(t)] } });
    // Filled ends are step-free, hollow ones are not
    ctx.layer({ id: 'ends', type: 'circle', source: 'ends', paint: { 'circle-radius': ['case', start, 9, ['+', 3, ['*', 8, ['sqrt', ['get', 'k']]]]], 'circle-color': ['case', free, ['case', start, ink, line], edge],
      'circle-stroke-width': ['case', free, 2, ['case', start, 4, 2.5]], 'circle-stroke-color': ['case', free, edge, ['case', start, ink, line]] } });
    ctx.hover(['ends', 'access', 'stops'], f => {
      const s = d.st[f.properties.i], cur = d.byId[ctx.state.from], hit = d.od[cur.i].top.find(x => x[0] === s.i);
      if (s === cur) return { title: named(s), sub: `Starting station. ${detail(d, s)}.` };
      return { big: hit ? `${fmt.int(hit[1])} riders a day` : null, title: named(s), sub: `${detail(d, s)}. ${d.od[s.i] ? 'Click to start from here.' : 'The MTA has no trip estimates for it.'}` };
    }, 8);
  },
  update(ctx, d, s) {
    const o = d.byId[s.from], top = shown(d, s), max = d.od[o.i].top[0][1], a = [o.lon, o.lat];
    const props = ([i, n]) => ({ i, n, k: n / max, free: d.st[i].free });
    ctx.map.getSource('flow').setData({ type: 'FeatureCollection', features: top.map(t => ({ type: 'Feature', properties: props(t), geometry: { type: 'LineString', coordinates: arc(a, [d.st[t[0]].lon, d.st[t[0]].lat]) } })) });
    ctx.map.getSource('ends').setData({ type: 'FeatureCollection', features: [...top.map(t => ({ type: 'Feature', properties: props(t), geometry: { type: 'Point', coordinates: [d.st[t[0]].lon, d.st[t[0]].lat] } })), { type: 'Feature', properties: { i: o.i, n: 0, k: 0, free: o.free }, geometry: { type: 'Point', coordinates: a } }] });
    ctx.map.setLayoutProperty('access', 'visibility', s.all ? 'visible' : 'none');
    ctx.paint('flow', { 'line-opacity': s.all ? .35 : .6 });
    const sel = document.getElementById('c-from'); if (sel) sel.value = s.from;
  },
  onClick(ctx, d, e) { const f = ctx.pick(e.point, ['ends', 'access', 'stops'], 10); if (!f || !d.od[f.properties.i]) return false; ctx.set({ from: d.st[f.properties.i].id }); return true; },
  compares: true,
  onPlace(ctx, d, place, { opening } = {}) { if (place && !(opening && ctx.state.from !== this.controls[0].default)) ctx.set({ from: nearest(d.st.filter(s => d.od[s.i]), place.ll).id }); },
  answer(ctx, d, place) {
    const n = nearest(d.st.filter(s => d.od[s.i]), place.ll), ok = nearest(d.st.filter(s => s.free === 1), place.ll), r = d.od[d.byId[n.id].i], [to, riders] = r.top[0];
    return {
      headline: `${n.name} is the closest station.`, text: `It is ${fmt.miles(n.m)} away in a straight line. The map shows trips from the station you pick.`,
      list: [['Most common destination', `${d.st[to].name}, ${fmt.int(riders)} riders a day`], ['Half of its riders go to', `${r.half} stations`], ['Without stairs', ACCESS[n.free]],
        ...(n.free === 1 ? [] : [['Closest step-free station', `${ok.name}, ${fmt.miles(ok.m)}`]]), ['Riders going to a step-free station', fmt.pct(100 * r.free / r.total)]],
    };
  },
  legend(ctx, d, s) {
    const c = ramps.amber[ctx.theme][3], o = d.byId[s.from], b = blueOf(ctx.theme);
    const hint = s.free && o.free !== 1 ? `${o.name} is ${o.free ? 'only partly step-free' : 'not step-free'}, so no trip from here fully avoids stairs. Try another station.` : 'Thicker lines carry more riders. Click any station to start from there.';
    return keys(null, [{ label: o.free === 1 ? 'Starting station, step-free' : `Starting station, ${o.free ? 'partly step-free' : 'stairs required'}`, color: 'var(--ink)', shape: o.free === 1 ? 'dot' : 'ring' },
      { label: 'Destination, step-free', color: c, shape: 'dot' }, ...(s.free ? [] : [{ label: 'Destination with stairs for some or all', color: c, shape: 'ring' }]),
      ...(s.all ? [{ label: 'Every step-free station', color: b, shape: 'dot', n: fmt.int(ctx.summary.subway.free_stations) }, { label: 'Step-free for only some trains or directions', color: b, shape: 'ring', n: fmt.int(ctx.summary.subway.part_stations) }] : [])], { hint });
  },
  chart(ctx, d, s) {
    const o = d.byId[s.from], r = d.od[o.i], top = shown(d, s); if (!top.length) return null;
    return bars(s.free ? `Top step-free destinations from ${o.name}, riders a day` : `Top 10 destinations of ${fmt.int(r.total)} daily riders from ${o.name}`, top.slice(0, 10).map(([i, n]) => ({ set: { from: d.st[i].id }, label: named(d.st[i]), value: n, color: ramps.amber[ctx.theme][3] })), fmt.int);
  },
  table: (ctx, d, s) => ({ title: `Top destinations from ${d.byId[s.from].name}`, columns: [{ key: 'name', label: 'Destination' }, { key: 'n', label: 'Riders per day', fmt: fmt.int }, { key: 'free', label: 'Without stairs' }, { key: 'r', label: 'Routes' }],
    rows: d.od[d.byId[s.from].i].top.map(([i, n]) => ({ set: { from: d.st[i].id }, name: d.st[i].name, n, free: ACCESS[d.st[i].free], r: d.st[i].routes.join(' ') })) }),
  views: [
    { label: 'Flushing-Main St', text: 'Times Square is the top destination, but many riders stay in Queens. Junction Blvd, Jackson Heights, and 103 St come next.', camera: { center: [-73.92, 40.745], zoom: 11 }, state: { from: '447', free: false, all: false } },
    { label: 'Busy, but stairs only', text: 'More trips start at 42 St-Bryant Pk than at any other station with no step-free way in.', camera: { center: [-73.95, 40.74], zoom: 10.8 }, state: { from: '609', free: false, all: false } },
    { label: 'From Times Square, without stairs', text: 'With only step-free trips shown, whole stretches of the map drop away.', camera: { center: [-73.95, 40.73], zoom: 10.6 }, state: { from: '611', free: true, all: false } },
    { label: 'Gaps in Central Brooklyn', text: 'Look for long runs of small gray stations between the blue ones. Most stations here still need stairs.', camera: { center: [-73.94, 40.66], zoom: 12 }, state: { all: true } },
  ],
  read: 'The large dot is where trips start. Each line leads to one of its 40 most common destinations, and thicker lines mean more riders. Lines show which places are connected, not the route the train takes. A filled dot can be used without stairs, by elevator or ramp, for every train and direction. A hollow one cannot. That matters to people who use wheelchairs, push strollers, carry luggage, or find stairs hard.',
  caveats: [
    'The MTA estimates destinations from where the same card or phone taps next. Nobody taps out, so these are informed guesses.',
    'Only the top 40 destinations are drawn. The rest can add up to a large share of trips, and they are counted in the percentages.',
    'A trip counts as step-free if both its ends are. If you have to change trains, check that station too.',
    'This shows what is built, not what works today. Elevators break. Check live outages with the MTA before you travel.',
    'The Staten Island Railway is on the map, but the MTA’s estimates leave out its trips.',
    'The network is drawn in gray for orientation, and shows every service including part-time ones.',
  ],
  sources: s => [
    { name: 'MTA Subway Origin-Destination Ridership Estimate, State of New York', url: 'https://data.ny.gov/d/28vm-gjqr', when: `Average ${s.periods.od[1]}, ${new Date(s.periods.od[2], s.periods.od[0] - 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}` },
    { name: 'Step-free access: MTA Subway Stations, State of New York', url: 'https://data.ny.gov/d/39hk-dx4f' },
    { name: 'MTA subway schedule files (GTFS), for line shapes', url: 'https://www.mta.info/developers' },
    { name: 'Live elevator and escalator status, MTA', url: 'https://www.mta.info/elevator-escalator-status' },
  ],
};
/** How many destinations, busiest first, take half of a station's riders. */
const half = (d, id) => d.od[d.byId[id].i].half;
