import { categories } from '../core/colors.js';
import { contains, fmt, metres } from '../core/util.js';
import { keys } from '../core/legend.js';
import { bars } from '../core/charts.js';

const COLOR = { electric: 1, gas: 3, steam: 2, water: 0 };
const color = (t, k) => categories[t][COLOR[k]];
const FUEL = { gas: 'Runs on natural gas', oil: 'Burns oil', solar: 'Solar panels', batteries: 'Batteries, which store power made elsewhere' };
const WATER = {
  hillview: 'All the water from the Catskill and Delaware systems pauses here, just over the city line in Yonkers, before it drops into the city’s tunnels.',
  jerome: 'Holds water from the Croton system, the oldest of the three.',
  croton: 'Filters water from the Croton system, in a plant built under Van Cortlandt Park.',
  uv: 'Treats Catskill and Delaware water with ultraviolet light. That water is clean enough that it does not have to be filtered.',
};
const TUNNEL = {
  'City Tunnel 1': 'In service since 1917.', 'City Tunnel 2': 'In service since 1936.',
  'City Tunnel 3': 'Begun in 1970 so the two older tunnels could be shut for repair. Its Manhattan section opened in 2013. The part for Brooklyn and Queens is not finished.',
};
const NEWTOWN = 'Sewage and food scraps give off gas here. Since 2023 it has been cleaned and piped into the neighborhood’s gas mains.';
const layersOf = {
  electric: ['ut-area-electric', 'ut-over', 'ut-under', 'ut-subs', 'ut-plants'], gas: ['ut-area-gas', 'ut-pipes', 'ut-newtown'],
  steam: ['ut-users', 'ut-steam'], water: ['ut-reservoirs', 'ut-tunnels', 'ut-water'],
};
const dots = (items, props) => ({ type: 'FeatureCollection', features: items.map((x, i) => ({ type: 'Feature', properties: { i, ...props?.(x) }, geometry: { type: 'Point', coordinates: x.ll } })) });

export default {
  id: 'utilities', icon: 'plug', topic: 'services',
  question: 'Where do my power, gas, steam, and water come from?', form: 'Power plants, pipelines, steam, and water tunnels', placeZoom: 13,
  limits: { bounds: [[-77, 39.6], [-71.8, 43]], minZoom: 6.5 },       // the reservoirs lie far upstate
  controls: [{ id: 'show', type: 'select', label: 'Show', default: 'all', options: [{ value: 'all', label: 'All four' }, { value: 'electric', label: 'Electricity' }, { value: 'gas', label: 'Gas' }, { value: 'steam', label: 'Steam' }, { value: 'water', label: 'Water' }] }],
  load: ctx => ctx.data('utilities'),
  guess: (d, s) => ({ prompt: 'How much of the generating capacity of the power plants inside the city burns gas or oil?', min: 0, max: 100, step: 5, start: 50, answer: Math.round(s.utilities.gas_oil_pct / 5) * 5, close: 5, fmt: v => v === 100 ? 'Nearly 100%' : `${v}%` }),
  finding: (d, { utilities: u }) => `Power plants inside the city can make about ${fmt.int(Math.round(u.mw / 100) * 100)} megawatts, nearly all of it by burning gas or oil, and ${fmt.pct(u.queens_pct)} of it on a short stretch of the Queens waterfront. The gas arrives by pipeline from other states. Water comes from ${fmt.int(u.reservoirs)} reservoirs as far as 125 miles away, almost all of it flowing downhill. Steam is made and used only here: it heats large buildings in Manhattan below 96th Street.`,
  mount(ctx, d) {
    const t = ctx.theme, dark = t === 'dark', edge = dark ? '#16181b' : '#fff';
    const z = (a, b, c) => ['interpolate', ['linear'], ['zoom'], 9, a, 12, b, 16, c];
    for (const k of ['electric', 'gas']) {
      ctx.geojson(`ut-area-${k}`, d[k]);
      ctx.layer({ id: `ut-area-${k}`, type: 'fill', source: `ut-area-${k}`, paint: { 'fill-color': color(t, k), 'fill-opacity': ['match', ['get', 'name'], 'Con Edison', .1, .3] } }, 'roads');
    }
    ctx.geojson('ut-reservoirs', d.reservoirs);
    ctx.layer({ id: 'ut-reservoirs', type: 'fill', source: 'ut-reservoirs', paint: { 'fill-color': color(t, 'water'), 'fill-outline-color': color(t, 'water') } });
    ctx.geojson('ut-users', dots(d.users));
    ctx.layer({ id: 'ut-users', type: 'circle', source: 'ut-users', paint: { 'circle-color': color(t, 'steam'), 'circle-opacity': .65, 'circle-radius': z(1, 2.2, 6) } });
    ctx.geojson('ut-tunnels', d.tunnels);
    ctx.layer({ id: 'ut-tunnels', type: 'line', source: 'ut-tunnels', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color(t, 'water'), 'line-width': z(2.5, 4, 7), 'line-opacity': .8 } });
    ctx.geojson('ut-pipes', d.pipes);
    ctx.layer({ id: 'ut-pipes', type: 'line', source: 'ut-pipes', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color(t, 'gas'), 'line-width': ['match', ['get', 'inter'], 1, 3.5, 1.6] } });
    ctx.geojson('ut-lines', d.lines);
    ctx.layer({ id: 'ut-under', type: 'line', source: 'ut-lines', filter: ['==', ['get', 'under'], 1], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color(t, 'electric'), 'line-width': z(1.2, 2, 4) } });
    ctx.layer({ id: 'ut-over', type: 'line', source: 'ut-lines', filter: ['==', ['get', 'under'], 0], paint: { 'line-color': color(t, 'electric'), 'line-width': z(1.2, 2, 4), 'line-dasharray': [2, 1.5] } });
    ctx.geojson('ut-subs', dots(d.subs));
    ctx.layer({ id: 'ut-subs', type: 'circle', source: 'ut-subs', paint: { 'circle-color': edge, 'circle-stroke-color': color(t, 'electric'), 'circle-stroke-width': z(1.2, 2, 3), 'circle-radius': z(1.6, 3, 6) } });
    // Area in proportion to output, with a floor so the small ones can be seen and clicked
    const r = k => ['max', 2 * Math.max(1, k), ['*', .38 * k, ['sqrt', ['get', 'mw']]]];
    ctx.geojson('ut-plants', dots(d.plants, p => ({ mw: p.mw })));
    ctx.layer({ id: 'ut-plants', type: 'circle', source: 'ut-plants', paint: { 'circle-color': color(t, 'electric'), 'circle-opacity': .85, 'circle-stroke-color': edge, 'circle-stroke-width': 1.2, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, r(.8), 14, r(1.6)] } });
    const site = (id, k, items) => {
      ctx.geojson(id, dots(items));
      ctx.layer({ id, type: 'circle', source: id, paint: { 'circle-color': color(t, k), 'circle-radius': z(4.5, 7, 12), 'circle-stroke-color': dark ? '#fff' : '#17181a', 'circle-stroke-width': z(1.2, 2, 3) } });
    };
    site('ut-newtown', 'gas', [{ ll: d.newtown }]); site('ut-steam', 'steam', d.steam); site('ut-water', 'water', d.water);

    ctx.hover(['ut-steam', 'ut-water', 'ut-newtown', 'ut-plants', 'ut-subs', 'ut-users', 'ut-over', 'ut-under', 'ut-pipes', 'ut-tunnels', 'ut-reservoirs', 'ut-area-gas', 'ut-area-electric'], f => {
      const p = f.properties, id = f.layer.id;
      if (id === 'ut-plants') { const x = d.plants[p.i]; return { big: `${fmt.int(x.mw)} megawatts`, title: x.name, sub: `${FUEL[x.fuel] || x.fuel}. The most it can make at once.` }; }
      if (id === 'ut-steam') { const x = d.steam[p.i]; return { title: `${x.name} steam plant`, sub: [x.power ? 'Makes steam, and some electricity' : 'Makes steam', x.contract && 'Sells its steam to Con Edison'].filter(Boolean).join('. ') + '.' }; }
      if (id === 'ut-water') { const x = d.water[p.i]; return { title: x.name, sub: WATER[x.what] }; }
      if (id === 'ut-newtown') return { title: 'Newtown Creek sewage treatment plant', sub: NEWTOWN };
      if (id === 'ut-subs') { const x = d.subs[p.i]; return { title: x.name || 'Substation', sub: `Joins high-voltage lines, here up to ${fmt.int(x.kv)},000 volts, to each other and to the local network.` }; }
      if (id === 'ut-users') { const x = d.users[p.i]; return { title: x.name, sub: `${x.at}. Reported using Con Edison steam in ${ctx.summary.utilities.steam_year}. ${fmt.int(x.sqft)} square feet.` }; }
      if (id === 'ut-over' || id === 'ut-under') return { big: `${fmt.int(p.kv)},000 volts`, title: p.name || 'Transmission line', sub: p.name === 'Champlain Hudson Power Express' ? 'Opened in 2026 to carry hydropower from Quebec, buried or under water the whole way.' : p.under ? 'Underground or under water.' : 'Overhead.' };
      if (id === 'ut-pipes') return { title: p.owner, sub: p.inter ? 'Interstate pipeline, bringing gas from other states.' : 'Large local gas line.' };
      if (id === 'ut-tunnels') return { title: p.name, sub: TUNNEL[p.name] || 'Carries water toward the city. Its path here is simplified.' };
      if (id === 'ut-reservoirs') return { title: p.name, sub: [p.bg && `Holds ${fmt.one(p.bg)} billion gallons`, p.year && `Finished in ${p.year}`, p.west ? 'Catskill and Delaware system' : 'East of the Hudson River'].filter(Boolean).join('. ') + '.' };
      return { title: p.name, sub: id === 'ut-area-gas' ? 'Delivers gas here.' : 'Delivers electricity here.' };
    });
  },
  update(ctx, d, s) {
    for (const [k, ids] of Object.entries(layersOf)) for (const id of ids)
      ctx.map.setLayoutProperty(id, 'visibility', s.show === k || (s.show === 'all' && !id.startsWith('ut-area')) ? 'visible' : 'none');
  },
  answer(ctx, d, place) {
    const who = fc => fc.features.find(f => contains(f.geometry, place.ll))?.properties.name;
    const near = xs => xs.map(x => [metres(place.ll, x.ll), x]).sort((a, b) => a[0] - b[0])[0];
    const e = who(d.electric), g = who(d.gas), [pm, plant] = near(d.plants.filter(p => p.mw >= 40)), [sm] = near(d.users);
    return {
      headline: !e && !g ? 'No utility is mapped at this spot' : e && e === g ? `${e} delivers both electricity and gas here` : [e && `${e} delivers electricity here`, g && `${g} delivers gas`].filter(Boolean).join(', and '),
      text: 'If you smell gas, leave first, then call 911 from outside.',
      list: [['Electricity', e || 'Not mapped'], ['Gas', g || 'Not mapped'],
        ['Steam', sm < 150 ? 'Used by a building on or near this block' : `Closest building using it: ${fmt.miles(sm)}`],
        ['Water', 'City water, from reservoirs upstate'],
        ['Closest large power plant', `${plant.name}, ${fmt.miles(pm)}`]],
    };
  },
  legend(ctx, d, s) {
    const t = ctx.theme, c = k => color(t, k), n = x => fmt.int(x.length), all = s.show === 'all';
    const rows = {
      electric: [{ label: 'Power plants, larger if they can make more', color: c('electric'), shape: 'dot', n: n(d.plants) }, { label: 'High-voltage lines (dashed: overhead)', color: c('electric'), shape: 'line' }, { label: 'Large substations', color: c('electric'), shape: 'ring', n: n(d.subs) }],
      gas: [{ label: 'Gas pipelines (thick: from other states)', color: c('gas'), shape: 'line' }, { label: 'Gas made from sewage', color: c('gas'), shape: 'dot', n: '1' }],
      steam: [{ label: 'Steam plants', color: c('steam'), shape: 'dot', n: n(d.steam) }, { label: 'Small dots: large buildings that use steam', color: c('steam'), shape: 'dot', n: n(d.users) }],
      water: [{ label: 'Aqueducts and water tunnels', color: c('water'), shape: 'line' }, { label: 'Treatment and holding sites', color: c('water'), shape: 'dot', n: n(d.water) }, { label: 'Reservoirs and lakes, upstate', color: c('water'), n: n(d.reservoirs.features) }],
    };
    const hint = { all: 'Pick one system above to see more about it.', electric: 'The strongly tinted area is the Rockaways, served by PSEG Long Island. Con Edison serves the rest.', gas: 'National Grid serves the strongly tinted area. Con Edison serves the faintly tinted one.', steam: 'Steam mains are not published. The buildings show roughly where they run.', water: 'Zoom out to follow the water to the Catskills.' }[s.show];
    return keys(null, all ? Object.values(rows).flat() : rows[s.show], { hint });
  },
  chart(ctx, d, s) {
    const t = ctx.theme;
    if (s.show === 'gas') return null;
    if (s.show === 'steam') return bars('Largest buildings and complexes using steam, millions of square feet', d.users.slice(0, 8).map(u => ({ ll: u.ll, label: u.name.replace(/ \(.*$/, ''), value: u.sqft / 1e6, color: color(t, 'steam') })), fmt.one);
    if (s.show === 'water') return bars('Largest reservoirs, billions of gallons', d.reservoirs.features.map(f => ({ ...f.properties, view: { center: firstPoint(f.geometry), zoom: 10.5 } })).filter(r => r.bg).sort((a, b) => b.bg - a.bg).slice(0, 8).map(r => ({ view: r.view, label: r.name.replace(' Reservoir', ''), value: r.bg, color: color(t, 'water') })), fmt.int);
    return bars('Largest power plants, megawatts', d.plants.slice(0, 10).map(p => ({ ll: p.ll, label: p.name.replace(/ (Generating Station|Gas Turbines Generating|Cogeneration)$/, ''), value: p.mw, color: color(t, 'electric') })), fmt.int);
  },
  table: (ctx, d) => ({ title: 'Power plants in the city', columns: [{ key: 'name', label: 'Plant' }, { key: 'fuel', label: 'Main fuel' }, { key: 'mw', label: 'Megawatts', fmt: fmt.one }],
    rows: d.plants.map(p => ({ ll: p.ll, name: p.name, fuel: p.fuel === 'gas' ? 'Natural gas' : p.fuel[0].toUpperCase() + p.fuel.slice(1), mw: p.mw })) }),
  views: [
    { label: 'Queens waterfront', text: 'Ravenswood and the plants at Astoria make up more than half of the city’s generating capacity. The new line from Quebec comes ashore at Astoria too.', camera: { center: [-73.925, 40.773], zoom: 12.2 }, state: { show: 'electric' } },
    { label: 'Steam in Manhattan', text: 'Six plants feed pipes under the streets below 96th Street. The Empire State Building, Rockefeller Center, and Stuyvesant Town all report using the steam.', camera: { center: [-73.98, 40.745], zoom: 12 }, state: { show: 'steam' } },
    { label: 'Gas across the harbor', text: 'Interstate pipelines cross from New Jersey, and under the ocean to the Rockaways. National Grid’s large lines carry the gas on through Brooklyn, Queens, and Staten Island.', camera: { center: [-73.98, 40.62], zoom: 9.8 }, state: { show: 'gas' } },
    { label: 'Water from the Catskills', text: 'Aqueducts carry water from reservoirs west of the Hudson, under the river, to Kensico and Hillview, and then into three deep tunnels under the city.', camera: { center: [-74.4, 41.35], zoom: 7 }, state: { show: 'water' } },
    { label: 'Water tunnels', text: 'Tunnels 1 and 2 have carried the city’s water since 1917 and 1936. Tunnel 3 was built so they could one day be shut and repaired.', camera: { center: [-73.95, 40.78], zoom: 10.4 }, state: { show: 'water' } },
  ],
  read: 'Each color is one system. Filled dots are where power, steam, or gas is made or water is treated, and lines are the large routes that carry it. Pick one system to see who delivers it. Search for an address to see who serves it.',
  caveats: [
    'The pipes and wires under each street are not here: the utilities do not publish them. This map shows only the large routes, from public sources.',
    'Lines are for learning, not digging. Some are drawn by volunteers, and the gas and water routes are simplified and can be off by blocks. Call 811 before you dig.',
    'Con Edison’s own large gas lines, in Manhattan, the Bronx, and northern Queens, are missing from the federal file.',
    'Power plants are those that can make at least about one megawatt, as of February 2025. They include hospital backup generators, but not rooftop solar on homes. Capacity is the most a plant can make, not what it makes in a year.',
    'Steam dots are only large buildings that must report their energy use. A few with implausible figures, or with steam plants of their own, are left out.',
    'Service areas were drawn in 2014 and 2016. Near a border, check your bill.',
  ],
  sources: s => [
    { name: 'Power plants and gas pipelines, U.S. Energy Information Administration', url: 'https://atlas.eia.gov/', when: 'Plants as of February 2025' },
    { name: 'High-voltage lines, substations, and water sites, © OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright', when: 'December 2026. Open Database License' },
    { name: 'Gas service territories, New York State', url: 'https://data.ny.gov/d/i7nm-ih89', when: '2014' },
    { name: 'Electric service territories, New York State', url: 'https://data.ny.gov/d/awza-4vgu', when: '2016' },
    { name: 'Steam use, Local Law 84 energy disclosure', url: 'https://data.cityofnewyork.us/d/5zyy-y8am', when: `Calendar year ${s.utilities.steam_year}` },
    { name: 'Steam system, Con Edison', url: 'https://www.coned.com/en/about-us/how-we-source-our-energy/steam' },
    { name: 'Aqueducts, tunnels, and reservoirs, New York State Department of State for NYC H2O', url: 'https://services9.arcgis.com/jzHsRPm3d1aMJuBp/ArcGIS/rest/services/NYC_H2O_WaterSystemMap3/FeatureServer' },
    { name: 'Water supply, Department of Environmental Protection', url: 'https://www.nyc.gov/site/dep/water/water-supply.page' },
    { name: 'Newtown Creek gas project, Department of Environmental Protection', url: 'https://www.nyc.gov/site/dep/news/23-026/dep-epa-national-grid-celebrate-innovative-project-converts-wastewater-renewable', when: 'June 2023' },
    { name: 'Champlain Hudson Power Express', url: 'https://chpexpress.com/news/', when: '2026' },
  ],
};
const firstPoint = g => { let c = g.coordinates; while (typeof c[0] !== 'number') c = c[0]; return c; };
