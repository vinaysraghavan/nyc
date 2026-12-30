import * as gl from '../../vendor/maplibre-gl.mjs';
import { h, metres } from './util.js';

const HEIGHTS = new URL('../../data/', import.meta.url).href;
export const HOME = [[-74.26, 40.492], [-73.695, 40.918]];
const STYLE = { light: 'https://tiles.openfreemap.org/styles/positron', dark: 'https://tiles.openfreemap.org/styles/dark' };

// Our own map tiles are plain gzipped files in data/, so any static host can serve them.
const tileSets = new Map();
gl.addProtocol('packed', async ({ url }, abort) => {
  const [, name, tile] = url.match(/^packed:\/\/([^/]+)\/(.+)$/), [z, x, y] = tile.split('/');
  if (!tileSets.get(`${name}/${z}`)?.has(`${x}/${y}`)) return { data: new ArrayBuffer(0) };   // open water, or outside the city
  const r = await fetch(new URL(`../../data/${name}/${z}/${x}/${y}.pbf.gz`, import.meta.url), { signal: abort.signal });
  if (!r.ok) throw new Error(`data/${name}/${tile}: HTTP ${r.status}`);
  const b = await r.arrayBuffer(), h = new Uint8Array(b, 0, 2);
  if (h[0] !== 0x1f || h[1] !== 0x8b) return { data: b };                          // the server already unpacked it
  return { data: await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() };
});

/** Quiet the basemap so data is the loudest thing on screen. */
function tune(style, dark) {
  style.layers = style.layers.filter(l => !/shield|highway_name_motorway|boundary|country|ne2|airport/.test(l.id));
  for (const l of style.layers) {
    if (l.id === 'background') l.paint = { 'background-color': dark ? '#1d2024' : '#f1f2f3' };
    if (JSON.stringify(l.layout?.['icon-image'] || '').includes('circle-11')) delete l.layout['icon-image'];      // an icon the style asks for but does not have
    if (l.id === 'water') l.paint = { ...l.paint, 'fill-color': dark ? '#0d0f12' : '#d3dbe2' };
    if (l.paint?.['fill-pattern']) l.paint = { 'fill-color': dark ? '#20252a' : '#e9edea' };
    if (dark && /^(transportation|aeroway)$/.test(l['source-layer']) && l.type !== 'symbol') l.paint = { ...l.paint, [`${l.type}-color`]: '#34393f' };
    if (l.type === 'symbol' && l['source-layer'] === 'place') l.paint = { ...l.paint, 'text-color': dark ? '#7d848c' : '#7b8188' };
    if (dark && l.type === 'symbol' && l['source-layer'] === 'transportation_name') l.paint = { ...l.paint, 'text-color': '#b4bac1', 'text-halo-color': '#16181b', 'text-halo-width': 1.4 };
    // Streets help up close but clutter citywide patterns, so they fade in with zoom.
    if (l.type === 'line' && l['source-layer'] === 'transportation') l.paint = { ...l.paint, 'line-opacity': ['interpolate', ['linear'], ['zoom'], 10, .18, 12, .45, 14, .9] };
  }
  return style;
}

export async function loadStyle(dark) {
  try {
    const r = await fetch(STYLE[dark ? 'dark' : 'light'], { signal: AbortSignal.timeout(10000) });      // a stalled server must not hold up our own maps
    if (!r.ok) throw 0;
    return tune(await r.json(), dark);
  } catch {   // offline: data layers still work on a plain background
    return { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': dark ? '#0d0f12' : '#d3dbe2' } }] };
  }
}

/** How far a visitor can wander. A map whose subject lies beyond the city can set its own `limits`. */
const LIMITS = { bounds: [[-75.1, 40.1], [-72.9, 41.3]], minZoom: 8 };
export function setLimits(map, { bounds = LIMITS.bounds, minZoom = LIMITS.minZoom } = {}) { map.setMaxBounds(bounds); map.setMinZoom(minZoom); }

export function createMap(container, style) {
  const map = new gl.Map({
    container, style, bounds: HOME, fitBoundsOptions: { padding: 20 }, minZoom: LIMITS.minZoom, maxZoom: 18, maxPitch: 70,
    maxBounds: LIMITS.bounds, attributionControl: false, canvasContextAttributes: { preserveDrawingBuffer: false },
  });
  map.addControl(new gl.AttributionControl({ compact: true }), 'bottom-right');
  map.addControl(new gl.ScaleControl({ unit: 'imperial', maxWidth: 90 }), 'bottom-left');
  return map;
}

export const pin = (map, lngLat) => new gl.Marker({ element: h('div', { class: 'pin' }) }).setLngLat(lngLat).addTo(map);

/**
 * What a layer gets to work with. Anything added through the context is
 * removed automatically when the visitor moves on, so layers never clean up by hand.
 */
export class LayerContext {
  #undo = [];
  constructor(map, extra) { this.map = map; this.alive = true; Object.assign(this, extra); }

  /** First basemap layer above which fills would hide streets, or labels. */
  #slot(under) {
    const ls = this.map.getStyle().layers;
    if (under === 'top') return undefined;
    if (under === 'roads') return (ls.find(l => l['source-layer'] === 'transportation' && l.type === 'line') || ls.find(l => l.type === 'symbol'))?.id;
    // Some styles put a few labels below the roads, so look past the last non-label basemap layer.
    const base = ls.filter(l => l.source === 'openmaptiles' && l.id !== 'sky'), last = base.findLastIndex(l => l.type !== 'symbol');
    return base[last + 1]?.id;
  }
  source(id, spec) { this.map.addSource(id, spec); this.#undo.unshift(() => this.map.getSource(id) && this.map.removeSource(id)); }
  geojson(id, d, opts = {}) { this.source(id, { type: 'geojson', data: d, ...opts }); }
  /** Vector tiles written by scripts/tiles.py to data/<name>/. They are drawn from `zoom` inward. `have` lists the tiles that exist, as 'x/y'. */
  tiles(id, name, zoom, have) { tileSets.set(`${name}/${zoom}`, new Set(have)); this.source(id, { type: 'vector', tiles: [`packed://${name}/{z}/{x}/{y}`], minzoom: zoom, maxzoom: zoom }); }
  /** Height tiles written by land() in scripts/build.py. Adds one source for color and shading and one for 3D, as the map engine advises. */
  heights(id, [minzoom, maxzoom], bounds, folder = 'land') {
    const spec = { type: 'raster-dem', encoding: 'terrarium', tileSize: 512, minzoom, maxzoom, bounds, tiles: [`${HEIGHTS}${folder}/{z}/{x}/{y}.webp`] };
    this.source(id, spec); this.source(`${id}-3d`, spec);
    this.#undo.unshift(() => this.map.setTerrain(null));        // before the sources go
  }
  /** Height of the ground in feet at a spot, or null on water and outside the city. */
  async heightAt(ll, zoom, folder = 'land') {
    const n = 2 ** zoom, lat = ll[1] * Math.PI / 180, x = (ll[0] + 180) / 360 * n, y = (1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2 * n;
    const r = await fetch(`${HEIGHTS}${folder}/${zoom}/${Math.floor(x)}/${Math.floor(y)}.webp`); if (!r.ok) return null;
    const img = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), c = document.createElement('canvas'); c.width = c.height = 512;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
    const [a, b, d] = g.getImageData(Math.floor(x % 1 * 512), Math.floor(y % 1 * 512), 1, 1).data, m = a * 256 + b + d / 256 - 32768;
    return folder === 'depth' ? (m < -.2 ? -m * 3.28084 : null) : m < -1 ? null : Math.max(0, m) * 3.28084;
  }
  /** under: 'roads' (area fills), 'labels' (default), or 'top'. */
  layer(spec, under = 'labels') {
    this.map.addLayer(spec, this.#slot(under));
    this.#undo.unshift(() => this.map.getLayer(spec.id) && this.map.removeLayer(spec.id));
  }
  on(type, fn) { this.map.on(type, fn); this.#undo.push(() => this.map.off(type, fn)); }
  /** Hide street names, which tangle with tall buildings in 3D. */
  hideStreetNames() {
    const ids = this.map.getStyle().layers.filter(l => l['source-layer'] === 'transportation_name' || l['source-layer'] === 'water_name').map(l => l.id);
    const set = v => ids.forEach(id => this.map.getLayer(id) && this.map.setLayoutProperty(id, 'visibility', v));
    set('none'); this.#undo.push(() => set('visible'));
  }
  /** Hide the background map's buildings, for layers that draw their own. */
  hideBasemapBuildings() {
    const ids = this.map.getStyle().layers.filter(l => l['source-layer'] === 'building' && l.source === 'openmaptiles').map(l => l.id);
    const set = v => ids.forEach(id => this.map.getLayer(id) && this.map.setLayoutProperty(id, 'visibility', v));
    set('none'); this.#undo.push(() => set('visible'));
  }
  /** Redraw the legend after zooming, for keys that show sizes. */
  sizeLegendFollowsZoom() { this.on('zoomend', () => this.refresh(true)); }
  onDispose(fn) { this.#undo.push(fn); }
  paint(id, props) { for (const [k, v] of Object.entries(props)) this.map.setPaintProperty(id, k, v); }

  /** Nearest rendered feature within `slop` pixels, so small marks are easy to hit. */
  pick(point, layers, slop = 8) {
    const have = layers.filter(l => this.map.getLayer(l));
    if (!have.length) return null;
    const fs = this.map.queryRenderedFeatures([[point.x - slop, point.y - slop], [point.x + slop, point.y + slop]], { layers: have });
    if (!fs.length) return null;
    if (fs[0].geometry.type !== 'Point') return this.map.queryRenderedFeatures(point, { layers: have })[0] || null;
    const ll = this.map.unproject(point), at = [ll.lng, ll.lat];
    return fs.reduce((a, b) => metres(a.geometry.coordinates, at) <= metres(b.geometry.coordinates, at) ? a : b);
  }
  /** Show a tooltip for features in these layers. describe(feature, lngLat) returns {big, title, sub}. */
  hover(layers, describe, slop) { this.hoverSpec = { layers, describe, slop }; }

  /** Diagonal hatch used everywhere for "not enough data". */
  hatch() {
    const id = `hatch-${this.theme}`;
    if (!this.map.hasImage(id)) {
      const c = document.createElement('canvas'); c.width = c.height = 12;
      const g = c.getContext('2d');
      g.strokeStyle = this.theme === 'dark' ? '#5a6068' : '#b3b7bd'; g.lineWidth = 2;
      g.beginPath(); for (const o of [-12, 0, 12]) { g.moveTo(o, 12); g.lineTo(o + 12, 0); } g.stroke();
      this.map.addImage(id, g.getImageData(0, 0, 12, 12), { pixelRatio: 2 });
    }
    return id;
  }
  /** Diagonal stripes in one color, see-through between, to show that an area is two things at once. */
  stripes(color) {
    const id = `stripes-${color}`;
    if (!this.map.hasImage(id)) {
      const c = document.createElement('canvas'); c.width = c.height = 16;
      const g = c.getContext('2d'); g.strokeStyle = color; g.lineWidth = 5.6;
      g.beginPath(); for (const o of [-16, 0, 16]) { g.moveTo(o - 4, 20); g.lineTo(o + 20, -4); } g.stroke();
      this.map.addImage(id, g.getImageData(0, 0, 16, 16), { pixelRatio: 2 });
    }
    return id;
  }
  dispose() { this.alive = false; for (const f of this.#undo) f(); this.#undo = []; }
}
