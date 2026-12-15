import { bivariate, noData } from '../core/colors.js';
import { quantile, classOf, fmt } from '../core/util.js';
import { grid } from '../core/legend.js';
import { scatter } from '../core/charts.js';
import { TREES } from '../core/metrics.js';
import { mountAreas, settled, noDataKey } from './areas.js';

const flat = bivariate.flat();
export default {
  id: 'trees', bullet: 'D', topic: 'environment',
  question: 'Do richer neighborhoods have more trees?', form: 'Two measures on one map, with a scatterplot',
  controls: [{ id: 'only', type: 'hidden', default: null }],
  async load(ctx) {
    const d = settled(ctx).filter(f => f.properties.income != null), cut = k => { const s = d.map(f => f.properties[k]).sort((a, b) => a - b); return [quantile(s, 1 / 3), quantile(s, 2 / 3)]; };
    const bx = cut('income'), by = cut('trees');
    return { rows: d.map(f => ({ id: f.id, p: f.properties, cls: classOf(f.properties.trees, by) * 3 + classOf(f.properties.income, bx) })), bx, by };
  },
  guess: (d, s) => ({ prompt: 'Do neighborhoods with higher incomes have more city trees per square mile?', options: ['Yes, strongly', 'Only somewhat', 'No clear link'], answer: Math.abs(s.tree_income_rho) >= .6 ? 0 : Math.abs(s.tree_income_rho) >= .25 ? 1 : 2 }),
  finding(d, s) {
    const n = d.rows.filter(r => r.cls === 6).length, r = s.tree_income_rho;
    return `${Math.abs(r) >= .6 ? 'The link is strong' : Math.abs(r) >= .25 ? 'The link is real but loose' : 'There is little overall link'} (rank correlation ${r.toFixed(2)}, where 0 is none and 1 is perfect). ${n} neighborhoods are in the lowest third for income and the top third for trees, so wealth is far from the whole story.`;
  },
  mount(ctx, d) {
    mountAreas(ctx, ['match', ['id'], ...d.rows.flatMap(r => [r.id, flat[r.cls]]), noData[ctx.theme]]);
    ctx.hover(['areas'], f => ({ title: f.properties.name, sub: `${fmt.int(f.properties.trees)} trees per sq mi, ${f.properties.income ? fmt.usd(f.properties.income) : 'no income estimate'}` }));
  },
  update(ctx, d, s) { ctx.paint('areas', { 'fill-opacity': s.only == null ? .95 : ['match', ['id'], d.rows.filter(r => r.cls === s.only).map(r => r.id).concat(-1), .95, .1] }); },
  legend: (ctx, d, s) => [grid('Income and trees together', bivariate, ['More trees', '↑'], ['Higher income →'], { only: s.only, pick: only => ctx.set({ only }) }), noDataKey()],
  chart: (ctx, d, s, place) => scatter('Every neighborhood, by income and trees', d.rows.map(r => ({ x: r.p.income, y: r.p.trees, name: r.p.name, color: flat[r.cls], on: place?.nta?.id === r.id, ll: [r.p.x, r.p.y] })),
    { xLabel: 'Median household income', yLabel: 'Trees per square mile', xFmt: fmt.usdShort, yFmt: fmt.short, xTicks: [50000, 100000, 150000, 200000], yTicks: [1000, 2000, 3000, 4000, 5000, 6000], onpick: p => window.atlas.setPlace(p.ll, null, true) }),
  table: (ctx, d) => ({ title: 'Income and trees by neighborhood', columns: [{ key: 'name', label: 'Neighborhood' }, { key: 'trees', label: 'Trees per sq mi', fmt: fmt.int }, { key: 'income', label: 'Median income', fmt: fmt.usd }, { key: 'boro', label: 'Borough' }], rows: d.rows.map(r => r.p) }),
  read: 'Each neighborhood is sorted into thirds twice: once by income and once by trees. The nine colors combine the two. Teal places have higher incomes but few trees, pink places have many trees but lower incomes, and deep blue places have both. Click a square in the key, or a dot in the chart, to find it on the map.',
  caveats: ['A link between two things does not mean one causes the other. Street width, density, zoning, and planting campaigns all matter.', 'This counts trees the city manages, mostly along streets. Backyard trees and natural forest are missing, so leafy suburbs and big parks look barer than they are.', 'A sapling counts the same as a century-old oak. Canopy cover would be a better measure of shade.'],
  sources: s => [{ ...TREES, when: `${fmt.int(s.trees_total)} standing, living trees` }, { name: 'American Community Survey table B19001, via Census Reporter', url: 'https://censusreporter.org/tables/B19001/', when: s.acs }],
};
