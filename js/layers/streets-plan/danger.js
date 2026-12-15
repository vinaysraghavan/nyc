import { categories } from '../../core/colors.js';
import { keys } from '../../core/legend.js';
import { bars } from '../../core/charts.js';
import { contains, fmt } from '../../core/util.js';
import { CENTERLINE, far, nearest, planPage, traced, width } from './shared.js';

export default {
  id: 'danger', bullet: '1', topic: 'streets-plan', placeZoom: 14.5,
  question: 'Which streets are the most dangerous?', form: 'Priority streets, corners, and areas',
  controls: [{ id: 'show', type: 'segmented', label: 'Show', default: 'all', options: [{ value: 'all', label: 'Everything' }, { value: 'streets', label: 'Streets' }, { value: 'corners', label: 'Corners' }, { value: 'areas', label: 'Areas' }] }],
  load: async ctx => ({ ...await ctx.data('plan_vz'), facts: await ctx.data('plan_facts') }),
  guess: (d, s) => ({ prompt: 'Some streets hold at least half of all traffic deaths and severe injuries. What share of the city’s streets are they?', min: 1, max: 60, step: 1, start: 40, close: 4, answer: Math.round(s.plan.vz_miles / 63), fmt: v => `${v}%` }),
  finding: (d, s) => `About ${s.plan.vz_miles} of the city’s 6,300 miles of streets hold at least half of all deaths and severe injuries. The City calls them Priority Corridors and plans to make all of them safer within three years.`,
  mount(ctx, d) {
    const c = categories[ctx.theme], edge = ctx.theme === 'dark' ? '#16181b' : '#fff';
    ctx.geojson('vz-area', d.areas); ctx.geojson('vz-line', d.corridors); ctx.geojson('vz-spot', d.spots);
    ctx.layer({ id: 'vz-area', type: 'fill', source: 'vz-area', paint: { 'fill-color': c[0], 'fill-opacity': .16 } }, 'roads');
    ctx.layer({ id: 'vz-line', type: 'line', source: 'vz-line', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c[0], 'line-width': width(1.4, 7) } });
    ctx.layer({ id: 'vz-spot', type: 'circle', source: 'vz-spot', paint: { 'circle-color': c[1], 'circle-radius': width(2.6, 9), 'circle-stroke-color': edge, 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9, .5, 14, 2] } });
    ctx.hover(['vz-spot', 'vz-line'], f => f.geometry.type === 'Point' ? { title: f.properties.name, sub: 'Priority intersection' } : { title: f.properties.name || 'Unnamed street', sub: 'Priority corridor' }, 5);
  },
  update(ctx, d, s) { for (const [id, k] of [['vz-line', 'streets'], ['vz-spot', 'corners'], ['vz-area', 'areas']]) ctx.map.setLayoutProperty(id, 'visibility', s.show === 'all' || s.show === k ? 'visible' : 'none'); },
  answer(ctx, d, place) {
    const a = nearest(d.corridors.features, place.ll), b = nearest(d.spots.features, place.ll), inside = d.areas.features.some(f => contains(f.geometry, place.ll));
    return { headline: a.m < 40 ? `${a.f.properties.name} is a priority corridor` : `Nearest priority corridor: ${a.f.properties.name}, ${far(a.m)} away`, text: `The nearest priority corner is ${b.f.properties.name}, ${far(b.m)} away.${inside ? ' This spot is inside a priority area.' : ''}` };
  },
  legend: (ctx, d) => { const c = categories[ctx.theme]; return keys(null, [{ label: 'Priority corridor', color: c[0], shape: 'line' }, { label: 'Priority intersection', color: c[1], shape: 'dot', n: fmt.int(d.spots.features.length) }, { label: 'Priority area', color: `color-mix(in srgb, ${c[0]} 26%, var(--surface))` }]); },
  chart: (ctx, d) => bars('What works: drop in deaths and severe injuries after each change', d.facts.treatments.rows.map(([label, , k]) => ({ label, value: -k })), v => `${v.toFixed(0)}% fewer`),
  table: (ctx, d) => ({ title: 'Priority corridors', columns: [{ key: 'name', label: 'Street' }, { key: 'boro', label: 'Borough' }], rows: [...new Map(d.corridors.features.map(f => [f.properties.name + f.properties.boro, f.properties])).values()] }),
  views: [
    { label: 'Central Brooklyn', text: 'Corridors run side by side here, with priority corners where they cross.', camera: { center: [-73.94, 40.677], zoom: 13 }, state: { show: 'all' } },
    { label: 'Beyond the busiest places', text: 'Outside the shaded areas, danger follows a few wide roads.', camera: { center: [-73.78, 40.70], zoom: 11.6 }, state: { show: 'all' } },
  ],
  read: 'Lines are the streets with the most deaths and severe injuries per mile, in each borough, from 2021 to 2025. Together they hold at least half of each borough’s total. Dots are the corners with the most; together they hold at least 15%. Shaded areas are where crashes cluster and also hold at least half. All three count everyone: people walking, biking, riding, and driving.',
  caveats: [traced, 'Each borough is ranked on its own. A priority street in one borough may be safer than an ordinary street in another.', 'The length of the corridors is our measurement from the map. Depending on the method it comes to between 490 and 600 miles.', 'The chart shows what happened where each change was made. Changes are often made together, so it does not prove what each one does alone.'],
  sources: () => [planPage(33), planPage(35, 'Table of safety treatments.'), CENTERLINE],
};
