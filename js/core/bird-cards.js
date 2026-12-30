// The bird map's numbers, and the photo cards, calendar, and photo quiz in its panel.
import { ramps } from './colors.js';
import { tip } from './tip.js';
import { fmt, h } from './util.js';

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const FEW = 20;                                                   // fewer visits than this in a month say little
const LEVEL = new Map([...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'].map((c, i) => [c, 100 * (i / 63) ** 2]));
/** Short names for the groups in data/birds.json, with a bird to picture each. The first is for all birds. */
export const GROUPS = [['All birds', 'Blue Jay'], ['Ducks and geese', 'Wood Duck'], ['Herons and divers', 'Great Blue Heron'], ['Shorebirds and gulls', 'American Oystercatcher'], ['Hawks and eagles', 'Red-tailed Hawk'],
  ['Woodpeckers', 'Red-bellied Woodpecker'], ['Hummingbirds and more', 'Ruby-throated Hummingbird'], ['Warblers', 'Blackburnian Warbler'], ['Sparrows and finches', 'American Goldfinch'], ['Other songbirds', 'Baltimore Oriole']];

/** The share of checklists, 0 to 100, that report bird `b` at place `p` in month `m` (0 to 11). */
export const share = (d, b, p, m) => LEVEL.get(d.birds[b].s[p * 12 + m]);
export const often = v => v < 1 ? 'fewer than 1%' : fmt.pct(v), some = v => v >= .5;
export const photo = b => b.f && `data/birds/${b.f}.webp`;
export const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const memo = new WeakMap();
/** An average place, with every place counting the same, so Central Park does not decide the answer. */
export function city(d, b, m) {
  if (!memo.has(d)) memo.set(d, new Map());
  const seen = memo.get(d), k = b * 12 + m;
  if (!seen.has(k)) seen.set(k, mean(d.places.flatMap((x, p) => x.lists[m] < FEW ? [] : [share(d, b, p, m)])));
  return seen.get(k);
}
/** The same, at place `p`, or at an average place when `p` is -1. Null when too few people went. */
export const at = (d, b, p, m) => p < 0 ? city(d, b, m) : d.places[p].lists[m] < FEW ? null : share(d, b, p, m);
/** How many kinds from group `g` a typical visit finds. */
export const kindsOf = (d, g, p, m) => d.birds.reduce((n, b, i) => b.g === g ? n + at(d, i, p, m) / 100 : n, 0);

/** Birds seen most often at a place in a month, and those that stand out: much more common there than at an average place or, for the whole city, than in the rest of the year. */
export function usual(d, p, m, { n = 6, g = -1 } = {}) {
  if (p >= 0 && d.places[p].lists[m] < FEW) return { common: [], special: [] };
  const all = d.birds.flatMap((b, i) => { const v = g < 0 || b.g === g ? at(d, i, p, m) : 0; return v >= (g < 0 ? 5 : 1) ? [{ i, name: b.name, v }] : []; }).sort((a, b) => b.v - a.v);
  const lift = x => x.v / Math.max(1, p < 0 ? mean(MONTHS.map((_, k) => city(d, x.i, k))) : city(d, x.i, m));
  const special = all.filter(x => x.v >= (p < 0 ? 8 : 12)).map(x => ({ ...x, lift: lift(x) })).filter(x => x.lift >= 1.7).sort((a, b) => b.lift * Math.sqrt(b.v) - a.lift * Math.sqrt(a.v)).slice(0, n);
  return { special, common: all.filter(x => !special.some(y => y.i === x.i)).slice(0, n) };
}
/** One bird to picture at a place: the one that stands out most, or else the most common. */
export function star(d, p, m, g = -1) {
  const { special, common } = usual(d, p, m, { n: 3, g });
  return (g < 0 ? special.find(x => x.v >= 20) || common[0] || special[0] : [...special, ...common].sort((a, b) => b.v - a.v)[0])?.i ?? -1;
}
/** Whether a bird has just come or is about to go. */
export function moving(d, b, p, m) {
  const [was, v, next] = [m + 11, m, m + 1].map(k => at(d, b, p, k % 12));
  if (was != null && v >= 2 * was && v - was >= 6) return 'Just arrived';
  return next != null && next <= v / 2 && v - next >= 6 ? 'Leaving soon' : null;
}
/** Where and when a bird is easiest to find, among places with enough visits to trust. */
export function bestChance(d, b) {
  let top = { v: 0 };
  d.places.forEach((x, p) => x.lists.forEach((n, m) => { if (n >= 40) { const v = share(d, b, p, m); if (v > top.v) top = { v, p, m }; } }));
  return top;
}

const img = (b, alt = '') => h('img', { src: photo(b), alt, width: 320, height: 320, decoding: 'async' });
const credit = b => h('small', {}, 'Photo, cropped: ', h('a', { href: `https://commons.wikimedia.org/wiki/File:${b.page}`, target: '_blank', rel: 'noopener' }, `${b.by}, ${b.lic}`));

/** Round photo buttons, one for each group of birds. */
export function flock(ctx, d, { b, g }) {
  const now = b >= 0 ? d.birds[b].g : g;
  return h('div', { class: 'legend' }, h('div', { class: 't' }, 'Or browse by type'), h('div', { class: 'flock' }, GROUPS.map(([label, name], i) =>
    h('button', { 'aria-pressed': String(now === i - 1), onclick: () => ctx.set({ bird: i ? `group-${i - 1}` : 'all' }) }, img(d.birds.find(x => x.name === name)), label))));
}

/** Photo cards of the birds to look for. Each one opens that bird. */
export function gallery(ctx, d, { g }, p, m) {
  const where = p < 0 ? '' : ` at ${d.places[p].name}`, { special, common } = usual(d, p, m, { g });
  const cards = xs => h('div', { class: 'cards' }, xs.map(x => { const tag = moving(d, x.i, p, m); return h('button', { onclick: () => ctx.set({ bird: x.name }) }, img(d.birds[x.i]), tag && h('em', {}, tag), h('b', {}, x.name), h('small', {}, `${often(x.v)} of visits`)); }));
  if (!special.length && !common.length) return h('div', { class: 'legend' }, h('div', { class: 't' }, `Birds to look for in ${MONTHS[m]}${where}`), h('p', { class: 'hint' }, p >= 0 && d.places[p].lists[m] < FEW ? 'Too few people reported visits this month to say.' : 'None of these are regular this month. Try another month.'));
  return h('div', { class: 'legend' }, special.length > 0 && [h('div', { class: 't' }, p < 0 ? `At their best in ${MONTHS[m]}` : `More common${where} than elsewhere in ${MONTHS[m]}`), cards(special)],
    common.length > 0 && [h('div', { class: 't' }, special.length ? 'Also easy to find' : `Seen most often in ${MONTHS[m]}${where}`), cards(common)]);
}

/** One bird, large, with the best place and month to find it. */
export function hero(ctx, d, b) {
  const x = d.birds[b], top = bestChance(d, b), place = d.places[top.p];
  return h('div', { class: 'hero' }, img(x, x.name), h('div', {}, h('b', {}, x.name), h('i', {}, x.latin),
    place && h('p', {}, `Your best chance is ${place.name} in ${MONTHS[top.m]}, when ${often(top.v)} of visits find one.`),
    h('div', { class: 'row' }, place && h('button', { class: 'btn', onclick: () => { ctx.set({ month: top.m + 1 }); ctx.flyTo({ center: place.ll, zoom: 12.5 }); } }, 'Take me there'),
      h('button', { class: 'btn', onclick: () => ctx.set({ bird: 'all' }) }, 'Back to all birds')),
    h('small', {}, h('a', { href: `https://en.wikipedia.org/wiki/${encodeURIComponent(x.wiki)}`, target: '_blank', rel: 'noopener' }, `Read about the ${x.name} on Wikipedia`)), credit(x)));
}

/** Who is here when: a row for each bird and a square for each month. */
export function calendar(ctx, d, { b, g }, p, m) {
  const { special, common } = usual(d, p, m, { g }), rows = b >= 0 ? [b] : [...special, ...common].slice(0, 10).map(x => x.i), c = ramps.green[ctx.theme];
  if (!rows.length) return null;
  const color = v => v == null || !some(v) ? 'var(--raised)' : c[[3, 10, 25, 45, 65].filter(k => v >= k).length];
  return h('div', { class: 'chart' }, h('div', { class: 't' }, `Who is here when${p < 0 ? '' : ` at ${d.places[p].name}`}`),
    h('div', { class: 'year' }, h('span'), MONTHS.map((name, k) => h('span', { class: k === m ? 'on' : '', title: name, onclick: () => ctx.set({ month: k + 1 }) }, name[0])),
      rows.map(i => [h('button', { onclick: () => ctx.set({ bird: d.birds[i].name }) }, d.birds[i].name), MONTHS.map((name, k) => { const v = at(d, i, p, k); return h('i', { c: color(v), class: k === m ? 'on' : '', onclick: () => { tip.hide(); ctx.set({ month: k + 1 }); },
        onpointermove: e => tip.show(e, { title: `${d.birds[i].name} in ${name}`, sub: v == null ? 'Too few visits to say' : some(v) ? `Found on ${often(v)} of visits` : 'Rarely or never found' }), onpointerleave: tip.hide }); })])),
    h('p', { class: 'hint' }, 'Stronger color means more visits find it. Click a month or a bird.'));
}

/** Name that bird: a photo and four names. Kept between redraws, so moving the month does not lose the question. */
let ask = null, score = [0, 0];
export function quiz(ctx, d, m) {
  const any = a => a[Math.floor(Math.random() * a.length)];
  if (!ask) {
    const pool = d.birds.map((_, i) => i).filter(i => d.birds[i].f && city(d, i, m) >= 5), b = any(pool), kin = pool.filter(i => i !== b && d.birds[i].g === d.birds[b].g), others = kin.length >= 3 ? kin : pool.filter(i => i !== b), options = [b];
    while (options.length < 4) { const i = any(others); if (!options.includes(i)) options.push(i); }
    ask = { b, m, options: options.sort((x, y) => d.birds[x].name.localeCompare(d.birds[y].name)), picked: null };
  }
  const { b, options, picked } = ask, x = d.birds[b], done = picked != null;
  const next = () => { ask = null; ctx.refresh(true); };
  return h('div', { class: 'spot' }, h('div', { class: 't' }, `Name that bird${score[1] ? `: ${score[0]} of ${score[1]} right` : ''}`), img(x, done ? x.name : 'A bird to identify'),
    h('div', { class: 'opts' }, options.map(i => h('button', { disabled: done, class: done && i === b ? 'right' : done && i === picked ? 'wrong' : '', onclick: () => { ask.picked = i; score[1]++; if (i === b) score[0]++; ctx.refresh(true); } }, d.birds[i].name))),
    done && [h('p', { class: 'hint', role: 'status' }, picked === b ? 'That’s right. ' : `It’s ${/^[AEIOU]/.test(x.name) ? 'an' : 'a'} ${x.name}. `, `In ${MONTHS[ask.m]}, ${often(city(d, b, ask.m))} of visits to an average place find one.`), credit(x),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: next }, 'Next bird'), h('button', { class: 'btn', onclick: () => { ask = null; ctx.set({ bird: x.name }); } }, 'Show it on the map'))]);
}
