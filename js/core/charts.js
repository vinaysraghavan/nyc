// Small SVG charts. Each returns an element; values shown on hover are also in the table view or labels.
import { h } from './util.js';
import { tip } from './tip.js';

const W = 368;
const frame = (title, H, ...kids) => h('div', { class: 'chart' }, title && h('div', { class: 't' }, title),
  h('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': title }, ...kids));

/** One tick per neighborhood, with up to two highlighted. */
export function strip(values, { value, compare, city, fmt }) {
  const lo = Math.min(...values), hi = Math.max(...values), x = v => 4 + (v - lo) / (hi - lo || 1) * 292;
  return h('svg', { viewBox: '0 0 300 26', role: 'img', 'aria-label': `This neighborhood: ${fmt(value)}. Range ${fmt(lo)} to ${fmt(hi)}.` },
    values.map(v => h('line', { x1: x(v), x2: x(v), y1: 7, y2: 19, stroke: 'var(--axis)', 'stroke-width': 1, opacity: .55 })),
    city != null && h('line', { x1: x(city), x2: x(city), y1: 3, y2: 23, stroke: 'var(--ink-2)', 'stroke-width': 1.5, 'stroke-dasharray': '3 2' }),
    compare != null && h('circle', { cx: x(compare), cy: 13, r: 5.5, fill: 'var(--mark-2)', stroke: 'var(--surface)', 'stroke-width': 2 }),
    h('circle', { cx: x(value), cy: 13, r: 6.5, fill: 'var(--mark)', stroke: 'var(--surface)', 'stroke-width': 2 }));
}

/** Horizontal bars, labeled directly. items: {label, value, color?} */
export function bars(title, items, fmt) {
  const max = Math.max(...items.map(i => i.value), 1), row = 34;
  return frame(title, items.length * row, items.map((d, i) => {
    const w = Math.max(2, d.value / max * (W - 64));
    return h('g', {}, h('text', { x: 0, y: i * row + 12, class: 'strong' }, d.label),
      h('rect', { x: 0, y: i * row + 17, width: w, height: 10, rx: 3, fill: d.color || 'var(--mark)' }),
      h('text', { x: w + 7, y: i * row + 26 }, fmt(d.value)));
  }));
}

/** Columns over an ordered scale (hours, decades). `at` highlights one; `upTo` highlights all through it. */
export function columns(title, values, { label, fmt, at, upTo, ticks, onpick }) {
  const H = 132, base = 108, top = 16, max = Math.max(...values, 1), bw = W / values.length;
  return frame(title, H,
    h('line', { x1: 0, x2: W, y1: base + .5, y2: base + .5, stroke: 'var(--axis)' }),
    h('text', { x: 0, y: 10 }, `Highest: ${fmt(max)}`),
    values.map((v, i) => {
      const hgt = v / max * (base - top), on = at != null ? i === at : upTo != null ? i <= upTo : true;
      const show = e => tip.show(e, { big: fmt(v), title: label(i) });
      return h('g', { onpointermove: show, onpointerleave: tip.hide, onclick: onpick && (() => onpick(i)), style: onpick ? 'cursor:pointer' : '' },
        h('rect', { x: i * bw, y: 0, width: bw, height: base, fill: 'transparent' }),
        h('rect', { x: i * bw + 1, y: base - hgt, width: Math.max(1, bw - 2), height: hgt, rx: Math.min(3, hgt / 2), fill: on ? 'var(--mark)' : 'var(--mute)' }));
    }),
    ticks.map(i => h('text', { x: i === 0 ? 0 : (i + .5) * bw, y: base + 17, 'text-anchor': i === 0 ? 'start' : i === values.length - 1 ? 'end' : 'middle' }, label(i))));
}

/** Scatterplot with nearest-point hover. pts: {x, y, name, color, on} */
export function scatter(title, pts, { xLabel, yLabel, xFmt, yFmt, xTicks, yTicks, onpick }) {
  const H = 270, L = 44, B = 40, xm = Math.max(...pts.map(p => p.x)) * 1.03, ym = Math.max(...pts.map(p => p.y)) * 1.05;
  const X = v => L + v / xm * (W - L - 6), Y = v => H - B - v / ym * (H - B - 22);
  const ring = h('circle', { r: 7, fill: 'none', stroke: 'var(--ink)', 'stroke-width': 2, visibility: 'hidden' });
  const svgBox = frame(title, H,
    yTicks.filter(t => t <= ym).map(t => h('g', {}, h('line', { x1: L, x2: W, y1: Y(t), y2: Y(t), stroke: 'var(--line)' }), h('text', { x: L - 6, y: Y(t) + 4, 'text-anchor': 'end' }, yFmt(t)))),
    xTicks.filter(t => t <= xm).map(t => h('text', { x: X(t), y: H - B + 16, 'text-anchor': 'middle' }, xFmt(t))),
    h('text', { x: 0, y: 10 }, yLabel), h('text', { x: W, y: H - 4, 'text-anchor': 'end' }, xLabel),
    pts.map(p => h('circle', { cx: X(p.x), cy: Y(p.y), r: p.on ? 7 : 4.5, fill: p.color, stroke: p.on ? 'var(--ink)' : 'var(--surface)', 'stroke-width': p.on ? 2.5 : 1 })),
    ring, h('rect', { x: L, y: 0, width: W - L, height: H - B, fill: 'transparent', style: 'cursor:pointer',
      onpointermove: e => { const p = near(e); ring.setAttribute('cx', X(p.x)); ring.setAttribute('cy', Y(p.y)); ring.setAttribute('visibility', 'visible'); tip.show(e, { title: p.name, sub: `${xFmt(p.x)} · ${yFmt(p.y)} ${yLabel.toLowerCase()}` }); },
      onpointerleave: () => { ring.setAttribute('visibility', 'hidden'); tip.hide(); }, onclick: e => onpick?.(near(e)) }));
  const near = e => {
    const r = svgBox.querySelector('svg').getBoundingClientRect(), k = W / r.width, mx = (e.clientX - r.left) * k, my = (e.clientY - r.top) * k;
    return pts.reduce((a, b) => Math.hypot(X(a.x) - mx, Y(a.y) - my) <= Math.hypot(X(b.x) - mx, Y(b.y) - my) ? a : b);
  };
  return svgBox;
}

/** Lines over years, labeled at their ends. series: {label, values, color}. The scale starts at zero. */
export function lines(title, xs, series, fmt) {
  const H = 168, top = 12, base = 138, L = 2, R = 82, max = Math.max(...series.flatMap(s => s.values)) * 1.12;
  const X = i => L + i / (xs.length - 1) * (W - L - R), Y = v => base - v / max * (base - top);
  const rule = h('line', { y1: top, y2: base, stroke: 'var(--ink-2)', 'stroke-dasharray': '3 2', visibility: 'hidden' });
  // keep end labels apart when lines finish close together
  const ends = series.map((s, i) => ({ i, y: Y(s.values.at(-1)) })).sort((a, b) => a.y - b.y);
  ends.forEach((e, k) => { if (k) e.y = Math.max(e.y, ends[k - 1].y + 30); });
  const at = e => { const r = e.currentTarget.ownerSVGElement.getBoundingClientRect(); return Math.max(0, Math.min(xs.length - 1, Math.round(((e.clientX - r.left) * W / r.width - L) / (W - L - R) * (xs.length - 1)))); };
  return frame(title, H, h('line', { x1: 0, x2: W - R, y1: base + .5, y2: base + .5, stroke: 'var(--axis)' }), rule,
    series.map(s => h('g', {}, h('polyline', { points: s.values.map((v, i) => `${X(i)},${Y(v)}`).join(' '), fill: 'none', stroke: s.color, 'stroke-width': 2.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }), h('circle', { cx: X(xs.length - 1), cy: Y(s.values.at(-1)), r: 4, fill: s.color }))),
    ends.map(({ i, y }) => h('g', {}, h('text', { x: W - R + 10, y: y + 1, class: 'strong' }, series[i].label), h('text', { x: W - R + 10, y: y + 15 }, fmt(series[i].values.at(-1))))),
    xs.map((x, i) => (i === 0 || i === xs.length - 1 || i === Math.floor(xs.length / 2)) && h('text', { x: X(i), y: base + 17, 'text-anchor': i ? i === xs.length - 1 ? 'end' : 'middle' : 'start' }, x)).filter(Boolean),
    h('rect', { x: 0, y: 0, width: W - R + 6, height: base, fill: 'transparent',
      onpointermove: e => { const i = at(e); rule.setAttribute('x1', X(i)); rule.setAttribute('x2', X(i)); rule.setAttribute('visibility', 'visible'); tip.show(e, { title: String(xs[i]), sub: series.map(s => `${s.label}: ${fmt(s.values[i])}`).join(' · ') }); },
      onpointerleave: () => { rule.setAttribute('visibility', 'hidden'); tip.hide(); } }));
}
