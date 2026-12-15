import { h } from './util.js';

/** Stepped color ramp. Click a step to isolate it on the map. */
export function ramp(title, colors, ticks, { only, pick, ends, names } = {}) {
  const r = h('div', { class: 'ramp' + (only != null ? ' dimmed' : '') }, colors.map((c, i) => {
    const name = names?.[i] ?? (i === 0 ? `Below ${ticks[0]}` : i === colors.length - 1 ? `${ticks.at(-1)} and up` : `${ticks[i - 1]} to ${ticks[i]}`);
    return pick ? h('button', { c, title: name, 'aria-label': `Show only: ${name}`, 'aria-pressed': String(only === i), onclick: () => pick(only === i ? null : i) })
      : h('button', { c, tabindex: -1, 'aria-label': name, style: `--c:${c};cursor:default` });
  }));
  return h('div', { class: 'legend' }, h('div', { class: 't' }, title), r,
    ticks && h('div', { class: 'ticks' }, ticks.map((t, i) => h('span', { style: `left:${100 * (i + 1) / colors.length}%` }, t))),
    ends && h('div', { class: 'ends' }, h('span', {}, ends[0]), h('span', {}, ends[1])));
}

/** Named keys. items: {label, color, shape, n}. With `pick`, each is a filter. */
export function keys(title, items, { only, pick, hint } = {}) {
  return h('div', { class: 'legend' }, title && h('div', { class: 't' }, title),
    h('div', { class: 'keys' + (only != null ? ' dimmed' : '') }, items.map((d, i) => {
      const kids = [h('span', { class: `sw ${d.shape || ''}`, c: d.color }), h('span', {}, d.label), d.n && h('span', { class: 'n' }, d.n)];
      return pick && !d.fixed ? h('button', { 'aria-pressed': String(only === i), onclick: () => pick(only === i ? null : i) }, kids) : h('div', { class: 'k' }, kids);
    })), hint && h('p', { class: 'hint' }, hint));
}

export const noDataKey = () => h('div', { class: 'keys' }, h('div', { class: 'k' }, h('span', { class: 'sw hatch' }),
  h('span', { class: 'dim' }, 'Parks, airports, and places with under 1,000 residents')));

/** Circle size key. items: {px (diameter), label} */
export const bubbles = (title, items) => h('div', { class: 'legend' }, h('div', { class: 't' }, title),
  h('div', { class: 'bubbles' }, items.map(d => h('div', {}, h('i', { style: `width:${d.px}px;height:${d.px}px` }), d.label))));

/** 3 by 3 key for two variables. */
export function grid(title, colors, yLabels, xLabels, { only, pick }) {
  return h('div', { class: 'legend' }, h('div', { class: 't' }, title), h('div', { class: 'bi' },
    h('div', { class: 'y' }, yLabels.join(' ')), h('div', { class: 'g' + (only != null ? ' dimmed' : '') },
      [2, 1, 0].flatMap(y => [0, 1, 2].map(x => h('button', { c: colors[y][x], 'aria-pressed': String(only === y * 3 + x),
        'aria-label': `${['Few', 'Middling', 'Many'][y]} trees, ${['lower', 'middle', 'higher'][x]} income`, title: `${['Few', 'Middling', 'Many'][y]} trees, ${['lower', 'middle', 'higher'][x]} income`,
        onclick: () => pick(only === y * 3 + x ? null : y * 3 + x) })))),
    h('span'), h('div', { class: 'x' }, xLabels.join(' '))));
}
