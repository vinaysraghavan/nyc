import { categories } from '../core/colors.js';
import { contains, fmt, metres } from '../core/util.js';
import { keys } from '../core/legend.js';
import { bars } from '../core/charts.js';

// What each unit protects, and the year it was made a national site. Written from the Park Service's own pages for each site.
export const UNITS = {
  STLI: { since: 1924, about: 'The statue, given by France and unveiled in 1886, and Ellis Island, where about 12 million immigrants entered the country between 1892 and 1954.' },
  GATE: { since: 1972, about: 'Beaches, salt marshes, and old forts around the entrance to the harbor: Jamaica Bay and its wildlife refuge, the Rockaway beaches, Floyd Bennett Field, and shoreline on Staten Island.' },
  GOIS: { since: 2001, about: 'Two forts built to guard the harbor, Fort Jay and Castle Williams, on the island an Army and Coast Guard base for nearly two centuries.' },
  CACL: { since: 1946, about: 'A fort built before the War of 1812 at the tip of Manhattan, later a concert hall and the country’s first immigration station. Ferries to the Statue of Liberty leave from here.' },
  FEHA: { since: 1939, about: 'Where George Washington took the oath as the first president in 1789. The building standing now opened as the Custom House in 1842.' },
  AFBG: { since: 2006, about: 'Burial ground of an estimated 15,000 free and enslaved Africans in colonial New York, found during construction in 1991.' },
  STON: { since: 2016, about: 'The Stonewall Inn and Christopher Park, where the 1969 uprising helped start the modern movement for LGBTQ rights. The first national monument to it.' },
  THRB: { since: 1962, about: 'A rebuilt version of the house where Theodore Roosevelt was born in 1858, with rooms furnished as in his childhood.' },
  HAGR: { since: 1962, about: 'Alexander Hamilton’s country house, moved twice, and since 2008 at the edge of St. Nicholas Park.' },
  GEGR: { since: 1958, about: 'Grant’s Tomb, where Ulysses S. Grant and Julia Dent Grant are buried: the largest mausoleum in North America, dedicated in 1897.' },
};
const TYPE = { 'National Recreation Areas': 0, 'National Monuments': 1, 'National Memorials': 2, 'National Historic Sites': 3 };
const TYPES = ['National recreation area', 'National monument', 'National memorial', 'National historic site'];
const color = (t, i) => categories[t][[2, 0, 3, 1][i]];
const site = code => `https://www.nps.gov/${code.toLowerCase()}/`;
const near = (f, ll) => contains(f.geometry, ll) ? 0 : Math.min(...f.geometry.coordinates.flat(f.geometry.type === 'MultiPolygon' ? 2 : 1).map(p => metres(ll, p)));

export default {
  id: 'national-parks', icon: 'arrowhead', topic: 'environment',
  question: 'Where are the national parks in New York City?', form: 'Every site the National Park Service runs here', placeZoom: 13,
  controls: [{ id: 'only', type: 'hidden', default: null }],
  load: async ctx => { const d = await ctx.data('nps'); d.units.features.forEach(f => { f.properties.k = TYPE[f.properties.type] ?? 1; }); return d; },
  guess: (d, s) => ({ prompt: 'How many sites in New York City does the National Park Service run?', options: ['One, the Statue of Liberty', 'Three', 'Ten', 'Twenty-five'],
    answer: (n => n < 2 ? 0 : n < 6 ? 1 : n < 18 ? 2 : 3)(s.parks_federal.units.length) }),
  finding: (d, { parks_federal: p }) => `The National Park Service runs ${fmt.int(p.units.length)} sites in the city. Most are single buildings or blocks in Manhattan that mark turning points in the country’s history, from Federal Hall to Stonewall. Gateway is the giant: about ${fmt.int(Math.round(p.gateway_acres / 1000) * 1000)} acres of beaches, marshes, and bay in Brooklyn, Queens, and Staten Island. The other ${fmt.int(p.units.length - 1)} sites together cover about ${fmt.int(Math.round((p.acres - p.gateway_acres) / 10) * 10)} acres.`,
  mount(ctx, d) {
    const t = ctx.theme, dark = t === 'dark', edge = dark ? '#16181b' : '#fff', ink = dark ? '#fff' : '#17181a';
    const fill = ['match', ['get', 'k'], 0, color(t, 0), 1, color(t, 1), 2, color(t, 2), color(t, 3)];
    ctx.geojson('nps', d.units);
    ctx.layer({ id: 'nps', type: 'fill', source: 'nps', paint: { 'fill-color': fill, 'fill-opacity': dark ? .45 : .4 } }, 'roads');
    ctx.layer({ id: 'nps-edge', type: 'line', source: 'nps', paint: { 'line-color': fill, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, .8, 15, 2.4] } });
    // Most sites are a single building, too small to see from afar, so each also gets a dot that fades as its outline grows.
    ctx.geojson('nps-dots', { type: 'FeatureCollection', features: d.units.features.flatMap(f => (f.properties.parts || [[f.properties.name.replace(/ National .*$/, '').replace('General Grant', 'Grant’s Tomb'), f.properties.at]])
      .map(([t, at]) => ({ type: 'Feature', properties: { i: f.id, k: f.properties.k, t }, geometry: { type: 'Point', coordinates: at } }))) });
    ctx.layer({ id: 'nps-dots', type: 'circle', source: 'nps-dots', filter: ['!=', ['get', 'k'], 0], paint: { 'circle-color': fill, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 5, 13, 8, 16, 0], 'circle-stroke-color': edge, 'circle-stroke-width': 2 } });
    ctx.layer({ id: 'nps-names', type: 'symbol', source: 'nps-dots', minzoom: 10.5, layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-max-width': 8 }, paint: { 'text-color': ink, 'text-halo-color': edge, 'text-halo-width': 1.6 } }, 'top');
    ctx.geojson('gateway', { type: 'FeatureCollection', features: d.gateway.map(g => ({ type: 'Feature', properties: { t: g.name }, geometry: { type: 'Point', coordinates: g.ll } })) });
    ctx.layer({ id: 'gateway', type: 'symbol', source: 'gateway', minzoom: 11, layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Italic'], 'text-size': 11.5, 'text-max-width': 7 }, paint: { 'text-color': dark ? '#8fe0c4' : '#00664d', 'text-halo-color': edge, 'text-halo-width': 1.6 } }, 'top');
    ctx.hover(['nps-dots', 'nps'], f => {
      const u = f.layer.id === 'nps' ? f.properties : d.units.features[f.properties.i].properties, x = UNITS[u.code];
      return { title: u.name, sub: x ? `${x.about} Made a national site in ${x.since}.` : TYPES[u.k] };
    });
  },
  update(ctx, d, s) {
    const f = s.only == null ? null : ['==', ['get', 'k'], s.only];
    ctx.map.setFilter('nps', f); ctx.map.setFilter('nps-edge', f);
    ctx.map.setFilter('nps-dots', ['all', ['!=', ['get', 'k'], 0], ...(f ? [f] : [])]); ctx.map.setFilter('nps-names', f);
    ctx.map.setLayoutProperty('gateway', 'visibility', s.only == null || s.only === 0 ? 'visible' : 'none');
  },
  answer(ctx, d, place) {
    const list = d.units.features.map(f => [near(f, place.ll), f.properties]).sort((a, b) => a[0] - b[0]), [m, u] = list[0];
    return {
      headline: m === 0 ? `You are in ${u.name}` : `${u.name.replace(/ National .*$/, '')} is the closest, ${fmt.miles(m)} away`,
      text: 'Entry to the Park Service’s sites in the city is free. The ferry to the Statue of Liberty and Ellis Island charges a fare, and some Gateway beaches charge for parking in summer.',
      list: list.slice(0, 5).map(([mm, x]) => [x.name, mm ? fmt.miles(mm) : 'Here', site(x.code)]),
    };
  },
  legend: (ctx, d, s) => [keys('Kinds of Park Service sites', TYPES.map((label, i) => ({ label, color: color(ctx.theme, i), n: fmt.int(d.units.features.filter(f => f.properties.k === i).length) })),
    { only: s.only, pick: only => ctx.set({ only }), hint: 'Click a kind to see it alone. Each name is the law’s term for the site, which says more about when it was made than what it is.' })],
  chart: (ctx, d) => bars('Year each was made a national site', d.units.features.map(f => f.properties).filter(u => UNITS[u.code]).sort((a, b) => UNITS[a.code].since - UNITS[b.code].since)
    .map(u => ({ label: u.name.replace(/ National .*$/, '').replace('General Grant', 'Grant’s Tomb'), value: UNITS[u.code].since - 1900, color: color(ctx.theme, u.k) })), v => String(1900 + v)),
  table: (ctx, d) => ({ title: 'National Park Service sites', columns: [{ key: 'name', label: 'Site' }, { key: 'type', label: 'Kind' }, { key: 'since', label: 'Made national', fmt: v => String(v) }, { key: 'acres', label: 'Acres', fmt: fmt.int }],
    rows: d.units.features.map(f => ({ name: f.properties.name, type: TYPES[f.properties.k], since: UNITS[f.properties.code]?.since, acres: f.properties.acres })) }),
  views: [
    { label: 'Lower Manhattan', text: 'Castle Clinton, Federal Hall, and the African Burial Ground lie within a mile of one another, with the Statue of Liberty and Governors Island across the water.', camera: { center: [-74.02, 40.698], zoom: 12.6 }, state: { only: null } },
    { label: 'Jamaica Bay', text: 'The heart of Gateway: a wildlife refuge in the middle of the city, where hundreds of kinds of birds stop on their migrations, beside the old Floyd Bennett Field airport.', camera: { center: [-73.86, 40.605], zoom: 11.4 }, state: { only: null } },
    { label: 'Upper Manhattan', text: 'Grant’s Tomb, on Riverside Drive, and Hamilton Grange, in St. Nicholas Park, are about a mile apart.', camera: { center: [-73.955, 40.818], zoom: 13.6 }, state: { only: null } },
    { label: 'Staten Island', text: 'Fort Wadsworth guards the Narrows under the Verrazzano Bridge. Great Kills Park and Miller Field line the shore to the south.', camera: { center: [-74.09, 40.575], zoom: 11.6 }, state: { only: null } },
  ],
  read: 'Each colored area is a site the National Park Service runs, colored by its kind. Small sites also get a dot until you zoom in. Click a site for what it protects, or search for an address to find the closest.',
  caveats: [
    'The outline of each site is the Park Service’s legal boundary. Gateway’s takes in the water of Jamaica Bay as well as the land around it.',
    'The Statue of Liberty’s boundary includes Ellis Island, much of which lies in New Jersey.',
    'Some places use the Park Service’s name but are run by others, such as the Lower East Side Tenement Museum, an affiliated site. Saint Paul’s Church, a Park Service site, is just over the city line in Mount Vernon. Neither is shown.',
    'Gateway’s Sandy Hook unit, in New Jersey, is left off.',
  ],
  sources: s => [
    { name: 'Land Resources Division boundaries, National Park Service', url: 'https://www.nps.gov/subjects/gisandmapping/', when: `December 2026. ${fmt.int(s.parks_federal.units.length)} sites in the city` },
    { name: 'Gateway place names, located with the City’s address search (GeoSearch)', url: 'https://geosearch.planninglabs.nyc/' },
    { name: 'Each site’s page, National Park Service', url: 'https://www.nps.gov/state/ny/' },
  ],
};
