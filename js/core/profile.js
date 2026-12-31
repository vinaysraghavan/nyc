// The neighborhood card: where one place sits among all the others.
import { h, fmt } from './util.js';
import { strip } from './charts.js';
import { metrics } from './metrics.js';
import { categories, other } from './colors.js';

const groups = ['Hispanic', 'White', 'Black', 'Asian', 'Other'];

export function renderProfile(el, { nta, all, compare, city, theme, answer, other: there, comparing, onclose, oncompare }) {
  const p = nta?.properties, c = compare?.properties;
  const moe = (x, id) => x[id + '_moe'] ? h('small', {}, ` ±${id === 'income' ? fmt.usdShort(x[id + '_moe']) : fmt.int(x[id + '_moe'])}`) : null;
  const cols = [...categories[theme], other[theme]];
  el.replaceChildren(...[
    h('header', {}, h('div', {}, h('h2', {}, p ? p.name : 'Outside the neighborhoods'), p && h('div', { class: 'dim' }, p.ok ? `${p.boro} · ${fmt.int(p.pop)} residents` : p.boro),
      c && h('p', { class: 'vs' }, `compared with ${c.name}`)),
      h('button', { class: 'x', 'aria-label': 'Close profile', onclick: onclose }, '×')),
    answer && h('div', { class: 'answer' }, h('b', {}, answer.headline), h('span', {}, answer.text),
      answer.list && h('ul', {}, answer.list.map(([label, value, href]) => h('li', {}, h('span', {}, label), href ? h('a', { href, target: '_blank', rel: 'noopener' }, value) : h('span', {}, value))))),
    there && h('div', { class: 'answer there' }, h('small', {}, `At the center of ${c.name}`), h('b', {}, there.headline), h('span', {}, there.text)),
    p && !p.ok && h('p', { class: 'dim' }, 'Too few people live here for reliable survey estimates, so there is no profile.'),
    ...(p?.ok ? [
      ...metrics.filter(m => m.strip && p[m.id] != null).map(m => h('div', { class: 'strip' },
        h('div', { class: 'r' }, h('span', {}, m.long), h('b', {}, m.fmt(p[m.id]), moe(p, m.id))),
        c?.ok && c[m.id] != null && h('div', { class: 'r cmp' }, h('span', {}, c.name), h('b', {}, m.fmt(c[m.id]), moe(c, m.id))),
        strip(all.map(f => f.properties[m.id]).filter(v => v != null), { value: p[m.id], compare: c?.ok ? c[m.id] : null, city: city[m.id], fmt: m.fmt }))),
      h('div', { class: 'strip' }, h('div', { class: 'r' }, h('span', {}, 'Race and ethnicity')),
        h('div', { class: 'stack', role: 'img', 'aria-label': groups.map((g, i) => `${g} ${fmt.pct(p.race[i])}`).join(', ') }, p.race.map((v, i) => h('i', { c: cols[i], style: `--c:${cols[i]};flex:${v} 0 0` }))),
        h('div', { class: 'stackkey' }, groups.map((g, i) => h('span', {}, h('span', { class: 'sw', c: cols[i] }), `${g} ${fmt.pct(p.race[i])}`)))),
      h('p', { class: 'dim', style: 'margin:12px 0 0' }, 'Each tick is a neighborhood; the dashed line is the whole city. ± shows the survey’s margin of error (90% confidence).'),
      h('div', { class: 'actions', style: 'margin:12px 0 0' }, h('button', { class: 'btn', 'aria-pressed': String(!!comparing), onclick: oncompare },
        comparing ? 'Now click another neighborhood' : c ? 'Stop comparing' : 'Compare with another')),
    ] : []),
  ].filter(Boolean));
  el.hidden = false;
}
