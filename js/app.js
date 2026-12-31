import { collections, layers, topics, findMaps } from './layers/index.js';
import { icon as drawing } from './core/icons.js';
import { h, contains, parseHash, toHash, toCSV, fmt } from './core/util.js';
import { data } from './core/data.js';
import { tip } from './core/tip.js';
import { renderProfile } from './core/profile.js';
import { renderCollection } from './core/collection.js';
import { boxOf, target, verb, wire } from './core/links.js';
import { stops } from './core/tour.js';

// The map engine is most of the download, so the list of maps appears without waiting for it.
const engine = import('./core/map.js');
let createMap, loadStyle, LayerContext, HOME, pin, setLimits;

const $ = id => document.getElementById(id);
const byId = Object.fromEntries(layers.map(l => [l.id, l]));
/** Links to a map since merged into another open that one, with the settings its `was` gives, or works out from the old link's. */
const moved = Object.fromEntries(layers.flatMap(l => Object.entries(l.was || {}).map(([old, state]) => [old, s => ({ ...s, map: l.id, ...(typeof state === 'function' ? state(s) : state) })])));
const groups = Object.fromEntries(collections.map(c => [c.id, c]));
let page = null;                   // the open collection page, if any
const guesses = {};                // answers given this visit, by layer id
let map, ntas, summary, ctx = null, current = null, loaded = null, playing = 0, token = 0;
let homeZoom = 10, place = null, compare = null, comparing = false, marker = null;

const dark = matchMedia('(prefers-color-scheme: dark)');
const theme = () => document.documentElement.dataset.theme || (dark.matches ? 'dark' : 'light');
const status = msg => { $('status').textContent = msg || ''; };
const ntaAt = ll => ntas.features.find(f => contains(f.geometry, ll)) || null;

// ---------- address bar: every view is a link ----------
let ready = false;                 // until the incoming link is read, never overwrite it
let early;                         // what the panel shows while the map engine loads: a map or page id, or null for the list
function saveHash() {
  if (!ready) return;
  const s = { map: current?.id || page?.id };
  if (ctx?.def) for (const c of ctx.def.controls || []) if (String(ctx.state[c.id]) !== String(c.default)) s[c.id] = ctx.state[c.id];
  if (place) s.at = place.ll.map(v => v.toFixed(4)).join(',');
  if (compare) s.vs = compare.properties.nta;
  const c = map.getCenter();
  s.view = [c.lng.toFixed(4), c.lat.toFixed(4), map.getZoom().toFixed(2), Math.round(map.getPitch()), Math.round(map.getBearing())].join(',');
  history.replaceState(null, '', toHash(s));
}
const glide = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1400;
const flyTo = v => map.flyTo({ ...v, duration: glide() });
/** Follow a bar in a chart or a row in a table to what it is about. */
const findTarget = (item, label) => target(item, label, { def: ctx.def, state: ctx.state, ntas });
function goTo(t) {
  if (!t) return;
  if (t.set) return set(t.set);
  if (t.view) { if (t.first) set(t.first); return flyTo(t.view); }
  if (t.boro) return flyToAll(boxOf(...ntas.features.filter(f => f.properties.boro === t.name).map(f => f.geometry)));
  setPlace(t.ll, t.name, t.nta ? boxOf(t.nta.geometry) : true);
}
/** Move so that a whole box, [[west, south], [east, north]], is in view. */
const flyToAll = box => map.fitBounds(box, { padding: phone.matches ? 40 : 90, maxZoom: 14.5, duration: glide() });

// ---------- switching maps ----------
/** Fill the panel from the address before there is a map to draw on. */
function preview() {
  const { map: id } = parseHash(location.hash), to = moved[id]?.({ map: id }).map || id;
  early = byId[to] || groups[to] ? to : null; ++token;
  if (byId[to]) renderPanel(byId[to], null); else if (groups[to]) renderPage(groups[to], token); else renderIndex();
}
async function activate(id, given = {}, { keepView = false, touring = false } = {}) {
  if (!touring) tour = null;
  if (!ready) { history.replaceState(null, '', id ? `#map=${id}` : location.pathname + location.search); return preview(); }      // a click before the map is ready waits its turn
  if (restyling) { restyling.next = [id, given, { keepView, touring }]; return restyling.promise; }
  const shown = early; early = undefined;
  const mine = ++token, layer = byId[id], closeUp = current?.camera?.zoom > 12;
  stopPlaying(); ctx?.dispose(); ctx = null; loaded = null; current = layer || null; page = layer ? null : groups[id] || null;
  tip.hide(); mark(null); hideCaption(); status(''); setLimits(map, layer?.limits);
  if (closeUp && !layer?.camera && !keepView && !place) flyTo({ center: [-73.977, 40.706], zoom: homeZoom, pitch: 0, bearing: 0 });
  if (!layer) { if (shown === null && !page) { /* already on screen: leave the visitor's place in it alone */ } else if (page) renderPage(page, mine); else renderIndex(); drawOutline(); renderPlace(); saveHash(); return; }
  const state = Object.fromEntries((layer.controls || []).map(c => [c.id, c.id in given ? parse(c, given[c.id]) : c.default]));
  renderPanel(layer, null);
  const next = new LayerContext(map, { def: layer, state, summary, ntas, theme: theme(), data, status, set, refresh, setPlace, flyTo, flyToAll, updatePlace: () => { if (place) renderPlace(); } });
  try {
    const d = await layer.load(next);
    if (mine !== token) return;
    ctx = next; loaded = d;
    layer.mount(ctx, d); layer.update?.(ctx, d, state);
  } catch (e) {
    if (mine !== token) return;
    console.error(e); next.dispose(); ctx = null;
    $('body').replaceChildren(h('p', { class: 'finding' }, 'This map could not load its data.'), h('p', { class: 'dim' }, String(e.message || e)),
      h('button', { class: 'btn', onclick: () => activate(id, given) }, 'Try again'));
    return;
  }
  if (!keepView && layer.camera) flyTo(layer.camera);
  drawOutline(); renderPanel(layer, d_()); renderTime();
  if (place) layer.onPlace?.(ctx, loaded, place, { opening: true });       // a place picked on the last map carries over
  renderPlace(); saveHash();
}
const d_ = () => loaded;
function parse(c, v) {
  if (c.type === 'toggle') return v === true || v === 'true';
  if (c.type === 'range' || c.type === 'time') return Math.min(c.max, Math.max(c.min, +v || 0));
  // Settings with no list of choices, such as which legend entry is picked. Links carry them as text.
  if (!c.options) return v == null || v === '' ? c.default : typeof c.default !== 'string' && !Number.isNaN(+v) ? +v : v;
  const opts = typeof c.options === 'function' ? null : c.options.map(o => o.value);
  return !opts || !opts.length || opts.includes(v) ? v : c.default;      // an empty list is filled, and the choice checked, once the map's data loads
}

/** Change layer state. Layers and controls both come through here. */
function set(patch, { light = false } = {}) {
  if (!ctx) return;
  if (!light && Object.keys(patch).length) hideCaption();        // its words were about the settings it came with
  Object.assign(ctx.state, patch);
  ctx.def.update?.(ctx, loaded, ctx.state, patch);
  syncControls(patch);
  refresh(light);
}
function refresh(light) {
  if (!ctx) return;
  renderDynamic(ctx.def, loaded);
  if (!light) { renderTime(); saveHash(); }
  if (place) renderPlace();
}

// ---------- panel ----------
/** A map's drawing, or the number of a Streets Plan map. */
const badge = l => l.icon ? drawing(l.icon) : l.bullet;
/** Menu options, under headings when they have a group. */
const choices = (options, v) => {
  const opt = o => h('option', { value: o.value, selected: o.value === v }, o.label);
  if (!options.some(o => o.group)) return options.map(opt);
  return [...new Set(options.map(o => o.group))].map(g => h('optgroup', { label: g }, options.filter(o => o.group === g).map(opt)));
};
function renderSign(kids) { $('sign').replaceChildren(...kids); }
const go = id => ({ href: `#map=${id}`, onclick: e => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); activate(id); } });
const mapList = (topic, color) => h('ul', { class: 'index' }, layers.filter(l => l.topic === topic).map(l =>
  h('li', {}, h('a', go(l.id), h('span', { class: 'bullet s', c: color, 'aria-hidden': true }, badge(l)), h('span', {}, l.question, h('small', {}, l.form))))));
async function renderPage(c, mine) {
  document.title = `${c.name} · Legible City`;
  $('timebar').hidden = true;
  renderSign([h('button', { class: 'back', onclick: () => activate(null) }, '← All maps'), h('h1', {}, c.title)]);
  $('body').replaceChildren(h('p', { class: 'finding dim' }, 'Loading…')); $('body').scrollTop = 0;
  try {
    const facts = await data(c.facts);
    if (mine === token) $('body').replaceChildren(...renderCollection(c, facts, mapList(c.id, c.color)));
  } catch (e) {
    if (mine === token) $('body').replaceChildren(h('p', { class: 'finding' }, 'This page could not load its figures.'), h('button', { class: 'btn', onclick: () => activate(c.id) }, 'Try again'));
  }
}
const FIND = $('find').placeholder;
function renderIndex() {
  $('find').placeholder = 'Find a map, address, or neighborhood';
  document.title = 'Legible City: an interactive atlas of New York';
  $('timebar').hidden = true;
  renderSign([h('h1', {}, 'Legible City'), h('p', {}, 'New York, explained in maps you can question.')]);
  $('body').replaceChildren(...tourCard(),
    ...collections.map(c => h('a', { class: 'card', c: c.color, ...go(c.id) }, h('small', {}, 'New'), h('b', {}, c.title), h('span', {}, c.card))),
    ...topics.flatMap(t => [h('h2', {}, t.name), mapList(t.id, t.color)]),
    h('h2', {}, 'About'), h('p', { class: 'dim' }, 'Built from public data', h('span', { id: 'built' }), '. Not affiliated with the City of New York or the MTA. Addresses you search are sent to the city’s GeoSearch service and are not stored here.'));
  data('summary').then(s => { if ($('built')) $('built').textContent = `, last updated ${new Date(s.built + 'T12:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}`; }, () => {});
  $('body').scrollTop = 0;
}

function renderPanel(layer, d) {
  const group = groups[layer.topic], topic = group || topics.find(t => t.id === layer.topic);
  document.title = `${layer.question} · Legible City`;
  document.documentElement.style.setProperty('--topic', topic.color);
  renderSign([h('button', { class: 'back', onclick: () => activate(group?.id || null) }, group ? `← ${group.name}` : '← All maps'),
    h('div', { class: 'head' }, h('span', { class: 'bullet', c: topic.color, 'aria-hidden': true }, badge(layer)), h('h1', {}, layer.question))]);
  if (!d) { $('timebar').hidden = true; $('body').replaceChildren(h('p', { class: 'finding dim' }, 'Loading…')); return; }
  $('body').replaceChildren(
    h('div', { id: 'guess' }), h('div', { id: 'answer' }), h('div', { id: 'controls' }), h('div', { id: 'dynamic' }),
    layer.views ? h('div', {}, h('h2', {}, 'Places to look'), h('div', { class: 'views' }, layer.views.map((v, i) =>
      h('button', { c: topic.color, onclick: () => showView(layer, i) }, h('b', {}, v.label), v.text)))) : '',
    h('div', { class: 'actions' },
      layer.table && h('button', { class: 'btn', onclick: () => openTable(layer) }, 'See the numbers'),
      h('button', { class: 'btn', onclick: copyLink }, 'Copy link to this view')),
    h('details', { open: true }, h('summary', {}, 'How to read this map'), h('p', {}, layer.read)),
    h('details', {}, h('summary', {}, 'What this map can’t tell you'), h('ul', {}, layer.caveats.map(c => h('li', {}, c)))),
    h('details', {}, h('summary', {}, 'Where the data comes from'), h('ul', {}, layer.sources(summary).map(s => h('li', {}, h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.name), s.when && h('div', { class: 'dim' }, s.when))))));
  $('body').scrollTop = 0;
  $('find').placeholder = layer.findLabel || FIND;
  renderGuess(layer, d); renderControls(layer); renderDynamic(layer, d);
}

// ---------- the walkthrough: a note on each map in turn, one topic after another ----------
let tour = null, reached = 0, waiting = null;      // the stop being shown; the last one seen; and one asked for before the map was ready
const topicOf = i => groups[byId[stops[i].map].topic] || topics.find(t => t.id === byId[stops[i].map].topic);
async function showStop(i) {
  if (!ready) { waiting = i; status('Starting the walkthrough…'); return; }
  const s = stops[i], layer = byId[s.map], v = layer.views.find(v => v.label === s.view), topic = topicOf(i), last = i === stops.length - 1;
  const mates = stops.filter((_, k) => topicOf(k) === topic), after = stops.findIndex((_, k) => k > i && topicOf(k) !== topic);
  if (place) clearPlace();
  tour = reached = i;
  const next = h('button', { class: 'btn primary', 'aria-describedby': 'caption-text', onclick: () => { if (!last) return showStop(i + 1); reached = 0; activate(null); } }, last ? 'See all maps' : 'Next →');
  note(topic.color, s.title || v.label, [h('div', { id: 'caption-text' }, h('p', {}, s.text || v.text), h('p', { class: 'tip' }, h('strong', {}, 'Try it: '), s.tip)),
    h('div', { class: 'row' }, h('button', { class: 'btn', 'aria-label': 'Previous map', disabled: i === 0, onclick: () => showStop(i - 1) }, '←'),
      after > 0 && h('button', { class: 'btn quiet', title: `Go to ${topicOf(after).name}`, onclick: () => showStop(after) }, 'Skip topic'), next)], endTour,
    h('small', {}, `${topic.name}, ${mates.indexOf(s) + 1} of ${mates.length}`));
  $('caption').append(h('div', { class: 'progress', role: 'img', 'aria-label': `Map ${i + 1} of ${stops.length}` }, h('span', { style: `width:${100 * (i + 1) / stops.length}%` })));
  next.focus({ preventScroll: true });
  await activate(s.map, v.state, { keepView: true, touring: true });
  if (tour === i && current === layer) flyTo({ pitch: 0, bearing: 0, ...v.camera });
}
function endTour() { tour = null; hideCaption(); }
/** The way in, on the home page. After leaving partway, it leads back to the same map. */
function tourCard() {
  const intro = `${stops.length} maps, one click at a time, each with something to notice and something to try. Skip any topic you like.`;
  if (!reached) return [h('button', { class: 'card start', c: 'var(--ink)', onclick: () => showStop(0) }, h('b', {}, 'New here? Take a walkthrough'), h('span', {}, intro))];
  return [h('button', { class: 'card start', c: 'var(--ink)', onclick: () => showStop(reached) }, h('b', {}, 'Continue the walkthrough'), h('span', {}, `Map ${reached + 1} of ${stops.length}: ${byId[stops[reached].map].question}`)),
    h('button', { class: 'btn quiet again', onclick: () => showStop(0) }, 'Start from the beginning')];
}
/** Put a note on the map. */
function note(color, title, kids, close, over) {
  $('caption').style.setProperty('--c', color);
  $('caption').replaceChildren(h('button', { class: 'x', 'aria-label': 'Close this note', onclick: close }, '×'), ...(over ? [over] : []), h('b', {}, title), ...kids);
  $('caption').hidden = false;
}

// ---------- places to look: the words stay beside the map, and one leads to the next ----------
function showView(layer, i) {
  const v = layer.views[i], n = layer.views.length, box = $('caption'), from = box.contains(document.activeElement) && document.activeElement.dataset.way;
  tour = null;
  if (v.state) { set(v.state); renderControls(layer); }
  flyTo(v.camera);
  const step = (way, label, sign) => h('button', { class: 'btn', 'data-way': way, 'aria-label': `${label}: ${layer.views[(i + n + (way === 'next' ? 1 : -1)) % n].label}`, onclick: () => showView(layer, (i + n + (way === 'next' ? 1 : -1)) % n) }, sign);
  note(document.documentElement.style.getPropertyValue('--topic'), v.label, [h('p', {}, v.text),
    ...(n > 1 ? [h('div', { class: 'row' }, step('back', 'Previous place', '←'), h('span', { class: 'dim' }, `${i + 1} of ${n}`), step('next', 'Next place', 'Next →'))] : [])], hideCaption);
  if (from) box.querySelector(`[data-way=${from}]`)?.focus();
  document.querySelectorAll('.views button').forEach((b, k) => { k === i ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'); });
}
function hideCaption() { if (tour != null || $('caption').hidden) return;      // the walkthrough's note stays while the visitor tries things
  $('caption').hidden = true; document.querySelectorAll('.views button').forEach(b => b.removeAttribute('aria-current')); }

function renderGuess(layer, d) {
  const g = layer.guess?.(d, summary), box = $('guess');
  const reveal = () => { const p = h('p', { class: 'finding' }, layer.finding(d, summary)); box.replaceChildren(p); };
  if (!g) return reveal();
  const done = picked => {
    guesses[layer.id] = { picked }; renderDynamic(layer, d); const right = g.options ? picked === g.answer : Math.abs(picked - g.answer) <= g.close;
    box.replaceChildren(h('div', { class: 'guess' }, h('p', { class: 'result' }, h('b', {}, right ? (g.options ? 'That’s right.' : 'Very close.') : g.options ? `It’s ${g.options[g.answer]}.` : `It’s ${g.fmt(g.answer)}.`), g.options ? null : `You guessed ${g.fmt(picked)}. `, layer.finding(d, summary))));
  };
  const was = guesses[layer.id];
  if (was) return was.picked == null ? reveal() : done(was.picked);
  const skip = h('button', { class: 'btn quiet', onclick: () => { guesses[layer.id] = { picked: null }; reveal(); renderDynamic(layer, d); } }, 'Just show me');
  if (g.options) box.replaceChildren(h('div', { class: 'guess' }, h('b', { class: 'q' }, g.prompt), h('div', { class: 'opts' }, g.options.map((o, i) => h('button', { class: 'btn', onclick: () => done(i) }, o))), h('div', { class: 'row' }, skip)));
  else {
    const out = h('div', { class: 'val' }, g.fmt(g.start));
    const r = h('input', { type: 'range', min: g.min, max: g.max, step: g.step, 'aria-label': g.prompt, oninput: e => { out.textContent = g.fmt(+e.target.value); } });
    r.value = g.start;
    box.replaceChildren(h('div', { class: 'guess' }, h('b', { class: 'q' }, g.prompt), out, r, h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: () => done(+r.value) }, 'Check my guess'), skip)));
  }
}

function renderControls(layer) {
  $('controls').replaceChildren(...(layer.controls || []).filter(c => c.type !== 'time' && c.type !== 'hidden').map(c => {
    const v = ctx.state[c.id];
    if (c.type === 'select') return h('div', { class: 'control' }, h('label', { for: 'c-' + c.id }, c.label),
      h('select', { id: 'c-' + c.id, onchange: e => set({ [c.id]: e.target.value }) }, choices(c.options, v)));
    if (c.type === 'toggle') return h('div', { class: 'control' }, h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'c-' + c.id, checked: v, onchange: e => set({ [c.id]: e.target.checked }) }), c.label));
    if (c.type === 'range') {
      const out = h('span', {}, c.fmt(v));
      const r = h('input', { type: 'range', id: 'c-' + c.id, min: c.min, max: c.max, step: c.step, oninput: e => { out.textContent = c.fmt(+e.target.value); set({ [c.id]: +e.target.value }); } });
      r.value = v;
      return h('div', { class: 'control' }, h('label', { for: 'c-' + c.id }, c.label, ' ', out), r);
    }
    return h('div', { class: 'control' }, h('div', { class: 'lab', id: 'l-' + c.id }, c.label), h('div', { class: 'seg', role: 'radiogroup', 'aria-labelledby': 'l-' + c.id },
      c.options.map(o => h('label', {}, h('input', { type: 'radio', name: c.id, checked: o.value === v, onchange: () => set({ [c.id]: o.value }) }), h('span', {}, o.label)))));
  }));
  hideControls();
}
/** Hide settings that do nothing in the current view. */
function hideControls() {
  for (const c of ctx.def.controls || []) if (c.when && c.type !== 'time') { const el = $('c-' + c.id) || $('l-' + c.id); if (el) el.closest('.control').hidden = !c.when(ctx.state); }
}

/** A chart or legend can change a setting too, so keep the buttons in step. */
function syncControls(patch) {
  for (const c of ctx.def.controls || []) {
    if (!(c.id in patch)) continue;
    if (c.type === 'segmented') $('controls').querySelectorAll(`input[name="${c.id}"]`).forEach((r, i) => { r.checked = c.options[i].value === patch[c.id]; });
    else if (c.type === 'select' && $('c-' + c.id)) $('c-' + c.id).value = patch[c.id];
    else if (c.type === 'toggle' && $('c-' + c.id)) $('c-' + c.id).checked = !!patch[c.id];
    else if (c.type === 'range' && $('c-' + c.id)) { const r = $('c-' + c.id); r.value = patch[c.id]; r.closest('.control').querySelector('label span').textContent = c.fmt(patch[c.id]); }
  }
  hideControls();
}

function renderDynamic(layer, d) {
  const box = $('dynamic'); if (!box) return;
  // Legend buttons are rebuilt on every change; put keyboard focus back where it was.
  // Charts and counts would give the quiz away, so they wait for a guess or a skip.
  const pending = !!layer.guess && !guesses[layer.id];
  box.classList.toggle('pending', pending);
  const spots = () => [...box.querySelectorAll('button, [role=button]')], all = spots(), focus = all.indexOf(document.activeElement);
  const chart = [layer.chart?.(ctx, d, ctx.state, place)].flat().filter(Boolean).map(c => c.classList?.contains('chart') ? wire(c, { find: findTarget, go: goTo, point: f => mark(f && { ...f, geometry: f.geometry }) }) : c);
  box.replaceChildren(...[layer.legend?.(ctx, d, ctx.state), pending ? chart.length > 0 && h('p', { class: 'dim' }, 'A chart appears here after you guess or skip the question.') : chart].flat().filter(Boolean));
  if (focus >= 0) spots()[focus]?.focus({ preventScroll: true });
}

// ---------- time control ----------
const ICON = { play: 'M6 4l14 8-14 8z', pause: 'M6 4h4v16H6zM14 4h4v16h-4z' };
const icon = d => { const s = h('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }); s.append(h('path', { d })); return s; };
function renderTime() {
  const c = ctx?.def.controls?.find(c => c.type === 'time'), bar = $('timebar');
  if (!c || c.when && !c.when(ctx.state)) { bar.hidden = true; stopPlaying(); return; }
  const v = ctx.state[c.id];
  if (bar.dataset.for !== ctx.def.id || bar.hidden) {
    bar.dataset.for = ctx.def.id;
    const r = h('input', { type: 'range', min: c.min, max: c.max, step: 1, 'aria-label': c.label, oninput: e => { stopPlaying(); step(c, +e.target.value); }, onchange: saveHash });
    bar.replaceChildren(h('button', { class: 'play', onclick: () => playing ? stopPlaying() : play(c) }), h('output', {}), r);
  }
  bar.hidden = false;
  bar.querySelector('input').value = v;
  bar.querySelector('input').setAttribute('aria-valuetext', c.fmt(v));
  bar.querySelector('output').textContent = c.fmt(v);
  const b = bar.querySelector('button');
  b.replaceChildren(icon(playing ? ICON.pause : ICON.play)); b.setAttribute('aria-label', playing ? 'Pause' : `Play ${c.label.toLowerCase()}`);
}
function step(c, v) { hideCaption(); set({ [c.id]: v }, { light: true }); renderTime(); }
function play(c) {
  if (!c.loop && ctx.state[c.id] >= c.max) step(c, c.min);
  playing = setInterval(() => {
    const v = ctx.state[c.id] + 1;
    if (v > c.max && !c.loop) return stopPlaying();
    step(c, v > c.max ? c.min : v);
  }, c.speed || 900);
  renderTime();
}
function stopPlaying() { if (!playing) return; clearInterval(playing); playing = 0; if (ctx) { renderTime(); saveHash(); } }

// ---------- places: click or search ----------
function setPlace(ll, label, fly) {
  const nta = ntaAt(ll);
  if (comparing && nta?.properties.ok) { compare = nta; comparing = false; return afterPlace(); }
  place = { ll, label, nta }; comparing = false;
  marker?.remove(); marker = pin(map, ll);
  if (Array.isArray(fly)) flyToAll(fly);
  else if (fly) flyTo({ center: ll, zoom: Math.max(map.getZoom(), current?.placeZoom || 13.5) });
  afterPlace(!!fly);
  // Keep the chosen spot clear of the profile card.
  if (!fly && !phone.matches) { const x = map.project(ll).x, edge = $('stage').clientWidth - 430; if (x > edge) map.panBy([x - edge, 0]); }
}
function clearPlace() { place = compare = null; comparing = false; marker?.remove(); marker = null; $('profile').hidden = true; afterPlace(); }
function afterPlace(flying = false) { renderPlace(); drawOutline(); if (ctx) { ctx.def.onPlace?.(ctx, loaded, place, { flying }); renderDynamic(ctx.def, loaded); } saveHash(); }
function renderPlace() {
  if (!place) { if ($('answer')) $('answer').replaceChildren(); return; }
  const answer = ctx?.def.answer?.(ctx, loaded, place, ctx.state);
  // The open map's own answer for the other neighborhood too, where it can be worked out from a spot alone.
  const other = compare && ctx?.def.answer && (!ctx.def.onPlace || ctx.def.compares) ? ctx.def.answer(ctx, loaded, { ll: [compare.properties.x, compare.properties.y], label: compare.properties.name, nta: compare }, ctx.state) : null;
  renderProfile($('profile'), { nta: place.nta, compare, all: ntas.features.filter(f => f.properties.ok), city: summary.city, theme: theme(), answer, other, comparing,
    onclose: clearPlace, oncompare: () => { if (compare) compare = null; else comparing = !comparing; afterPlace(); } });
}
function drawOutline() {
  if (restyling) return;      // drawn when the new base map is ready
  const id = 'picked', col = theme() === 'dark' ? '#fff' : '#17181a';
  const sel = [[place?.nta, col], [compare, theme() === 'dark' ? '#e76624' : '#d9541a']].filter(a => a[0]).map(([f, color]) => ({ ...f, properties: { color } }));
  const fc = { type: 'FeatureCollection', features: sel };
  if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: fc }); else map.getSource(id).setData(fc);
  if (!map.getLayer(id)) map.addLayer({ id, type: 'line', source: id, paint: { 'line-color': ['get', 'color'], 'line-width': 3 }, layout: { 'line-join': 'round' } });
  else map.moveLayer(id);
  // On the index page, show neighborhood borders so there is something to explore at once.
  if (!map.getSource('home')) {
    map.addSource('home', { type: 'geojson', data: ntas });
    map.addLayer({ id: 'home-fill', type: 'fill', source: 'home', paint: { 'fill-color': theme() === 'dark' ? '#4a9cf0' : '#257de0', 'fill-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], .3, 0.04] } }, id);
    map.addLayer({ id: 'home-line', type: 'line', source: 'home', paint: { 'line-color': theme() === 'dark' ? '#6d747c' : '#8f959c', 'line-width': .8 } }, id);
  }
  // What the pointer is on. Lines get an edge on both sides, so their own color still shows.
  if (!map.getSource('hover')) {
    map.addSource('hover', { type: 'geojson', data: NOTHING });
    map.addLayer({ id: 'hover-line', type: 'line', source: 'hover', filter: ['!=', ['geometry-type'], 'Point'], layout: { 'line-join': 'round' }, paint: { 'line-color': col, 'line-width': 2, 'line-gap-width': ['get', 'gap'] } });
    map.addLayer({ id: 'hover-ring', type: 'circle', source: 'hover', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': ['get', 'r'], 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': col, 'circle-stroke-width': 2 } });
  } else for (const l of ['hover-line', 'hover-ring']) map.moveLayer(l);
  for (const l of ['home-fill', 'home-line']) map.setLayoutProperty(l, 'visibility', current ? 'none' : 'visible');
}

// ---------- pointer on the map ----------
let hovered = null, marked = null, shapes = new Map();
const NOTHING = { type: 'FeatureCollection', features: [] }, TOO_BIG = 4000;       // points in a shape: more than this is slow to redraw as the pointer moves
/** Outline one shape or ring one dot on the map; null clears it. */
function mark(f) {
  const key = f && `${f.source} ${f.layer?.id} ${f.id ?? JSON.stringify(f.properties)}`; if (key === marked) return;
  const src = !restyling && map?.getSource('hover'); marked = src ? key : null; if (!src) return;
  const g = f && whole(f), p = f?.layer?.paint || {}, num = v => typeof v === 'number' ? v : 0;
  src.setData(g ? { type: 'Feature', properties: { gap: /Line/.test(g.type) ? num(p['line-width']) : 0, r: Math.max(5, num(p['circle-radius']) + num(p['circle-stroke-width'])) + 1.5 }, geometry: g } : NOTHING);
}
/** The map draws shapes in tiles, so what is under the pointer may be only a piece. Find the whole shape, or null if it is too big to outline. */
function whole(f) {
  const size = c => typeof c[0] === 'number' ? 1 : c.reduce((n, x) => n + size(x), 0), fits = g => g && size(g.coordinates) <= TOO_BIG ? g : null;
  if (/Point/.test(f.geometry.type)) return f.geometry.type === 'Point' && f.layer?.type === 'circle' ? f.geometry : null;
  if (!f.source) return fits(f.geometry);
  if (/extrusion/.test(f.layer.type)) return null;
  const src = map.getSource(f.source); if (src.type !== 'geojson') return fits(f.geometry);
  const d = src.serialize().data; if (d.type === 'Feature') return fits(d.geometry); if (!d.features) return null;
  const name = x => x.id ?? JSON.stringify(x.properties);
  if (shapes.get(f.source)?.d !== d) shapes.set(f.source, { d, by: new Map(d.features.map(x => [name(x), x])) });
  return fits(shapes.get(f.source).by.get(name(f))?.geometry);
}
const leave = () => { tip.hide(); mark(null); };
function bindPointer() {
  map.on('mousemove', e => {
    if (!current) {
      const f = map.queryRenderedFeatures(e.point, { layers: ['home-fill'] })[0];
      if (hovered !== null && hovered !== f?.id) map.setFeatureState({ source: 'home', id: hovered }, { hover: false });
      hovered = f?.id ?? null;
      if (f) map.setFeatureState({ source: 'home', id: f.id }, { hover: true });
      map.getCanvas().style.cursor = f ? 'pointer' : '';
      return f ? tip.show(e.originalEvent, { title: f.properties.name, sub: f.properties.ok ? `${fmt.int(f.properties.pop)} residents` : f.properties.boro }) : tip.hide();
    }
    const s = ctx?.hoverSpec; if (!s) return leave();
    const f = ctx.pick(e.point, s.layers, s.slop), t = f && s.describe(f, e.lngLat);
    map.getCanvas().style.cursor = t ? 'pointer' : '';
    if (!t) return leave();
    tip.show(e.originalEvent, t); mark(f);
  });
  map.getCanvas().addEventListener('pointerleave', leave);
  map.on('click', e => {
    const ll = [e.lngLat.lng, e.lngLat.lat];
    leave();
    if (ctx?.def.onClick?.(ctx, loaded, e)) return;
    setPlace(ll, null, false);
  });
  map.on('moveend', saveHash);
}

// ---------- search ----------
function bindSearch() {
  const input = $('find'), list = $('find-list'); let items = [], at = -1, timer, ask = 0;
  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); at = -1; };
  const choose = i => { const d = items[i]; if (!d) return; input.value = d.name; close(); input.blur(); if (d.map) { input.value = ''; activate(d.map); return; } d.set ? set(d.set) : setPlace(d.ll, d.name, true); };
  const draw = note => {
    list.replaceChildren(...(items.length ? items.map((d, i) => h('li', { role: 'option', id: `f${i}`, 'aria-selected': String(i === at), onpointerdown: e => { e.preventDefault(); choose(i); } }, d.name, h('small', {}, d.sub))) : [h('li', { class: 'none' }, note)]));
    list.hidden = false; input.setAttribute('aria-expanded', 'true');
    if (at >= 0) input.setAttribute('aria-activedescendant', `f${at}`);
  };
  input.addEventListener('input', () => {
    clearTimeout(timer); const q = input.value.trim(), mine = ++ask;
    if (q.length < 2) return close();
    const about = findMaps(q).filter(l => l !== current).map(l => ({ name: l.question, sub: 'Map', map: l.id }));
    const local = [...(ctx?.def.find?.(loaded, q) || []), ...about, ...ntas.features.filter(f => f.properties.name.toLowerCase().includes(q.toLowerCase())).slice(0, 4).map(f => ({ name: f.properties.name, sub: `Neighborhood in ${f.properties.boro}`, ll: [f.properties.x, f.properties.y] }))];
    items = local; at = -1; draw('Searching…');
    timer = setTimeout(async () => {
      let note = 'No match. Try a street address with the borough, or a topic such as “rent.”';
      try {
        const r = await fetch(`https://geosearch.planninglabs.nyc/v2/autocomplete?size=5&text=${encodeURIComponent(q)}`).then(r => r.json());
        if (mine !== ask) return;
        items = [...local, ...r.features.map(f => ({ name: f.properties.name, sub: [f.properties.borough, f.properties.postalcode].filter(Boolean).join(' '), ll: f.geometry.coordinates }))];
      } catch { note = 'Address search is unavailable right now. Map topics and neighborhood names still work.'; }
      if (mine === ask) draw(note);
    }, 220);
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (items.length) { at = (at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; draw(); } }
    else if (e.key === 'Enter') choose(Math.max(at, 0)); else if (e.key === 'Escape') close();
  });
  input.addEventListener('blur', () => setTimeout(close, 100));
}

// ---------- table view ----------
function openTable(layer) {
  const { title, columns, rows } = layer.table(ctx, loaded, ctx.state), dlg = $('table-dialog'); let key = columns[1].key, dir = -1, asked = ''; const MOST = 3000;       // more rows than this would freeze the page
  const draw = () => {
    const plain = v => String(v ?? '').toLowerCase(), hits = asked ? rows.filter(r => columns.some(c => plain(c.fmt ? c.fmt(r[c.key]) : r[c.key]).includes(asked))) : rows, sorted = [...hits].sort((a, b) => (a[key] > b[key] ? 1 : a[key] < b[key] ? -1 : 0) * dir);
    body.replaceChildren(h('table', {}, h('thead', {}, h('tr', {}, columns.map(c => h('th', { class: c.fmt && 'num', 'aria-sort': c.key === key ? (dir > 0 ? 'ascending' : 'descending') : 'none' },
      h('button', { onclick: () => { dir = c.key === key ? -dir : c.fmt ? -1 : 1; key = c.key; draw(); } }, c.label, c.key === key ? (dir > 0 ? ' ↑' : ' ↓') : ''))))),
      h('tbody', {}, sorted.slice(0, MOST).map(r => h('tr', {}, columns.map((c, i) => h('td', { class: c.fmt && 'num' }, first(r, i, r[c.key] == null ? 'n/a' : c.fmt ? c.fmt(r[c.key]) : r[c.key]))))))),
      !sorted.length && h('p', { class: 'dim' }, 'No rows match.'),
      sorted.length > MOST && h('p', { class: 'dim' }, `These are the first ${fmt.int(MOST)} of ${fmt.int(sorted.length)} rows. Download the CSV for all of them.`));
  };
  const body = h('div', { class: 'wrap' });
  /** The name at the start of a row leads to the place it is about. */
  const first = (r, i, text) => { const t = i === 0 && findTarget(r, r[columns[0].key]); return t ? h('button', { class: 'link', title: verb(t).replace('Press', 'Click'), onclick: () => { dlg.close(); goTo(t); } }, text) : text; };
  const search = rows.length > 12 && h('input', { type: 'search', placeholder: 'Search the table', 'aria-label': 'Search the table', oninput: e => { asked = e.target.value.trim().toLowerCase(); draw(); } });
  const save = () => { const a = h('a', { href: URL.createObjectURL(new Blob([toCSV(columns, rows)], { type: 'text/csv' })), download: `${layer.id}.csv` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
  dlg.replaceChildren(h('header', {}, h('h2', { id: 'table-title' }, title), search, h('button', { class: 'btn', onclick: save }, 'Download CSV'), h('button', { class: 'btn', autofocus: '', onclick: () => dlg.close() }, 'Close')), body);
  draw(); dlg.showModal();
}
async function copyLink(e) {
  saveHash(); const b = e.target;
  try { await navigator.clipboard.writeText(location.href); b.textContent = 'Link copied'; } catch { b.textContent = 'Copy the link from the address bar'; }
  setTimeout(() => { b.textContent = 'Copy link to this view'; }, 2500);
}

// ---------- map buttons ----------
function bindTools() {
  const svg = (...ds) => { const s = h('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }); s.append(...ds.map(d => h('path', { d }))); return s; };
  const btn = (label, ic, onclick) => h('button', { 'aria-label': label, title: label, onclick }, ic);
  const tilt = btn('Tilt the map', svg('M3 17l5-9h8l5 9z', 'M8 17l2-9', 'M16 17l-2-9'), () => map.easeTo({ pitch: map.getPitch() > 10 ? 0 : 55, bearing: map.getPitch() > 10 ? 0 : -18 }));
  map.on('pitchend', () => tilt.setAttribute('aria-pressed', String(map.getPitch() > 10)));
  $('tools').append(
    h('div', { class: 'group' }, btn('Zoom in', svg('M12 5v14M5 12h14'), () => map.zoomIn()), btn('Zoom out', svg('M5 12h14'), () => map.zoomOut()), btn('See the whole city', svg('M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'), () => { map.fitBounds(HOME, { padding: 20, pitch: 0, bearing: 0 }); }), tilt),
    h('div', { class: 'group' }, btn('Find my location', svg('M12 3v4M12 17v4M3 12h4M17 12h4', 'M12 8a4 4 0 100 8 4 4 0 000-8z'), locate),
      btn('Switch light or dark', svg('M20 14.5A8.5 8.5 0 119.5 4a7 7 0 0010.5 10.5z'), () => { const t = theme() === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = t; try { localStorage.setItem('theme', t); } catch { /* private mode */ } retheme(); })));
}
function locate() {
  status('Finding you…');
  navigator.geolocation.getCurrentPosition(p => {
    const ll = [p.coords.longitude, p.coords.latitude]; status('');
    if (ntaAt(ll)) setPlace(ll, 'Your location', true); else { status('You appear to be outside New York City.'); setTimeout(status, 4000); }
  }, () => { status('Location is off. You can search for an address instead.'); setTimeout(status, 4000); }, { timeout: 8000 });
}
/** Swapping light and dark reloads the base map, which can't take new layers until it is done. A map opened meanwhile waits here. */
let restyling = null, restyles = 0;
async function retheme() {
  document.documentElement.toggleAttribute('data-dark', theme() === 'dark');
  const turn = ++restyles;
  if (!restyling) { let done; const promise = new Promise(r => { done = r; }); restyling = { promise, done, next: null }; }
  const finish = () => { if (turn !== restyles) return; const { next, done } = restyling; restyling = null; done(activate(...next)); };
  let style; try { style = await loadStyle(theme() === 'dark'); } catch (e) { console.error(e); }
  if (turn !== restyles) return;
  restyling.next ||= [current?.id || page?.id, ctx ? { ...ctx.state } : {}, { keepView: true, touring: tour != null }];
  if (!style) return finish();
  ++token; stopPlaying(); ctx?.dispose(); ctx = null;
  map.once('style.load', finish); map.setStyle(style, { diff: false });
}

// ---------- phone: the panel is a sheet ----------
const phone = matchMedia('(max-width: 820px)');
function bindSheet() {
  // On phones the profile opens inside the sheet, so the map and the pin stay in view.
  const place = () => {
    (phone.matches ? $('panel') : $('stage')).append($('profile'));
    map.setPadding({ top: 0, left: 0, right: 0, bottom: phone.matches ? Math.round(innerHeight * .46) : 0 });
  };
  place(); phone.addEventListener('change', place);
  map.fitBounds(HOME, { padding: phone.matches ? 10 : 20, duration: 0 }); homeZoom = map.getZoom();
  const p = $('panel'), b = $('sheet-handle'), sizes = ['peek', 'half', 'full']; let y0 = null, moved = false;
  const to = s => { p.dataset.size = s; b.setAttribute('aria-expanded', String(s === 'full')); };
  to('half');
  b.addEventListener('click', () => { if (moved) { moved = false; return; } to(p.dataset.size === 'full' ? 'half' : p.dataset.size === 'half' ? 'full' : 'half'); });
  b.addEventListener('pointerdown', e => { y0 = e.clientY; moved = false; b.setPointerCapture(e.pointerId); });
  b.addEventListener('pointerup', e => { if (y0 == null) return; const d = e.clientY - y0; y0 = null; if (Math.abs(d) > 24) { moved = true; to(sizes[Math.min(2, Math.max(0, sizes.indexOf(p.dataset.size) + (d < 0 ? 1 : -1)))]); } });
}

async function start() {
  document.documentElement.toggleAttribute('data-dark', theme() === 'dark');
  let open = preview;      // until there is a map, a followed link only changes the panel
  addEventListener('hashchange', () => { open(); });
  preview();
  let style;
  [ntas, summary, style] = await Promise.all([data('nta'), data('summary'), engine.then(m => { ({ createMap, loadStyle, LayerContext, HOME, pin, setLimits } = m); return loadStyle(theme() === 'dark'); })]);
  map = createMap('map', style);
  await new Promise(r => map.once('style.load', r));
  bindPointer(); bindSearch(); bindTools(); bindSheet();
  dark.addEventListener('change', () => { if (!document.documentElement.dataset.theme) retheme(); });
  open = async () => {
    let s = parseHash(location.hash); ready = true;
    if (moved[s.map]) s = moved[s.map](s);
    const v = s.view?.split(',').map(Number);
    const ok = v?.length >= 3 && v.every(Number.isFinite);
    setLimits(map, byId[s.map]?.limits);        // before the camera moves, or a far view would be pulled back
    if (ok) map.jumpTo({ center: [v[0], v[1]], zoom: v[2], pitch: v[3] || 0, bearing: v[4] || 0 });
    const at = s.at?.split(',').map(Number), vs = ntas.features.find(f => f.properties.nta === s.vs);
    await activate(s.map, s, { keepView: ok });
    if (at?.length === 2 && at.every(Number.isFinite)) { setPlace(at, null, false); if (vs) { compare = vs; afterPlace(); } }
  };
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('table-dialog').open && document.activeElement !== $('find')) { if (place) clearPlace(); else if (tour != null) endTour(); } });
  await open();
  if (waiting != null) showStop(waiting);
  if ($('find').value) $('find').dispatchEvent(new Event('input'));      // typed while the map was loading
  // Small hook so tests and the console can drive the real app.
  window.atlas = { map, layers, activate, set, setPlace, clearPlace, get ctx() { return ctx; }, get data() { return loaded; }, get place() { return place; } };
}
start().catch(e => { console.error(e); $('body').replaceChildren(h('p', { class: 'finding' }, 'The map could not start.'), h('p', { class: 'dim' }, e.message)); });
