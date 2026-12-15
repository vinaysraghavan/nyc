import { categories, noData, other, ramps } from '../core/colors.js';
import { fmt, h, metres } from '../core/util.js';
import { keys, ramp } from '../core/legend.js';
import { bars, columns } from '../core/charts.js';
import { TREES } from '../core/metrics.js';

const kinds = ['Oaks', 'Planetrees', 'Maples', 'Honeylocusts', 'All other kinds'];
const colors = t => [categories[t][0], categories[t][1], categories[t][3], categories[t][2], other[t]];
const greens = t => ramps.green[t].slice(1);
// Each tree carries one number: six times its kind, plus its trunk size class (5 means not measured).
const kind = ['floor', ['/', ['get', 'g'], 6]], size = ['%', ['get', 'g'], 6];
const match = (value, cs, rest) => ['match', value, ...cs.flatMap((c, i) => [i, c]), rest];
const near = ctx => ctx.map.getZoom() >= ctx.closeZoom;
const zooms = d => Object.keys(d.tiles).map(Number);
const wide = d => d ? `${d} ${d === 1 ? 'inch' : 'inches'} across` : 'Trunk not measured';
const BLOCK = 80;   // metres, about the length of a short block

export default {
  id: 'street-trees', bullet: 'N', topic: 'environment',
  question: 'What trees grow on my block?', form: 'Every tree the City looks after', placeZoom: 16.5,
  controls: [
    { id: 'show', type: 'segmented', label: 'Color by', default: 'kind', options: [{ value: 'kind', label: 'Kind of tree' }, { value: 'size', label: 'Trunk size' }] },
    { id: 'only', type: 'hidden', default: null },
  ],
  load: async ctx => ({ ...await ctx.data('trees'), mine: null }),
  guess(d) { const options = ['Ginkgo', 'London planetree', 'Red maple', 'Pin oak']; return { prompt: 'Which of these is the most common city tree?', options, answer: options.indexOf(d.species.find(s => options.includes(s[0]))[0]) }; },
  finding: (d, s) => `The City looks after ${fmt.int(s.street_trees.total)} trees of more than ${Math.floor(s.street_trees.species / 100) * 100} kinds. The most common is the ${d.species[0][0]}, at ${fmt.pct(100 * d.species[0][3] / s.street_trees.total)} of the total. Half of all trunks are ${s.street_trees.median} inches across or less, so most city trees are small or young.`,
  mount(ctx, d) {
    const [far, close] = zooms(d), edge = ctx.theme === 'dark' ? '#fff' : '#17181a';
    ctx.closeZoom = close;
    for (const z of [far, close]) ctx.tiles(`trees-${z}`, 'trees', z, d.tiles[z]);
    ctx.layer({ id: 'trees-far', type: 'circle', source: `trees-${far}`, 'source-layer': 'trees', maxzoom: close, paint: {
      'circle-radius': ['interpolate', ['exponential', 1.6], ['zoom'], 9, .65, 13, 1.7], 'circle-opacity': .85 } });
    // Up close, wider trunks get wider dots.
    const grow = k => ['*', k, ['+', .7, ['/', ['min', ['get', 'd'], 40], 24]]];
    ctx.layer({ id: 'trees-near', type: 'circle', source: `trees-${close}`, 'source-layer': 'trees', minzoom: close, paint: {
      'circle-radius': ['interpolate', ['exponential', 1.5], ['zoom'], 13, grow(1.5), 16, grow(4), 18, grow(8)], 'circle-opacity': .88 } });
    ctx.geojson('tree-mine', { type: 'FeatureCollection', features: [] });
    ctx.layer({ id: 'tree-mine', type: 'circle', source: 'tree-mine', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 5, 18, 18], 'circle-opacity': 0, 'circle-stroke-color': edge, 'circle-stroke-width': 3 } });
    ctx.hover(['trees-near'], f => { const s = d.species[f.properties.s]; return { big: s[0], title: wide(f.properties.d), sub: s[1] }; });
    // The key says when only some trees are drawn.
    let was = near(ctx); ctx.on('zoomend', () => { if (near(ctx) !== was) { was = near(ctx); ctx.refresh(true); } });
  },
  update(ctx, d, s) {
    const t = ctx.theme, byKind = s.show === 'kind';
    for (const id of ['trees-far', 'trees-near']) {
      ctx.paint(id, { 'circle-color': byKind ? match(kind, colors(t).slice(0, 4), other[t]) : match(size, greens(t), noData[t]) });
      ctx.map.setFilter(id, byKind && s.only != null ? ['==', kind, s.only] : null);
    }
  },
  /** Once the map settles, find the closest tree, ring it, and count the trees around it. */
  onPlace(ctx, d, place) {
    const ring = fs => ctx.map.getSource('tree-mine').setData({ type: 'FeatureCollection', features: fs });
    d.mine = null; d.asked = place; ring([]);
    if (!place) return;
    ctx.map.once('idle', () => {
      if (!ctx.alive || d.asked !== place || !near(ctx)) return;
      const all = ctx.map.querySourceFeatures(`trees-${ctx.closeZoom}`, { sourceLayer: 'trees' }).map(f => ({ p: f.properties, at: f.geometry.coordinates, m: metres(place.ll, f.geometry.coordinates) })).filter(f => f.m <= BLOCK);
      const best = all.reduce((a, b) => b.m < a.m ? b : a, { m: Infinity });
      d.mine = { best: best.p, n: all.length, kinds: new Set(all.map(f => f.p.s)).size };
      if (best.p) ring([{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: best.at } }]);
      ctx.updatePlace();
    });
  },
  answer(ctx, d) {
    const m = d.mine; if (!m) return null;
    if (!m.n) return { headline: 'No city trees right here', text: 'None are recorded within about a block. Trees in yards and private courtyards are not on this map.' };
    const s = d.species[m.best.s], count = m.n === 1 ? 'It is the only city tree within about a block.' : `There are ${m.n} city trees of ${m.kinds} ${m.kinds === 1 ? 'kind' : 'kinds'} within about a block.`;
    return { headline: `Nearest tree: ${s[0]}`, text: `${m.best.d ? `Its trunk is ${wide(m.best.d)}` : 'Its trunk has not been measured'}. ${count}` };
  },
  legend(ctx, d, s) {
    const t = ctx.theme, total = d.kinds.reduce((a, b) => a + b), note = h('p', { class: 'hint' }, near(ctx) ? 'Every tree is shown. Wider dots are wider trunks. Point at one to name it.' : `One in ${d.share} trees is shown from this far out. Zoom in, or search for an address, to see them all.`);
    return [s.show === 'kind'
      ? keys(null, kinds.map((label, i) => ({ label, color: colors(t)[i], shape: 'dot', n: fmt.pct(100 * d.kinds[i] / total) })), { only: s.only, pick: only => ctx.set({ only }), hint: 'Click a kind to see it alone.' })
      : ramp('Trunk width, in inches', greens(t), d.edges.map(String)), note];
  },
  chart: (ctx, d, s) => s.show === 'kind'
    ? bars('The ten most common trees', d.species.slice(0, 10).map(x => ({ label: x[0], value: x[3], color: colors(ctx.theme)[x[2]] })), fmt.int)
    : columns('Trees by trunk width, in inches', d.sizes.slice(0, 5), { label: i => i === 0 ? `Under ${d.edges[0]}` : i === 4 ? `${d.edges[3]}+` : `${d.edges[i - 1]} to ${d.edges[i] - 1}`, fmt: fmt.int, ticks: [0, 1, 2, 3, 4] }),
  table: (ctx, d) => ({ title: 'City trees by kind', columns: [{ key: 'name', label: 'Tree' }, { key: 'n', label: 'Trees', fmt: fmt.int }, { key: 'latin', label: 'Scientific name' }], rows: d.species.map(([name, latin, , n]) => ({ name, latin, n })) }),
  views: [
    { label: 'Flatlands, Brooklyn', text: 'About one in four trees here is at least two feet across, and one in three is a London planetree.', camera: { center: [-73.932, 40.622], zoom: 14.2 }, state: { show: 'size' } },
    { label: 'Arverne and Edgemere, Queens', text: 'More than half of the trees here have trunks under six inches, often a sign of recent planting.', camera: { center: [-73.79, 40.594], zoom: 14 }, state: { show: 'size' } },
    { label: 'Upper East Side, Manhattan', text: 'About one in three trees here is a honeylocust.', camera: { center: [-73.96, 40.768], zoom: 14.4 }, state: { show: 'kind' } },
  ],
  read: 'Each dot is one living tree that the City looks after, along a street or in the tended part of a park. Color shows the kind of tree or the width of its trunk. Zoom in and point at a dot to see what it is.',
  caveats: ['Trees in yards, on private land, and in park forests are not recorded, so the biggest woods in the city look empty here.', 'A tree is updated when the City inspects it. Some may have grown, been removed, or been replaced since.', 'Trunk width hints at age but does not prove it. Some kinds grow much faster than others.'],
  sources: s => [{ ...TREES, when: `${fmt.int(s.street_trees.total)} standing, living trees` }],
};
