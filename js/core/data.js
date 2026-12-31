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

/** The contents of a gzipped file. Some servers unpack it on the way, so look before unpacking. */
export async function unzip(response) {
  const b = await response.arrayBuffer(), h = new Uint8Array(b, 0, 2);
  return h[0] !== 0x1f || h[1] !== 0x8b ? b : new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
