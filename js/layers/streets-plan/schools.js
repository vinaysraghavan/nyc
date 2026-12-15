import { ramps } from '../../core/colors.js';
import { keys, ramp } from '../../core/legend.js';
import { bars } from '../../core/charts.js';
import { contains, fmt } from '../../core/util.js';
import { mountAreas, isolate } from '../areas.js';
import { PLAN, planPage } from './shared.js';

const names = ['None, or the fewest', 'A lower number', 'A higher number', 'The highest number'];
const shades = t => [0, 1, 3, 5].map(i => ramps.blue[t][i]);
export default {
  id: 'schools', bullet: '4', topic: 'streets-plan',
  question: 'Where do schools lack a place to play?', form: 'Schools without outdoor space, and homes far from a park',
  controls: [{ id: 'far', type: 'toggle', label: 'Mark homes beyond a walk from a park', default: true }, { id: 'only', type: 'hidden', default: null }],
  load: async ctx => ctx.data('plan_areas'),
  guess: () => ({ prompt: 'On a School Street, cars are kept out so children can play. Today 70 schools have one. How many more does the plan add by 2031?', min: 10, max: 500, step: 10, start: 50, close: 30, answer: 250, fmt: v => `${v} schools` }),
  finding: () => 'The plan adds School Streets at 250 schools in five years, for 320 in all. It puts first the areas where many schools have no outdoor space and where parks are out of walking distance.',
  mount(ctx, d) {
    mountAreas(ctx, '#888');
    ctx.geojson('far', d.far);
    ctx.layer({ id: 'far', type: 'fill', source: 'far', paint: { 'fill-pattern': dots(ctx), 'fill-opacity': .95 } }, 'roads');
    ctx.hover(['areas', 'areas-none'], f => { const a = d.areas[f.properties.nta]; return { title: f.properties.name, sub: a ? `Schools without outdoor space: ${names[a.school].toLowerCase()}` : 'Not rated in the plan' }; });
  },
  update(ctx, d, s) {
    const v = ['match', ['get', 'nta'], ...Object.entries(d.areas).flatMap(([k, a]) => [k, a.school]), 0];
    ctx.paint('areas', { 'fill-color': ['match', v, ...shades(ctx.theme).slice(0, 3).flatMap((c, i) => [i, c]), shades(ctx.theme)[3]], 'fill-opacity': isolate(v, s.only) });
    ctx.map.setLayoutProperty('far', 'visibility', s.far ? 'visible' : 'none');
  },
  answer(ctx, d, place) {
    const a = d.areas[place.nta?.properties.nta]; if (!a) return null;
    return { headline: `Schools without outdoor space: ${names[a.school].toLowerCase()}`, text: `This spot is ${contains(d.far.geometry, place.ll) ? 'beyond' : 'within'} a walk of a park.` };
  },
  legend: (ctx, d, s) => [ramp('Schools without outdoor space', shades(ctx.theme), null, { only: s.only, pick: only => ctx.set({ only }), ends: ['Fewest', 'Most'], names }),
    keys(null, [{ label: 'Not within a walk of a park', color: 'var(--mark-2)', shape: 'dots' }])],
  chart: () => bars('Schools with a School Street', [{ label: 'New York today', value: 70 }, { label: 'New York’s goal for 2031', value: 320, color: 'var(--mark-2)' }, { label: 'Paris, created since 2020', value: 300, color: 'var(--axis)' }], fmt.int),
  views: [
    { label: 'Manhattan', text: 'More than half its neighborhoods are in the highest group, though a park is nearly always in reach.', camera: { center: [-73.968, 40.78], zoom: 11.2 } },
    { label: 'Eastern Queens', text: 'The reverse: fewer such schools, but many homes are far from a park.', camera: { center: [-73.77, 40.72], zoom: 11.2 } },
  ],
  read: 'Darker in light mode, or brighter in dark mode, means more schools with no outdoor space of their own. Orange dots cover places that are not within walking distance of a park: a quarter mile for small playgrounds, half a mile for large parks.',
  caveats: ['The report ranks neighborhoods from “lower” to “higher” but prints no counts, so this map cannot give any either.', 'Big neighborhoods can have more such schools just because they have more schools.', 'Park walking areas come from the Parks Department’s own map, last updated in 2023. The report’s version may differ slightly.'],
  sources: () => [planPage(65), { ...PLAN, when: 'Page 66. School Streets today and planned.' }, { name: 'Walk to a Park Service Area, NYC Parks', url: 'https://data.cityofnewyork.us/d/99ii-hwh9' }],
};
/** Orange dot pattern, readable over any shade of blue. */
function dots(ctx) {
  const id = `dots-${ctx.theme}`;
  if (!ctx.map.hasImage(id)) {
    const c = document.createElement('canvas'); c.width = c.height = 12;
    const g = c.getContext('2d'); g.fillStyle = ctx.theme === 'dark' ? '#f28c58' : '#d9541a';
    for (const [x, y] of [[3, 3], [9, 9]]) { g.beginPath(); g.arc(x, y, 1.9, 0, 7); g.fill(); }
    ctx.map.addImage(id, g.getImageData(0, 0, 12, 12), { pixelRatio: 2 });
  }
  return id;
}
