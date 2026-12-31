import { categories, ramps } from '../core/colors.js';
import { keys, ramp } from '../core/legend.js';
import { columns } from '../core/charts.js';
import { boxOf } from '../core/links.js';
import { contains, fmt, metres } from '../core/util.js';

// Police code most e-bike, moped, and motorcycle riders outside the cyclist column, so group 0 is broad.
const HOURS = ['Midnight to 6 am', '6 am to noon', 'Noon to 6 pm', '6 pm to midnight'];
const modes = ['Drivers, passengers, and motorized riders', 'Pedestrians', 'Cyclists'];
export default {
  id: 'crashes', icon: 'warning', topic: 'moving',
  question: 'Where do people get hurt on our streets?', form: 'Heatmap that becomes single crashes as you zoom', placeZoom: 15,
  controls: [
    { id: 'who', type: 'segmented', label: 'Who was hurt', default: 'all', options: [{ value: 'all', label: 'Anyone' }, { value: '1', label: 'Pedestrians' }, { value: '2', label: 'Cyclists' }, { value: '0', label: 'Everyone else' }] },
    { id: 'sev', type: 'segmented', label: 'Severity', default: 'all', options: [{ value: 'all', label: 'Injuries and deaths' }, { value: 'k', label: 'Deaths only' }] },
    { id: 'when', type: 'select', label: 'Time of day', default: 'all', options: ['all', '0', '1', '2', '3'].map(value => ({ value, label: value === 'all' ? 'Any time' : HOURS[value] })) },
  ],
  async load(ctx) {
    const d = await ctx.data('crashes');
    return { n: d.lon.length, raw: d, fc: { type: 'FeatureCollection', features: d.lon.map((x, i) => ({ type: 'Feature', properties: { m: d.mode[i], k: d.killed[i], h: d.hour[i] }, geometry: { type: 'Point', coordinates: [x / 1e5, d.lat[i] / 1e5] } })) } };
  },
  guess: (d, s) => ({ prompt: 'On average, how many people are hurt or killed in New York City traffic each day?', min: 5, max: 300, step: 5, start: 30, close: 15, answer: Math.round((s.crash.injured + s.crash.killed) / 365), fmt: v => `${v} people` }),
  finding: (d, s) => `In the last year of data, ${fmt.int(s.crash.injured)} people were injured and ${fmt.int(s.crash.killed)} killed. Of those who died, ${fmt.int(s.crash.ped_killed)} were walking and ${fmt.int(s.crash.cyc_killed)} were recorded as cyclists. Zoom in to see single crashes.`,
  mount(ctx, d) {
    const heat = ramps.heat[ctx.theme], c = categories[ctx.theme];
    ctx.geojson('crash', d.fc, { buffer: 32, tolerance: 0 });
    ctx.layer({ id: 'crash-heat', type: 'heatmap', source: 'crash', maxzoom: 14.2, paint: {
      'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(0,0,0,0)', .08, heat[0], .3, heat[1], .55, heat[2], .78, heat[3], 1, heat[4]],
      'heatmap-radius': ['interpolate', ['exponential', 1.7], ['zoom'], 9, 5, 14, 30], 'heatmap-opacity': ['interpolate', ['linear'], ['zoom'], 13, .85, 14.2, 0] } });
    ctx.layer({ id: 'crash', type: 'circle', source: 'crash', minzoom: 12.8, layout: { 'circle-sort-key': ['get', 'k'] }, paint: {
      'circle-color': ['match', ['get', 'm'], 1, c[1], 2, c[2], c[0]], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, ['case', ['>', ['get', 'k'], 0], 5, 2.2], 17, ['case', ['>', ['get', 'k'], 0], 12, 7]],
      'circle-stroke-color': ['case', ['>', ['get', 'k'], 0], ctx.theme === 'dark' ? '#fff' : '#17181a', ctx.theme === 'dark' ? '#16181b' : '#fff'], 'circle-stroke-width': ['case', ['>', ['get', 'k'], 0], 3, .6],
      'circle-opacity': ['interpolate', ['linear'], ['zoom'], 12.8, 0, 13.6, .85], 'circle-stroke-opacity': ['interpolate', ['linear'], ['zoom'], 12.8, 0, 13.6, 1] } });
    ctx.hover(['crash'], f => ({ title: f.properties.k ? `${f.properties.k} killed` : 'Injury crash', sub: `${['Motorist or rider', 'Pedestrian', 'Cyclist'][f.properties.m]} hurt, around ${fmt.hour(f.properties.h)}` }), 5);
  },
  update(ctx, d, s) {
    const f = ['all', ...(s.who === 'all' ? [] : [['==', ['get', 'm'], +s.who]]), ...(s.sev === 'all' ? [] : [['>', ['get', 'k'], 0]]), ...(s.when === 'all' ? [] : [['>=', ['get', 'h'], 6 * s.when], ['<', ['get', 'h'], 6 * s.when + 6]])];
    ctx.map.setFilter('crash', f); ctx.map.setFilter('crash-heat', f);
    // Rescale so the busiest places stay readable whether 300 or 40,000 crashes are shown.
    const n = keep(d, s).length, w = Math.min(4, Math.max(.16, 5200 / Math.max(n, 1)));
    ctx.paint('crash-heat', { 'heatmap-intensity': ['interpolate', ['exponential', 1.5], ['zoom'], 9, w * .5, 14, w * 3] });
  },
  answer(ctx, d, place, s) {
    const near = keep(d, s).filter(i => metres(place.ll, [d.raw.lon[i] / 1e5, d.raw.lat[i] / 1e5]) < 402), k = near.reduce((n, i) => n + d.raw.killed[i], 0);
    return { headline: `${fmt.int(near.length)} ${s.sev === 'k' ? 'fatal' : 'injury'} crash${near.length === 1 ? '' : 'es'} within a quarter mile`, text: `in one year${s.when === 'all' ? '' : `, ${HOURS[s.when].toLowerCase()}`}${k ? `, with ${k} ${k === 1 ? 'person' : 'people'} killed` : s.sev === 'all' ? '. Nobody was killed' : ''}.` };
  },
  legend: ctx => [ramp('Seen from afar', ramps.heat[ctx.theme], null, { ends: ['Fewer crashes', 'More crashes'], names: ['Fewest', 'Few', 'Some', 'Many', 'Most'] }),
    keys('Up close, one dot is one crash', [...modes.map((l, i) => ({ label: l, color: categories[ctx.theme][i], shape: 'dot' })), { label: 'Outlined: someone was killed', color: 'var(--ink)', shape: 'ring' }])],
  chart(ctx, d, s) { const hrs = Array(24).fill(0); for (const i of keep(d, { ...s, when: 'all' })) hrs[d.raw.hour[i]]++; return columns('Crashes by hour of day', hrs, { label: fmt.hour, fmt: fmt.int, ...(s.when === 'all' ? {} : { within: [6 * s.when, 6 * s.when + 5] }), ticks: [0, 6, 12, 18, 23], onpick: i => { const when = String(Math.floor(i / 6)); ctx.set({ when: when === s.when ? 'all' : when }); } }); },
  table: (ctx, d) => ({ title: 'Crashes that hurt or killed someone, one year', columns: [{ key: 'name', label: 'Neighborhood' }, { key: 'n', label: 'Crashes', fmt: fmt.int }, { key: 'ped', label: 'A pedestrian was hurt', fmt: fmt.int }, { key: 'cyc', label: 'A cyclist was hurt', fmt: fmt.int }, { key: 'dead', label: 'Someone was killed', fmt: fmt.int }, { key: 'boro', label: 'Borough' }], rows: tally(ctx, d) }),
  views: [
    { label: 'Deaths across the city', text: 'Fewer dots, but spread across all five boroughs rather than only the busiest places.', camera: { center: [-73.93, 40.71], zoom: 10.4 }, state: { sev: 'k', who: 'all', when: 'all' } },
    { label: 'Late at night', text: 'One in eight crashes happens between midnight and 6 am, but one in four deadly ones does. These dots are the deadly ones.', camera: { center: [-73.93, 40.71], zoom: 10.4 }, state: { sev: 'k', who: 'all', when: '0' } },
    { label: 'Downtown Brooklyn, up close', text: 'Police log most crashes at the nearest intersection, so dots line up on corners.', camera: { center: [-73.984, 40.691], zoom: 14.8 }, state: { sev: 'all', who: 'all', when: 'all' } },
  ],
  read: 'From afar, darker or brighter areas had more crashes that hurt someone. Zoom in and the glow separates into single crashes, colored by who was hurt. If a crash hurt a pedestrian it is shown as a pedestrian crash, even if others were hurt too.',
  caveats: ['This counts crashes, not risk. Busy places have more crashes partly because more people pass through. The map has no data on how many people walk, bike, or drive there.', 'Police record these crashes. Minor injuries, especially to cyclists, often go unreported.', 'Records often file people on e-bikes, mopeds, and scooters apart from cyclists, so cyclist counts here run low. They appear under “Everyone else”.', 'Some crashes have no usable location and are missing from the map, though they are included in the totals.', 'Heatmap colors are relative to the current filter, so do not compare brightness between filters.'],
  sources: s => [{ name: 'Motor Vehicle Collisions, NYPD', url: 'https://data.cityofnewyork.us/d/h9gi-nx95', when: `${s.periods.year[0]} up to ${s.periods.year[1]}. ${fmt.int(s.crash.mapped)} crashes mapped, ${fmt.int(s.crash.unlocated)} without a location` }],
};
/** Indexes of crashes that pass the current filters. */
function keep(d, s) { const out = []; for (let i = 0; i < d.n; i++) if ((s.who === 'all' || d.raw.mode[i] === +s.who) && (s.sev === 'all' || d.raw.killed[i] > 0) && (s.when === 'all' || Math.floor(d.raw.hour[i] / 6) === +s.when)) out.push(i); return out; }
/** Crashes in each neighborhood. Boxes first, since testing every crash against every outline would be slow. */
function tally(ctx, d) {
  if (d.rows) return d.rows;
  const areas = ctx.ntas.features.map(f => ({ f, box: boxOf(f.geometry), name: f.properties.name, boro: f.properties.boro, n: 0, ped: 0, cyc: 0, dead: 0 }));
  for (let i = 0; i < d.n; i++) {
    const x = d.raw.lon[i] / 1e5, y = d.raw.lat[i] / 1e5, a = areas.find(({ f, box: [[w, s], [e, n]] }) => x >= w && x <= e && y >= s && y <= n && contains(f.geometry, [x, y]));
    if (a) { a.n++; if (d.raw.mode[i] === 1) a.ped++; if (d.raw.mode[i] === 2) a.cyc++; if (d.raw.killed[i]) a.dead++; }
  }
  return d.rows = areas.filter(a => a.n).map(({ name, boro, n, ped, cyc, dead }) => ({ name, boro, n, ped, cyc, dead })).sort((a, b) => b.n - a.n);
}
