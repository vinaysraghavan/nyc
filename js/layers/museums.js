import { categories, other } from '../core/colors.js';
import { fmt, metres } from '../core/util.js';
import { keys } from '../core/legend.js';
import { bars } from '../core/charts.js';

const KINDS = ['Art', 'History and heritage', 'Science, nature, and technology', 'Children’s museums', 'Other'];
const color = (t, k) => k < 4 ? categories[t][k] : other[t];
const CIG = 'One of the City’s Cultural Institutions Group: in a City-owned building or on City land, with City money for its running costs';
const BOROS = ['Manhattan', 'Brooklyn', 'Queens', 'Bronx', 'Staten Island'];

export default {
  id: 'museums', icon: 'frame', topic: 'arts',
  question: 'Which museums are near me?', form: 'Every museum in the city, by what it collects', placeZoom: 14,
  controls: [{ id: 'only', type: 'hidden', default: null }],
  load: ctx => ctx.data('museums'),
  guess: (d, s) => {
    const share = s.museums.by_boro.Manhattan / s.museums.n;
    return { prompt: 'About what share of New York City’s museums are in Manhattan?', options: ['A quarter', 'Two fifths', 'Three fifths', 'Four fifths'],
      answer: share < .33 ? 0 : share < .5 ? 1 : share < .7 ? 2 : 3 };
  },
  finding: (d, { museums: m, libraries: l }) => {
    const per = b => 1e5 * m.by_boro[b] / l.per_boro[b].people;
    return `The city has about ${fmt.int(Math.round(m.n / 10) * 10)} museums, and ${fmt.pct(100 * m.by_boro.Manhattan / m.n)} of them are in Manhattan. That is about ${fmt.int(per('Manhattan'))} for every 100,000 residents there, against ${fmt.one(per('Queens'))} in Queens and ${fmt.one(per('Bronx'))} in the Bronx. ${fmt.int(m.cig)} of the museums belong to the City’s Cultural Institutions Group, which puts big museums in City-owned buildings in every borough.`;
  },
  mount(ctx, d) {
    const t = ctx.theme, edge = t === 'dark' ? '#16181b' : '#fff';
    const z = (a, b, c) => ['interpolate', ['linear'], ['zoom'], 9, a, 12, b, 16, c];
    ctx.geojson('museums', { type: 'FeatureCollection', features: d.map((m, i) => ({ type: 'Feature', properties: { i, k: m.kind, c: m.cig ? 1 : 0 }, geometry: { type: 'Point', coordinates: m.ll } })) });
    const fill = ['match', ['get', 'k'], 0, color(t, 0), 1, color(t, 1), 2, color(t, 2), 3, color(t, 3), color(t, 4)];
    // The City's big institutions are larger, with a dark ring. Map styles allow zoom only at the top of an expression, so they get a layer of their own.
    ctx.layer({ id: 'museums', type: 'circle', source: 'museums', filter: ['==', ['get', 'c'], 0], paint: { 'circle-color': fill, 'circle-radius': z(2.6, 4.5, 9), 'circle-stroke-color': edge, 'circle-stroke-width': z(.7, 1.2, 2) } });
    ctx.layer({ id: 'museums-cig', type: 'circle', source: 'museums', filter: ['==', ['get', 'c'], 1], paint: { 'circle-color': fill, 'circle-radius': z(4.5, 7, 13), 'circle-stroke-color': t === 'dark' ? '#fff' : '#17181a', 'circle-stroke-width': z(1.2, 2, 3) } });
    ctx.geojson('museum-names', { type: 'FeatureCollection', features: d.map(m => ({ type: 'Feature', properties: { t: m.name, c: m.cig ? 1 : 0 }, geometry: { type: 'Point', coordinates: m.ll } })) });
    ctx.layer({ id: 'museum-names', type: 'symbol', source: 'museum-names', minzoom: 13.5, layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Regular'], 'text-size': 11.5, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-max-width': 8, 'symbol-sort-key': ['-', 1, ['get', 'c']] },
      paint: { 'text-color': t === 'dark' ? '#dfe3e8' : '#3a3f45', 'text-halo-color': edge, 'text-halo-width': 1.5 } });
    ctx.hover(['museums-cig', 'museums'], f => { const m = d[f.properties.i]; return { title: m.name, sub: [KINDS[m.kind], m.cig && CIG].filter(Boolean).join('. ') + '.' }; });
  },
  update(ctx, d, s) {
    const only = s.only == null ? [] : [['==', ['get', 'k'], s.only]];
    ctx.map.setFilter('museums', ['all', ['==', ['get', 'c'], 0], ...only]);
    ctx.map.setFilter('museums-cig', ['all', ['==', ['get', 'c'], 1], ...only]);
    ctx.map.setFilter('museum-names', s.only == null ? null : ['in', ['get', 't'], ['literal', d.filter(m => m.kind === s.only).map(m => m.name)]]);
  },
  answer(ctx, d, place, s) {
    const near = d.filter(m => s.only == null || m.kind === s.only).map(m => ({ ...m, m: metres(place.ll, m.ll) })).sort((a, b) => a.m - b.m);
    const mile = near.filter(m => m.m <= 1609).length, r = near[0];
    return {
      headline: mile ? `${mile === 1 ? 'One museum' : `${fmt.int(mile)} museums`} within a mile` : `The closest museum is ${fmt.miles(r.m)} away`,
      text: 'Distances are in a straight line. With a New York library card, the Culture Pass gives free entry to dozens of these museums.',
      list: near.slice(0, 5).map(m => [m.name, `${KINDS[m.kind]}, ${fmt.miles(m.m)}`, m.web]),
    };
  },
  legend: (ctx, d, s) => [keys('What each museum collects', KINDS.map((label, i) => ({ label, color: color(ctx.theme, i), shape: 'dot', n: fmt.int(d.filter(m => m.kind === i).length) })),
    { only: s.only, pick: only => ctx.set({ only }), hint: 'Click one to see it alone. Larger dots with a dark ring are the City’s Cultural Institutions Group.' })],
  chart: (ctx, d) => { const m = ctx.summary.museums, p = ctx.summary.libraries.per_boro; return bars('Museums per 100,000 residents, by borough', BOROS.map(b => ({ label: b, value: 1e5 * m.by_boro[b] / p[b].people })), fmt.one); },
  table: (ctx, d) => ({ title: 'Museums', columns: [{ key: 'name', label: 'Museum' }, { key: 'kind', label: 'Kind' }, { key: 'cig', label: 'Cultural Institutions Group' }, { key: 'web', label: 'Website' }],
    rows: d.map(m => ({ ll: m.ll, name: m.name, kind: KINDS[m.kind], cig: m.cig ? 'Yes' : 'No', web: m.web || 'Not listed' })) }),
  views: [
    { label: 'Museum Mile', text: 'Along Fifth Avenue beside Central Park, from the Met at 82nd Street to El Museo del Barrio at 104th, seven museums sit within about a mile.', camera: { center: [-73.957, 40.785], zoom: 13.6 }, state: { only: null } },
    { label: 'Flushing Meadows', text: 'The Queens Museum, in a building left from the 1939 World’s Fair, and the New York Hall of Science, from the 1964 fair, share the park.', camera: { center: [-73.85, 40.748], zoom: 13.6 }, state: { only: null } },
    { label: 'Historic houses', text: 'This shows every history museum. Outside Manhattan, many are old farmhouses and mansions, often in City parks.', camera: { center: [-73.96, 40.7], zoom: 10.4 }, state: { only: 1 } },
    { label: 'The Bronx', text: 'More than 1.4 million people live in the Bronx, and about a dozen museums are on this map, fewer for its size than any other borough.', camera: { center: [-73.87, 40.85], zoom: 11.6 }, state: { only: null } },
  ],
  read: 'Each dot is a museum, colored by what it collects. The larger dots with a dark ring are the City’s Cultural Institutions Group, large museums in City-owned buildings or on City land. Search for an address to find the museums nearest it.',
  caveats: [
    'No single official list of the city’s museums exists. This one combines Wikidata and OpenStreetMap, both kept by volunteers, and was checked by hand to take out closed museums, galleries that sell art, and duplicates. Small museums may be missing, and new ones may be slow to appear.',
    'What a museum collects is sorted from how each source describes it, and some fit more than one kind.',
    'The map does not show hours, prices, or free days. Check each museum’s website before you go.',
    'The Cultural Institutions Group also includes gardens, zoos, and performing arts centers, which are not on this map.',
  ],
  sources: s => [
    { name: 'Museums, Wikidata', url: 'https://www.wikidata.org/', when: 'December 2026. Public domain' },
    { name: 'Museums, © OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright', when: 'December 2026. Open Database License' },
    { name: 'Cultural Institutions Group, Department of Cultural Affairs', url: 'https://data.cityofnewyork.us/d/ka27-qx5k', when: 'Fiscal year 2025' },
    { name: 'Borough populations, American Community Survey, Census Bureau', url: 'https://data.census.gov/', when: s.acs },
  ],
};
