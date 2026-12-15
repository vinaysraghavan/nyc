import { categories } from '../../core/colors.js';
import { keys } from '../../core/legend.js';
import { bars } from '../../core/charts.js';
import { CENTERLINE, cap, fade, far, nearest, planPage, traced, width } from './shared.js';

const kinds = [['r', 'Rapid bus corridor', 3], ['o', 'Project under way', 1], ['f', 'Future project', 0]];
const words = { r: 'Rapid bus corridor', o: 'Project under way', f: 'Future project', of: 'Under way, with more planned', rf: 'Rapid bus corridor, with other work planned', rof: 'Rapid bus corridor, with other work under way and planned' };
export default {
  id: 'buses', bullet: '2', topic: 'streets-plan', placeZoom: 13,
  question: 'Where will buses get faster?', form: 'Fifty bus corridors in line for changes',
  controls: [{ id: 'only', type: 'hidden', default: null }],
  async load(ctx) {
    const fc = await ctx.data('plan_bus');
    return { fc: { ...fc, features: fc.features.map(f => ({ ...f, properties: { ...f.properties, k: f.properties.status[0] } })) }, facts: await ctx.data('plan_facts') };
  },
  guess: () => ({ prompt: 'How fast does the average city bus go, counting stops and traffic?', min: 3, max: 30, step: 1, start: 15, close: 1, answer: 8, fmt: v => `${v} mph` }),
  finding: () => 'The average bus goes 8.3 miles an hour. The City wants 10. It picked 50 corridors where many riders are stuck on slow, unreliable trips. Five of them would become Bus Rapid Transit lines.',
  mount(ctx, d) {
    const c = categories[ctx.theme], edge = ctx.theme === 'dark' ? '#16181b' : '#fff', color = ['match', ['get', 'k'], ...kinds.slice(0, 2).flatMap(([k, , i]) => [k, c[i]]), c[0]];
    ctx.geojson('bus', d.fc);
    ctx.layer({ id: 'bus-edge', type: 'line', source: 'bus', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': edge, 'line-width': width(5.5, 15) } });
    ctx.layer({ id: 'bus', type: 'line', source: 'bus', layout: { 'line-cap': 'round', 'line-join': 'round', 'line-sort-key': ['match', ['get', 'k'], 'r', 0, 1] }, paint: { 'line-color': color, 'line-width': width(3.2, 10) } });
    ctx.hover(['bus'], f => ({ title: f.properties.name, sub: `${words[f.properties.status]}${f.properties.traced ? '. Approximate route' : ''}` }), 4);
  },
  update(ctx, d, s) { const on = s.only == null ? null : kinds[s.only][0]; ctx.paint('bus', { 'line-opacity': fade('k', on) }); ctx.paint('bus-edge', { 'line-opacity': fade('k', on) }); },
  answer(ctx, d, place) { const a = nearest(d.fc.features, place.ll); return { headline: `Nearest corridor: ${a.f.properties.name}`, text: `${cap(far(a.m))} away. ${words[a.f.properties.status]}.` }; },
  legend: (ctx, d, s) => keys(null, kinds.map(([k, label, i]) => ({ label, color: categories[ctx.theme][i], shape: 'line', n: String(d.fc.features.filter(f => f.properties.k === k).length) })), { only: s.only, pick: only => ctx.set({ only }), hint: 'Click a kind to see it alone. A corridor with several projects is shown once, by the furthest along.' }),
  chart: (ctx, d) => {
    const c = d.facts.cities.find(c => c.id === 'speed'), rows = [...Object.entries(c.values).map(([label, value]) => ({ label, value, color: label === 'New York' ? 'var(--mark)' : 'var(--axis)' })), { label: 'New York’s goal', value: 10, color: 'var(--mark-2)' }];
    return bars('Average bus speed, miles per hour', rows.sort((a, b) => b.value - a.value), v => v.toFixed(1));
  },
  table: (ctx, d) => ({ title: 'Bus priority corridors', columns: [{ key: 'name', label: 'Corridor' }, { key: 'n', label: 'Number in the plan', fmt: String }, { key: 'what', label: 'Status' }], rows: d.fc.features.map(f => ({ ...f.properties, what: words[f.properties.status] })) }),
  views: [
    { label: 'Flatbush Avenue', text: 'Planned as the city’s first true Bus Rapid Transit street, to be built by 2030.', camera: { center: [-73.945, 40.637], zoom: 11.7 }, state: { only: null } },
    { label: 'The Bronx', text: 'Ten corridors cross a borough where most subway lines run north to south.', camera: { center: [-73.888, 40.846], zoom: 12 }, state: { only: null } },
  ],
  read: 'Each line is a street where the City and the MTA plan to give buses priority, through bus lanes, busways, or signals that favor buses. They were chosen for high ridership, slow speeds, and unreliable trips.',
  caveats: [traced, 'The report draws these as broad arrows. Most were matched to the street they name. Eight without a single clear street, such as Midtown Crosstown, are shown as drawn.', 'A line here is a priority, not a finished design. Streets and limits can change after public review.', 'The report gives 2036 for the 10 mph goal on page 10, but also lists it as an action for 2027 to 2031 on page 11.'],
  sources: () => [planPage(41), planPage(17, 'Bus speeds in nine cities.'), { name: 'Next Stop: Fast Buses, Better Service, NYC DOT and MTA (2026)', url: 'https://www.nyc.gov/html/dot/downloads/pdf/next-stop-fast-buses-better-service.pdf' }, CENTERLINE],
};
