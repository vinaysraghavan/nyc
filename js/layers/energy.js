import { diverging, noData, ramps } from '../core/colors.js';
import { fmt } from '../core/util.js';
import { bubbles, keys, ramp } from '../core/legend.js';
import { bars } from '../core/charts.js';
import { stepColor } from './areas.js';
import { buildingAt } from './buildings.js';

const breaks = [40, 60, 80, 110, 160];                     // thousands of BTU for each square foot in a year
const LETTERS = 'ABCD', FROM = [85, 70, 55, 1], SCORES = ['A: score of 85 to 100', 'B: 70 to 84', 'C: 55 to 69', 'D: below 55', 'No score'];
const ONE = ['apartment building', 'office building', 'school', 'college building or dormitory', 'hotel', 'hospital', 'store', 'warehouse or factory', 'large building'];
const FUELS = ['Electricity', 'Natural gas', 'Steam', 'Heating oil'];
/** The City's letter for a score, or nothing without one. */
export const grade = score => score ? LETTERS[FROM.findIndex(n => score >= n)] : null;
/** How a building compares with a typical one, in words. */
export function compare(use, typical, noun) {
  const r = use / typical;
  if (r >= 2) return `${fmt.one(r)} times as much energy as a typical ${noun}`;
  return Math.abs(r - 1) < .1 ? `About as much energy as a typical ${noun}` : `${Math.round(100 * Math.abs(r - 1))}% ${r > 1 ? 'more' : 'less'} energy than a typical ${noun}`;
}
const letters = t => [diverging[t][0], diverging[t][1], diverging[t][3], diverging[t][4], noData[t]];
const close = (ctx, d) => ctx.map.getZoom() >= d.zoom;
const px = [[9, .011], [13, .034]], at = z => z <= 9 ? px[0][1] : z >= 13 ? px[1][1] : px[0][1] + (px[1][1] - px[0][1]) * (z - 9) / 4;      // pixels of radius for each square root of energy
const typical = (d, s, k) => k === 8 ? s.energy.median : d.typical[k];

export default {
  id: 'energy', icon: 'gauge', topic: 'buildings',
  question: 'How much energy does that building use?', form: 'Energy use and efficiency grades for large buildings', placeZoom: 16,
  controls: [
    { id: 'show', type: 'segmented', label: 'Color buildings by', default: 'use', options: [{ value: 'use', label: 'Energy per square foot' }, { value: 'grade', label: 'Efficiency grade' }] },
    { id: 'kind', type: 'select', label: 'Kind of building', default: 'all', options: [{ value: 'all', label: 'All large buildings' }, ...['Apartments', 'Offices', 'Schools', 'Colleges and dormitories', 'Hotels', 'Hospitals', 'Stores', 'Warehouses and factories', 'Other'].map((label, i) => ({ value: String(i), label }))] },
    { id: 'step', type: 'hidden', default: null },
  ],
  async load(ctx) {
    const d = await ctx.data('energy'), p = d.points;
    return { ...d, mine: null, fc: { type: 'FeatureCollection', features: p.lon.map((x, i) => ({ type: 'Feature', properties: { i: i + 1, e: p.eui[i], s: p.score[i], k: p.kind[i], t: p.total[i] }, geometry: { type: 'Point', coordinates: [x / 1e5, p.lat[i] / 1e5] } })) } };
  },
  guess: d => { const o = [1, 4, 5, 7], v = o.map(k => d.typical[k]); return { prompt: 'Which kind of building typically uses the most energy for its size?', options: o.map(k => d.kinds[k]), answer: v.indexOf(Math.max(...v)) }; },
  finding(d, { energy: s }) { const n = s.grades.reduce((a, b) => a + b, 0); return `Owners of large buildings must report their energy use to the City every year. Hospitals typically use about ${fmt.one(d.typical[5] / d.typical[1])} times as much for each square foot as offices do. For efficiency, the City gives letter grades. By their ${s.year} scores, ${fmt.pct(100 * s.grades[0] / n)} of rated buildings would earn an A and ${fmt.pct(100 * s.grades[3] / n)} a D. The top ${fmt.pct(5)} of energy users account for about ${fmt.pct(s.top5_pct)} of all the energy reported.`; },
  mount(ctx, d) {
    const z = d.zoom, edge = ctx.theme === 'dark' ? '#16181b' : '#fff', root = ['sqrt', ['get', 't']];
    ctx.geojson('energy-dots', d.fc, { buffer: 64, tolerance: 0 }); ctx.tiles('energy', 'energy', z, d.tiles);
    ctx.layer({ id: 'energy-dots', type: 'circle', source: 'energy-dots', maxzoom: z, layout: { 'circle-sort-key': ['-', 0, ['get', 't']] }, paint: { 'circle-color': '#888', 'circle-opacity': .85, 'circle-stroke-color': edge, 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9, .15, 13, .8],
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, ['max', .9, ['*', px[0][1], root]], 13, ['max', 2.2, ['*', px[1][1], root]]] } });
    ctx.layer({ id: 'energy-each', type: 'fill', source: 'energy', 'source-layer': 'energy', minzoom: z, paint: { 'fill-color': '#888' } }, 'roads');
    ctx.layer({ id: 'energy-edge', type: 'line', source: 'energy', 'source-layer': 'energy', minzoom: z + 1, paint: { 'line-color': edge, 'line-width': ['interpolate', ['linear'], ['zoom'], z + 1, .3, z + 4, 1.5] } }, 'roads');
    ctx.layer({ id: 'energy-mine', type: 'line', source: 'energy', 'source-layer': 'energy', minzoom: z, filter: ['==', ['id'], -1], layout: { 'line-join': 'round' }, paint: { 'line-color': ctx.theme === 'dark' ? '#fff' : '#17181a', 'line-width': 3 } });
    ctx.hover(['energy-each', 'energy-dots'], f => {
      const p = f.properties, g = grade(p.s); if (!p.i) return { title: p.n || 'No usable reading', sub: p.n ? 'No usable reading' : 'The report was blank or looked wrong' };
      const noun = ONE[p.k]; return { big: `${fmt.int(p.e)} kBtu per square foot`, title: p.n || p.a || noun[0].toUpperCase() + noun.slice(1), sub: g ? `Efficiency score ${p.s}, grade ${g}` : 'No efficiency score' };
    }, 2);
    let was = close(ctx, d); ctx.on('zoomend', () => { if (close(ctx, d) !== was) { was = close(ctx, d); ctx.refresh(true); } });
    ctx.sizeLegendFollowsZoom();
  },
  update(ctx, d, s, patch) {
    if (patch?.show && !('step' in patch)) s.step = null;
    const t = ctx.theme, c = letters(t), score = ['get', 's'], e = ['get', 'e'], none = noData[t];
    const color = s.show === 'grade' ? ['step', ['coalesce', score, 0], c[4], 1, c[3], 55, c[2], 70, c[1], 85, c[0]] : stepColor(t, ['coalesce', e, 0], breaks, ramps.amber[t]);
    ctx.paint('energy-dots', { 'circle-color': color }); ctx.paint('energy-each', { 'fill-color': ['case', ['==', ['get', 'i'], 0], none, color] });
    const want = [];
    if (s.kind !== 'all') want.push(['==', ['get', 'k'], +s.kind]);
    if (s.step != null) want.push(...(s.show === 'use' ? [['>=', e, breaks[s.step - 1] ?? 1], ['<', e, breaks[s.step] ?? 1e6]] : [['>=', score, [85, 70, 55, 1, 0][s.step]], ['<', score, [101, 85, 70, 55, 1][s.step]]]));
    const f = want.length ? ['all', ['>', ['get', 'i'], 0], ...want] : null;
    for (const id of ['energy-dots', 'energy-each', 'energy-edge']) ctx.map.setFilter(id, f);
  },
  /** Once the map settles, find and outline the reporting building at the chosen spot. */
  onPlace(ctx, d, place) {
    d.mine = null; d.asked = place; ctx.map.setFilter('energy-mine', ['==', ['id'], -1]);
    if (!place) return;
    ctx.map.once('idle', () => {
      if (!ctx.alive || d.asked !== place || !close(ctx, d)) return;
      const f = buildingAt(ctx, 'energy-each', place.ll);
      d.mine = f ? f.properties : false; if (f) ctx.map.setFilter('energy-mine', ['==', ['id'], f.id]);
      ctx.updatePlace();
    });
  },
  answer(ctx, d, place) {
    const m = d.mine, s = ctx.summary; if (m === null) return null;
    if (!m) return { headline: 'No energy report for this spot', text: 'Only buildings over 25,000 square feet, about the size of a small apartment building, usually have to report. This building may be smaller, exempt, or missing from the list.' };
    if (!m.i) return { headline: 'No usable energy reading here', text: `The owner filed a report for ${s.energy.year}, but its energy use was blank or could not be right.` };
    const total = d.points.total[m.i - 1], g = grade(m.s), usual = typical(d, s, m.k), noun = ONE[m.k], [share, main] = m.x.split(',').map((v, i) => [+v, FUELS[i]]).sort((a, b) => b[0] - a[0])[0];
    const homes = total / s.energy.home;
    return { headline: compare(m.e, usual, noun), text: `For each square foot, it used ${fmt.int(m.e)} kBtu in ${s.energy.year}. The typical ${noun} used ${fmt.int(usual)}.${m.b > 1 ? ` This report covers ${fmt.int(m.b)} buildings together.` : ''}${m.q ? ' Part of the reading is an estimate.' : ''}`,
      list: [(m.n || m.a) && ['Building', m.n || m.a], ['Efficiency score', g ? `${m.s} out of 100, grade ${g}` : 'Not rated'], homes >= 2 && ['Total energy', `As much as ${fmt.int(homes >= 100 ? Math.round(homes / 10) * 10 : homes)} typical apartments`],
        share > 0 && ['Main source', `${main}, ${fmt.pct(Math.min(100, share))}`], m.m > 0 && ['Climate pollution', `${fmt.int(m.m)} metric tons a year`]].filter(Boolean) };
  },
  legend(ctx, d, s) {
    const t = ctx.theme, near = close(ctx, d), pick = step => ctx.set({ step }), blank = near && s.kind === 'all' && s.step == null && keys(null, [{ label: 'No usable reading', color: noData[t] }]);
    const row = s.kind === 'all' ? ctx.summary.energy.grades : d.grades[+s.kind];
    const key = s.show === 'use' ? [ramp('Energy used in a year for each square foot (kBtu)', ramps.amber[t], breaks.map(String), { only: s.step, pick }), blank]
      : [keys('Grade the building’s score would earn', SCORES.map((label, i) => ({ label, color: letters(t)[i], ...(near ? {} : { shape: 'dot' }), ...(i < 4 ? { n: fmt.int(row[i]) } : {}) })), { only: s.step, pick, hint: 'Click a grade to see it alone.' })];
    const z = ctx.map.getZoom(), k = at(z), least = z >= 13 ? 2.2 : .9;
    return [...key, !near && bubbles('Total energy, in typical apartments', [100, 1000, 10000].map(n => ({ px: Math.round(2 * Math.max(least, k * Math.sqrt(n * ctx.summary.energy.home))), label: fmt.int(n) })))].filter(Boolean);
  },
  chart(ctx, d, s) {
    const on = k => s.kind === 'all' || +s.kind === k, t = ctx.theme, dim = noData[t];
    if (s.show === 'use') return bars('Typical energy for each square foot (kBtu)', d.kinds.map((label, k) => ({ label, value: d.typical[k], color: on(k) ? ramps.amber[t][3] : dim })).sort((a, b) => b.value - a.value), fmt.int);
    return bars('Share of rated buildings that would earn an A', d.kinds.map((label, k) => ({ label, value: 100 * d.grades[k][0] / d.grades[k].reduce((a, b) => a + b, 0), color: on(k) ? letters(t)[0] : dim })).sort((a, b) => b.value - a.value), fmt.pct);
  },
  table: (ctx, d) => ({ title: 'Energy use and grades by kind of building', columns: [{ key: 'name', label: 'Kind of building' }, { key: 'use', label: 'Typical kBtu per square foot', fmt: fmt.int }, ...[...LETTERS].map(l => ({ key: l, label: `Would earn ${l === 'A' ? 'an' : 'a'} ${l}`, fmt: fmt.int }))],
    rows: d.kinds.map((name, k) => ({ name, use: d.typical[k], ...Object.fromEntries([...LETTERS].map((l, i) => [l, d.grades[k][i]])) })) }),
  views: [
    { label: 'Empire State Building, Manhattan', text: 'Almost a century old, it scores 79 for efficiency, which would earn a B.', camera: { center: [-73.9857, 40.7484], zoom: 15.4 }, state: { show: 'grade', kind: 'all', step: null } },
    { label: 'Hospitals along the East River', text: 'Hospitals run day and night with power-hungry equipment. Those along First and York Avenues are among the city’s biggest energy users.', camera: { center: [-73.963, 40.752], zoom: 12.9 }, state: { show: 'use', kind: '5', step: null } },
    { label: 'Apartment buildings that would earn a D', text: 'Around six thousand score below 55. Click A in the key to see the most efficient ones instead.', camera: { center: [-73.93, 40.76], zoom: 10.6 }, state: { show: 'grade', kind: '0', step: 3 } },
  ],
  read: 'From afar, each dot is one report, and bigger dots mean more energy in total. Zoom in to see each building. A kBtu is a thousand BTUs, enough to run a 10-watt LED bulb for a little over a day. Energy per square foot shows how much a building uses for its size. The efficiency score goes further: it compares a building with similar ones across the country, allowing for things such as weather and hours of use. A score of 50 is typical.',
  caveats: ['High use does not always mean waste. Hospitals, labs, and data centers need more energy than apartments, so compare buildings of the same kind.', 'Owners report these numbers themselves, and about a third of the reports include estimates. We left out readings that could not be right, such as a building using almost no energy.', 'Some reports cover a whole campus. Every building in it gets the same color, even if some use more than others.', 'Places that make their own power or heat for other buildings, such as some housing complexes, can look less efficient than they are.', 'The letters here come from each building’s latest score. The sign by the door may show a grade from an earlier year.', 'Some kinds of buildings can’t be scored, and most buildings under 25,000 square feet don’t have to report.'],
  sources: s => [{ name: 'Building energy reports under Local Law 84, Department of Buildings', url: 'https://data.cityofnewyork.us/d/5zyy-y8am', when: `Energy used in ${s.energy.year}. ${fmt.int(s.energy.reports)} usable reports covering ${fmt.int(s.energy.buildings)} buildings` }, { name: 'How energy grades work, Department of Buildings', url: 'https://www.nyc.gov/site/buildings/property-or-business-owner/energy-grades.page' }, { name: 'Building Footprints, City of New York', url: 'https://data.cityofnewyork.us/d/5zhs-2jue', when: 'Outlines' }],
};
