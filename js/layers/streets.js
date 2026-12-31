import { categories, noData, ramps } from '../core/colors.js';
import { fmt, metres } from '../core/util.js';
import { keys, ramp } from '../core/legend.js';
import { bars } from '../core/charts.js';

const SHOW = [{ value: 'width', label: 'Street width' }, { value: 'sidewalk', label: 'Sidewalks' }, { value: 'bike', label: 'Bike lanes' }, { value: 'bus', label: 'Bus lanes' }];
const WIDE = [25, 35, 50, 70], WALK = [8, 11, 15, 20];        // feet: class breaks for the roadway and for each sidewalk
const BIKES = ['Kept apart from cars', 'Painted lane', 'Shared with cars'], BIKE_SUB = ['A protected lane or a path away from traffic', 'A painted lane beside traffic', 'A signed route or shared lane markings'];
const BUSES = ['Busway', 'Bus lane at all times', 'Bus lane some hours'], BUS_SUB = ['Most cars and trucks may not drive through', 'For buses at all hours', 'For buses at the hours posted'];
const bikeColors = t => [categories[t][2], categories[t][0], categories[t][1]];
const busColors = t => [4, 3, t === 'dark' ? 2 : 1].map(i => ramps.heat[t][i]);           // ordered: the more a lane is the bus's, the stronger
const wideColors = t => ramps.blue[t].slice(1), walkColors = t => ramps.green[t].slice(1);
const quiet = t => t === 'dark' ? '#5d636b' : '#c2c6cb';
const none = t => categories[t][1];         // no sidewalk found: a warning, so a hue of its own rather than a gray
const step = (v, ticks, colors, none) => ['case', ['<=', v, 0], none, ['step', v, colors[0], ...ticks.flatMap((x, i) => [x, colors[i + 1]])]];
const ft = v => `${fmt.int(v)} ft`;
// Up close, streets and sidewalks are drawn at their true width: feet times pixels per foot at each zoom.
const PX = 2 ** 20 / 389_340;
const scale = (feet, least) => ['interpolate', ['exponential', 2], ['zoom'], 13, least == null ? ['*', feet, PX / 128] : ['max', least, ['*', feet, PX / 128]], 20, ['*', feet, PX]];
const far = (a, b) => ['interpolate', ['linear'], ['zoom'], 9, a, 13, b];
const zooms = d => d.zooms;

export const sides = (l, r) => l && r ? `${ft(l)} and ${ft(r)}` : l || r ? `${ft(l || r)} on one side, none found on the other` : 'None found';

export default {
  id: 'streets', icon: 'road', topic: 'moving',
  question: 'How is my street shared?', form: 'Every street’s width, sidewalks, bike lanes, and bus lanes', placeZoom: 17,
  limits: { minZoom: 9 },       // the street tiles start here: any farther out, as on a phone, the map would be blank
  controls: [{ id: 'show', type: 'segmented', label: 'Show', default: 'width', options: SHOW }],
  load: ctx => ctx.data('streets'),
  guess: (d, s) => { const v = s.streets.road_pct; return { prompt: 'On a typical street, how much of the space between the buildings is roadway, and not sidewalk?', options: ['About a third', 'About half', 'About two thirds', 'Nearly all'], answer: v < 42 ? 0 : v < 57 ? 1 : v < 80 ? 2 : 3 }; },
  finding: (d, { streets: s }) => `The City maps ${fmt.int(s.miles)} miles of streets. Half of that length is ${s.median_width_ft} feet wide or less between the curbs, and the typical sidewalk is ${s.median_sidewalk_ft} feet wide. Where both sides have sidewalks, the roadway takes ${fmt.pct(s.road_pct)} of the space between buildings. ${fmt.pct(s.narrow_pct)} of sidewalk length is narrower than 8 feet, the least space the City makes sidewalk cafés leave for walking on most streets. There are ${fmt.int(s.bike_miles[0])} miles of bike lanes kept apart from cars, ${fmt.int(s.bike_miles[1])} of painted lanes, and ${fmt.int(s.bus_miles.reduce((a, b) => a + b))} of bus lanes.`,
  mount(ctx, d) {
    const [z0, z1] = zooms(d), t = ctx.theme;
    for (const z of [z0, z1]) ctx.tiles(`streets-${z}`, 'streets', z, d.tiles[z]);
    const line = (id, z, kind, paint, extra = {}) => ctx.layer({ id, type: 'line', source: `streets-${z}`, 'source-layer': 'streets', filter: ['==', ['get', 'k'], kind],
      ...(z === z0 ? { maxzoom: z1 } : { minzoom: z1 }), layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint, ...extra });
    const w = ['max', ['get', 'w'], 16];
    line('street-road-far', z0, 0, { 'line-width': far(.35, 1.4) });
    line('street-road', z1, 0, { 'line-width': scale(w, 1) });
    // Each sidewalk sits beside the roadway, on its own side: negative offsets go left of the way the street was drawn.
    for (const [id, key, sign] of [['street-walk-l', 'sl', -1], ['street-walk-r', 'sr', 1]])
      line(id, z1, 0, { 'line-width': scale(['get', key], .8), 'line-offset': scale(['*', sign, ['+', ['/', w, 2], ['/', ['get', key], 2]]]) }, { filter: ['all', ['==', ['get', 'k'], 0], ['>', ['get', key], 0]] });
    // Where none was found, a thin line just outside the curb on that side.
    for (const [id, key, sign] of [['street-none-l', 'sl', -1], ['street-none-r', 'sr', 1]])
      line(id, z1, 0, { 'line-width': ['interpolate', ['linear'], ['zoom'], 13, .8, 18, 2.5], 'line-color': none(t), 'line-offset': scale(['*', sign, ['+', ['/', w, 2], 2]]) }, { filter: ['all', ['==', ['get', 'k'], 0], ['==', ['get', key], 0]] });
    line('street-bike-far', z0, 1, { 'line-width': far(.8, 2), 'line-color': ['match', ['get', 'b'], 1, bikeColors(t)[0], 2, bikeColors(t)[1], bikeColors(t)[2]] });
    line('street-bike', z1, 1, { 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 2, 18, 5], 'line-color': ['match', ['get', 'b'], 1, bikeColors(t)[0], 2, bikeColors(t)[1], bikeColors(t)[2]] });
    line('street-bus-far', z0, 2, { 'line-width': far(1, 2.4), 'line-color': ['match', ['get', 'u'], 1, busColors(t)[0], 2, busColors(t)[1], busColors(t)[2]] });
    line('street-bus', z1, 2, { 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 2.4, 18, 6], 'line-color': ['match', ['get', 'u'], 1, busColors(t)[0], 2, busColors(t)[1], busColors(t)[2]] });
    ctx.hover(['street-bus', 'street-bike', 'street-walk-l', 'street-walk-r', 'street-road'], f => {
      const p = f.properties;
      if (p.k === 1) return { title: p.n || 'Bike route', sub: `${BIKES[p.b - 1]}: ${BIKE_SUB[p.b - 1].toLowerCase()}.` };
      if (p.k === 2) return { title: p.n || 'Bus lane', sub: `${BUSES[p.u - 1]}. ${p.h}.` };
      const lanes = [p.tl && `${p.tl} travel ${p.tl === 1 ? 'lane' : 'lanes'}`, p.pl && `${p.pl} parking ${p.pl === 1 ? 'lane' : 'lanes'}`].filter(Boolean).join(', ');
      return { title: p.n || 'Street', sub: `${p.w ? `${ft(p.w)} between the curbs` : 'Width not listed'}${lanes ? `, ${lanes}` : ''}. Sidewalks: ${sides(p.sl, p.sr).replace(/^N/, 'n')}.` };
    });
  },
  update(ctx, d, s) {
    const t = ctx.theme, m = s.show;
    const roadColor = m === 'width' ? step(['get', 'w'], WIDE, wideColors(t), noData[t]) : quiet(t);
    // From afar, sidewalk mode colors each street by its narrower sidewalk, since the two sides are too close to tell apart.
    const narrow = ['case', ['all', ['>', ['get', 'sl'], 0], ['>', ['get', 'sr'], 0]], ['min', ['get', 'sl'], ['get', 'sr']], ['max', ['get', 'sl'], ['get', 'sr']]];
    ctx.paint('street-road-far', { 'line-color': m === 'sidewalk' ? step(narrow, WALK, walkColors(t), none(t)) : roadColor, 'line-opacity': m === 'width' || m === 'sidewalk' ? 1 : .7 });
    ctx.paint('street-road', { 'line-color': roadColor, 'line-opacity': m === 'width' ? .95 : .8 });
    for (const [id, key] of [['street-walk-l', 'sl'], ['street-walk-r', 'sr']]) {
      ctx.paint(id, { 'line-color': step(['get', key], WALK, walkColors(t), none(t)) });
      ctx.map.setLayoutProperty(id, 'visibility', m === 'sidewalk' ? 'visible' : 'none');
    }
    for (const id of ['street-none-l', 'street-none-r']) ctx.map.setLayoutProperty(id, 'visibility', m === 'sidewalk' ? 'visible' : 'none');
    for (const id of ['street-bike-far', 'street-bike']) ctx.map.setLayoutProperty(id, 'visibility', m === 'bike' ? 'visible' : 'none');
    for (const id of ['street-bus-far', 'street-bus']) ctx.map.setLayoutProperty(id, 'visibility', m === 'bus' ? 'visible' : 'none');
  },
  answer(ctx, d, place, s) {
    const [x0, y0] = d.origin, at = r => [x0 + r[0] / 1e5, y0 + r[1] / 1e5];
    const closest = rows => rows.reduce((best, r) => { const m = metres(place.ll, at(r)); return m < best.m ? { r, m } : best; }, { r: null, m: Infinity });
    const { r: st } = closest(d.streets), name = d.words[st[2]];
    const lanes = [st[6] && `${st[6]} travel ${st[6] === 1 ? 'lane' : 'lanes'}`, st[7] && `${st[7]} parking ${st[7] === 1 ? 'lane' : 'lanes'}`].filter(Boolean).join(' and ');
    const bike = closest(d.bikes), bus = closest(d.buses), apart = closest(d.bikes.filter(r => r[2] === 1));
    const list = [['Between the curbs', st[3] ? ft(st[3]) : 'Not listed'], ['Sidewalks', sides(st[4], st[5])],
      ['Closest bike route', `${BIKES[bike.r[2] - 1].toLowerCase()}, ${fmt.miles(bike.m)}`], ...(bike.r[2] === 1 ? [] : [['Closest bike lane kept apart from cars', fmt.miles(apart.m)]]),
      ['Closest bus lane', `${d.words[bus.r[3]]}, ${fmt.miles(bus.m)}`]];
    return { headline: name || 'The closest street', text: `The closest street segment${lanes ? ` has ${lanes}` : ''}.${s.show === 'bus' && bus.m < 300 ? ` The bus lane on ${d.words[bus.r[3]]} runs ${bus.r[4].replace(/^At/, 'at')}.` : ''}`, list: list.map(([a, b]) => [a, b.replace(/ (mi|ft)$/, '\u00a0$1')]) };
  },
  legend: (ctx, d, s) => {
    const t = ctx.theme, S = ctx.summary.streets;
    if (s.show === 'width') return [ramp('Width between the curbs, in feet', wideColors(t), WIDE), keys(null, [{ label: 'Width not listed', color: noData[t] }], { hint: 'Zoom in to see each street drawn at its true width.' })];
    if (s.show === 'sidewalk') return [ramp('Sidewalk width, in feet', walkColors(t), WALK), keys(null, [{ label: 'No sidewalk found', color: none(t) }], { hint: 'Zoom in to see the sidewalk on each side of the street at its true width, beside the roadway in gray. From afar, each street shows its narrower sidewalk.' })];
    if (s.show === 'bike') return [keys('Bike routes', BIKES.map((label, i) => ({ label, color: bikeColors(t)[i], n: `${fmt.int(S.bike_miles[i])} mi` })), { hint: 'Miles of street with each kind of route, counting a street once even if it has a lane each way.' })];
    return [keys('Bus lanes', BUSES.map((label, i) => ({ label, color: busColors(t)[i], n: `${fmt.int(S.bus_miles[i])} mi` })), { hint: 'Hover over a lane to see its hours. Lanes on each side of a street are counted separately.' })];
  },
  chart: (ctx, d, s) => {
    const S = ctx.summary.streets, t = ctx.theme;
    if (s.show === 'bike') return bars('Miles of street with a bike route, by kind', BIKES.map((label, i) => ({ label, value: S.bike_miles[i], color: bikeColors(t)[i] })), fmt.int);
    if (s.show === 'bus') return bars('Miles of bus lane, by kind', BUSES.map((label, i) => ({ label, value: S.bus_miles[i], color: busColors(t)[i] })), fmt.int);
    return bars('Space between the buildings, on streets with sidewalks on both sides', [{ still: true, label: 'Roadway', value: S.road_pct, color: wideColors(t)[3] }, { still: true, label: 'Sidewalks', value: 100 - S.road_pct, color: walkColors(t)[3] }], fmt.pct);
  },
  views: [
    { label: 'Fifth Avenue, Midtown', text: 'Some of the widest sidewalks in the city, about 20 feet on each side, beside a roadway about 55 feet across.', camera: { center: [-73.9765, 40.7585], zoom: 16.6 }, state: { show: 'sidewalk' } },
    { label: 'Chinatown', text: 'Busy blocks where sidewalks carry a lot of people. They are not unusually narrow: about a third of their length is under 10 feet wide, compared with about four in ten feet citywide.', camera: { center: [-73.998, 40.7155], zoom: 16.6 }, state: { show: 'sidewalk' } },
    { label: 'Queens Boulevard', text: 'A main road about 60 feet across, with a service road about 30 feet across on each side. Each is drawn as its own street.', camera: { center: [-73.8725, 40.7355], zoom: 15.6 }, state: { show: 'width' } },
    { label: 'Todt Hill, Staten Island', text: 'Winding streets on the hill. Nearly a third of them have no sidewalk on either side.', camera: { center: [-74.1283, 40.5897], zoom: 14.8 }, state: { show: 'sidewalk' } },
    { label: 'Bike lanes across Manhattan', text: 'Protected lanes run up and down most of the island’s avenues, and painted lanes cross it.', camera: { center: [-73.975, 40.765], zoom: 12.4 }, state: { show: 'bike' } },
    { label: 'The 14th Street busway', text: 'Between Third and Ninth Avenues, most cars may not drive through, so buses move faster.', camera: { center: [-73.991, 40.7365], zoom: 14.6 }, state: { show: 'bus' } },
  ],
  read: 'Choose what to show. Street width colors each street by the distance between its curbs. Sidewalks colors the sidewalk on each side. Bike lanes and bus lanes show where each kind runs. Zoom in to see streets and sidewalks drawn at their true width.',
  caveats: ['Street widths come from the City’s street map, which gives one width for each block. Widths change along a block, at bus stops, and at corners.',
    'Sidewalk widths were measured for this map, not by the City. At three points along each block, a line was drawn out from the middle of the street to the sidewalk outline traced from aerial photos, and the middle measurement was kept. Trees, poles, stairs, and café seating that narrow the clear path are not subtracted.',
    'No sidewalk found can mean there is none, or that the outline was missed or ends at a plaza or median. The sidewalk outlines were last traced in 2022.',
    'Bike routes include paths in parks and along the water. A route marked shared has no lane of its own.',
    'Bus lane hours are as the City lists them. Some lanes are watched by cameras on buses, and others are not.'],
  sources: s => [{ name: 'Centerline (CSCL), Office of Technology and Innovation', url: 'https://data.cityofnewyork.us/d/inkn-q76z', when: `December 2026. ${fmt.int(s.streets.segments)} street segments` },
    { name: 'NYC Planimetric Database: Sidewalk, Office of Technology and Innovation', url: 'https://data.cityofnewyork.us/d/52n9-sdep', when: 'Traced from 2022 aerial photos' },
    { name: 'New York City Bike Routes, Department of Transportation', url: 'https://data.cityofnewyork.us/d/mzxg-pwib', when: 'July 2026' },
    { name: 'Bus Lanes, Local Streets, Department of Transportation', url: 'https://data.cityofnewyork.us/d/ycrg-ses3', when: 'April 2026' }],
};
