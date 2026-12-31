// Drives the real app in a browser: open the site, then in the console
//   (await import('/tests/smoke.js')).run()
// Mounts every map, exercises every control value, and checks something is drawn each time.
const wait = ms => new Promise(r => setTimeout(r, ms));
const idle = map => Promise.race([new Promise(r => map.once('idle', r)), wait(6000)]);

export async function run(only) {
  const a = window.atlas, out = [], errors = [];
  const orig = console.error; console.error = (...x) => { errors.push(x.map(e => e?.message || String(e)).join(' ')); orig(...x); };
  const onErr = e => errors.push(e.error?.message || 'map error'); a.map.on('error', onErr);
  await a.activate(null);   // start clean, or an open map's layers would count as background
  a.map.jumpTo({ center: [-73.977, 40.706], zoom: 9.6, pitch: 0, bearing: 0 });      // and from the whole city: a street left open by another test may have nothing to draw
  const base = new Set(a.map.getStyle().layers.map(l => l.id));
  for (const l of a.layers.filter(l => !only || only.includes(l.id))) {
    const t0 = performance.now(); errors.length = 0;
    await a.activate(l.id); a.map.resize(); await idle(a.map); a.map.stop();
    const go = l.camera || (l.id === 'crashes' && { center: [-73.984, 40.691], zoom: 14.5 });
    if (go) { const still = idle(a.map); a.map.jumpTo(go); a.map.triggerRepaint(); await still; }      // a map that has not moved sends no second signal
    const mine = a.map.getStyle().layers.map(x => x.id).filter(id => !base.has(id));
    // Elevation is a picture, not shapes that can be counted, so it counts once its tiles are in and it is switched on.
    const raster = id => /^(color-relief|hillshade)$/.test(a.map.getLayer(id)?.type);
    const drawn = () => a.map.queryRenderedFeatures({ layers: mine.filter(id => a.map.getLayer(id)?.type !== 'heatmap' && !raster(id)) }).length
      + mine.filter(id => raster(id) && a.map.getLayoutProperty(id, 'visibility') !== 'none' && a.map.isSourceLoaded(a.map.getLayer(id).source)).length
      + document.querySelectorAll('.randel-pane img.in').length;      // the 1811 survey is pictures laid over the map
    const r = { id: l.id, ms: 0, layers: mine.length, drawn: drawn(), states: 0, empty: [], errors: [] };
    for (const c of l.controls || []) {
      const vals = c.options?.length ? c.options.slice(0, 8).map(o => o.value) : c.type === 'toggle' ? [true, false] : ['range', 'time'].includes(c.type) ? [c.min, Math.round((c.min + c.max) / 2)] : c.id === 'only' ? [0, 1, 2, null] : [];
      for (const v of vals) { a.set({ [c.id]: v }); await wait(60); r.states++; if (!document.querySelector('#dynamic')?.children.length) r.empty.push(`${c.id}=${v}`); }
      a.set({ [c.id]: c.default });
    }
    // Every map must survive being reopened from its own settings, as a shared link or a light/dark switch does.
    const picked = (l.controls || []).some(c => c.id === 'only') ? { only: 1 } : {}; a.set(picked);
    const kept = { ...a.ctx.state }; await a.activate(l.id, Object.fromEntries(Object.entries(kept).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)])), { keepView: true });
    r.reopens = !!a.ctx && JSON.stringify(a.ctx.state) === JSON.stringify(kept); if (picked.only != null && a.ctx) a.set({ only: null });
    if (!r.reopens) errors.push('does not reopen with its settings');
    if (!a.ctx) { r.errors = [...new Set(errors)]; out.push(r); continue; }
    a.setPlace([-73.9857, 40.6892], null, false); await wait(50);
    r.answer = document.querySelector('#profile .answer b')?.textContent || null;
    r.profile = document.querySelectorAll('#profile .strip').length;
    a.clearPlace();
    r.text = document.querySelector('#guess')?.textContent.slice(0, 60);
    if (l.table) { const t = l.table(a.ctx, a.data, a.ctx.state); r.rows = t.rows.length; }
    r.bad = /NaN|undefined|null|Infinity/.test(document.querySelector('#body').textContent);
    r.finding = l.finding(a.data, a.ctx.summary); r.badFinding = /NaN|undefined|null|Infinity/.test(r.finding);
    r.errors = [...new Set(errors)]; r.ms = Math.round(performance.now() - t0); out.push(r);
  }
  await a.activate(null);
  const left = a.map.getStyle().layers.map(l => l.id).filter(id => !base.has(id));
  console.error = orig; a.map.off('error', onErr);
  return { ok: out.every(r => r.drawn > 0 && !r.errors.length && !r.empty.length && !r.bad && !r.badFinding) && !left.length, leftBehind: left, results: out };
}
