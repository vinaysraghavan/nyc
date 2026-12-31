import { bubbles, keys } from '../core/legend.js';
import { arc, fmt, metres } from '../core/util.js';
import { bars, columns } from '../core/charts.js';
import { categories, ramps } from '../core/colors.js';
import { Swarm, tide, under, unpack } from '../core/swarm.js';

const FEED = 'https://gbfs.lyft.com/gbfs/2.3/bkn/en/', BUSIEST = '6140.05', STEP = 10, SPEED = 500, EIGHTHS = 8;
const get = async n => { const r = await fetch(`${FEED}${n}.json`, { signal: globalThis.AbortSignal?.timeout?.(10000) }); if (!r.ok) throw new Error(`Citi Bike feed: HTTP ${r.status}`); return r.json(); };
const level = n => n === 0 ? 0 : n < 4 ? 1 : 2;
const names = what => [`No ${what}`, `1 to 3 ${what}`, `4 or more ${what}`], WHAT = { bikes: ['bike', 'bikes'], ebikes: ['e-bike', 'e-bikes'], docks: ['empty dock', 'empty docks'] };
const colors = t => t === 'dark' ? ['#8b9096', ramps.blue.dark[2], ramps.blue.dark[4]] : ['#777c83', ramps.blue.light[2], ramps.blue.light[5]];
// Rides: classic bikes, then e-bikes. Stations over the day: gained bikes, then lost them.
const ride = t => [categories[t][0], categories[t][1]], swing = t => [categories[t][2], categories[t][3]], edge = t => t === 'dark' ? '#16181b' : '#fff';
/** The clock, for a step of the slider. The day runs from 4 am to 4 am, when the fewest people are riding. */
const clock = v => { const m = (v * STEP + 240) % 1440, h = Math.floor(m / 60); return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
const long = (s, o) => new Date(`${s}T12:00`).toLocaleDateString('en-US', o), month = s => long(`${s.bikes.month}-15`, { month: 'long', year: 'numeric' }), date = s => long(s.bikes.day, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const many = (n, a, b) => `${fmt.int(n)} ${n === 1 ? a : b}`, per = n => n >= 1 ? many(Math.round(n), 'ride', 'rides') : 'Less than one ride';
const point = (ll, properties) => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: ll } }), all = features => ({ type: 'FeatureCollection', features });
const size = n => 1.5 * Math.sqrt(n);                    // pixels of radius, for bikes gained or lost

async function pull(info) {
  const s = await get('station_status'), st = new Map(s.data.stations.map(x => [x.station_id, x]));
  return { at: new Date(s.last_updated * 1000), live: info.flatMap(i => { const x = st.get(i.station_id); return x && x.is_installed ? [{ id: i.short_name, name: i.name, ll: [i.lon, i.lat], cap: i.capacity, bikes: x.num_bikes_available, ebikes: x.num_ebikes_available || 0, docks: x.num_docks_available }] : []; }) };
}
const closest = (list, ll) => list.map(s => ({ ...s, m: metres(ll, s.ll) })).reduce((a, b) => a.m <= b.m ? a : b);
const pairs = s => Array.from({ length: s.top.length / 2 }, (_, i) => [s.top[2 * i], s.top[2 * i + 1]]);
/** Rides out of and into each station so far, worked out once for each step of the slider. */
const soFar = (d, s) => { if (d.tideAt !== s.time) { d.tide = tide(d.rides, d.st.length, s.time * STEP); d.tideAt = s.time; } return d.tide; };
const origin = (d, s) => d.byId[s.from] || d.byId[BUSIEST];

/** Station gauges: a ring that fills up as the station does. */
function gauges(ctx) {
  const c = colors(ctx.theme), track = ctx.theme === 'dark' ? '#4a4f56' : '#c9ccd0';
  for (let v = 0; v < 3; v++) for (let k = 0; k <= EIGHTHS; k++) {
    const id = `gauge-${ctx.theme}-${v}-${k}`; if (ctx.map.hasImage(id)) continue;
    const e = document.createElement('canvas'); e.width = e.height = 72; const g = e.getContext('2d'), ring = (a, w, color) => { g.beginPath(); g.arc(36, 36, 27, -Math.PI / 2, -Math.PI / 2 + a * 2 * Math.PI); g.lineWidth = w; g.strokeStyle = color; g.stroke(); };
    g.beginPath(); g.arc(36, 36, 35, 0, 7); g.fillStyle = edge(ctx.theme); g.fill(); ring(1, 9, track); if (k) ring(k / EIGHTHS, 9, c[v]);
    ctx.map.addImage(id, g.getImageData(0, 0, 72, 72), { pixelRatio: 2 });
  }
}

export default {
  id: 'bikes', icon: 'bike', topic: 'moving',
  question: 'Where are all the Citi Bikes?', form: 'Live stations, and a day of rides in motion', placeZoom: 15,
  controls: [
    { id: 'show', type: 'segmented', label: 'Show', default: 'now', options: [{ value: 'now', label: 'Right now' }, { value: 'day', label: 'A day of rides' }, { value: 'go', label: 'Where riders go' }] },
    { id: 'what', type: 'segmented', label: 'I need', default: 'bikes', options: [{ value: 'bikes', label: 'Any bike' }, { value: 'ebikes', label: 'An e-bike' }, { value: 'docks', label: 'An empty dock' }], when: s => s.show === 'now' },
    { id: 'tide', type: 'toggle', label: 'Show where bikes pile up', default: false, when: s => s.show === 'day' },
    { id: 'time', type: 'time', label: 'Time of day', min: 0, max: 143, default: 27, loop: true, speed: SPEED, fmt: clock, when: s => s.show === 'day' },
    { id: 'from', type: 'hidden', default: null }, { id: 'only', type: 'hidden', default: null },
  ],
  async load(ctx) {
    const [st, feed] = await Promise.all([ctx.data('bikes'), get('station_information').then(async r => { const info = r.data.stations.filter(s => s.lat > 40 && s.lon < -73); return { info, ...await pull(info) }; }).catch(() => ({ info: null, at: null, live: [] }))]);      // the day of rides works even when the live feed doesn't
    const byId = Object.fromEntries(st.map((s, i) => [s.id, Object.assign(s, { i })]));
    if (ctx.state.from != null) { ctx.state.from = String(ctx.state.from); if (!byId[ctx.state.from]) ctx.state.from = Object.keys(byId).find(k => +k === +ctx.state.from) ?? null; }      // a link drops the last zero of a number
    return { st, byId, ...feed };
  },
  guess: (d, s) => ({ prompt: 'Citi Bike has classic bikes and electric ones. Out of every 100 rides, how many are electric?', min: 0, max: 100, step: 1, start: 30, close: 7, answer: Math.round(s.bikes.electric_pct), fmt: v => `${v} rides` }),
  finding: (d, { bikes: s }) => `${d.at ? `Right now ${fmt.int(d.live.reduce((n, x) => n + x.bikes, 0))} bikes are parked at ${fmt.int(d.live.length)} stations, and ${fmt.int(d.live.filter(x => x.bikes === 0).length)} stations have none. ` : ''}In ${month({ bikes: s })}, people took about ${fmt.int(Math.round(s.per_day / 1000) * 1000)} rides a day. ${fmt.pct(s.electric_pct)} were on electric bikes, and half took less than ${s.typical_min + 1} minutes.`,
  mount(ctx, d) {
    const t = ctx.theme, c = colors(t), line = ramps.amber[t][3], ink = t === 'dark' ? '#fff' : '#17181a', gray = t === 'dark' ? '#8b9096' : '#777c83', z = (a, b) => ['interpolate', ['linear'], ['zoom'], 10, a, 15, b], v = ['get', 'v'];
    // Right now: dots from afar, and gauges with a count up close
    gauges(ctx);
    ctx.fc = () => all(d.live.map((s, i) => { const n = s[ctx.state.what]; return point(s.ll, { i, v: level(n), n, img: `gauge-${t}-${level(n)}-${n ? Math.max(1, Math.min(EIGHTHS, Math.round(EIGHTHS * n / (s.cap || n)))) : 0}` }); }));
    ctx.geojson('bikes', ctx.fc());
    ctx.layer({ id: 'bikes', type: 'circle', source: 'bikes', maxzoom: 13.2, layout: { 'circle-sort-key': v }, paint: { 'circle-radius': z(['match', v, 0, 1.8, 2.6], ['match', v, 0, 6, 9]), 'circle-color': ['match', v, 0, edge(t), 1, c[1], c[2]], 'circle-stroke-color': ['match', v, 0, c[0], edge(t)], 'circle-stroke-width': z(.6, 2) } }, 'top');
    ctx.layer({ id: 'bike-gauges', type: 'symbol', source: 'bikes', minzoom: 13.2, layout: { 'icon-image': ['get', 'img'], 'icon-size': ['interpolate', ['linear'], ['zoom'], 13.2, .4, 16, 1], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'symbol-sort-key': v,
      'text-field': ['step', ['zoom'], '', 14.4, ['to-string', ['get', 'n']]], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 14.4, 8.5, 16, 14], 'text-allow-overlap': true, 'text-ignore-placement': true }, paint: { 'text-color': ink } }, 'top');
    // The month's stations, for the other two views
    ctx.geojson('bike-stops', all(d.st.map(s => point(s.ll, { i: s.i })))); ctx.geojson('bike-tide', all([])); ctx.geojson('bike-flow', all([])); ctx.geojson('bike-ends', all([]));
    ctx.layer({ id: 'bike-stops', type: 'circle', source: 'bike-stops', paint: { 'circle-radius': z(.9, 4), 'circle-color': gray, 'circle-opacity': .75 } }, 'top');
    ctx.layer({ id: 'bike-tide', type: 'circle', source: 'bike-tide', layout: { 'circle-sort-key': ['-', 0, ['get', 'r']] }, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, ['*', .55, ['get', 'r']], 13, ['get', 'r'], 16, ['*', 1.8, ['get', 'r']]], 'circle-color': ['case', ['get', 'picked'], ink, ['get', 'up'], ...swing(t)], 'circle-opacity': ['case', ['get', 'picked'], 1, .6], 'circle-stroke-color': edge(t), 'circle-stroke-width': .8 } }, 'top');
    ctx.layer({ id: 'bike-flow', type: 'line', source: 'bike-flow', layout: { 'line-cap': 'round', 'line-sort-key': ['get', 'k'] }, paint: { 'line-color': line, 'line-opacity': .6, 'line-width': ['*', 12, ['sqrt', ['get', 'k']]] } }, 'top');
    ctx.layer({ id: 'bike-ends', type: 'circle', source: 'bike-ends', paint: { 'circle-radius': ['case', ['get', 'start'], 9, ['+', 3, ['*', 7, ['sqrt', ['get', 'k']]]]], 'circle-color': ['case', ['get', 'start'], ink, line], 'circle-stroke-color': edge(t), 'circle-stroke-width': 2 } }, 'top');
    ctx.hover(['bike-ends', 'bike-tide', 'bike-stops', 'bikes', 'bike-gauges'], f => {
      const s = ctx.state;
      if (/^bike(s|-gauges)$/.test(f.layer.id)) { const x = d.live[f.properties.i]; return { big: many(x[s.what], ...WHAT[s.what]), title: x.name, sub: s.what === 'docks' ? many(x.bikes, 'bike', 'bikes') + ' parked' : `${s.what === 'ebikes' ? many(x.bikes, 'bike', 'bikes') + ' in all' : `${x.ebikes} electric`}, ${many(x.docks, 'empty dock', 'empty docks')}` }; }
      const x = d.st[f.properties.i];
      if (s.show === 'day') { if (!d.rides) return { title: x.name }; const { out, into } = soFar(d, s), n = into[x.i] - out[x.i]; return { big: n ? `${many(Math.abs(n), 'bike', 'bikes')} ${n > 0 ? 'gained' : 'lost'}` : 'Even', title: x.name, sub: `By ${clock(s.time)}: ${fmt.int(out[x.i])} rides out, ${fmt.int(into[x.i])} in. Click to see only its rides.` }; }
      const o = origin(d, s), hit = pairs(o).find(p => p[0] === x.i);
      return x === o ? { title: x.name, sub: `Starting station. ${per(x.n)} out a day.` } : { big: hit ? many(hit[1], 'ride', 'rides') : null, title: x.name, sub: `${hit ? `in ${month(ctx.summary)}. ` : ''}Click to start from here.` };
    }, 8);
    ctx.onDispose(() => { ctx.swarm?.remove(); clearInterval(timer); });
    const timer = setInterval(async () => {
      if (document.hidden || ctx.state.show !== 'now' || !d.info) return;
      try { const n = await pull(d.info); if (!ctx.alive) return; Object.assign(d, n); ctx.status(''); ctx.set({}, { light: true }); } catch { if (ctx.alive) ctx.status('Live updates paused. Trying again in a minute.'); }
    }, 60000);
  },
  update(ctx, d, s, patch) {
    if (patch && 'show' in patch && !('only' in patch)) s.only = null;                 // the key means something else in each view
    if (patch?.show === 'day' && !('from' in patch)) s.from = null;
    const show = (on, ...ids) => ids.forEach(id => ctx.map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none')), day = s.show === 'day', go = s.show === 'go';
    show(s.show === 'now', 'bikes', 'bike-gauges'); show(day || go, 'bike-stops'); show(day && (s.tide || s.from != null), 'bike-tide'); show(go, 'bike-flow', 'bike-ends');
    ctx.status(s.show === 'now' && !d.at ? 'Citi Bike’s live feed isn’t answering. Try “A day of rides”.' : '');
    if (s.show === 'now') { ctx.map.getSource('bikes').setData(ctx.fc()); for (const id of ['bikes', 'bike-gauges']) ctx.map.setFilter(id, s.only == null ? null : ['==', ['get', 'v'], s.only]); }
    if (go) {
      const o = origin(d, s), top = pairs(o), max = top[0]?.[1] || 1;
      ctx.map.getSource('bike-flow').setData(all(top.map(([i, n]) => ({ type: 'Feature', properties: { i, k: n / max }, geometry: { type: 'LineString', coordinates: arc(o.ll, d.st[i].ll) } }))));
      ctx.map.getSource('bike-ends').setData(all([...top.map(([i, n]) => point(d.st[i].ll, { i, k: n / max, start: false })), point(o.ll, { i: o.i, k: 0, start: true })]));
    }
    if (day && !d.rides) ctx.data('bikes_day').then(r => { d.rides ||= unpack(r); if (ctx.alive) ctx.set({}, { light: true }); }, () => ctx.alive && ctx.status('The day of rides could not load. Check your connection.'));
    if (day && d.rides) {
      const via = s.from != null ? d.byId[s.from].i : null, r = d.rides;
      if (!ctx.swarm) { ctx.swarm = new Swarm(ctx.map, { colors: ride(ctx.theme), stops: d.st.map(x => x.ll) }); ctx.swarm.rides = r; ctx.swarm.time = s.time * STEP; }
      ctx.swarm.keep = via == null && s.only == null ? null : i => (via == null || r.from[i] === via || r.to[i] === via) && (s.only == null || r.kind[i] === s.only);
      ctx.swarm.faint = s.tide && via == null;            // so the circles stand out
      if (s.tide || via != null) {
        const { out, into } = soFar(d, s), mark = x => { const n = into[x.i] - out[x.i]; return point(x.ll, { i: x.i, up: n > 0, picked: via != null, r: via != null ? 7 : size(Math.abs(n)) }); };
        ctx.map.getSource('bike-tide').setData(all(via != null ? [mark(d.st[via])] : d.st.filter(x => Math.abs(into[x.i] - out[x.i]) > 2).map(mark)));
      }
    }
    if (ctx.swarm) { ctx.swarm.on = day; ctx.swarm.go(s.time * STEP, SPEED); }
  },
  onClick(ctx, d, e) {
    const s = ctx.state; if (s.show === 'now') return false;
    const f = ctx.pick(e.point, ['bike-ends', 'bike-tide', 'bike-stops'], 9); if (!f) return false;
    const { id } = d.st[f.properties.i]; ctx.set({ from: s.show === 'day' && s.from === id ? null : id }); return true;
  },
  compares: true,
  onPlace(ctx, d, place, { opening } = {}) { if (place && ctx.state.show === 'go' && !(opening && ctx.state.from != null)) ctx.set({ from: closest(d.st, place.ll).id }); },
  answer(ctx, d, place, s) {
    const n = closest(d.st, place.ll), away = `${fmt.miles(n.m)} away in a straight line`, top = pairs(n)[0];
    const facts = [['Rides out on a typical day', fmt.int(n.n)], ...(top ? [['Riders most often go to', d.st[top[0]].name]] : [])];
    if (s.show === 'day' && d.rides && n.m < 3200) { const { out, into } = soFar(d, s); return { headline: `${n.name} is the closest station.`, text: `It is ${away}. By ${clock(s.time)} on this day, ${many(out[n.i], 'ride', 'rides')} had left it and ${fmt.int(into[n.i])} had come in.`, list: facts }; }
    if (s.show !== 'now' || !d.at) return n.m > 3200 ? { headline: 'No Citi Bike nearby.', text: `The closest station is ${fmt.miles(n.m)} away.` } : { headline: `${n.name} is the closest station.`, text: `It is ${away}.`, list: facts };
    const x = d.live.filter(x => x[s.what] > 0); if (!x.length) return null;
    const b = closest(x, place.ll), usual = d.byId[b.id];
    return b.m > 3200 ? { headline: 'No Citi Bike nearby.', text: `The closest station with ${s.what === 'docks' ? 'an empty dock' : 'one'} is ${fmt.miles(b.m)} away.` }
      : { headline: `${many(b[s.what], ...WHAT[s.what])} at ${b.name}`, text: `${fmt.miles(b.m)} away in a straight line.`, list: usual ? [['Rides out on a typical day', fmt.int(usual.n)], ...pairs(usual).slice(0, 1).map(([i]) => ['Riders most often go to', d.st[i].name])] : undefined };
  },
  legend(ctx, d, s) {
    const pick = only => ctx.set({ only }), t = ctx.theme;
    if (s.show === 'now') {
      if (!d.at) return keys('The live feed is not answering', [], { hint: 'Citi Bike’s live counts could not be reached. The other two views still work.' });
      return keys(`As of ${d.at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' })} in New York`, names(WHAT[s.what][1]).map((label, i) => ({ label, color: colors(t)[i], shape: i ? 'dot' : 'ring', n: fmt.int(d.live.filter(x => level(x[s.what]) === i).length) })), { only: s.only, pick, hint: `Zoom in to turn the dots into gauges. The more of the ring is colored, the more ${WHAT[s.what][1]}.` });
    }
    if (s.show === 'go') { const o = origin(d, s); return keys(`From ${o.name}`, [{ label: 'Starting station', color: 'var(--ink)', shape: 'dot' }, { label: 'Where its riders go', color: ramps.amber[t][3], shape: 'dot' }], { hint: 'Thicker lines carry more rides. Click any station to start from there, or search for one by name.' }); }
    if (!d.rides) return keys('Loading a day of rides', [], { hint: 'This takes a moment.' });
    const n = [0, 0], via = s.from != null ? d.byId[s.from] : null; under(d.rides, s.time * STEP, i => { if (!via || d.rides.from[i] === via.i || d.rides.to[i] === via.i) n[d.rides.kind[i]]++; });
    const biggest = [5, 25, 100];
    return [keys(`${many(n[0] + n[1], 'bike', 'bikes')} moving at ${clock(s.time)}`, [{ label: 'Classic bike', color: ride(t)[0], shape: 'dot', n: fmt.int(n[0]) }, { label: 'E-bike', color: ride(t)[1], shape: 'dot', n: fmt.int(n[1]) }], { only: s.only, pick, hint: `Each dot is a real ride on ${date(ctx.summary)}. ${via ? '' : 'Click a station to see only its rides.'}`.trim() }),
      via && keys(`Only rides to and from ${via.name}`, [{ label: 'Show every ride again', color: 'var(--ink)', shape: 'ring' }], { pick: () => ctx.set({ from: null }) }),
      s.tide && !via && keys('Since 4 am, from rides alone', [{ label: 'Gained bikes', color: swing(t)[0], shape: 'dot' }, { label: 'Lost bikes', color: swing(t)[1], shape: 'dot' }]),
      s.tide && !via && bubbles('Bikes gained or lost', biggest.map(n => ({ px: 2 * size(n), label: fmt.int(n) })))].filter(Boolean);
  },
  chart(ctx, d, s) {
    if (s.show === 'go') { const o = origin(d, s), top = pairs(o); return top.length ? bars(`Top destinations from ${o.name}, rides in ${month(ctx.summary)}`, top.slice(0, 10).map(([i, value]) => ({ set: { from: d.st[i].id }, label: d.st[i].name, value, color: ramps.amber[ctx.theme][3] })), fmt.int) : null; }
    if (s.show === 'day') {
      if (!d.rides) return null;
      const via = s.from != null ? d.byId[s.from] : null, r = d.rides, n = Array(24).fill(0); for (let i = 0; i < r.n; i++) if (r.start[i] >= 0 && (!via || r.from[i] === via.i || r.to[i] === via.i)) n[Math.floor(r.start[i] / 60)]++;
      const hour = i => fmt.hour((i + 4) % 24);
      return columns(via ? `Rides to and from ${via.name}, by hour` : 'Rides that began in each hour', n, { at: Math.floor(s.time * STEP / 60), label: hour, fmt: v => many(v, 'ride', 'rides'), ticks: [0, 4, 8, 14, 20], onpick: i => ctx.set({ time: i * 60 / STEP }) });
    }
    if (!d.at) return null;
    const b = Array(11).fill(0); for (const x of d.live) if (x.cap) b[Math.min(10, Math.floor(10 * x.bikes / x.cap))]++; b[9] += b.pop();
    return columns('Stations by how full they are', b, { label: i => `${i * 10} to ${i * 10 + 10}%`, fmt: n => `${fmt.int(n)} stations`, ticks: [0, 9] });
  },
  table(ctx, d, s) {
    if (s.show === 'now' && d.at) return { title: 'Citi Bike stations now', columns: [{ key: 'name', label: 'Station' }, { key: 'bikes', label: 'Bikes', fmt: fmt.int }, { key: 'ebikes', label: 'E-bikes', fmt: fmt.int }, { key: 'docks', label: 'Empty docks', fmt: fmt.int }], rows: d.live };
    return { title: `Citi Bike stations in ${month(ctx.summary)}`, columns: [{ key: 'name', label: 'Station' }, { key: 'out', label: 'Rides out a day', fmt: fmt.int }, { key: 'into', label: 'Rides in a day', fmt: fmt.int }, { key: 'to', label: 'Top destination' }], rows: d.st.map(x => ({ set: { show: 'go', from: x.id }, name: x.name, out: x.n, into: x.in, to: x.top.length ? d.st[x.top[0]].name : 'None' })) };
  },
  findLabel: 'Find a station, address, or map',
  find: (d, q) => { const words = q.toLowerCase().replace(/\band\b/g, '&').split(/\s+/).filter(Boolean); return words.length && q.length > 2 ? d.st.filter(s => words.every(w => s.name.toLowerCase().includes(w))).sort((a, b) => b.n - a.n).slice(0, 4).map(s => ({ name: s.name, sub: `Citi Bike station, ${per(s.n).toLowerCase()} a day`, set: { show: 'go', from: s.id } })) : []; },
  views: [
    { label: 'The evening rush', text: 'Around 6 pm, more than 3,800 bikes are moving at once. Press play to watch the whole day.', camera: { center: [-73.972, 40.735], zoom: 12.1 }, state: { show: 'day', time: 83, tide: false, from: null, only: null } },
    { label: 'The morning tide', text: 'By 10 am, bikes have drained from the East Village and Hell’s Kitchen and piled up near offices in Hudson Yards, Midtown, and Tribeca.', camera: { center: [-73.985, 40.739], zoom: 12.7 }, state: { show: 'day', time: 36, tide: true, from: null, only: null } },
    { label: 'The busiest station', text: 'About 600 rides a day start at West 21st Street and Sixth Avenue. Its top 25 destinations are all within a mile and a half.', camera: { center: [-73.995, 40.742], zoom: 13.6 }, state: { show: 'go', from: BUSIEST, only: null } },
    { label: 'Where the stations stop', text: 'As of December 2026, there are no stations in Flushing, Jamaica, Canarsie, or Coney Island, and none on Staten Island.', camera: { center: [-73.9, 40.69], zoom: 10.7 }, state: { show: 'now', what: 'bikes', only: null } },
    { label: 'Two sides of the Hudson', text: 'Jersey City and Hoboken share the system, but few riders cross. Of this day’s 171,000 rides between stations, only 38 went from one state to the other.', camera: { center: [-74.03, 40.733], zoom: 12.6 }, state: { show: 'day', time: 84, tide: false, from: null, only: null } },
  ],
  read: '“Right now” shows live counts. Full stations are as much a problem as empty ones, because you cannot end a trip there, so try “An empty dock” too. “A day of rides” replays one real Wednesday, from 4 am to 4 am. “Where riders go” draws the 25 most common destinations from one station over a month.',
  caveats: ['Citi Bike records where a ride starts and ends, not its route. Dots travel along a simple curve at a steady speed, sometimes across water or buildings.', 'Bikes gained or lost counts rides only. Crews also move bikes by truck and pay riders to move them, which the records leave out.', 'Rides that ended where they began are not drawn, and neither are rides under a minute. Rides over two hours are cut short.', 'Live counts are sometimes wrong: broken bikes may be listed as available.', 'Places without dots have no service. Those gaps are part of the story of who the system reaches.'],
  sources: s => [{ name: 'Citi Bike live station feed (GBFS)', url: 'https://citibikenyc.com/system-data', when: 'Live, refreshed every minute' }, { name: 'Citi Bike trip history', url: 'https://citibikenyc.com/system-data', when: `${month(s)}, ${fmt.int(s.bikes.rides)} rides. The day shown is ${date(s)}` }],
};
