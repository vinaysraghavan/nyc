import { categories, other } from '../../core/colors.js';
import { keys } from '../../core/legend.js';
import { bars } from '../../core/charts.js';
import { fmt } from '../../core/util.js';
import { fade, far, nearest, planPage, width } from './shared.js';

const kinds = [['existing', 'High-comfort route today', 2], ['priority', 'Gap to fill first, 2027 to 2031', 1], ['gap', 'Other gap', null]];
export default {
  id: 'cycling', bullet: '3', topic: 'streets-plan', placeZoom: 12.5,
  question: 'Where are the gaps in the bike network?', form: 'Safe routes today and the missing links',
  controls: [{ id: 'only', type: 'hidden', default: null }],
  load: async ctx => ({ fc: await ctx.data('plan_bike') }),
  guess: () => ({ prompt: 'What share of New Yorkers live within a 90-second ride of a safe, comfortable bike route?', min: 5, max: 100, step: 1, start: 30, close: 5, answer: 52, fmt: v => `${v}%` }),
  finding: () => 'About half of New Yorkers, 52%, live within a 90-second ride of a high-comfort route. The City wants 75% by 2031. It would start with the gaps shown in orange.',
  mount(ctx, d) {
    const c = categories[ctx.theme];
    ctx.geojson('bike', d.fc);
    ctx.layer({ id: 'bike', type: 'line', source: 'bike', layout: { 'line-cap': 'round', 'line-join': 'round', 'line-sort-key': ['match', ['get', 'kind'], 'gap', 0, 'existing', 1, 2] },
      paint: { 'line-color': ['match', ['get', 'kind'], 'existing', c[2], 'priority', c[1], other[ctx.theme]], 'line-width': ['interpolate', ['exponential', 1.4], ['zoom'], 9, ['match', ['get', 'kind'], 'priority', 3.4, 'existing', 2, 1.3], 15, ['match', ['get', 'kind'], 'priority', 11, 'existing', 8, 6]] } });
    ctx.hover(['bike'], f => ({ title: kinds.find(k => k[0] === f.properties.kind)[1] }), 4);
  },
  update(ctx, d, s) { ctx.paint('bike', { 'line-opacity': fade('kind', s.only == null ? null : kinds[s.only][0]) }); },
  answer(ctx, d, place) {
    const near = k => nearest(d.fc.features.filter(f => f.properties.kind === k), place.ll).m;
    return { headline: `High-comfort route: ${far(near('existing'))} away`, text: `The nearest gap to fill first is ${far(near('priority'))} away. Distances are rough, because the report smooths its lines.` };
  },
  legend: (ctx, d, s) => keys(null, kinds.map(([, label, i]) => ({ label, color: i == null ? other[ctx.theme] : categories[ctx.theme][i], shape: 'line' })), { only: s.only, pick: only => ctx.set({ only }) }),
  chart: () => bars('Personal bike trips a day', [{ label: '2020, estimated', value: 500000, color: 'var(--axis)' }, { label: 'Today', value: 660000 }, { label: 'Goal for 2031', value: 1000000, color: 'var(--mark-2)' }], fmt.int),
  views: [
    { label: 'Manhattan and the Bronx', text: 'Protected avenues end in Upper Manhattan, where many priority gaps begin.', camera: { center: [-73.935, 40.825], zoom: 12 }, state: { only: null } },
    { label: 'Eastern Queens', text: 'A wide grid of gaps, most of them not first in line.', camera: { center: [-73.80, 40.72], zoom: 11.4 }, state: { only: null } },
  ],
  read: '“High-comfort” means a protected lane, a quiet bike boulevard, or a path away from cars. Painted lanes beside traffic do not count. A gap can be a missing link, a lane that no longer feels safe, or a neighborhood without a connection.',
  caveats: ['The report draws this network as smooth lines rather than exact streets, and they are shown here as drawn. Do not use this map to plan a ride.', 'Many streets with ordinary painted bike lanes are not on this map.', 'The report does not say which of the priority gaps will be built in which year.'],
  sources: () => [planPage(49), planPage('46 to 48', 'Trips, goals, and the share of residents near a route.')],
};
