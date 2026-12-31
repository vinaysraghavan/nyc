import { noData, ramps } from '../core/colors.js';
import { contains, fmt } from '../core/util.js';
import { ramp } from '../core/legend.js';
import { bars, columns } from '../core/charts.js';
import { nearest } from './streets-plan/shared.js';

const FINES = { clean: '$65', meter: '$35, or $65 in Manhattan below 96th Street', sign: 'mostly $60 to $115', hydrant: '$115', double: '$115', bus: '$115', walk: '$95 to $165', paper: '$65' };
const lower = s => s[0].toLowerCase() + s.slice(1), key = s => s.kind === 'all' ? 'n' : s.kind;
const close = (ctx, d) => ctx.map.getZoom() >= d.zoom, n = k => ['coalesce', ['get', k], 0];
const what = (d, s) => s.kind === 'all' ? 'parking tickets' : `tickets for ${lower(d.kinds[s.kind])}`, tickets = v => `${fmt.int(v)} ticket${v === 1 ? '' : 's'}`;
/** "West 47 Street, from 5 Avenue to Avenue of the Americas" */
export const block = p => p.a ? `${p.s}, from ${p.a} to ${p.b}` : p.s;
/** The hour with the most tickets, in words. */
export const busiest = h => { const say = x => `${x % 12 || 12} ${x % 24 < 12 ? 'a.m.' : 'p.m.'}`; return `${say(h)} to ${say((h + 1) % 24)}`; };
/** The kinds of ticket on a block, most common first. */
export const sorts = (p, kinds) => Object.keys(kinds).filter(k => p[k]).sort((a, b) => p[b] - p[a]);

export default {
  id: 'tickets', icon: 'ticket', topic: 'moving',
  question: 'Where do parking tickets get written?', form: 'A year of tickets, block by block', placeZoom: 16,
  controls: [
    { id: 'kind', type: 'select', label: 'Show', default: 'all', options: [{ value: 'all', label: 'All parking tickets' }] },
    { id: 'step', type: 'hidden', default: null },
  ],
  async load(ctx) {
    const d = await ctx.data('tickets'); this.controls[0].options = [{ value: 'all', label: 'All parking tickets' }, ...Object.entries(d.kinds).map(([value, label]) => ({ value, label }))];
    if (ctx.state.kind !== 'all' && !d.kinds[ctx.state.kind]) ctx.state.kind = 'all';
    return { ...d, mine: null };
  },
  guess: () => ({ prompt: 'Which single violation gets the most parking tickets?', options: ['Blocking a fire hydrant', 'Double parking', 'Not moving for street cleaning', 'No meter receipt'], answer: 2 }),
  finding: (d, { tickets: s }) => `Officers wrote about ${fmt.one(s.n / 1e6)} million parking tickets in the City’s ${s.year} budget year, or one every ${fmt.one(86400 / s.a_day)} seconds. One in five was for not moving a car for street cleaning, the most common violation. Tickets pile up in a few places: ${fmt.pct(s.top1_pct)} of those we could map were written on 1% of ticketed blocks, and ${fmt.pct(s.top1_manhattan_pct)} of those blocks are in Manhattan. A typical ticketed block got ${s.median} all year.`,
  mount(ctx, d) {
    const z = d.zoom, src = { source: 'tickets', 'source-layer': 'tickets' }, round = { 'line-cap': 'round', 'line-join': 'round' };
    ctx.geojson('tickets-hex', d.hex); ctx.tiles('tickets', 'tickets', z, d.tiles);
    ctx.layer({ id: 'tickets-hex', type: 'fill', source: 'tickets-hex', maxzoom: z, paint: { 'fill-color': '#888', 'fill-opacity': .88 } }, 'roads');
    ctx.layer({ id: 'tickets-mine', type: 'line', ...src, minzoom: z, filter: ['==', ['id'], -1], layout: round, paint: { 'line-color': ctx.theme === 'dark' ? '#fff' : '#17181a', 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 7, 17, 18] } });
    ctx.layer({ id: 'tickets-each', type: 'line', ...src, minzoom: z, layout: { ...round, 'line-sort-key': ['get', 'n'] }, paint: { 'line-color': '#888', 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 2.5, 17, 11] } });
    ctx.hover(['tickets-each', 'tickets-hex'], f => {
      const p = f.properties, k = key(ctx.state);
      if (f.layer.id === 'tickets-hex') return { big: tickets(p[k] || 0), title: `${ctx.state.kind === 'all' ? 'In a year' : `For ${lower(d.kinds[k])}`}, on ${fmt.int(p.blocks)} block${p.blocks === 1 ? '' : 's'} here` };
      return { big: tickets(p[k] || 0), title: block(p), sub: k === 'n' ? `Most often: ${lower(d.kinds[sorts(p, d.kinds)[0]])}` : `Of ${fmt.int(p.n)} in all` };
    }, 4);
    let was = close(ctx, d); ctx.on('zoomend', () => { if (close(ctx, d) !== was) { was = close(ctx, d); if (ctx.state.step != null) ctx.set({ step: null }); else ctx.refresh(true); } });
  },
  update(ctx, d, s, patch) {
    if (patch?.kind && !('step' in patch)) s.step = null;
    const k = key(s), c = ramps.heat[ctx.theme], by = b => ['step', n(k), ...c.flatMap((x, i) => i ? [b[i - 1], x] : [x])];
    const only = b => ['all', ['>', n(k), 0], ...(s.step == null ? [] : [['>=', n(k), b[s.step - 1] ?? 0], ['<', n(k), b[s.step] ?? 1e9]])];
    ctx.paint('tickets-hex', { 'fill-color': by(d.hex_q[k]) }); ctx.paint('tickets-each', { 'line-color': by(d.block_q[k]) });
    ctx.map.setFilter('tickets-hex', only(d.hex_q[k])); ctx.map.setFilter('tickets-each', only(d.block_q[k]));
  },
  onPlace(ctx, d, place) {
    d.mine = null; d.asked = place; ctx.map.setFilter('tickets-mine', ['==', ['id'], -1]);
    if (!place) return;
    ctx.map.once('idle', () => {
      if (!ctx.alive || d.asked !== place || !close(ctx, d)) return;
      const p = ctx.map.project(place.ll), px = 70 / (78271.5 * Math.cos(place.ll[1] * Math.PI / 180) / 2 ** ctx.map.getZoom());
      const fs = ctx.map.queryRenderedFeatures([[p.x - px, p.y - px], [p.x + px, p.y + px]], { layers: ['tickets-each'] }).map(f => ({ f, geometry: f.geometry.type === 'LineString' ? { type: 'MultiLineString', coordinates: [f.geometry.coordinates] } : f.geometry }));
      const r = nearest(fs, place.ll); d.mine = r && r.m < 70 ? r.f.f.properties : false; if (d.mine) ctx.map.setFilter('tickets-mine', ['==', ['id'], r.f.f.id]);
      ctx.updatePlace();
    });
  },
  answer(ctx, d, place, s) {
    const hex = d.hex.features.find(f => contains(f.geometry, place.ll))?.properties, m = d.mine, around = hex ? `Within about two blocks, ${tickets(hex.n)} were written in a year.` : '';
    if (!m) return m === null && !hex ? null : { headline: m === null ? `${tickets(hex.n)} nearby in a year` : 'No tickets mapped on this block', text: m === null ? 'Zoom in and click a block to see its own.' : `${around} About a quarter of the city’s tickets could not be placed on a block.` };
    const top = sorts(m, d.kinds);
    return { headline: `${tickets(m.n)} on this block in a year`, text: `${m.n >= 365 ? `That is about ${fmt.int(Math.round(m.n / 365))} a day. ` : ''}A typical ticketed block gets ${ctx.summary.tickets.median}. ${around}`,
      list: [['Block', block(m)], s.kind !== 'all' && !top.slice(0, 4).includes(s.kind) && [d.kinds[s.kind], fmt.int(m[s.kind] || 0)], ...top.slice(0, 4).map(k => [d.kinds[k], `${fmt.int(m[k])}${FINES[k] ? `. Fine: ${FINES[k]}` : ''}`]), m.h != null && ['Busiest hour', `${busiest(m.h)}, with ${m.hp}% of tickets`]].filter(Boolean) };
  },
  legend(ctx, d, s) {
    const near = close(ctx, d), b = (near ? d.block_q : d.hex_q)[key(s)];
    return ramp(near ? `Yearly ${what(d, s)} on each block` : `Yearly ${what(d, s)}, within about two blocks`, ramps.heat[ctx.theme], b.map(fmt.short), { only: s.step, pick: step => ctx.set({ step }) });
  },
  chart(ctx, d, s) {
    const S = ctx.summary.tickets, c = ramps.heat[ctx.theme][3];
    if (s.kind === 'all') return bars('Parking tickets by kind', Object.entries(d.kinds).map(([k, label]) => ({ label, value: S.kinds[k], color: c })).sort((a, b) => b.value - a.value), fmt.short);
    return columns(`When tickets for ${lower(d.kinds[s.kind])} are written`, d.hours[s.kind], { label: fmt.hour, fmt: fmt.int, ticks: [0, 6, 12, 18] });
  },
  table: (ctx, d) => ({ title: 'Parking tickets by kind', columns: [{ key: 'kind', label: 'Kind' }, { key: 'n', label: 'Tickets', fmt: fmt.int }, { key: 'share', label: 'Share', fmt: fmt.pct }, { key: 'fine', label: 'Fine' }, { key: 'hour', label: 'Busiest hour' }],
    rows: Object.entries(d.kinds).map(([k, kind]) => ({ kind, n: ctx.summary.tickets.kinds[k], share: 100 * ctx.summary.tickets.kinds[k] / ctx.summary.tickets.n, fine: FINES[k] || 'Varies', hour: busiest(d.hours[k].indexOf(Math.max(...d.hours[k]))) })) }),
  views: [
    { label: 'The most ticketed block', text: 'West 47th Street between Fifth and Sixth Avenues, the Diamond District, got more than 16,000 tickets. That is about 45 a day.', camera: { center: [-73.9802, 40.7573], zoom: 15.4 }, state: { kind: 'all', step: null } },
    { label: 'Street cleaning', text: 'The Upper West Side has the most. Across the city, the busiest hour for these is 9 to 10 in the morning.', camera: { center: [-73.972, 40.789], zoom: 13.6 }, state: { kind: 'clean', step: null } },
    { label: 'Hydrants in Bensonhurst', text: 'No neighborhood gets more tickets for fire hydrants, at $115 each.', camera: { center: [-73.995, 40.613], zoom: 13.4 }, state: { kind: 'hydrant', step: null } },
  ],
  read: 'From afar, each hexagon is about two blocks wide, and its color shows how many tickets were written there in a year. Zoom in to see single blocks, and click one for its most common tickets and busiest hour. The menu shows one kind at a time.',
  caveats: [
    'Tickets show where officers write them, not only where drivers break rules. A quiet block may have few officers, few cars, or few rules.',
    'This map has about three-quarters of the tickets officers wrote. The rest do not say clearly which block they came from. Totals and charts include all of them.',
    'Cameras are left out. Speed, red light, and bus lane cameras mostly ticket moving cars. Cameras on buses wrote another 1.2 million tickets, many for double parking or blocking a bus stop, but those list no block code.',
    'A ticket may have been dismissed or reduced later. This counts tickets when written, not fines paid.',
    'Long blocks and avenues hold more parked cars, so they can collect more tickets. Colors show the count, not the chance of getting one.',
    'Fines are the City’s standard amounts before late fees. Some commercial drivers pay less under a City program.',
  ],
  sources: ({ tickets: s }) => [
    { name: 'Parking Violations Issued, Department of Finance', url: 'https://data.cityofnewyork.us/d/9mwx-gamw', when: `July ${s.year - 1} to June ${s.year}. ${fmt.int(s.n)} tickets` }, { name: 'Parking Violation Codes and fines', url: 'https://data.cityofnewyork.us/d/ncbg-6agr' },
    { name: 'What each violation means, Department of Finance', url: 'https://www.nyc.gov/site/finance/vehicles/services-violation-codes.page' }, { name: 'LION street network, Department of City Planning, to place tickets on blocks', url: 'https://www.nyc.gov/content/planning/pages/resources/datasets/lion' },
  ],
};
