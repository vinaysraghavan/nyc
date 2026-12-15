import { categories, other } from '../../core/colors.js';
import { keys } from '../../core/legend.js';
import { contains } from '../../core/util.js';
import { far, nearest, planPage, width } from './shared.js';

export default {
  id: 'freight', bullet: '5', topic: 'streets-plan', placeZoom: 13,
  question: 'Where do delivery trucks go?', form: 'Truck routes, industrial areas, and new boat landings',
  controls: [{ id: 'show', type: 'segmented', label: 'Show', default: 'all', options: [{ value: 'all', label: 'Everything' }, { value: 'routes', label: 'Truck routes' }, { value: 'shift', label: 'Ways to shift trips' }] }],
  load: async ctx => ctx.data('plan_freight'),
  guess: () => ({ prompt: 'What share of the region’s goods arrive by truck?', min: 10, max: 100, step: 5, start: 50, close: 5, answer: 90, fmt: v => `${v}%` }),
  finding: () => 'Trucks carry roughly 90% of the region’s goods. The City wants to cut daytime truck travel on residential streets by 50,000 miles a day, by moving deliveries to night hours, boats, and cargo bikes.',
  mount(ctx, d) {
    const c = categories[ctx.theme], edge = ctx.theme === 'dark' ? '#16181b' : '#fff', round = { 'line-cap': 'round', 'line-join': 'round' };
    for (const k of ['industrial', 'offhour', 'routes', 'added', 'landings']) ctx.geojson(k, d[k]);
    ctx.layer({ id: 'industrial', type: 'fill', source: 'industrial', paint: { 'fill-color': c[3], 'fill-opacity': ctx.theme === 'dark' ? .42 : .24 } }, 'roads');
    ctx.layer({ id: 'offhour', type: 'fill', source: 'offhour', paint: { 'fill-color': c[2], 'fill-opacity': ctx.theme === 'dark' ? .46 : .28 } }, 'roads');
    ctx.layer({ id: 'routes', type: 'line', source: 'routes', layout: round, paint: { 'line-color': other[ctx.theme], 'line-width': width(.8, 4) } });
    ctx.layer({ id: 'added', type: 'line', source: 'added', layout: round, paint: { 'line-color': c[1], 'line-width': width(2.6, 9) } });
    ctx.layer({ id: 'landings', type: 'circle', source: 'landings', paint: { 'circle-color': c[0], 'circle-radius': width(5, 12), 'circle-stroke-color': edge, 'circle-stroke-width': 2 } });
    const say = { landings: 'Proposed landing for freight boats', added: 'Added to the truck route network', routes: 'Truck route', offhour: 'Focus area for night deliveries', industrial: 'Industrial Business Zone or airport' };
    ctx.hover(['landings', 'added', 'routes', 'offhour', 'industrial'], f => ({ title: say[f.layer.id] }), 4);
  },
  update(ctx, d, s) { for (const [id, k] of [['routes', 'routes'], ['added', 'routes'], ['industrial', 'routes'], ['offhour', 'shift'], ['landings', 'shift']]) ctx.map.setLayoutProperty(id, 'visibility', s.show === 'all' || s.show === k ? 'visible' : 'none'); },
  answer(ctx, d, place) {
    const r = nearest([d.routes, ...d.added.features], place.ll), zone = k => d[k].features.some(f => contains(f.geometry, place.ll));
    return { headline: r.m < 30 ? 'On a truck route' : `Nearest truck route: ${far(r.m)} away`, text: zone('offhour') ? 'This is a focus area for night deliveries.' : zone('industrial') ? 'This is an industrial area.' : '' };
  },
  legend: ctx => { const c = categories[ctx.theme], tint = (x, p) => `color-mix(in srgb, ${x} ${p}%, var(--surface))`; return keys(null, [{ label: 'Truck route', color: other[ctx.theme], shape: 'line' }, { label: 'Addition to the truck routes', color: c[1], shape: 'line' }, { label: 'Industrial zone or airport', color: tint(c[3], 42) }, { label: 'Focus area for night deliveries', color: tint(c[2], 46) }, { label: 'Proposed boat landing', color: c[0], shape: 'dot' }]); },
  views: [
    { label: 'Sunset Park to Red Hook', text: 'New landings would bring goods by water to a busy industrial shore.', camera: { center: [-74.008, 40.668], zoom: 12.9 }, state: { show: 'all' } },
    { label: 'Hunts Point', text: 'Home to the city’s large food markets. Two of the eleven proposed landings are here.', camera: { center: [-73.885, 40.808], zoom: 13 }, state: { show: 'all' } },
  ],
  read: 'Trucks must stay on these routes until they are near their stop. Thick lines were added in the City’s recent redesign of the network. In the shaded green areas the City encourages businesses, sometimes with payments, to take deliveries overnight. By the City’s estimate, one boat can replace up to 15 trucks.',
  caveats: ['A route shows where trucks may go, not how many do. The report gives no truck counts by street.', 'Additions, zones, and landings were read from a picture in the report. Edges can be off by a block, and landing icons are only near the true site.', 'Landings are proposals. The report does not name them or say when they would open.'],
  sources: () => [planPage(76), planPage('10, 71, and 74', 'Freight goals and estimates.'), { name: 'New York City Truck Routes, NYC DOT', url: 'https://data.cityofnewyork.us/d/jjja-shxy', when: 'Updated March 2026' }],
};
