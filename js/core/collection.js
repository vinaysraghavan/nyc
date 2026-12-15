// The page for a collection of maps: goals first, then maps, then the rest of the figures, folded away.
import { h, fmt } from './util.js';
import { bars } from './charts.js';

const cite = n => h('small', { class: 'cite' }, ` p. ${n}`);
const big = v => v >= 1000 ? fmt.int(v) : String(v);

function goal(g) {
  if (!g.from) return h('li', {}, h('div', { class: 'r' }, h('b', {}, g.title), h('span', {}, `by ${g.by}`)), h('div', { class: 'num' }, h('strong', {}, g.text)), h('p', {}, g.note, cite(g.page)));
  const pct = g.unit[0] === '%' ? '%' : '', unit = g.unit.replace('%', '').trim();
  return h('li', {}, h('div', { class: 'r' }, h('b', {}, g.title), h('span', {}, `by ${g.by}`)),
    h('div', { class: 'meter', role: 'img', 'aria-label': `Now ${big(g.from)} ${g.unit}. Goal ${big(g.to)} ${g.unit}.` }, h('i', { style: `width:${100 * g.from / g.to}%` })),
    h('div', { class: 'r' }, h('span', {}, 'Now ', h('strong', {}, big(g.from) + pct)), h('span', {}, 'Goal ', h('strong', {}, big(g.to) + pct), ` ${unit}`)),
    h('p', {}, g.note, cite(g.page)));
}
const figures = items => h('dl', { class: 'figures' }, items.map(i => h('div', {}, h('dt', {}, i.n), h('dd', {}, i.t, cite(i.page)))));
const fold = (title, ...kids) => h('details', {}, h('summary', {}, title), kids);

function cities(list) {
  const out = h('div'), draw = id => {
    const c = list.find(c => c.id === id), rows = Object.entries(c.values).sort((a, b) => b[1] - a[1]);
    out.replaceChildren(h('p', { class: 'dim' }, c.better, cite(c.page)), bars('', rows.map(([label, value]) => ({ label, value, color: label === 'New York' ? 'var(--mark)' : 'var(--axis)' })), v => `${v}${c.unit}`));
  };
  draw(list[0].id);
  return [h('div', { class: 'control' }, h('label', { for: 'city-measure' }, 'Measure'), h('select', { id: 'city-measure', onchange: e => draw(e.target.value) }, list.map(c => h('option', { value: c.id }, c.label)))), out];
}

export function renderCollection(c, facts, list) {
  return [h('p', { class: 'finding' }, c.intro),
    h('h2', {}, 'Four goals'), h('ul', { class: 'goals' }, facts.goals.map(goal)),
    h('h2', {}, 'Seven maps'), list,
    h('h2', {}, 'More from the plan'),
    h('div', {}, fold('What the City promises to build', facts.promises.map(g => [h('h3', {}, g.group), figures(g.items)])),
      fold('How New York compares with other cities', cities(facts.cities)),
      fold('What the last plan built, 2021 to 2026', figures(facts.built)),
      fold('The city’s streets in numbers', figures(facts.today)),
      fold('How progress will be measured', h('p', { class: 'dim' }, 'The City says it will report on these every February and on an online dashboard. * New in this plan. † Required by the local law’s benchmarks.', cite('93, 95')),
        facts.metrics.map(([g, items]) => [h('h3', {}, g), h('ul', {}, items.map(i => h('li', {}, i)))]))),
    h('p', { class: 'dim' }, 'Figures are from ', h('a', { href: c.source.url, target: '_blank', rel: 'noopener' }, c.source.name), '. Page numbers follow each one. This site is not affiliated with the City.')];
}
