// Looks for layout, contrast, and naming faults on every map, and times how long each takes to open. In the console:
//   (await import('/tests/audit.js')).run()
// Run it at desktop and phone sizes, in light and dark.
const wait = ms => new Promise(r => setTimeout(r, ms));
const rgb = s => { const v = (s.match(/[\d.]+/g) || [0, 0, 0, 0]).map(Number); return [v[0], v[1], v[2], v[3] ?? 1]; };
const lum = c => { const [r, g, b] = c.map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
const over = (top, under) => under.map((v, i) => i < 3 ? top[i] * top[3] + v * (1 - top[3]) : 1);
const ground = e => { const seen = []; for (let x = e; x; x = x.parentElement) { const s = getComputedStyle(x), c = rgb(s.backgroundColor); if (s.backgroundImage !== 'none') return null; if (c[3]) seen.push(c); if (c[3] === 1) break; } return seen.reverse().reduce((a, c) => over(c, a), [255, 255, 255, 1]); };
const visible = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && +s.opacity > .1; };
const label = e => `${e.tagName.toLowerCase()}.${e.className?.baseVal ?? e.className} “${(e.textContent || '').trim().slice(0, 30)}”`;

export function look() {
  const bad = [], root = document.querySelector('#app');
  if (document.documentElement.scrollWidth > innerWidth + 1) bad.push('page scrolls sideways');
  const body = document.querySelector('#body'), box = body.getBoundingClientRect();
  for (const e of body.querySelectorAll('*')) if (visible(e) && !e.closest('svg, .wrap, .scroll') && e.getBoundingClientRect().right > box.right + 2 && ![...e.querySelectorAll('*')].some(x => x.getBoundingClientRect().right > box.right + 2)) { let p = e.parentElement, held = false; for (; p && p !== body; p = p.parentElement) held ||= getComputedStyle(p).overflowX !== 'visible'; if (!held) bad.push(`runs off the panel: ${label(e)}`); }
  for (const e of root.querySelectorAll('button, a[href], input:not([type=hidden]), select')) if (visible(e) && !(e.getAttribute('aria-label') || e.labels?.length || e.getAttribute('aria-labelledby') || e.textContent.trim() || e.title)) bad.push(`no name: ${label(e)}`);
  for (const e of root.querySelectorAll('img')) if (!e.hasAttribute('alt')) bad.push(`no alt text: ${e.src.slice(-40)}`);
  for (const e of root.querySelectorAll('#panel *, #profile *')) {
    if (![...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) || !visible(e) || e.closest('[aria-hidden=true], .dimmed, :disabled, option')) continue;
    const s = getComputedStyle(e), g = ground(e); if (!g) continue;
    const ink = over(rgb(e instanceof SVGElement ? s.fill : s.color), g), [a, b] = [lum(ink.slice(0, 3)), lum(g.slice(0, 3))].sort((x, y) => y - x), ratio = (a + .05) / (b + .05), size = parseFloat(s.fontSize), large = size >= 24 || size >= 18.6 && +s.fontWeight >= 700;
    if (ratio < (large ? 3 : 4.5) - .02) bad.push(`contrast ${ratio.toFixed(1)}: ${label(e)}`);
    if (size < 11) bad.push(`text at ${size}px: ${label(e)}`);
  }
  const ids = [...document.querySelectorAll('[id]')].map(e => e.id), twice = ids.filter((v, i) => ids.indexOf(v) !== i); if (twice.length) bad.push(`ids used twice: ${[...new Set(twice)]}`);
  return [...new Set(bad)];
}

export async function run(only) {
  const a = window.atlas, out = {}; await a.activate(null); await wait(100); out.home = { bad: look() };
  for (const l of a.layers.filter(l => !only || only.includes(l.id))) {
    const t = performance.now(); await a.activate(l.id); const ms = Math.round(performance.now() - t);
    [...document.querySelectorAll('#guess button')].find(b => b.textContent === 'Just show me')?.click(); document.querySelectorAll('#body details').forEach(d => { d.open = true; });
    a.setPlace([-73.9442, 40.6782], null, false); await wait(150);
    out[l.id] = { ms, bad: look() }; a.clearPlace();
  }
  await a.activate(null); return out;
}
