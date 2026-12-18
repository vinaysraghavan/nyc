import { categories, other } from '../core/colors.js';
import { keys } from '../core/legend.js';
import { fmt } from '../core/util.js';

const colors = t => [...categories[t], other[t]];
/** Closer in, each dot stands for fewer people. The tiles of people per dot, and the map zoom where each takes over. */
const FROM = { 8: 0, 12: 12, 14: 14.5 };
/** Dots shrink when they start to stand for fewer people, so a block keeps about the same weight. Small enough to show a mix, large enough to see one. */
const size = { 8: [9, .58, 12, 1.1], 12: [12, .75, 14.5, 1.5], 14: [14.5, .8, 16, 1.5, 18, 3.6, 20, 7] };
const step = (ctx, d) => Object.keys(d.tiles).filter(z => ctx.map.getZoom() >= FROM[z]).at(-1);
export default {
  id: 'people', icon: 'people', topic: 'people',
  question: 'Who lives where?', form: 'Zoom in to see one dot per person', placeZoom: 15,
  controls: [{ id: 'only', type: 'hidden', default: null }],
  load: ctx => ctx.data('dots'),
  guess: (d, s) => ({ prompt: 'Is any one of these groups more than half of the city’s population?', options: ['Yes, one group is a majority', 'No, none is'], answer: s.city.race.some(v => v > 50) ? 0 : 1 }),
  finding: (d, s) => { const r = s.city.race; return `New Yorkers are ${fmt.pct(r[1])} White, ${fmt.pct(r[0])} Hispanic, ${fmt.pct(r[2])} Black, and ${fmt.pct(r[3])} Asian. No group is a majority citywide, yet many blocks have one. Zoom in to see where groups mix and where they don’t.`; },
  mount(ctx, d) {
    const sets = Object.keys(d.tiles).map(Number);
    for (const [i, z] of sets.entries()) {
      ctx.tiles(`dots-${z}`, 'dots', z, d.tiles[z]);
      ctx.layer({ id: `dots-${z}`, type: 'circle', source: `dots-${z}`, 'source-layer': 'dots', minzoom: FROM[z], maxzoom: FROM[sets[i + 1]] ?? 24, paint: {
        'circle-color': ['match', ['get', 'g'], ...colors(ctx.theme).slice(0, 4).flatMap((c, i) => [i, c]), other[ctx.theme]],
        'circle-radius': ['interpolate', ['exponential', 1.6], ['zoom'], ...size[z]], 'circle-opacity': ['interpolate', ['linear'], ['zoom'], 9, .8, 13, .9] } });
    }
    // The key says how many people one dot stands for.
    let was = step(ctx, d); ctx.on('zoomend', () => { const now = step(ctx, d); if (now !== was) { was = now; ctx.refresh(true); } });
  },
  update(ctx, d, s) { for (const z of Object.keys(d.tiles)) ctx.map.setFilter(`dots-${z}`, s.only == null ? null : ['==', ['get', 'g'], s.only]); },
  legend: (ctx, d, s) => keys(d.per[step(ctx, d)] === 1 ? 'One dot is one person' : `One dot is ${d.per[step(ctx, d)]} people`, d.groups.map((g, i) => ({ label: g, color: colors(ctx.theme)[i], shape: 'dot', n: fmt.pct(ctx.summary.city.race[i]) })), { only: s.only, pick: only => ctx.set({ only }), hint: `Click a group to see it alone.${d.per[step(ctx, d)] === 1 ? '' : ' Zoom in for more detail, down to one dot per person.'}` }),
  table: ctx => ({ title: 'Race and ethnicity by neighborhood (percent)', columns: [{ key: 'name', label: 'Neighborhood' }, ...['Hispanic', 'White', 'Black', 'Asian', 'Other or multiracial'].map((g, i) => ({ key: 'g' + i, label: g, fmt: fmt.pct })), { key: 'boro', label: 'Borough' }],
    rows: ctx.ntas.features.filter(f => f.properties.ok).map(f => ({ ...f.properties, ...Object.fromEntries(f.properties.race.map((v, i) => ['g' + i, v])) })) }),
  views: [
    { label: 'Fort Greene, Brooklyn', text: 'One of the most evenly mixed neighborhoods in the city.', camera: { center: [-73.975, 40.691], zoom: 14 } },
{ label: 'East 96th Street, Manhattan', text: 'The mix of residents changes within a few blocks, between the Upper East Side and East Harlem.', camera: { center: [-73.948, 40.787], zoom: 13.6 } },
  ],
  read: 'From far out, each dot stands for 20 people. Zoom in and it becomes 5, then one. Color shows race or ethnicity, as given in the survey. Each dot is placed inside a residential building in the right census tract, and buildings with more homes get more dots. Parks and factories stay empty. Denser dots mean more people.',
  caveats: ['Even up close, a dot is not a real person at a real address. The survey counts people by census tract, which is several blocks. The map then picks a building in that tract by chance, so a dot on your building does not mean that group lives there.', 'The counts are survey estimates, so the number of dots on a few blocks can be well off.', 'Tall buildings hold many dots in a small space, so some overlap.', 'These are broad census categories. “Asian” covers people with Chinese, Indian, Filipino, Korean, and many other backgrounds; “Hispanic” includes people of any race.', 'The map shows where groups live, not why. Redlining, zoning, immigration, and housing cost all shaped this pattern.'],
  sources: s => [{ name: 'American Community Survey table B03002, via Census Reporter', url: 'https://censusreporter.org/tables/B03002/', when: s.acs }, { name: 'PLUTO residential lots, Department of City Planning', url: 'https://data.cityofnewyork.us/d/64uk-42ks', when: `Number of homes on each lot. About ${fmt.int(s.dots.unplaced)} people live in tracts where it lists none, so they have no dots` }, { name: 'Building Footprints, City of New York', url: 'https://data.cityofnewyork.us/d/5zhs-2jue', when: 'Where each dot can land' }],
};
