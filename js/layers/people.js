import { categories, other } from '../core/colors.js';
import { keys } from '../core/legend.js';
import { fmt } from '../core/util.js';

const colors = t => [...categories[t], other[t]];
/** Small enough that dense blocks show a mix of colors, large enough to see one dot up close. */
const size = ['interpolate', ['exponential', 1.6], ['zoom'], 9, .58, 12, 1.1, 14, 2.2, 16, 3.8, 18, 7];
export default {
  id: 'people', bullet: 'B', topic: 'people',
  question: 'Who lives where?', form: 'One dot for every 20 people', placeZoom: 13,
  controls: [{ id: 'only', type: 'hidden', default: null }],
  load: ctx => ctx.data('dots'),
  guess: (d, s) => ({ prompt: 'Is any one of these groups more than half of the city’s population?', options: ['Yes, one group is a majority', 'No, none is'], answer: s.city.race.some(v => v > 50) ? 0 : 1 }),
  finding: (d, s) => { const r = s.city.race; return `New Yorkers are ${fmt.pct(r[1])} White, ${fmt.pct(r[0])} Hispanic, ${fmt.pct(r[2])} Black, and ${fmt.pct(r[3])} Asian. No group is a majority citywide, yet many blocks have one. Zoom in to see where groups mix and where they don’t.`; },
  mount(ctx, d) {
    // Two sets of tiles with the same dots: one for the whole city, one with finer positions for close up.
    const [far, near] = Object.keys(d.tiles).map(Number);
    for (const z of [far, near]) {
      ctx.tiles(`dots-${z}`, 'dots', z, d.tiles[z]);
      ctx.layer({ id: `dots-${z}`, type: 'circle', source: `dots-${z}`, 'source-layer': 'dots', ...(z === far ? { maxzoom: near } : { minzoom: near }), paint: {
        'circle-color': ['match', ['get', 'g'], ...colors(ctx.theme).slice(0, 4).flatMap((c, i) => [i, c]), other[ctx.theme]],
        'circle-radius': size, 'circle-opacity': ['interpolate', ['linear'], ['zoom'], 9, .8, 13, .9] } });
    }
  },
  update(ctx, d, s) { for (const z of Object.keys(d.tiles)) ctx.map.setFilter(`dots-${z}`, s.only == null ? null : ['==', ['get', 'g'], s.only]); },
  legend: (ctx, d, s) => keys(`One dot is ${d.per} people`, d.groups.map((g, i) => ({ label: g, color: colors(ctx.theme)[i], shape: 'dot', n: fmt.pct(ctx.summary.city.race[i]) })), { only: s.only, pick: only => ctx.set({ only }), hint: 'Click a group to see it alone.' }),
  table: ctx => ({ title: 'Race and ethnicity by neighborhood (percent)', columns: [{ key: 'name', label: 'Neighborhood' }, ...['Hispanic', 'White', 'Black', 'Asian', 'Other or multiracial'].map((g, i) => ({ key: 'g' + i, label: g, fmt: fmt.pct })), { key: 'boro', label: 'Borough' }],
    rows: ctx.ntas.features.filter(f => f.properties.ok).map(f => ({ ...f.properties, ...Object.fromEntries(f.properties.race.map((v, i) => ['g' + i, v])) })) }),
  views: [
    { label: 'Fort Greene, Brooklyn', text: 'One of the most evenly mixed neighborhoods in the city.', camera: { center: [-73.975, 40.691], zoom: 14 } },
{ label: 'East 96th Street, Manhattan', text: 'The mix of residents changes within a few blocks, between the Upper East Side and East Harlem.', camera: { center: [-73.948, 40.787], zoom: 13.6 } },
  ],
  read: 'Each dot stands for 20 people, colored by the race or ethnicity they gave in the survey. Each dot is placed inside a residential building in the right census tract, and buildings with more homes get more dots. Parks and factories stay empty. Denser dots mean more people.',
  caveats: ['A dot is not a person or an address. The building it lands on within the census tract is chosen at random, so a dot on your building does not mean that group lives there.', 'Tall buildings hold many dots in a small space, so some overlap.', 'These are broad census categories. “Asian” covers people with Chinese, Indian, Filipino, Korean, and many other backgrounds; “Hispanic” includes people of any race.', 'The map shows where groups live, not why. Redlining, zoning, immigration, and housing cost all shaped this pattern.'],
  sources: s => [{ name: 'American Community Survey table B03002, via Census Reporter', url: 'https://censusreporter.org/tables/B03002/', when: s.acs }, { name: 'PLUTO residential lots, Department of City Planning', url: 'https://data.cityofnewyork.us/d/64uk-42ks', when: `Number of homes on each lot. About ${fmt.int(s.dots.unplaced)} people live in tracts where it lists none, so they have no dots` }, { name: 'Building Footprints, City of New York', url: 'https://data.cityofnewyork.us/d/5zhs-2jue', when: 'Where each dot can land' }],
};
