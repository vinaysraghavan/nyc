import { contains, fmt } from '../core/util.js';
import { keys } from '../core/legend.js';

const colors = { light: ['#7f1722', '#bd3430', '#e0654c', '#ee8f66', '#f5b78f', '#f9d9bf'], dark: ['#fccb9c', '#f59a68', '#e8683f', '#bf4032', '#8c2a2a', '#5a2322'] };
export default {
  id: 'evacuation', icon: 'wave', topic: 'environment',
  question: 'Would I have to evacuate for a hurricane?', form: 'Six zones and an address lookup', placeZoom: 13,
  controls: [{ id: 'only', type: 'hidden', default: null }],
  load: ctx => ctx.data('evac'),
  guess: (d, s) => ({ prompt: 'What share of New York’s homes are in one of the six evacuation zones?', min: 0, max: 100, step: 1, start: 15, close: 5, answer: Math.round(s.evac_home_pct.reduce((a, b) => a + b)), fmt: fmt.pct }),
  finding: (d, s) => `About ${Math.round(s.evac_home_pct.reduce((a, b) => a + b))}% of homes are in a zone, and ${s.evac_home_pct[0].toFixed(0)}% are in Zone 1, the first told to leave. Type your address above, or click the map, to find yours.`,
  mount(ctx, d) {
    ctx.geojson('evac', d);
    ctx.layer({ id: 'evac', type: 'fill', source: 'evac', paint: { 'fill-color': ['match', ['get', 'zone'], ...colors[ctx.theme].flatMap((c, i) => [i + 1, c]), '#888'], 'fill-opacity': .88 } }, 'roads');
    ctx.hover(['evac'], f => ({ big: `Zone ${f.properties.zone}`, sub: f.properties.zone === 1 ? 'First to evacuate' : 'Evacuates if a storm is strong enough' }), 0);
  },
  update(ctx, d, s) { ctx.map.setFilter('evac', s.only == null ? null : ['==', ['get', 'zone'], s.only + 1]); },
  answer(ctx, d, place) {
    const z = d.features.find(f => contains(f.geometry, place.ll))?.properties.zone;
    return z ? { headline: `${place.label ? 'This address is' : 'This spot is'} in Zone ${z}.`, text: z === 1 ? 'It is among the first places told to leave. Plan now where you would go.' : `It would be told to leave if a storm is strong enough to flood Zones 1 to ${z}.` }
      : { headline: 'Not in an evacuation zone.', text: 'Hurricane surge is unlikely here. Heavy rain can still flood streets and basements anywhere.' };
  },
  legend: (ctx, d, s) => keys('Order of evacuation', colors[ctx.theme].map((c, i) => ({ label: `Zone ${i + 1}${i === 0 ? ', first to leave' : i === 5 ? ', last to leave' : ''}`, color: c, n: `${ctx.summary.evac_home_pct[i]}% of homes` })), { only: s.only, pick: only => ctx.set({ only }) }),
  views: [
    { label: 'The Rockaways and Jamaica Bay', text: 'A barrier beach with the ocean on one side and the bay on the other.', camera: { center: [-73.83, 40.595], zoom: 12 } },
    { label: 'Red Hook and Gowanus', text: 'Low ground that was marsh and creek before it was filled.', camera: { center: [-74.0, 40.676], zoom: 13.4 } },
    { label: 'East Harlem', text: 'The low ground here reaches well inland, where creeks and marsh once ran.', camera: { center: [-73.935, 40.796], zoom: 13.4 } },
  ],
  read: 'Zones are numbered in the order they would be told to leave. Zone 1 faces the greatest risk from storm surge, the wall of seawater a hurricane pushes ashore. The city decides which zones to evacuate based on each storm’s strength and path.',
  caveats: ['This is for learning, not emergencies. Before and during a storm, check the city’s official zone finder or call 311.', 'Zones cover storm surge only. Flooding from heavy rain follows a different pattern and reaches far inland.', 'Edges are slightly simplified here. If you live near a boundary, confirm your zone officially.'],
  sources: () => [{ name: 'Hurricane Evacuation Zones, NYC Emergency Management', url: 'https://data.cityofnewyork.us/d/epne-qv9x' }, { name: 'Official zone finder: Know Your Zone', url: 'https://www.nyc.gov/knowyourzone' }, { name: 'Home counts from PLUTO, Department of City Planning', url: 'https://data.cityofnewyork.us/d/64uk-42ks' }],
};
