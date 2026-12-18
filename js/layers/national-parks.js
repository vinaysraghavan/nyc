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
  HAGR: { since: 1962, about: 'Alexander Hamilton’s country house, moved twice: since 2008 at the edge of St. Nicholas Park. The Park Service still holds the empty lot on Convent Avenue where it stood from 1889.' },
  GEGR: { since: 1958, about: 'Grant’s Tomb, where Ulysses S. Grant and Julia Dent Grant are buried: the largest mausoleum in North America, dedicated in 1897.' },
};
// New York State's parks in the city, written from the state parks office's page for each.
export const STATE = {
  'roberto-clemente': 'The first state park in the city, on the Harlem River in Morris Heights. Named for the baseball player after his death in 1972.',
  'denny-farrell-riverbank': 'Pools, a skating rink, and playing fields built on the roof of a sewage treatment plant on the Hudson in Harlem. Opened in 1993.',
  'gantry-plaza': 'The Long Island City waterfront, named for the restored gantries that once loaded railroad cars onto barges.',
  'marsha-p-johnson': 'Williamsburg waterfront on an old rail terminal. Renamed in 2020 for the transgender rights activist.',
  'franklin-d-roosevelt-four-freedoms': 'Louis Kahn’s memorial to Franklin D. Roosevelt at the southern tip of Roosevelt Island, finished in 2012.',
  'bayswater': 'A small park on Jamaica Bay in Far Rockaway, mostly left as marsh and woods for birds.',
  'clay-pit-ponds': 'Woods, ponds, and wetlands on land once dug for clay, in southwestern Staten Island. The city’s only state park preserve.',
  'shirley-chisholm': 'Opened in 2019 on two capped landfills beside Jamaica Bay, and named for the Brooklyn congresswoman. The largest state park in the city.',
  'hudson-river-park': 'Four miles of piers and waterfront along the Hudson, from Battery Park City to 59th Street. Run by the Hudson River Park Trust, a partnership of the state and the City.',
};
const WHO = ['National Park Service', 'New York State'];
const color = (t, i) => categories[t][[2, 0][i]];
const site = u => u.agency === 'state' ? u.url : `https://www.nps.gov/${u.code.toLowerCase()}/`;
const short = name => name.replace(/ National .*$| State Park.*$/, '').replace('General Grant', 'Grant’s Tomb').replace('Franklin D. Roosevelt Four Freedoms', 'Four Freedoms');
const near = (f, ll) => contains(f.geometry, ll) ? 0 : Math.min(...f.geometry.coordinates.flat(f.geometry.type === 'MultiPolygon' ? 2 : 1).map(p => metres(ll, p)));

export default {
  id: 'national-parks', icon: 'arrowhead', topic: 'environment',
  question: 'Where are the national and state parks?', form: 'Every site the National Park Service or New York State runs here', placeZoom: 13,
  controls: [{ id: 'only', type: 'hidden', default: null }],
  load: async ctx => { const d = await ctx.data('nps'); d.units.features.forEach(f => { f.properties.k = f.properties.agency === 'state' ? 1 : 0; }); return d; },
  guess: (d, s) => ({ prompt: 'How many sites in New York City does the National Park Service run?', options: ['One, the Statue of Liberty', 'Three', 'Ten', 'Twenty-five'],
    answer: (n => n < 2 ? 0 : n < 6 ? 1 : n < 18 ? 2 : 3)(s.parks_federal.units.length) }),
  finding: (d, { parks_federal: p }) => `The National Park Service runs ${fmt.int(p.units.length)} sites in the city. Most are single buildings or blocks in Manhattan that mark turning points in the country’s history, from Federal Hall to Stonewall. Gateway is the giant: about ${fmt.int(Math.round(p.gateway_acres / 1000) * 1000)} acres of beaches, marshes, and bay in Brooklyn, Queens, and Staten Island. The other ${fmt.int(p.units.length - 1)} sites together cover about ${fmt.int(Math.round((p.acres - p.gateway_acres) / 10) * 10)} acres. New York State adds ${fmt.int(p.state.length)} parks, about ${fmt.int(Math.round(p.state_acres / 10) * 10)} acres, most of them reclaimed waterfront, landfill, or industrial land.`,
  mount(ctx, d) {
    const t = ctx.theme, dark = t === 'dark', edge = dark ? '#16181b' : '#fff', ink = dark ? '#fff' : '#17181a';
    const fill = ['match', ['get', 'k'], 1, color(t, 1), color(t, 0)];
    ctx.geojson('nps', d.units);
    ctx.layer({ id: 'nps', type: 'fill', source: 'nps', paint: { 'fill-color': fill, 'fill-opacity': dark ? .45 : .4 } }, 'roads');
    ctx.layer({ id: 'nps-edge', type: 'line', source: 'nps', paint: { 'line-color': fill, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, .8, 15, 2.4] } });
    // Most sites are a single building, too small to see from afar, so each also gets a dot that fades as its outline grows.
    ctx.geojson('nps-dots', { type: 'FeatureCollection', features: d.units.features.flatMap(f => (f.properties.parts || [[short(f.properties.name), f.properties.at]])
      .map(([t, at]) => ({ type: 'Feature', properties: { i: f.id, k: f.properties.k, t, big: f.properties.acres > 200 ? 1 : 0 }, geometry: { type: 'Point', coordinates: at } }))) });
    ctx.layer({ id: 'nps-dots', type: 'circle', source: 'nps-dots', filter: ['==', ['get', 'big'], 0], paint: { 'circle-color': fill, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 5, 13, 8, 16, 0], 'circle-stroke-color': edge, 'circle-stroke-width': 2 } });
    ctx.layer({ id: 'nps-names', type: 'symbol', source: 'nps-dots', minzoom: 10.5, layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-max-width': 8 }, paint: { 'text-color': ink, 'text-halo-color': edge, 'text-halo-width': 1.6 } }, 'top');
    ctx.geojson('gateway', { type: 'FeatureCollection', features: d.gateway.map(g => ({ type: 'Feature', properties: { t: g.name }, geometry: { type: 'Point', coordinates: g.ll } })) });
    ctx.layer({ id: 'gateway', type: 'symbol', source: 'gateway', minzoom: 11, layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Italic'], 'text-size': 11.5, 'text-max-width': 7 }, paint: { 'text-color': dark ? '#8fe0c4' : '#00664d', 'text-halo-color': edge, 'text-halo-width': 1.6 } }, 'top');
    ctx.hover(['nps-dots', 'nps'], f => {
      const u = d.units.features[f.layer.id === 'nps' ? f.id : f.properties.i].properties, x = UNITS[u.code];
      return { title: u.name, sub: u.agency === 'state' ? `${STATE[u.code] || u.type}` : x ? `${x.about} Made a national site in ${x.since}.` : u.type };
    });
  },
  update(ctx, d, s) {
    const f = s.only == null ? null : ['==', ['get', 'k'], s.only];
    ctx.map.setFilter('nps', f); ctx.map.setFilter('nps-edge', f);
    ctx.map.setFilter('nps-dots', ['all', ['==', ['get', 'big'], 0], ...(f ? [f] : [])]); ctx.map.setFilter('nps-names', f);
    ctx.map.setLayoutProperty('gateway', 'visibility', s.only == null || s.only === 0 ? 'visible' : 'none');
  },
  answer(ctx, d, place) {
    const list = d.units.features.map(f => [near(f, place.ll), f.properties]).sort((a, b) => a[0] - b[0]), [m, u] = list[0];
    return {
      headline: m === 0 ? `You are in ${u.name}` : `${short(u.name)} is the closest, ${fmt.miles(m)} away`,
      text: 'Distances are to the nearest edge, in a straight line. Entry to all of these is free. The ferry to the Statue of Liberty and Ellis Island charges a fare, and some Gateway beaches charge for parking in summer.',
      list: list.slice(0, 5).map(([mm, x]) => [x.name, `${WHO[x.k]}, ${mm ? fmt.miles(mm) : 'here'}`, site(x)]),
    };
  },
  legend: (ctx, d, s) => [keys('Who runs it', WHO.map((label, i) => ({ label, color: color(ctx.theme, i), n: fmt.int(d.units.features.filter(f => f.properties.k === i).length) })),
    { only: s.only, pick: only => ctx.set({ only }), hint: 'Click one to see it alone. City parks, run by NYC Parks, are on the map “Can I walk to a park?”' })],
  chart: (ctx, d) => bars('Year each Park Service site was made national', d.units.features.map(f => f.properties).filter(u => UNITS[u.code]).sort((a, b) => UNITS[a.code].since - UNITS[b.code].since)
    .map(u => ({ label: short(u.name), value: UNITS[u.code].since - 1900, color: color(ctx.theme, u.k) })), v => String(1900 + v)),
  table: (ctx, d) => ({ title: 'National and state parks', columns: [{ key: 'name', label: 'Site' }, { key: 'who', label: 'Run by' }, { key: 'type', label: 'Kind' }, { key: 'acres', label: 'Acres', fmt: fmt.int }],
    rows: d.units.features.map(f => ({ name: f.properties.name, who: WHO[f.properties.k], type: f.properties.type.replace(/s$/, ''), acres: f.properties.acres })) }),
  views: [
    { label: 'Lower Manhattan', text: 'Castle Clinton, Federal Hall, and the African Burial Ground lie within a mile of one another, with the Statue of Liberty and Governors Island across the water.', camera: { center: [-74.02, 40.698], zoom: 12.6 }, state: { only: null } },
    { label: 'Jamaica Bay', text: 'The heart of Gateway: a wildlife refuge in the middle of the city, where hundreds of kinds of birds stop on their migrations. On its north shore, Shirley Chisholm State Park sits on two old landfills.', camera: { center: [-73.86, 40.615], zoom: 11.2 }, state: { only: null } },
    { label: 'The waterfront', text: 'Most of the state’s parks in the city line the rivers: Hudson River Park along Manhattan’s west side, Gantry Plaza and Marsha P. Johnson on the East River, Riverbank in Harlem.', camera: { center: [-73.975, 40.77], zoom: 11.6 }, state: { only: 1 } },
    { label: 'Upper Manhattan', text: 'Grant’s Tomb, on Riverside Drive, and Hamilton Grange, in St. Nicholas Park, are about a mile apart.', camera: { center: [-73.955, 40.818], zoom: 13.6 }, state: { only: null } },
    { label: 'Staten Island', text: 'Fort Wadsworth guards the Narrows under the Verrazzano Bridge. Great Kills Park and Miller Field line the shore to the south.', camera: { center: [-74.09, 40.575], zoom: 11.6 }, state: { only: null } },
  ],
  read: 'Each colored area is a park run by the National Park Service or by New York State. Small sites also get a dot until you zoom in. Click a site for what it protects, or search for an address to find the closest.',
  caveats: [
    'The outline of each site is the Park Service’s legal boundary. Gateway’s takes in the water of Jamaica Bay as well as the land around it.',
    'The Statue of Liberty’s boundary includes Ellis Island, much of which lies in New Jersey.',
    'Some places use the Park Service’s name but are run by others, such as the Lower East Side Tenement Museum, an affiliated site. Saint Paul’s Church, a Park Service site, is just over the city line in Mount Vernon. Neither is shown.',
    'Gateway’s Sandy Hook unit, in New Jersey, is left off.',
    'The Park Service’s file draws a third piece of Hamilton Grange, on a state-owned lot at West 130th Street with no tie to the house. It is left off as an error.',
    'State park outlines are from the state parks office’s boundary file and may lag behind the newest parks or renamings. Hudson River Park’s outline includes the water between its piers.',
  ],
  sources: s => [
    { name: 'Land Resources Division boundaries, National Park Service', url: 'https://www.nps.gov/subjects/gisandmapping/', when: `December 2026. ${fmt.int(s.parks_federal.units.length)} sites in the city` },
    { name: 'Gateway place names, located with the City’s address search (GeoSearch)', url: 'https://geosearch.planninglabs.nyc/' },
    { name: 'Each site’s page, National Park Service', url: 'https://www.nps.gov/state/ny/' },
    { name: 'State park boundaries, Office of Parks, Recreation and Historic Preservation, as served by the Department of Environmental Conservation', url: 'https://gisservices.dec.ny.gov/arcgis/rest/services/hvnrm/hvnrm_scenic_and_recreation/MapServer/4', when: `December 2026. ${fmt.int(s.parks_federal.state.length)} parks in the city` },
  ],
};
