// One shared, cached loader for everything in data/.
const cache = new Map();
export function data(name) {
  if (!cache.has(name)) {
    // Ask the server each time whether the file changed: a rebuilt file must never meet a page that expects the old one.
    // An unchanged file costs only a short "not modified" reply.
    const p = fetch(new URL(`../../data/${name}.json`, import.meta.url), { cache: 'no-cache' }).then(r => {
      if (!r.ok) throw new Error(`data/${name}.json: HTTP ${r.status}`);
      return r.json();
    });
    p.catch(() => cache.delete(name));   // let a later visit retry
    cache.set(name, p);
  }
  return cache.get(name);
}
