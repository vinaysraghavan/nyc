import { categories, ramps } from '../../core/colors.js';
import { keys, ramp } from '../../core/legend.js';
import { mountAreas, isolate } from '../areas.js';
import { CENTERLINE, far, nearest, planPage, traced } from './shared.js';

const names = ['Lowest', 'Low', 'Medium', 'High', 'Highest'];
const shades = t => [0, 1, 2, 3, 5].map(i => ramps.blue[t][i]);
export default {
  id: 'overlap', bullet: '7', topic: 'streets-plan',
  question: 'Where do all the priorities meet?', form: 'Neighborhoods and streets with overlapping needs',
  controls: [{ id: 'show', type: 'segmented', label: 'Show', default: 'all', options: [{ value: 'all', label: 'Both' }, { value: 'areas', label: 'Neighborhoods' }, { value: 'streets', label: 'Streets' }] }, { id: 'only', type: 'hidden', default: null }],
  load: async ctx => ({ areas: (await ctx.data('plan_areas')).areas, fc: await ctx.data('plan_overlap') }),
  guess: () => ({ prompt: 'One of these streets has the most miles ranked highest for overlapping needs. Which?', options: ['Flatbush Avenue', 'Fifth Avenue', 'Queens Boulevard', 'Hylan Boulevard'], answer: 0 }),
  finding: () => 'Flatbush Avenue stands out, along with Broadway, Linden Boulevard, and Church Avenue. Safety, buses, bikes, freight, and need all point to the same places, so one project there can fix several problems.',
  mount(ctx, d) {
    mountAreas(ctx, '#888');
    const c = categories[ctx.theme][1], edge = ctx.theme === 'dark' ? '#16181b' : '#fff', w = (a, b) => ['interpolate', ['exponential', 1.4], ['zoom'], 9, ['match', ['get', 'level'], 2, a * 3.4, 1, a * 1.9, a], 15, ['match', ['get', 'level'], 2, b * 3, 1, b * 1.9, b]];
    ctx.geojson('over', d.fc); const round = { 'line-cap': 'round', 'line-join': 'round', 'line-sort-key': ['get', 'level'] };
    ctx.layer({ id: 'over-edge', type: 'line', source: 'over', filter: ['>', ['get', 'level'], 0], layout: round, paint: { 'line-color': edge, 'line-width': w(1.7, 5) } });
    ctx.layer({ id: 'over', type: 'line', source: 'over', layout: round, paint: { 'line-color': c, 'line-width': w(1, 3.4), 'line-opacity': ['match', ['get', 'level'], 0, .65, 1] } });
    ctx.hover(['over', 'areas'], f => f.layer.id === 'over' ? { title: ['Lower', 'Medium', 'Higher'][f.properties.level] + ' overlap on this street' } : { big: `${names[d.areas[f.properties.nta]?.overlap] ?? 'Not rated'} overlap`, title: f.properties.name });
  },
  update(ctx, d, s) {
    const c = shades(ctx.theme), v = ['match', ['get', 'nta'], ...Object.entries(d.areas).flatMap(([k, a]) => [k, a.overlap]), 0];
    ctx.paint('areas', { 'fill-color': ['match', v, ...c.slice(0, 4).flatMap((x, i) => [i, x]), c[4]], 'fill-opacity': s.show === 'streets' ? .06 : isolate(v, s.only) });
    for (const id of ['over', 'over-edge']) ctx.map.setLayoutProperty(id, 'visibility', s.show === 'areas' ? 'none' : 'visible');
  },
  answer(ctx, d, place) {
    const a = d.areas[place.nta?.properties.nta], r = nearest(d.fc.features.filter(f => f.properties.level === 2), place.ll);
    return { headline: a ? `${names[a.overlap]} overlap of needs` : 'This area is not rated', text: `The nearest street with the highest overlap is ${far(r.m)} away.` };
  },
  legend: (ctx, d, s) => [s.show !== 'streets' && ramp('Neighborhood needs that overlap', shades(ctx.theme), null, { only: s.only, pick: only => ctx.set({ only }), ends: ['Fewer', 'More'], names }),
    s.show !== 'areas' && keys(null, [{ label: 'Street needs that overlap. Thicker means more', color: categories[ctx.theme][1], shape: 'line' }])].filter(Boolean),
  views: [
    { label: 'Central Brooklyn', text: 'Parts of Flatbush, Church, and Utica Avenues and Linden Boulevard rank highest here.', camera: { center: [-73.945, 40.66], zoom: 12 }, state: { show: 'all' } },
    { label: 'Upper Manhattan and the Bronx', text: 'Parts of Broadway, 125th Street, and East Tremont Avenue rank highest.', camera: { center: [-73.925, 40.835], zoom: 12 }, state: { show: 'all' } },
  ],
  read: 'This map adds up the others. Shading shows where a neighborhood has several needs at once. Lines show streets that several parts of the plan point to. The City uses it to line up projects so one redesign can do more.',
  caveats: [traced, 'The report does not say how it adds up the priorities, or how much each one counts.', 'A street with no line can still get a project. This shows overlap, not a schedule.', 'The report shades lines in steps of color. Here they are grouped into three widths.'],
  sources: () => [planPage(94), CENTERLINE],
};
