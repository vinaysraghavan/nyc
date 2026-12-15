import { categories, noData, other, ramps } from '../core/colors.js';
import { contains, fmt, h } from '../core/util.js';
import { keys, ramp } from '../core/legend.js';
import { bars } from '../core/charts.js';

const M = 3.28084, TILT = 3;                    // feet in a metre; how much 3D exaggerates height
// Plain names for the State Museum's codes. Meanings come from the museum's legend and the USGS copies of both maps.
export const surface = { groups: ['Glacial till: clay, sand, and boulders', 'Sand and gravel from melting ice', 'Moraine: ridges left at the ice’s edge', 'Beach, lake, and marsh deposits', 'Artificial fill, added by people', 'Bedrock at or near the surface'],
  t: 'Glacial till, a mix of clay, sand, and boulders left under an ice sheet', og: 'Sand and gravel washed out by melting ice', k: 'Sand and gravel piled up against melting ice', tm: 'Moraine, the ridge of rubble left where the ice sheet stopped', bi: 'Barrier island sand, built by waves', ls: 'Sand from the bed or shore of an ancient lake', ld: 'Gravel and sand from an ancient lake delta', pm: 'Marsh: peat, silt, and sand', af: 'Artificial fill, land made or raised by people', r: 'Bedrock, at or within about three feet of the surface' };
export const bedrock = { groups: ['Schist and gneiss: hard, folded rock', 'Red sandstone, mudstone, and diabase', 'Marble, which wears away faster', 'Serpentinite, a greenish rock', 'No hard rock nearby: layers of sand and clay', 'Not known, buried under glacial deposits'],
  Om: 'Manhattan Formation, mostly schist', Oht: 'Hartland Formation, schist and gneiss', Ohr: 'Harrison or Ravenswood Gneiss', f: 'Fordham Gneiss, among the oldest rock in the city', y: 'Yonkers Gneiss', Trb: 'Brunswick Formation, red sandstone and mudstone', Trs: 'Stockton Formation, sandstone and red mudstone', Trp: 'Palisades Diabase, once molten rock, about 195 million years old', OCi: 'Inwood Marble', Os: 'Serpentinite', Km: 'Sand and clay from the age of dinosaurs (Magothy and nearby layers)', Kr: 'Sand and clay from the age of dinosaurs (Raritan Formation)', Q: 'Not known. It is buried under glacial deposits' };
const colors = (t, show) => { const [blue, orange, green, purple] = categories[t], ink = t === 'dark' ? '#dfe3e8' : '#3a3f45'; return show === 'surface' ? [blue, orange, purple, green, other[t], ink] : [blue, orange, green, purple, noData[t], other[t]]; };
const clear = 'rgba(0,0,0,0)';
/** Flat bands of color with hard edges. Water sits below zero in the tiles, so it stays clear. */
const bands = (edges, c) => ['interpolate', ['linear'], ['elevation'], -5, clear, -.6, clear, -.5, c[0], ...edges.flatMap((e, i) => [e / M - .01, c[i], e / M, c[i + 1]])];

export default {
  id: 'land', bullet: 'V', topic: 'environment',
  question: 'What is the ground beneath me?', form: 'Elevation, hills, surface deposits, and bedrock', placeZoom: 13.5,
  controls: [
    { id: 'show', type: 'segmented', label: 'Color by', default: 'height', options: [{ value: 'height', label: 'Elevation' }, { value: 'surface', label: 'Surface' }, { value: 'bedrock', label: 'Bedrock' }] },
    { id: 'lines', type: 'toggle', label: 'Show lines of equal height, every 20 feet', default: true },
    { id: 'tilt', type: 'toggle', label: `Show hills in 3D, ${TILT} times their real height`, default: false },
    { id: 'only', type: 'hidden', default: null },
  ],
  load: async ctx => ({ ...await ctx.data('land'), here: null }),
  guess: (d, s) => ({ prompt: 'How high is the highest natural ground in New York City?', min: 50, max: 1000, step: 10, start: 250, close: 50, answer: Math.round(s.land.high_ft / 10) * 10, fmt: v => `${v} feet` }),
  finding: (d, s) => `The highest ground is Todt Hill on Staten Island, about ${fmt.int(Math.round(s.land.high_ft / 10) * 10)} feet above sea level. Most of the city is far lower. Half of its land is below ${s.land.median_ft} feet, and ${fmt.pct(s.land.low_pct)} is below 10. Ice shaped much of it: the last ice sheet stopped here and left the ridge that crosses Staten Island, Brooklyn, and Queens.`,
  mount(ctx, d) {
    const dark = ctx.theme === 'dark', ink = dark ? '#fff' : '#17181a', edge = dark ? '#16181b' : '#fff', strong = ['==', ['%', ['get', 'ft'], 100], 0];
    ctx.heights('land', d.zooms, d.bounds); ctx.geojson('contours', d.contours);
    ctx.layer({ id: 'land-height', type: 'color-relief', source: 'land', paint: { 'color-relief-color': bands(d.edges, ramps.amber[ctx.theme]), 'color-relief-opacity': .85 } }, 'roads');
    for (const k of ['surface', 'bedrock']) {
      ctx.geojson(`land-${k}`, d[k]);
      ctx.layer({ id: `land-${k}`, type: 'fill', source: `land-${k}`, layout: { visibility: 'none' }, paint: { 'fill-color': ['match', ['get', 'g'], ...colors(ctx.theme, k).slice(0, 5).flatMap((c, i) => [i, c]), colors(ctx.theme, k)[5]], 'fill-opacity': .7, 'fill-antialias': false } }, 'roads');
    }
    ctx.layer({ id: 'land-shade', type: 'hillshade', source: 'land', paint: { 'hillshade-exaggeration': .6, 'hillshade-shadow-color': dark ? '#000' : '#4a4038', 'hillshade-highlight-color': dark ? '#8d949c' : '#fff', 'hillshade-accent-color': dark ? '#000' : '#4a4038' } }, 'roads');
    ctx.layer({ id: 'contours', type: 'line', source: 'contours', minzoom: 11, paint: { 'line-color': ink, 'line-opacity': ['case', strong, .6, .28], 'line-width': ['interpolate', ['linear'], ['zoom'], 11, ['case', strong, .7, .3], 16, ['case', strong, 2, 1]] } }, 'roads');
    ctx.layer({ id: 'contours-name', type: 'symbol', source: 'contours', minzoom: 13, layout: { 'symbol-placement': 'line', 'symbol-spacing': 320, 'text-field': ['concat', ['to-string', ['get', 'ft']], ' ft'], 'text-font': ['Noto Sans Bold'], 'text-size': 11 }, paint: { 'text-color': ink, 'text-halo-color': edge, 'text-halo-width': 1.6 } }, 'top');
    ctx.hover(['land-surface', 'land-bedrock'], f => { const k = f.layer.id.slice(5); return { title: (k === 'surface' ? surface : bedrock)[f.properties.c], sub: k === 'surface' ? 'At the surface' : 'Under the surface' }; }, 0);
    this.tilted = false; ctx.onDispose(() => this.tilted && ctx.map.jumpTo({ pitch: 0 }));
  },
  update(ctx, d, s) {
    const see = (id, v) => ctx.map.setLayoutProperty(id, 'visibility', v ? 'visible' : 'none');
    see('land-height', s.show === 'height'); see('land-surface', s.show === 'surface'); see('land-bedrock', s.show === 'bedrock');
    for (const id of ['contours', 'contours-name']) see(id, s.lines);
    for (const k of ['surface', 'bedrock']) ctx.map.setFilter(`land-${k}`, s.only == null || s.show !== k ? null : ['==', ['get', 'g'], s.only]);
    if (s.tilt !== this.tilted) {
      this.tilted = s.tilt; ctx.map.setTerrain(s.tilt ? { source: 'land-3d', exaggeration: TILT } : null);
      ctx.map.easeTo({ pitch: s.tilt ? 60 : 0, duration: 800 });
    }
  },
  onPlace(ctx, d, place) {
    d.here = null; d.asked = place; if (!place) return;
    ctx.heightAt(place.ll, d.zooms[1]).then(ft => { if (ctx.alive && d.asked === place) { d.here = ft; ctx.updatePlace(); } }).catch(() => {});
  },
  answer(ctx, d, place) {
    const at = k => d[k].features.find(f => contains(f.geometry, place.ll))?.properties.c, a = at('surface'), b = at('bedrock'), ft = d.here; if (!a && !b) return null;
    const n = ft == null ? null : ft < 10 ? Math.round(ft) : Math.round(ft / 5) * 5;
    return { headline: n == null ? 'The ground here' : n < 1 ? 'About at sea level' : `About ${fmt.int(n)} ${n === 1 ? 'foot' : 'feet'} above sea level`, text: n != null && n < 10 ? 'Low ground like this is more exposed to coastal flooding. See the evacuation map for your zone.' : '',
      list: [a && ['On the surface', surface[a]], b && ['Bedrock', bedrock[b]]].filter(Boolean) };
  },
  legend(ctx, d, s) {
    const t = ctx.theme;
    if (s.show === 'height') return [ramp('Feet above sea level', ramps.amber[t], d.edges.map(String)), h('p', { class: 'hint' }, 'Shading shows slopes, as if lit from the northwest.')];
    const set = s.show === 'surface' ? surface : bedrock, pct = d[`${s.show}_pct`];
    return keys(s.show === 'surface' ? 'What lies on the surface' : 'What lies beneath', set.groups.map((label, i) => ({ label, color: colors(t, s.show)[i], n: pct[i] < 1 ? 'under 1%' : fmt.pct(pct[i]) })), { only: s.only, pick: only => ctx.set({ only }), hint: 'Click a kind to see it alone. Numbers are shares of the city’s land.' });
  },
  chart(ctx, d, s) {
    if (s.show !== 'height') return null;
    const e = d.edges; return bars('Share of the city’s land, by height', d.shares.map((value, i) => ({ value, label: i === 0 ? `Below ${e[0]} feet` : i === e.length ? `${e.at(-1)} feet and up` : `${e[i - 1]} to ${e[i]} feet`, color: ramps.amber[ctx.theme][i] })), fmt.pct);
  },
  views: [
    { label: 'Todt Hill, Staten Island', text: 'The highest natural ground in the city, on a core of serpentinite rock.', camera: { center: [-74.11, 40.6], zoom: 12.4 }, state: { show: 'height', only: null } },
    { label: 'The edge of the ice', text: 'The moraine runs through Brooklyn and Queens. Sunset Park, Green-Wood Cemetery, and Prospect Park all sit on it.', camera: { center: [-73.93, 40.68], zoom: 11.3 }, state: { show: 'surface', only: null } },
    { label: 'Northern Manhattan and the Bronx', text: 'Ridges of schist and gneiss, with valleys where softer marble wore away.', camera: { center: [-73.915, 40.855], zoom: 12.2 }, state: { show: 'bedrock', only: null } },
  ],
  read: 'Elevation shows height above sea level, with buildings taken away. Surface shows what the top layer of ground is made of. Bedrock shows the rock underneath, or the sand and clay where solid rock is too deep to matter. Lines join places of equal height: where they crowd together, the ground is steep.',
  caveats: ['The geology was mapped for the whole state. Its borders can be off by several blocks, so do not use it to judge one building site.', 'Small patches of landfill are missing. Much of the waterfront was filled in over the centuries, including parts of Lower Manhattan shown here as natural ground.', 'Height is rounded to about five feet, and does not say whether a place floods. Drains, walls, and storms matter too.', '3D makes hills look steeper than they are.'],
  sources: () => [{ name: '3D Elevation Program, U.S. Geological Survey', url: 'https://www.usgs.gov/3d-elevation-program', when: 'Ground height without buildings, sampled about every 40 feet' }, { name: 'Surficial Geologic Map of New York, Lower Hudson Sheet, New York State Museum', url: 'https://www.nysm.nysed.gov/research-collections/geology/gis', when: 'Cadwell and others, 1989' }, { name: 'Geologic Map of New York, Lower Hudson Sheet, New York State Museum', url: 'https://www.nysm.nysed.gov/research-collections/geology/gis', when: 'Fisher, Isachsen, and Rickard, 1970' }],
};
