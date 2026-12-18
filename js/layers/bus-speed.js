import { ramps } from '../core/colors.js';
import { fmt, h } from '../core/util.js';
import { ramp } from '../core/legend.js';
import { columns } from '../core/charts.js';
import { stepColor } from './areas.js';
import { nearest, width } from './streets-plan/shared.js';

const brks = [5, 7, 9, 12], WALK = 3, REACH = 400;
const colors = t => [...ramps.heat[t]].reverse();              // slow is loud
const mph = v => `${v.toFixed(1)} mph`, natural = (a, b) => a.localeCompare(b, 'en', { numeric: true });
const kind = r => r.endsWith('+') ? `${r.slice(0, -1)} Select Bus` : r;
const pretty = m => new Date(`${m}-15T12:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

export default {
  id: 'bus-speed', icon: 'bus', topic: 'moving',
  question: 'How slow is my bus?', form: 'Every local route, by speed and hour', placeZoom: 14,
  controls: [
    { id: 'route', type: 'select', label: 'Route', default: 'all', options: [{ value: 'all', label: 'All routes' }] },
    { id: 'hour', type: 'time', label: 'Hour', min: 0, max: 23, default: 17, speed: 800, loop: true, fmt: fmt.hour },
  ],
  async load(ctx) {
    const d = await ctx.data('bus_speed');
    this.controls[0].options = [{ value: 'all', label: 'All routes' }, ...Object.keys(d.routes).sort(natural).map(r => ({ value: r, label: kind(r) }))];
    if (!this.controls[0].options.some(o => o.value === ctx.state.route)) ctx.state.route = 'all';
    for (const f of d.lines.features) f.properties.s.forEach((v, i) => { f.properties['s' + i] = v; });
    return d;
  },
  guess: (d, s) => ({ prompt: `How fast does the average city bus go at ${fmt.hour(s.buses.slowest_hour)} on a weekday, counting stops and traffic?`, min: 2, max: 25, step: 1, start: 12, close: 1, answer: Math.round(d.hours[s.buses.slowest_hour]), fmt: v => `${v} mph` }),
  finding: (d, s) => `On weekdays, local buses average ${mph(s.buses.average)}. They are slowest around ${fmt.hour(s.buses.slowest_hour)}, at ${mph(d.hours[s.buses.slowest_hour])}. That is about twice walking speed. Around ${fmt.hour(s.buses.fastest_hour)}, with empty streets, they reach ${mph(d.hours[s.buses.fastest_hour])}. The slowest route is the ${s.buses.slowest[0][1]}, at ${mph(s.buses.slowest[0][0])}.`,
  mount(ctx, d) {
    ctx.geojson('bus-speed', d.lines);
    const off = ['interpolate', ['linear'], ['zoom'], 11, .4, 15, 4.5], lay = { 'line-cap': 'round', 'line-join': 'round' };
    ctx.layer({ id: 'bus-edge', type: 'line', source: 'bus-speed', minzoom: 12, layout: lay, paint: { 'line-color': ctx.theme === 'dark' ? '#16181b' : '#fff', 'line-width': width(2, 9), 'line-offset': off } });
    ctx.layer({ id: 'bus-speed', type: 'line', source: 'bus-speed', layout: lay, paint: { 'line-color': '#888', 'line-width': width(1.3, 6.5), 'line-offset': off } });
    ctx.hover(['bus-speed'], f => { const p = f.properties, v = p['s' + ctx.state.hour] / 10; return { big: v ? mph(v) : 'Too few buses', title: `${kind(p.r)}, around ${fmt.hour(ctx.state.hour)}`, sub: `From ${p.a} to ${p.b}` }; }, 4);
  },
  update(ctx, d, s) {
    const v = ['get', 's' + s.hour], keep = ['all', ['>', v, 0], ...(s.route === 'all' ? [] : [['==', ['get', 'r'], s.route]])];
    for (const id of ['bus-edge', 'bus-speed']) { ctx.map.setFilter(id, keep); ctx.map.setLayoutProperty(id, 'line-sort-key', ['-', 0, v]); }       // where routes share a street, the slowest is on top
    ctx.paint('bus-speed', { 'line-color': stepColor(ctx.theme, ['/', v, 10], brks, colors(ctx.theme)), 'line-width': s.route === 'all' ? width(1.3, 6.5) : width(3, 9) });
  },
  answer(ctx, d, place, s) {
    const by = {};
    for (const f of d.lines.features) {
      const v = f.properties['s' + s.hour], r = f.properties.r; if (!v) continue;
      const { m } = nearest([f], place.ll); if (m < REACH && !(by[r]?.v <= v)) by[r] = { r, v };
    }
    const all = Object.values(by).sort((a, b) => a.v - b.v), when = `around ${fmt.hour(s.hour)}`;
    if (!all.length) return { headline: 'No local buses near here', text: `None had enough trips to measure within a quarter mile ${when}.` };
    return { headline: `The ${kind(all[0].r)} is slowest here, at ${mph(all[0].v / 10)}`, text: `Weekday speeds within a quarter mile, ${when}. Each route is shown by its slowest stretch.`, list: all.slice(0, 5).map(x => [kind(x.r), mph(x.v / 10)]) };
  },
  legend: (ctx, d, s) => [ramp(`Miles per hour, around ${fmt.hour(s.hour)}`, colors(ctx.theme), brks.map(String), { ends: ['Slower', 'Faster'] }),
    h('p', { class: 'hint' }, s.route === 'all' ? `Most people walk at about ${WALK} miles an hour.` : `The ${kind(s.route)} averages ${mph(d.routes[s.route])} across a whole weekday.`)],
  chart: (ctx, d, s) => columns('Average speed of all local buses, by hour', d.hours, { label: fmt.hour, fmt: mph, at: s.hour, ticks: [0, 6, 12, 18, 23], onpick: hour => ctx.set({ hour }) }),
  table: (ctx, d) => ({ title: 'Weekday bus speeds', columns: [{ key: 'route', label: 'Route' }, { key: 'v', label: 'Miles per hour', fmt: v => v.toFixed(1) }], rows: Object.entries(d.routes).map(([r, v]) => ({ route: kind(r), v })) }),
  views: [
    { label: 'Crossing Midtown', text: 'The three slowest routes in the city, the M57, M42, and M50, all run across Midtown.', camera: { center: [-73.979, 40.758], zoom: 13.4 }, state: { route: 'all', hour: 15 } },
    { label: 'Midtown at 3 am', text: 'The same streets with the traffic gone. Fewer routes run.', camera: { center: [-73.979, 40.758], zoom: 13.4 }, state: { route: 'all', hour: 3 } },
    { label: 'Staten Island', text: 'Longer gaps between stops and open roads make for some of the fastest local buses.', camera: { center: [-74.14, 40.6], zoom: 11.6 }, state: { route: 'all', hour: 17 } },
  ],
  read: 'Each line runs between two major stops on a route. The color that stands out most is the slowest. The speed counts everything: traffic, red lights, and waiting at stops. The two directions are drawn side by side.',
  caveats: ['Speed is not the same as a good trip. This says nothing about how long you wait, or how crowded the bus is.', 'Where several routes share a street, the slowest is drawn on top. Pick one route to see it alone.', 'These are averages for weekdays in one month. A bad day is worse than this map shows.', 'Express, school, and weekend buses are left out. A few stretches have no mapped path and are drawn as straight lines.'],
  sources: s => [{ name: 'Bus Route Segment Speeds, MTA', url: 'https://data.ny.gov/d/kufs-yh3x', when: `Weekdays in ${pretty(s.buses.month)}` }, { name: 'Bus schedules (GTFS), MTA', url: 'https://www.mta.info/developers', when: `The path of each route. ${s.buses.straight} of ${fmt.int(s.buses.segments)} stretches had no match` }],
};
