import { keys } from '../core/legend.js';
import { fmt } from '../core/util.js';
import { groundRadius } from '../core/scale.js';
import { nearest } from './pulse.js';

const label = ['Stairs required', 'Step-free', 'Step-free in one direction only'];
const order = [1, 2, 0];
export default {
  id: 'access', icon: 'elevator', topic: 'moving',
  question: 'Can I use the subway without stairs?', form: 'Network map of step-free stations', placeZoom: 13.5,
  controls: [{ id: 'walk', type: 'toggle', label: 'Show a half-mile circle around step-free stations', default: false }, { id: 'only', type: 'hidden', default: null }],
  async load(ctx) { const d = await ctx.data('subway'); return { ada: d.ada, lines: d.lines }; },
  guess: (d, s) => ({ prompt: 'What share of subway and Staten Island Railway stations can be used fully without stairs?', min: 0, max: 100, step: 1, start: 70, close: 5, answer: Math.round(100 * (s.subway.ada['1'] || 0) / s.subway.n), fmt: fmt.pct }),
  finding: (d, s) => `${s.subway.ada['1']} of ${s.subway.n} stations are fully step-free and ${s.subway.ada['2'] || 0} more work in one direction only. A trip needs two such stations, so each gap cuts off more journeys than it seems.`,
  mount(ctx, d) {
    const dark = ctx.theme === 'dark', blue = dark ? '#4a9cf0' : '#1b64be', bg = dark ? '#16181b' : '#fff';
    ctx.geojson('net', d.lines);
    ctx.layer({ id: 'net', type: 'line', source: 'net', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.4, 13, 4], 'line-opacity': .65 } });
    ctx.geojson('ada', { type: 'FeatureCollection', features: d.ada.map((s, i) => ({ type: 'Feature', properties: { i, ada: s.ada }, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } })) });
    ctx.layer({ id: 'walk', type: 'circle', source: 'ada', filter: ['==', ['get', 'ada'], 1], paint: { 'circle-radius': groundRadius(805), 'circle-color': blue, 'circle-opacity': .16 } });
    const z = (a, b) => ['interpolate', ['linear'], ['zoom'], 9, a, 14, b];
    ctx.layer({ id: 'ada', type: 'circle', source: 'ada', layout: { 'circle-sort-key': ['match', ['get', 'ada'], 1, 3, 2, 2, 1] }, paint: {
      'circle-radius': z(['match', ['get', 'ada'], 0, 2.2, 3.6], ['match', ['get', 'ada'], 0, 6, 9]), 'circle-color': ['match', ['get', 'ada'], 1, blue, bg],
      'circle-stroke-width': z(1, 3), 'circle-stroke-color': ['match', ['get', 'ada'], 1, bg, 2, blue, dark ? '#8b9096' : '#777c83'] } }, 'top');
    ctx.hover(['ada'], f => { const s = d.ada[f.properties.i]; return { title: `${s.name} (${s.routes.join(' ')})`, sub: label[s.ada] + (s.note ? `: ${s.note}` : '') }; });
  },
  update(ctx, d, s) {
    ctx.map.setLayoutProperty('walk', 'visibility', s.walk ? 'visible' : 'none');
    ctx.map.setFilter('ada', s.only == null ? null : ['==', ['get', 'ada'], order[s.only]]);
  },
  answer(ctx, d, place) {
    const any = nearest(d.ada, place.ll), ok = nearest(d.ada.filter(s => s.ada === 1), place.ll);
    return { headline: `Nearest step-free station: ${ok.name}`, text: any.name === ok.name ? `It is ${fmt.miles(ok.m)} away, and it is also your closest station.` : `It is ${fmt.miles(ok.m)} away. Your closest station, ${any.name}, is ${fmt.miles(any.m)} away but ${any.ada === 2 ? 'is step-free in one direction only' : 'requires stairs'}.` };
  },
  legend(ctx, d, s) {
    const blue = ctx.theme === 'dark' ? '#4a9cf0' : '#1b64be', n = k => fmt.int(d.ada.filter(a => a.ada === k).length);
    return keys('Stations', [{ label: label[1], color: blue, shape: 'dot', n: n(1) }, { label: label[2], color: blue, shape: 'ring', n: n(2) }, { label: label[0], color: '#8b9096', shape: 'ring', n: n(0) }], { only: s.only, pick: only => ctx.set({ only }), hint: 'Lines use the official route colors.' });
  },
  table: (ctx, d) => ({ title: 'Station accessibility', columns: [{ key: 'name', label: 'Station' }, { key: 'st', label: 'Access' }, { key: 'r', label: 'Routes' }], rows: d.ada.map(s => ({ name: s.name, st: label[s.ada], r: s.routes.join(' ') })) }),
  views: [
    { label: 'Central Brooklyn', text: 'Look for long runs of hollow circles between blue ones.', camera: { center: [-73.94, 40.66], zoom: 12 } },
    { label: 'Northwest Bronx', text: 'Several parallel lines, few elevators.', camera: { center: [-73.895, 40.86], zoom: 12.4 } },
  ],
  read: 'Solid blue stations have elevators or ramps from street to platform in both directions. Hollow gray ones require stairs. Besides wheelchair users, step-free access matters to parents with strollers, travelers with luggage, and many older riders.',
  caveats: ['This shows what is built, not what works today. Elevators break. Check live outages with the MTA before you travel.', 'The half-mile circle is a straight line. Real walks are longer, and curb ramps and slopes matter.', 'A complex with several platforms may be step-free on only some lines. Each line’s stop is listed separately here.'],
  sources: () => [{ name: 'MTA Subway Stations, State of New York', url: 'https://data.ny.gov/d/39hk-dx4f' }, { name: 'MTA subway schedule files (GTFS), for line shapes', url: 'https://www.mta.info/developers' }, { name: 'Live elevator and escalator status, MTA', url: 'https://www.mta.info/elevator-escalator-status' }],
};
