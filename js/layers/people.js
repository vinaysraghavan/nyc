import { categories, other } from '../core/colors.js';
import { keys } from '../core/legend.js';
import { fmt } from '../core/util.js';

const colors = t => [...categories[t], other[t]];
// Ages have an order, so their colors do too: from yellow for the youngest to blue for the oldest.
const AGE = { light: ['#dcae00', '#e0601a', '#c42a5c', '#9440b8', '#1f2f86'], dark: ['#fde978', '#f59a35', '#e0506a', '#b04cc0', '#5f92ff'] };
/** What the dots show now: the tile property, the setting that picks one group, and the groups with their colors and citywide shares. */
const mode = (ctx, d, s) => s.by === 'age' ? { key: 'a', pick: 'band', names: d.ages, colors: AGE[ctx.theme], pct: shares(d) } : { key: 'g', pick: 'only', names: d.groups, colors: colors(ctx.theme), pct: ctx.summary.city.race };
export const shares = d => { const n = d.age_counts.reduce((a, b) => a + b, 0); return d.age_counts.map(v => 100 * v / n); };
/** Closer in, each dot stands for fewer people. The tiles of people per dot, and the map zoom where each takes over. */
const FROM = { 8: 0, 12: 12, 14: 14.5 };
/** Dots shrink when they start to stand for fewer people, so a block keeps about the same weight. Small enough to show a mix, large enough to see one. */
const size = { 8: [9, .58, 12, 1.1], 12: [12, .75, 14.5, 1.5], 14: [14.5, .8, 16, 1.5, 18, 3.6, 20, 7] };
const step = (ctx, d) => Object.keys(d.tiles).filter(z => ctx.map.getZoom() >= FROM[z]).at(-1);
export default {
  id: 'people', icon: 'people', topic: 'people',
  question: 'Who lives where?', form: 'Zoom in to see one dot per person', placeZoom: 15,
  controls: [
    { id: 'by', type: 'segmented', label: 'Color the dots by', default: 'race', options: [{ value: 'race', label: 'Race or ethnicity' }, { value: 'age', label: 'Age' }] },
    { id: 'only', type: 'hidden', default: null }, { id: 'band', type: 'hidden', default: null },
  ],
  load: ctx => ctx.data('dots'),
  guess: (d, s) => ({ prompt: 'Is any one of these groups more than half of the city’s population?', options: ['Yes, one group is a majority', 'No, none is'], answer: s.city.race.some(v => v > 50) ? 0 : 1 }),
  finding: (d, s) => { const r = s.city.race; return `New Yorkers are ${fmt.pct(r[1])} White, ${fmt.pct(r[0])} Hispanic, ${fmt.pct(r[2])} Black, and ${fmt.pct(r[3])} Asian. No group is a majority citywide, yet many blocks have one. Zoom in to see where groups mix and where they don’t. By age, ${fmt.pct(shares(d)[0])} are under 18 and ${fmt.pct(shares(d)[4])} are 65 or older.`; },
  mount(ctx, d) {
    const sets = Object.keys(d.tiles).map(Number);
    for (const [i, z] of sets.entries()) {
      ctx.tiles(`dots-${z}`, 'dots', z, d.tiles[z]);
      ctx.layer({ id: `dots-${z}`, type: 'circle', source: `dots-${z}`, 'source-layer': 'dots', minzoom: FROM[z], maxzoom: FROM[sets[i + 1]] ?? 24, paint: {
        'circle-color': other[ctx.theme],
        'circle-radius': ['interpolate', ['exponential', 1.6], ['zoom'], ...size[z]], 'circle-opacity': ['interpolate', ['linear'], ['zoom'], 9, .8, 13, .9] } });
    }
    // The key says how many people one dot stands for.
    let was = step(ctx, d); ctx.on('zoomend', () => { const now = step(ctx, d); if (now !== was) { was = now; ctx.refresh(true); } });
  },
  update(ctx, d, s) {
    const m = mode(ctx, d, s), one = s[m.pick];
    for (const z of Object.keys(d.tiles)) {
      ctx.paint(`dots-${z}`, { 'circle-color': ['match', ['get', m.key], ...m.colors.flatMap((c, i) => [i, c]), other[ctx.theme]] });
      ctx.map.setFilter(`dots-${z}`, one == null ? null : ['==', ['get', m.key], one]);
    }
  },
  legend(ctx, d, s) {
    const m = mode(ctx, d, s), per = d.per[step(ctx, d)];
    return keys(per === 1 ? 'One dot is one person' : `One dot is ${per} people`, m.names.map((label, i) => ({ label, color: m.colors[i], shape: 'dot', n: fmt.pct(m.pct[i]) })),
      { only: s[m.pick], pick: v => ctx.set({ [m.pick]: v }), hint: `Click a group to see it alone.${per === 1 ? '' : ' Zoom in for more detail, down to one dot per person.'}` });
  },
  table: (ctx, d) => ({ title: 'Race, ethnicity, and age by neighborhood (percent)', columns: [{ key: 'name', label: 'Neighborhood' }, ...d.groups.map((g, i) => ({ key: 'g' + i, label: g, fmt: fmt.pct })), ...d.ages.map((g, i) => ({ key: 'a' + i, label: g, fmt: fmt.pct })), { key: 'boro', label: 'Borough' }],
    rows: ctx.ntas.features.filter(f => f.properties.ok).map(f => ({ ...f.properties, ...Object.fromEntries(f.properties.race.map((v, i) => ['g' + i, v])), ...Object.fromEntries(d.by_nta[f.properties.nta].map((v, i) => ['a' + i, v])) })) }),
  views: [
    { label: 'Fort Greene, Brooklyn', text: 'One of the most evenly mixed neighborhoods in the city.', camera: { center: [-73.975, 40.691], zoom: 14 }, state: { by: 'race' } },
    { label: 'East 96th Street, Manhattan', text: 'The mix of residents changes within a few blocks, between the Upper East Side and East Harlem.', camera: { center: [-73.948, 40.787], zoom: 13.6 }, state: { by: 'race' } },
    { label: 'Borough Park, Brooklyn', text: 'Almost half of the people here are under 18, compared with about one in five citywide. Many Hasidic Jewish families here have several children.', camera: { center: [-73.990, 40.633], zoom: 13.6 }, state: { by: 'age', band: null } },
    { label: 'Morningside Heights, Manhattan', text: 'About half of the people here are 18 to 34. Columbia University and other colleges are here.', camera: { center: [-73.962, 40.809], zoom: 14 }, state: { by: 'age', band: null } },
    { label: 'Coney Island and Brighton Beach, Brooklyn', text: 'More than one in four people here are 65 or older, compared with about one in six citywide.', camera: { center: [-73.975, 40.578], zoom: 13.4 }, state: { by: 'age', band: null } },
  ],
  read: 'From far out, each dot stands for 20 people. Zoom in and it becomes 5, then one. Color shows race or ethnicity, or age, as given in the survey. Each dot is placed inside a residential building in the right census tract, and buildings with more homes get more dots. Parks and factories stay empty. Denser dots mean more people.',
  caveats: ['Even up close, a dot is not a real person at a real address. The survey counts people by census tract, which is several blocks. The map then picks a building in that tract by chance, so a dot on your building does not mean that group lives there.', 'Each dot’s race and age were picked separately, so the map cannot show, for example, where older Asian residents live.', 'People in dormitories, nursing homes, and jails are counted too, but their dots land in ordinary homes in the same tract.', 'The counts are survey estimates, so the number of dots on a few blocks can be well off.', 'Tall buildings hold many dots in a small space, so some overlap.', 'These are broad census categories. “Asian” covers people with Chinese, Indian, Filipino, Korean, and many other backgrounds; “Hispanic” includes people of any race.', 'The map shows where groups live, not why. Redlining, zoning, immigration, and housing cost all shaped this pattern.'],
  sources: s => [{ name: 'American Community Survey table B03002, via Census Reporter', url: 'https://censusreporter.org/tables/B03002/', when: s.acs }, { name: 'American Community Survey table B01001, via Census Reporter', url: 'https://censusreporter.org/tables/B01001/', when: `Ages, ${s.acs}` }, { name: 'PLUTO residential lots, Department of City Planning', url: 'https://data.cityofnewyork.us/d/64uk-42ks', when: `Number of homes on each lot. About ${fmt.int(s.dots.unplaced)} people live in tracts where it lists none, so they have no dots` }, { name: 'Building Footprints, City of New York', url: 'https://data.cityofnewyork.us/d/5zhs-2jue', when: 'Where each dot can land' }],
};
