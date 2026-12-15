import { categories, other } from '../core/colors.js';
import { keys } from '../core/legend.js';
import { fmt } from '../core/util.js';

const colors = t => [...categories[t], other[t]];
export default {
  id: 'people', bullet: 'B', topic: 'people',
  question: 'Who lives where?', form: 'One dot for every 100 people', placeZoom: 13,
  controls: [{ id: 'only', type: 'hidden', default: null }],
  async load(ctx) {
    const d = await ctx.data('dots');
    const features = d.dots.flatMap((flat, g) => { const out = []; for (let i = 0; i < flat.length; i += 2) out.push({ type: 'Feature', properties: { g }, geometry: { type: 'Point', coordinates: [flat[i] / d.scale, flat[i + 1] / d.scale] } }); return out; });
    // Interleave groups, or whichever is drawn last would look most common.
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = features.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [features[i], features[j]] = [features[j], features[i]]; }
    return { groups: d.groups, per: d.per, fc: { type: 'FeatureCollection', features } };
  },
  guess: (d, s) => ({ prompt: 'Is any one of these groups more than half of the city’s population?', options: ['Yes, one group is a majority', 'No, none is'], answer: s.city.race.some(v => v > 50) ? 0 : 1 }),
  finding: (d, s) => { const r = s.city.race; return `New Yorkers are ${fmt.pct(r[1])} White, ${fmt.pct(r[0])} Hispanic, ${fmt.pct(r[2])} Black, and ${fmt.pct(r[3])} Asian. No group is a majority citywide, yet many blocks have one. Zoom in to see where groups mix and where they don’t.`; },
  mount(ctx, d) {
    ctx.geojson('dots', d.fc, { buffer: 8, tolerance: 0 });
    ctx.layer({ id: 'dots', type: 'circle', source: 'dots', paint: {
      'circle-color': ['match', ['get', 'g'], ...colors(ctx.theme).slice(0, 4).flatMap((c, i) => [i, c]), other[ctx.theme]],
      'circle-radius': ['interpolate', ['exponential', 1.6], ['zoom'], 9, .9, 12, 1.9, 15, 4.5], 'circle-opacity': .85 } });
  },
  update(ctx, d, s) { ctx.map.setFilter('dots', s.only == null ? null : ['==', ['get', 'g'], s.only]); },
  legend: (ctx, d, s) => keys(`One dot is ${d.per} people`, d.groups.map((g, i) => ({ label: g, color: colors(ctx.theme)[i], shape: 'dot', n: fmt.pct(ctx.summary.city.race[i]) })), { only: s.only, pick: only => ctx.set({ only }), hint: 'Click a group to see it alone.' }),
  table: ctx => ({ title: 'Race and ethnicity by neighborhood (percent)', columns: [{ key: 'name', label: 'Neighborhood' }, ...['Hispanic', 'White', 'Black', 'Asian', 'Other or multiracial'].map((g, i) => ({ key: 'g' + i, label: g, fmt: fmt.pct })), { key: 'boro', label: 'Borough' }],
    rows: ctx.ntas.features.filter(f => f.properties.ok).map(f => ({ ...f.properties, ...Object.fromEntries(f.properties.race.map((v, i) => ['g' + i, v])) })) }),
  views: [
    { label: 'Fort Greene, Brooklyn', text: 'One of the most evenly mixed neighborhoods in the city.', camera: { center: [-73.975, 40.691], zoom: 14 } },
{ label: 'East 96th Street, Manhattan', text: 'The mix of residents changes within a few blocks, between the Upper East Side and East Harlem.', camera: { center: [-73.948, 40.787], zoom: 13.6 } },
  ],
  read: 'Each dot stands for 100 people, colored by the race or ethnicity they gave in the survey. Dots are scattered across residential buildings in the right census tract, weighted by number of homes, so parks and factories stay empty. Denser dots mean more people.',
  caveats: ['A dot is not a person or an address. Its position within the census tract is random.', 'These are broad census categories. “Asian” covers people with Chinese, Indian, Filipino, Korean, and many other backgrounds; “Hispanic” includes people of any race.', 'The map shows where groups live, not why. Redlining, zoning, immigration, and housing cost all shaped this pattern.'],
  sources: s => [{ name: 'American Community Survey table B03002, via Census Reporter', url: 'https://censusreporter.org/tables/B03002/', when: s.acs }, { name: 'PLUTO residential lots, Department of City Planning', url: 'https://data.cityofnewyork.us/d/64uk-42ks' }],
};
