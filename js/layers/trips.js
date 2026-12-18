import { ramps } from '../core/colors.js';
import { arc, fmt } from '../core/util.js';
import { bars } from '../core/charts.js';
import { keys } from '../core/legend.js';
import { nearest } from './pulse.js';

export default {
  id: 'trips', icon: 'flow', topic: 'moving',
  question: 'Where do people go from this station?', form: 'Subway trips from any station you pick',
  controls: [{ id: 'from', type: 'select', label: 'Starting station', default: '611', options: [] }],
  async load(ctx) {
    const [d, od] = await Promise.all([ctx.data('subway'), ctx.data('od')]), st = d.stations.map((s, i) => ({ ...s, i }));
    this.controls[0].options = st.filter(s => od[s.i]).map(s => ({ value: s.id, label: `${s.name} (${s.routes.join(' ')})` })).sort((a, b) => a.label.localeCompare(b.label));
    if (!this.controls[0].options.some(o => o.value === ctx.state.from)) ctx.state.from = '611';
    return { st, od, lines: d.lines, byId: Object.fromEntries(st.map(s => [s.id, s])) };
  },
  finding: () => 'Pick any station to see its 40 most common destinations. Busy hubs pull riders from everywhere, while many local stations send people to a handful of places.',
  mount(ctx, d) {
    const line = ramps.amber[ctx.theme][3], edge = ctx.theme === 'dark' ? '#16181b' : '#fff';
    ctx.geojson('sub-lines', d.lines);
    ctx.layer({ id: 'sub-lines', type: 'line', source: 'sub-lines', paint: { 'line-color': ctx.theme === 'dark' ? '#4a4f56' : '#b9bdc2', 'line-width': 1.2 } });
    ctx.geojson('stops', { type: 'FeatureCollection', features: d.st.filter(s => d.od[s.i]).map(s => ({ type: 'Feature', properties: { i: s.i }, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } })) });
    ctx.layer({ id: 'stops', type: 'circle', source: 'stops', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 1.8, 13, 5], 'circle-color': ctx.theme === 'dark' ? '#a3a8ae' : '#5c6066', 'circle-stroke-width': 1, 'circle-stroke-color': edge } });
    ctx.geojson('flow', { type: 'FeatureCollection', features: [] }); ctx.geojson('ends', { type: 'FeatureCollection', features: [] });
    ctx.layer({ id: 'flow', type: 'line', source: 'flow', layout: { 'line-cap': 'round', 'line-sort-key': ['get', 'n'] }, paint: { 'line-color': line, 'line-opacity': .6, 'line-width': ['*', 14, ['sqrt', ['get', 'k']]] } });
    ctx.layer({ id: 'ends', type: 'circle', source: 'ends', paint: { 'circle-radius': ['case', ['==', ['get', 'n'], 0], 9, ['+', 3, ['*', 8, ['sqrt', ['get', 'k']]]]], 'circle-color': ['case', ['==', ['get', 'n'], 0], ctx.theme === 'dark' ? '#fff' : '#17181a', line], 'circle-stroke-width': 2, 'circle-stroke-color': edge } });
    ctx.hover(['ends', 'stops'], f => {
      const s = d.st[f.properties.i], cur = d.byId[ctx.state.from], hit = d.od[cur.i].top.find(t => t[0] === s.i);
      return s === cur ? { title: s.name, sub: 'Starting station' } : { big: hit ? `${fmt.int(hit[1])} riders` : null, title: `${s.name} (${s.routes.join(' ')})`, sub: hit ? 'per day. Click to start from here.' : 'Click to start from here' };
    }, 8);
  },
  update(ctx, d, s) {
    const o = d.byId[s.from], top = d.od[o.i].top, max = top[0][1], a = [o.lon, o.lat];
    const props = ([i, n]) => ({ i, n, k: n / max });
    ctx.map.getSource('flow').setData({ type: 'FeatureCollection', features: top.map(t => ({ type: 'Feature', properties: props(t), geometry: { type: 'LineString', coordinates: arc(a, [d.st[t[0]].lon, d.st[t[0]].lat]) } })) });
    ctx.map.getSource('ends').setData({ type: 'FeatureCollection', features: [...top.map(t => ({ type: 'Feature', properties: props(t), geometry: { type: 'Point', coordinates: [d.st[t[0]].lon, d.st[t[0]].lat] } })), { type: 'Feature', properties: { i: o.i, n: 0, k: 0 }, geometry: { type: 'Point', coordinates: a } }] });
    const sel = document.getElementById('c-from'); if (sel) sel.value = s.from;
  },
  onClick(ctx, d, e) { const f = ctx.pick(e.point, ['ends', 'stops'], 10); if (!f) return false; ctx.set({ from: d.st[f.properties.i].id }); return true; },
  onPlace(ctx, d, place, { opening } = {}) { if (place && !(opening && ctx.state.from !== this.controls[0].default)) ctx.set({ from: nearest(d.st.filter(s => d.od[s.i]), place.ll).id }); },
  answer(ctx, d, place) { const n = nearest(d.st.filter(s => d.od[s.i]), place.ll); return { headline: `${n.name} is the closest station.`, text: `It is ${fmt.miles(n.m)} away in a straight line. The map now shows trips from there.` }; },
  legend: ctx => keys(null, [{ label: 'Thicker lines carry more riders', color: ramps.amber[ctx.theme][3], shape: 'line' }, { label: 'Starting station', color: 'var(--ink)', shape: 'dot' }]),
  chart(ctx, d, s) { const o = d.byId[s.from], r = d.od[o.i]; return bars(`Top 10 destinations of ${fmt.int(r.total)} daily riders from ${o.name}`, r.top.slice(0, 10).map(([i, n]) => ({ label: `${d.st[i].name} (${d.st[i].routes.join(' ')})`, value: n, color: ramps.amber[ctx.theme][3] })), fmt.int); },
  table: (ctx, d, s) => ({ title: `Top destinations from ${d.byId[s.from].name}`, columns: [{ key: 'name', label: 'Destination' }, { key: 'n', label: 'Riders per day', fmt: fmt.int }, { key: 'r', label: 'Routes' }], rows: d.od[d.byId[s.from].i].top.map(([i, n]) => ({ name: d.st[i].name, n, r: d.st[i].routes.join(' ') })) }),
  read: 'The large dot is where trips start. Each line leads to one of its 40 most common destinations, and thicker lines mean more riders. Lines show which places are connected, not the route the train takes. Click any other station to start from there.',
  caveats: ['The MTA estimates destinations from where the same card or phone taps next. Nobody taps out, so these are informed guesses.', 'Only the top 40 destinations are drawn. The rest can add up to a large share of trips.', 'The network is drawn in gray for orientation, and shows every service including part-time ones.'],
  sources: s => [{ name: 'MTA Subway Origin-Destination Ridership Estimate, State of New York', url: 'https://data.ny.gov/d/28vm-gjqr', when: `Average ${s.periods.od[1]}, ${new Date(s.periods.od[2], s.periods.od[0] - 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}` }],
};
