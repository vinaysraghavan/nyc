import { other, ramps } from '../core/colors.js';
import { contains, fmt, h } from '../core/util.js';
import { keys, ramp } from '../core/legend.js';
import { bars } from '../core/charts.js';

const EDGE = ['interpolate', ['linear'], ['zoom'], 9, .6, 14, 2];                  // boundary lines
const M = 3.28084;                              // feet in a metre
// Plain names for the State Museum's codes. Meanings come from the museum's legend and the USGS copies of both maps.
export const surface = {
  t: 'Glacial till, a mix of clay, sand, and boulders left under an ice sheet', og: 'Sand and gravel washed out by melting ice', k: 'Sand and gravel piled up against melting ice', tm: 'Moraine, the ridge of rubble left where the ice sheet stopped', bi: 'Barrier island sand, built by waves', ls: 'Sand from the bed or shore of an ancient lake', ld: 'Gravel and sand from an ancient lake delta', pm: 'Marsh: peat, silt, and sand', af: 'Artificial fill, land made or raised by people', r: 'Bedrock, at or within about three feet of the surface' };
export const bedrock = {
  Om: 'Manhattan Formation, mostly schist', Oht: 'Hartland Formation, schist and gneiss', Ohr: 'Harrison or Ravenswood Gneiss', f: 'Fordham Gneiss, among the oldest rock in the city', y: 'Yonkers Gneiss', Trb: 'Brunswick Formation, red sandstone and mudstone', Trs: 'Stockton Formation, sandstone and red mudstone', Trp: 'Palisades Diabase, once molten rock, about 200 million years old', OCi: 'Inwood Marble', Os: 'Serpentinite', Km: 'Sand and clay from the age of dinosaurs (Magothy and nearby layers)', Kr: 'Sand and clay from the age of dinosaurs (Raritan Formation)', Q: 'Not known. It is buried under glacial deposits' };
// One color and a short name for each type. Related types have related hues. tests/unit.mjs checks that no two look alike, color-blind readers included.
export const kinds = {
  surface: { t: ['Glacial till', '#c1f6d7'], tm: ['Moraine', '#ab55f6'], og: ['Outwash sand and gravel', '#f9a867'], k: ['Kame sand and gravel', '#fc5732'], ls: ['Old lake sand', '#25c9f7'], ld: ['Old lake delta', '#1950b0'], bi: ['Barrier island sand', '#ecec4a'], pm: ['Marsh', '#0a6454'], af: ['Artificial fill', '#8f8790'], r: ['Bedrock at the surface', '#b50616'] },
  watershed: { hudson: ['Hudson River', '#1950b0'], harlem: ['Harlem River', '#ab55f6'], bronx: ['Bronx River', '#c1f6d7'], east: ['East River', '#fc5732'], sound: ['Long Island Sound', '#25c9f7'], upper: ['Upper New York Bay', '#ecec4a'], lower: ['Lower New York Bay', '#f9a867'], kills: ['Arthur Kill and Kill Van Kull', '#8f8790'], jamaica: ['Jamaica Bay', '#0a6454'], ocean: ['Atlantic Ocean', '#b50616'] },
  bedrock: { Om: ['Manhattan Formation (schist)', '#e09ba8'], Oht: ['Hartland Formation (schist)', '#630048'], Ohr: ['Ravenswood Gneiss', '#ffd1eb'], f: ['Fordham Gneiss', '#593996'], y: ['Yonkers Gneiss', '#9999fd'], OCi: ['Inwood Marble', '#3379db'], Os: ['Serpentinite', '#117062'], Trs: ['Stockton sandstone', '#c58120'], Trb: ['Brunswick red sandstone', '#c03c00'], Trp: ['Palisades Diabase', '#563302'], Kr: ['Raritan sand and clay', '#93cc33'], Km: ['Magothy sand and clay', '#f1ea96'], Q: ['Not known, deeply buried', '#80858c'] },
};
const AREAS = Object.keys(kinds);
/** Blues for water. Deeper is darker in both themes. */
const blues = t => t === 'dark' ? ['#8fc0f5', '#5a9eea', '#3579cf', '#2359a6', '#183f7c', '#102a57'] : ramps.blue.light;
const clear = 'rgba(0,0,0,0)';
/** Waters whose names read better without "the". */
const the = n => /^(Long|Jamaica|Newtown|Coney|Spuyten|Wallabout|Bowery|Flushing|Westchester|Eastchester|Little|Gowanus|Raritan|Gravesend|Arthur|Fresh|Kill|Head|Paerdegat|Spring|Hendrix|Bergen|Mill|Gerritsen|Rockaway|Upper|Lower)/.test(n) ? n : `the ${n}`;
/** Flat bands of color with hard edges. Water sits below zero in the tiles, so it stays clear. */
const bands = (edges, c) => ['interpolate', ['linear'], ['elevation'], -5, clear, -.6, clear, -.5, c[0], ...edges.flatMap((e, i) => [e / M - .01, c[i], e / M, c[i + 1]])];

/** The same for depth, which the tiles hold as height below zero. Land is exactly zero there, so it stays clear. */
const depths = (edges, c) => ['interpolate', ['linear'], ['elevation'], ...[...edges].reverse().flatMap((e, i) => { const k = edges.length - i; return [-e / M - .01, c[k], -e / M, c[k - 1]]; }), -.3, c[0], -.25, clear, 0, clear];

export default {
  id: 'land', icon: 'mountain', topic: 'environment',
  question: 'What is the ground beneath me?', form: 'Elevation, water depth, watersheds, and geology', placeZoom: 13.5,
  controls: [
    { id: 'show', type: 'segmented', label: 'Color by', default: 'height', options: [{ value: 'height', label: 'Elevation' }, { value: 'watershed', label: 'Watershed' }, { value: 'surface', label: 'Surface' }, { value: 'bedrock', label: 'Bedrock' }] },
    { id: 'lines', type: 'toggle', label: 'Show lines of equal height or depth, every 20 feet', default: true },
    { id: 'tilt', type: 'range', label: '3D hills:', min: 0, max: 10, step: 1, default: 0, fmt: v => v === 0 ? 'flat' : v === 1 ? 'real height' : `${v} times real height` },
    { id: 'only', type: 'hidden', default: null },
  ],
  load: async ctx => ({ ...await ctx.data('land'), ...await ctx.data('watersheds'), here: null, deep: null }),
  guess: (d, s) => ({ prompt: 'How high is the highest natural ground in New York City?', min: 50, max: 1000, step: 10, start: 250, close: 50, answer: Math.round(s.land.high_ft / 10) * 10, fmt: v => `${v} feet` }),
  finding: (d, s) => `The highest ground is Todt Hill on Staten Island, about ${fmt.int(Math.round(s.land.high_ft / 10) * 10)} feet above sea level. Most of the city is far lower. Half of its land is below ${s.land.median_ft} feet, and ${fmt.pct(s.land.low_pct)} is below 10. Ice shaped much of it: the last ice sheet stopped here and left the ridge that crosses Staten Island, Brooklyn, and Queens. The deepest water is about ${Math.round(s.land.deep_ft / 10) * 10} feet, in Long Island Sound near City Island.`,
  mount(ctx, d) {
    const dark = ctx.theme === 'dark', ink = dark ? '#fff' : '#17181a', edge = dark ? '#16181b' : '#fff', strong = ['==', ['%', ['get', 'ft'], 100], 0];
    const c = blues(ctx.theme), k = d.depth_edges, of = ['case', ['!', ['has', 'd']], other[ctx.theme], ['step', ['get', 'd'], c[0], ...k.flatMap((e, i) => [e, c[i + 1]])]];
    ctx.heights('land', d.zooms, d.bounds); ctx.heights('depth', d.zooms, d.depth_bounds, 'depth'); ctx.geojson('contours', d.contours); ctx.geojson('depth-lines', d.depth_lines); ctx.geojson('ponds', d.ponds);
    ctx.layer({ id: 'land-height', type: 'color-relief', source: 'land', paint: { 'color-relief-color': bands(d.edges, ramps.amber[ctx.theme]), 'color-relief-opacity': .85 } }, 'roads');
    ctx.layer({ id: 'land-depth', type: 'color-relief', source: 'depth', paint: { 'color-relief-color': depths(k, c), 'color-relief-opacity': .9 } }, 'roads');
    for (const k of AREAS) {
      ctx.geojson(`land-${k}`, d[k]);
      ctx.layer({ id: `land-${k}`, type: 'fill', source: `land-${k}`, layout: { visibility: 'none' }, paint: { 'fill-color': ['match', ['get', 'c'], ...Object.entries(kinds[k]).flatMap(([code, [, c]]) => [code, c]), other[ctx.theme]], 'fill-opacity': .8, 'fill-antialias': false } }, 'roads');
      ctx.layer({ id: `land-${k}-edge`, type: 'line', source: `land-${k}`, layout: { visibility: 'none' }, paint: { 'line-color': edge, 'line-width': EDGE, 'line-opacity': .8 } }, 'roads');
    }
    ctx.layer({ id: 'land-shade', type: 'hillshade', source: 'land', paint: { 'hillshade-exaggeration': .6, 'hillshade-shadow-color': dark ? '#000' : '#4a4038', 'hillshade-highlight-color': dark ? '#8d949c' : '#fff', 'hillshade-accent-color': dark ? '#000' : '#4a4038' } }, 'roads');
    ctx.layer({ id: 'depth-shade', type: 'hillshade', source: 'depth', paint: { 'hillshade-exaggeration': .45, 'hillshade-shadow-color': '#06142b', 'hillshade-highlight-color': '#fff', 'hillshade-accent-color': '#06142b' } }, 'roads');
    ctx.layer({ id: 'ponds', type: 'fill', source: 'ponds', paint: { 'fill-color': of, 'fill-opacity': .95 } }, 'roads');
    ctx.layer({ id: 'contours', type: 'line', source: 'contours', minzoom: 11, paint: { 'line-color': ink, 'line-opacity': ['case', strong, .6, .28], 'line-width': ['interpolate', ['linear'], ['zoom'], 11, ['case', strong, .7, .3], 16, ['case', strong, 2, 1]] } }, 'roads');
    ctx.layer({ id: 'contours-name', type: 'symbol', source: 'contours', minzoom: 13, layout: { 'symbol-placement': 'line', 'symbol-spacing': 320, 'text-field': ['concat', ['to-string', ['get', 'ft']], ' ft'], 'text-font': ['Noto Sans Bold'], 'text-size': 11 }, paint: { 'text-color': ink, 'text-halo-color': edge, 'text-halo-width': 1.6 } }, 'top');
    ctx.layer({ id: 'depth-lines', type: 'line', source: 'depth-lines', minzoom: 11, paint: { 'line-color': '#fff', 'line-opacity': .55, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, .5, 16, 1.4] } }, 'roads');
    ctx.layer({ id: 'depth-name', type: 'symbol', source: 'depth-lines', minzoom: 12, layout: { 'symbol-placement': 'line', 'symbol-spacing': 320, 'text-field': ['concat', ['to-string', ['get', 'ft']], ' ft deep'], 'text-font': ['Noto Sans Bold'], 'text-size': 11 }, paint: { 'text-color': '#fff', 'text-halo-color': '#0e3d7e', 'text-halo-width': 1.4 } }, 'top');
    ctx.hover(['ponds'], f => ({ big: f.properties.s || 'Depth not published', title: f.properties.n || 'Pond' }), 0);
    ctx.hover(['land-surface', 'land-bedrock'], f => { const k = f.layer.id.slice(5); return { title: (k === 'surface' ? surface : bedrock)[f.properties.c], sub: k === 'surface' ? 'At the surface' : 'Under the surface' }; }, 0);
    ctx.hover(['land-watershed'], f => { const { c, n } = f.properties, [to] = kinds.watershed[c]; return { title: `Rain here runs toward ${the(to)}`, sub: n === to ? '' : `By way of ${the(n)}` }; }, 0);
    this.tilted = 0; ctx.onDispose(() => this.tilted && ctx.map.jumpTo({ pitch: 0 }));
  },
  update(ctx, d, s) {
    const see = (id, v) => ctx.map.setLayoutProperty(id, 'visibility', v ? 'visible' : 'none');
    const high = s.show === 'height'; for (const id of ['land-height', 'land-depth', 'depth-shade', 'ponds']) see(id, high);
    for (const id of ['depth-lines', 'depth-name']) see(id, high && s.lines); for (const k of AREAS) { see(`land-${k}`, s.show === k); see(`land-${k}-edge`, s.show === k); }
    for (const id of ['contours', 'contours-name']) see(id, s.lines);
    for (const k of AREAS) for (const id of [`land-${k}`, `land-${k}-edge`]) ctx.map.setFilter(id, s.only == null || s.show !== k ? null : ['==', ['get', 'g'], s.only]);
    if (s.tilt !== this.tilted) {
      const turned = !s.tilt !== !this.tilted;            // lean the view only when 3D starts or stops, so dragging the slider keeps the reader's angle
      this.tilted = s.tilt; ctx.map.setTerrain(s.tilt ? { source: 'land-3d', exaggeration: s.tilt } : null);
      if (turned) ctx.map.easeTo({ pitch: s.tilt ? 60 : 0, duration: 800 });
    }
  },
  onPlace(ctx, d, place) {
    d.here = d.deep = null; d.asked = place; if (!place) return;
    const read = folder => ctx.heightAt(place.ll, d.zooms[1], folder).catch(() => null);
    Promise.all([read('land'), read('depth')]).then(([here, deep]) => { if (ctx.alive && d.asked === place) { Object.assign(d, { here, deep }); ctx.updatePlace(); } });
  },
  answer(ctx, d, place) {
    const at = k => d[k].features.find(f => contains(f.geometry, place.ll))?.properties.c, a = at('surface'), b = at('bedrock'), ft = d.here, pond = d.ponds.features.find(f => contains(f.geometry, place.ll))?.properties;
    const shed = d.watershed.features.find(f => contains(f.geometry, place.ll))?.properties, to = shed && kinds.watershed[shed.c][0];
    const ground = [shed && ['Rain runs toward', shed.n === to ? to : `${to}, by way of ${the(shed.n)}`], a && ['On the surface', surface[a]], b && ['Bedrock', bedrock[b]]].filter(Boolean);
    if (pond) return { headline: pond.s || 'Depth not published', text: `${pond.n || 'This pond'}. ${pond.s ? 'This is one figure for the whole lake. No map of its floor is used here.' : 'No official figure turned up for this water.'}`, list: ground };
    if (d.deep != null) return { headline: d.deep < 5 ? 'Less than 5 feet deep' : `About ${fmt.int(Math.round(d.deep / 5) * 5)} feet deep`, text: 'Measured from about the middle of the tide. High tide adds two to four feet, and low tide takes away as much.', list: ground };
    if (!ground.length) return null;
    const n = ft == null ? null : ft < 10 ? Math.round(ft) : Math.round(ft / 5) * 5;
    return { headline: n == null ? 'The ground here' : n < 1 ? 'About at sea level' : `About ${fmt.int(n)} ${n === 1 ? 'foot' : 'feet'} above sea level`, text: n != null && n < 10 ? 'Low ground like this is more exposed to coastal flooding. See the evacuation map for your zone.' : '',
      list: ground };
  },
  legend(ctx, d, s) {
    const t = ctx.theme;
    if (s.show === 'height') return [ramp('Feet above sea level', ramps.amber[t], d.edges.map(String)), ramp('Feet of water', blues(t), d.depth_edges.map(String)), keys(null, [{ label: 'Lake or pond, depth not published', color: other[t] }]), h('p', { class: 'hint' }, 'Shading shows slopes, as if lit from the northwest.')];
    const pct = d[`${s.show}_pct`];
    if (s.show === 'watershed') return keys('Where rain runs, downhill over the ground', Object.values(kinds.watershed).map(([label, color], i) => ({ label, color, n: pct[i] < 1 ? 'under 1%' : fmt.pct(pct[i]) })), { only: s.only, pick: only => ctx.set({ only }), hint: 'Click one to see it alone. Thin lines divide the creeks and bays within each. Point at the map for their names. Numbers are shares of the city’s land.' });
    return keys(s.show === 'surface' ? 'What lies on the surface' : 'What lies beneath', Object.values(kinds[s.show]).map(([label, color], i) => ({ label, color, n: pct[i] < 1 ? 'under 1%' : fmt.pct(pct[i]) })), { only: s.only, pick: only => ctx.set({ only }), hint: 'Click a kind to see it alone. Point at the map for a fuller description. Numbers are shares of the city’s land.' });
  },
  chart(ctx, d, s) {
    if (s.show !== 'height') return null;
    const e = d.edges; return bars('Share of the city’s land, by height', d.shares.map((value, i) => ({ value, label: i === 0 ? `Below ${e[0]} feet` : i === e.length ? `${e.at(-1)} feet and up` : `${e[i - 1]} to ${e[i]} feet`, color: ramps.amber[ctx.theme][i] })), fmt.pct);
  },
  views: [
    { label: 'The Narrows and the harbor', text: 'A deep channel runs under the Verrazzano Bridge and out to sea. Dredging keeps it open for large ships.', camera: { center: [-74.04, 40.6], zoom: 11.6 }, state: { show: 'height', only: null } },
    { label: 'Hell Gate and the East River', text: 'A tidal strait with a rough, rocky bed. Depth changes quickly from one block to the next.', camera: { center: [-73.93, 40.785], zoom: 13 }, state: { show: 'height', only: null } },
    { label: 'Todt Hill, Staten Island', text: 'The highest natural ground in the city, on a core of serpentinite rock.', camera: { center: [-74.11, 40.6], zoom: 12.4 }, state: { show: 'height', only: null } },
    { label: 'The divide through Queens', text: 'The ridge the ice left behind splits Brooklyn and Queens. Rain to the north runs toward the East River, and rain to the south toward Jamaica Bay.', camera: { center: [-73.86, 40.7], zoom: 11.4 }, state: { show: 'watershed', only: null } },
    { label: 'The ridges of the Bronx', text: 'Going east from the Hudson, the land drains to the Harlem River, the Bronx River, and Long Island Sound, with ridges in between. The south shore drains to the East River.', camera: { center: [-73.87, 40.865], zoom: 12 }, state: { show: 'watershed', only: null } },
    { label: 'The edge of the ice', text: 'The moraine runs through Brooklyn and Queens. Sunset Park, Green-Wood Cemetery, and Prospect Park all sit on it.', camera: { center: [-73.93, 40.68], zoom: 11.3 }, state: { show: 'surface', only: null } },
    { label: 'Northern Manhattan and the Bronx', text: 'Ridges of schist and gneiss, with valleys where softer marble wore away.', camera: { center: [-73.915, 40.855], zoom: 12.2 }, state: { show: 'bedrock', only: null } },
  ],
  read: 'Elevation shows height above sea level, with buildings taken away, and how deep the water is. Watershed shows which river, bay, or sea rain would reach if it ran downhill over the ground. Surface shows what the top layer of ground is made of. Bedrock shows the rock underneath, or the sand and clay where solid rock is too deep to matter. Lines join places of equal height or depth: where they crowd together, the ground is steep.',
  caveats: ['Watersheds follow the slope of the land, not the pipes. Most rain in the city goes down storm drains, and many pipes cross these lines. In much of the city, the same pipes carry rain and sewage to a treatment plant, and overflow into the nearest water in heavy rain.', 'We worked out the watersheds from ground heights about 40 feet apart. The lines can be off by a block or more, most of all on flat or filled land. Rain that lands in a dip is counted where the dip would spill over.', 'Do not use this map for boating, swimming, or diving. Depths come from surveys of different ages, and dredging, storms, and tides change them.', 'Nobody publishes a map of the city’s lake floors that we could find. Ten lakes show a single figure from an official or research source. The rest are gray.', 'Very shallow water, tidal flats, and small creeks are drawn as under 5 feet. Some were never surveyed closely.', 'The geology was mapped for the whole state. Its borders can be off by several blocks, so do not use it to judge one building site.', 'Small patches of landfill are missing. Much of the waterfront was filled in over the centuries, including parts of Lower Manhattan shown here as natural ground.', 'Height is rounded to about five feet, and does not say whether a place floods. Drains, walls, and storms matter too.', '3D set above real height makes hills look steeper than they are.'],
  sources: () => [{ name: '3D Elevation Program, U.S. Geological Survey', url: 'https://www.usgs.gov/3d-elevation-program', when: 'Ground height without buildings, sampled about every 40 feet' }, { name: 'Coastal elevation and depth models, NOAA National Centers for Environmental Information', url: 'https://www.ncei.noaa.gov/products/coastal-elevation-models', when: 'Harbor, rivers, and sea. Built from surveys of many dates' }, { name: 'Hydrography, City of New York', url: 'https://data.cityofnewyork.us/d/pjs3-c3z5', when: 'Outlines of lakes, ponds, rivers, and bays. The watersheds end at these' }, { name: 'Lake pages, New York State DEC', url: 'https://dec.ny.gov/places/oakland-lake', when: 'Depths of most of the lakes that have one' }, { name: 'Surficial Geologic Map of New York, Lower Hudson Sheet, New York State Museum', url: 'https://www.nysm.nysed.gov/research-collections/geology/gis', when: 'Cadwell and others, 1989' }, { name: 'Geologic Map of New York, Lower Hudson Sheet, New York State Museum', url: 'https://www.nysm.nysed.gov/research-collections/geology/gis', when: 'Fisher, Isachsen, and Rickard, 1970' }],
};
