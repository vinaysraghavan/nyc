// What a bar in a chart or a row in a table can lead to on the map. Most need nothing extra from a layer: a bar named for a neighborhood or
// a borough goes there, and one named for a choice in a menu picks it. Items can also say so themselves, with `set`, `ll`, `nta`, or `view`.
// `still: true` keeps one from being linked.
import { h } from './util.js';

/** The box around a shape: [[west, south], [east, north]]. */
export function boxOf(...geometries) {
  const b = [[Infinity, Infinity], [-Infinity, -Infinity]];
  const walk = c => { if (typeof c[0] === 'number') for (const i of [0, 1]) { b[0][i] = Math.min(b[0][i], c[i]); b[1][i] = Math.max(b[1][i], c[i]); } else c.forEach(walk); };
  geometries.forEach(g => walk(g.coordinates));
  return b;
}
/** The middle of a shape's box: a spot to fly to. */
export const middle = g => { const [[w, s], [e, n]] = boxOf(g); return [(w + e) / 2, (s + n) / 2]; };
const same = (a, b) => Object.entries(a).every(([k, v]) => b[k] === v);

/** { set, on } for a setting, { ll, name, nta? } for a place, { boro, name } for a borough, or null when an item leads nowhere. */
export function target(item, label, { def, state = {}, ntas }) {
  if (item.still) return null;
  if (item.view) return { view: item.view, first: item.first, name: label };      // somewhere outside the city, so there is no neighborhood to describe
  if (item.set) {
    const on = same(item.set, state), back = k => def.controls.find(c => c.id === k)?.default ?? null;      // clicking a picked bar again lets go of it
    const off = Object.fromEntries(Object.keys(item.set).map(k => [k, back(k)]));
    return { on, set: on ? off : item.set, stays: same(item.set, off) };
  }
  if (item.ll) return { ll: item.ll, name: label };
  for (const c of def.controls || []) {
    const o = Array.isArray(c.options) && (!c.when || c.when(state)) && c.options.find(o => o.label === label && o.value !== c.default); if (!o) continue;
    const on = state[c.id] === o.value;
    return { on, set: { [c.id]: on ? c.default : o.value } };
  }
  const f = ntas.features.find(f => item.nta ? f.properties.nta === item.nta : f.properties.name === label);
  if (f) return { ll: [f.properties.x, f.properties.y], name: f.properties.name, nta: f };
  const boro = String(label).replace(/^The /, '');
  return ntas.features.some(f => f.properties.boro === boro) ? { boro: true, name: boro } : null;
}
export const verb = t => t.set ? t.on ? t.stays ? 'Selected' : 'Selected. Press to show everything again' : 'Press to see it on the map' : 'Press to go there';

/** Make the bars of a chart work as buttons. `find` gives an item's target; `go` follows it; `point` marks it on the map while the pointer is over it. */
export function wire(chart, { find, go, point }) {
  const all = (el, out = []) => { if (el.bar) out.push(el); for (const c of el.children || []) all(c, out); return out; };
  let places = 0, sets = 0;
  for (const g of all(chart)) {
    const t = find(g.bar, g.bar.label); if (!t) continue;
    t.set ? sets++ : places++;
    const act = () => { point?.(null); go(find(g.bar, g.bar.label)); };
    for (const [k, v] of Object.entries({ class: 'bar', role: 'button', tabindex: '0', 'aria-label': `${g.bar.label}: ${g.said}. ${verb(t)}.` })) g.setAttribute(k, v);
    if (t.set) g.setAttribute('aria-pressed', String(t.on));
    g.addEventListener('click', act);
    g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(); } });
    if (point && t.nta) { g.addEventListener('pointerenter', () => point(t.nta)); g.addEventListener('pointerleave', () => point(null)); }
  }
  if (!places && !sets) return chart;
  const svg = chart.children[1] || chart.children[0]; svg.setAttribute('role', 'group');          // a picture would hide its buttons from screen readers
  chart.append(h('p', { class: 'hint' }, places && sets ? 'Click a bar to go there or to see it on the map.' : places ? 'Click a bar to go there.' : 'Click a bar to see it on the map.'));
  return chart;
}
