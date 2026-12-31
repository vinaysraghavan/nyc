import { h } from '../core/util.js';
import { keys } from '../core/legend.js';

// The Museum of the City of New York stitched John Randel Jr.'s 92 farm maps (1818 to 1820) into one georectified picture, and
// the Commissioners' Plan of 1811 into another, and serves both as map tiles. The museum reserves its rights in the scans, so this
// map does not copy them: each visitor's browser loads the tiles from the museum, as the museum's own site does, with credit.
// The museum's server does not allow other sites to read the images, which a WebGL map needs, so they are drawn as ordinary images
// laid over the map, each warped to its four corners so the picture stays in place when the map turns or tilts.
const ROOT = 'https://thegreatestgrid.mcny.org/greatest-grid';
const SHEETS = {
  farm: { path: 'farm', south: 40.71463, north: 40.88096, west: -74.01653, east: -73.90343 },
  plan: { path: 'plan', south: 40.65176, north: 40.89334, west: -74.07836, east: -73.85479 },
};
const MIN = 10, MAX = 18;

const tileX = (lon, z) => (lon + 180) / 360 * 2 ** z;
const tileY = (lat, z) => (1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** z;
const lonOf = (x, z) => x / 2 ** z * 360 - 180;
const latOf = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI;

// A CSS matrix3d that takes a 256 pixel square to any four points: the standard projective mapping from one quadrilateral to another.
const adj = m => [m[4] * m[8] - m[5] * m[7], m[2] * m[7] - m[1] * m[8], m[1] * m[5] - m[2] * m[4], m[5] * m[6] - m[3] * m[8], m[0] * m[8] - m[2] * m[6], m[2] * m[3] - m[0] * m[5], m[3] * m[7] - m[4] * m[6], m[1] * m[6] - m[0] * m[7], m[0] * m[4] - m[1] * m[3]];
const mm = (a, b) => { const c = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { let s = 0; for (let k = 0; k < 3; k++) s += a[3 * i + k] * b[3 * k + j]; c.push(s); } return c; };
const mv = (m, v) => [0, 1, 2].map(i => m[3 * i] * v[0] + m[3 * i + 1] * v[1] + m[3 * i + 2] * v[2]);
const basis = p => { const m = [p[0][0], p[1][0], p[2][0], p[0][1], p[1][1], p[2][1], 1, 1, 1], v = mv(adj(m), [p[3][0], p[3][1], 1]); return mm(m, [v[0], 0, 0, 0, v[1], 0, 0, 0, v[2]]); };
const SQUARE = adj(basis([[0, 0], [256, 0], [0, 256], [256, 256]]));
function warp(pts) {
  const t = mm(basis(pts), SQUARE);
  return `matrix3d(${[t[0], t[3], 0, t[6], t[1], t[4], 0, t[7], 0, 0, 1, 0, t[2], t[5], 0, t[8]].map(v => v / t[8]).join(',')})`;
}

/** Draws one tile set over the map. Returns a function that redraws it. */
function overlay(map, pane) {
  const imgs = new Map();
  let sheet = SHEETS.farm, opacity = 1;
  const place = (z, x, y, key, cls) => {
    let img = imgs.get(key);
    if (!img) {
      img = h('img', { class: cls, alt: '', draggable: 'false', referrerpolicy: 'no-referrer', decoding: 'async' });
      img.onerror = () => { img.dataset.missing = '1'; img.style.display = 'none'; };    // the stitched maps are not rectangles: corners are empty
      img.onload = () => img.classList.add('in');
      img.src = `${ROOT}/tiles/${sheet.path}/Z${z}/${y}/${x}.png`;
      imgs.set(key, img);
      pane.append(img);
    }
    // a third of a pixel of overlap on every side hides the hairline seams between tiles
    const e = .35 / 256;
    const p = [[x - e, y - e], [x + 1 + e, y - e], [x - e, y + 1 + e], [x + 1 + e, y + 1 + e]].map(([tx, ty]) => { const q = map.project([lonOf(tx, z), latOf(ty, z)]); return [q.x, q.y]; });
    if (!img.dataset.missing) img.style.transform = warp(p);
    img.dataset.keep = '1';
  };
  const level = (z, cls, budget) => {
    const b = map.getBounds(), s = sheet;
    const w = Math.max(b.getWest(), s.west), e = Math.min(b.getEast(), s.east), n = Math.min(b.getNorth(), s.north), so = Math.max(b.getSouth(), s.south);
    if (w >= e || so >= n) return true;
    const x0 = Math.floor(tileX(w, z)), x1 = Math.floor(tileX(e, z)), y0 = Math.floor(tileY(n, z)), y1 = Math.floor(tileY(so, z));
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > budget) return false;                             // tilted far toward the horizon: too many to load
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) place(z, x, y, `${s.path}/${z}/${x}/${y}`, cls);
    return true;
  };
  const draw = () => {
    imgs.forEach(img => { delete img.dataset.keep; });
    // MapLibre's zoom counts 512 pixel tiles; these are 256 pixels, so they sit one level deeper
    const z = Math.max(MIN, Math.min(MAX, Math.round(map.getZoom() + 1)));
    level(Math.max(MIN, z - 3), 'back', 64);                                             // a blurry layer beneath, so nothing is blank while the sharp one loads
    for (let k = z; k > Math.max(MIN, z - 3) && !level(k, 'front', 160); k--);       // a level less sharp when the view reaches far off
    imgs.forEach((img, key) => { if (!img.dataset.keep) { img.remove(); imgs.delete(key); } });
    pane.style.opacity = opacity;
    draw.count = imgs.size;                                                             // for the tests: how many tiles are placed
  };
  draw.set = (name, o) => {
    if (SHEETS[name] !== sheet) { imgs.forEach(img => img.remove()); imgs.clear(); sheet = SHEETS[name]; }
    opacity = o;
    draw();
  };
  return draw;
}

export default {
  id: 'randel', icon: 'scroll', topic: 'buildings',
  question: 'What was here before the grid?', form: 'Manhattan’s farms, roads, and streams in 1818, under the 1811 street plan', placeZoom: 16,
  camera: { center: [-73.975, 40.775], zoom: 12.4 },
  controls: [
    { id: 'sheet', type: 'segmented', label: 'Show', default: 'farm', options: [{ value: 'farm', label: 'Farm maps, 1818–20' }, { value: 'plan', label: 'Commissioners’ Plan, 1811' }] },
    { id: 'fade', type: 'range', label: 'Old map', min: 0, max: 100, step: 5, default: 85, fmt: v => v === 100 ? 'solid' : v === 0 ? 'hidden' : `${v}% visible` },
  ],
  load: async () => ({}),
  guess: () => ({ prompt: 'When the street grid was laid out in 1811, how far north on Manhattan did it reach?', options: ['14th Street', '42nd Street', '155th Street', 'The northern tip of the island'], answer: 2 }),
  finding: () => 'In 1811, three commissioners laid a grid of 12 avenues and 155 streets over an island of hills, farms, streams, and marshes that was almost empty north of today’s Houston Street. John Randel Jr. surveyed it, and between 1818 and 1820 drew 92 maps, at 100 feet to the inch, of every field, house, road, and stream the grid would erase. Slide the old map lighter to see today’s streets through it.',
  mount(ctx) {
    const map = ctx.map, root = map.getContainer();
    const pane = h('div', { class: 'randel-pane', 'aria-hidden': 'true' });
    const credit = h('div', { class: 'randel-credit' }, 'Randel Farm Maps and Commissioners’ Plan: ', h('a', { href: `${ROOT}/randel-composite-map`, target: '_blank', rel: 'noopener' }, 'Museum of the City of New York'));
    root.insertBefore(pane, root.querySelector('.maplibregl-control-container'));
    root.append(credit);
    const style = h('style', {}, `.randel-pane{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:1}
.randel-pane img{position:absolute;left:0;top:0;width:256px;height:256px;transform-origin:0 0;opacity:0;transition:opacity .25s;image-rendering:auto;max-width:none;user-select:none}
.randel-pane img.in{opacity:1}
.randel-credit{position:absolute;left:8px;top:8px;z-index:2;font-size:11px;padding:2px 6px;border-radius:4px;background:var(--surface);color:var(--mute);box-shadow:var(--shadow)}
.randel-credit a{color:inherit}`);
    document.head.append(style);
    const draw = overlay(map, pane);
    ctx._draw = draw;
    ctx.on('move', draw);
    ctx.on('resize', draw);
    ctx.onDispose(() => { pane.remove(); credit.remove(); style.remove(); });
  },
  update(ctx, d, s) { ctx._draw.set(s.sheet, s.fade / 100); },
  legend: (ctx, d, s) => s.sheet === 'farm' ? keys('What to look for on the farm maps', [
    { label: 'Owners’ names, written across their land', color: '#7a6a52', shape: 'line' },
    { label: 'Colored lines: property boundaries', color: '#c8743a', shape: 'line' },
    { label: 'Pale straight lines: the planned streets and avenues', color: '#b9a98c', shape: 'line' },
    { label: 'Small dark blocks: houses and barns', color: '#4a4036' },
    { label: 'Shading: hills and rock', color: '#8d8272', shape: 'hatch' },
    { label: 'Blue: rivers, streams, ponds, and marsh', color: '#5b8fb0' },
  ], { hint: 'Zoom in close to read the names. Slide the old map lighter to see today’s streets.' })
    : keys('The Commissioners’ Plan', [{ label: 'The planned streets, avenues, and open spaces, drawn over the island as it was', color: '#b9a98c', shape: 'line' }], { hint: 'The plan reached 155th Street. North of it the island was left as it was.' }),
  answer(ctx, d, place, s) {
    // Both sheets are drawn on Manhattan. The farm maps begin at Houston Street, which runs in a straight line from river to river.
    const [lon, lat] = place.ll, manhattan = place.nta?.properties.boro === 'Manhattan', inside = manhattan && (s.sheet === 'plan' || lat > 40.7290 - .279 * (lon + 74.0110));
    return inside ? {
      headline: 'Your spot, two centuries ago',
      text: `The pin sits on ${s.sheet === 'farm' ? 'Randel’s farm maps of 1818 to 1820' : 'the Commissioners’ Plan of 1811'}. ${s.sheet === 'farm' ? 'Look for the owner’s name on the nearest field, and for roads, streams, and houses the grid would erase.' : 'Look for the planned streets drawn over the hills, streams, and roads that were already here.'} Slide the old map lighter to see where today’s streets cross them.`,
    } : {
      headline: s.sheet === 'plan' ? 'The 1811 plan covers only Manhattan' : 'The farm maps do not reach here',
      text: s.sheet === 'plan' ? 'Brooklyn, Queens, the Bronx, and Staten Island were not part of the city then.' : 'Randel’s farm maps cover Manhattan north of Houston Street, the part of the island the grid was planned for. The older city to the south, and the other boroughs, are not on them.',
    };
  },
  views: [
    { label: 'Bloomingdale Road', text: 'Randel labels Bloomingdale Road cutting across the planned avenues at an angle, past the fields of Jacob Harsen and John Broome. Fade the old map: Broadway runs right along it.', camera: { center: [-73.9815, 40.7785], zoom: 16.2 }, state: { sheet: 'farm', fade: 100 } },
    { label: 'Harlem', text: 'Old roads run across the planned blocks toward the Harlem River, and a rocky hill stands in the middle: today it is Marcus Garvey Park, which the grid had to go around.', camera: { center: [-73.94, 40.805], zoom: 14.6 }, state: { sheet: 'farm', fade: 100 } },
    { label: 'Where the maps stop', text: 'The farm maps end near Houston Street, where the city of 1811 already stood. Just north, Greenwich Village’s lanes and lots run at their own angles, which is why its streets still ignore the grid.', camera: { center: [-73.995, 40.73], zoom: 14.6 }, state: { sheet: 'farm', fade: 100 } },
    { label: 'The 1811 plan', text: 'The Commissioners’ Plan left only a few open spaces, such as a large Parade in the 20s and 30s, and Bloomingdale and Hamilton Squares. Central Park is not on it; the city added the park in the 1850s, on blocks the plan had drawn as streets.', camera: { center: [-73.975, 40.758], zoom: 13.6 }, state: { sheet: 'plan', fade: 100 } },
  ],
  read: 'The old map is laid over today’s Manhattan. Use the slider to fade it and see today’s streets underneath, and zoom in to read the names of the farms and their owners. Search for an address to see what was there.',
  caveats: [
    'The farm maps were hand drawn on 92 separate sheets. Where the museum stitched them together, lines may not quite meet and some words are cut off.',
    'The museum fitted the maps to modern Manhattan, but surveys of the 1810s were not as exact as today’s. Expect the old map to drift from today’s streets by up to a few dozen feet in places.',
    'The old maps load from the Museum of the City of New York’s own server each time. If it is slow or down, they will not appear.',
    'The farm maps begin at Houston Street. The older city to the south was already built, and was not part of the plan.',
  ],
  sources: () => [
    { name: 'Randel Farm Maps (John Randel Jr., 1818 to 1820), composite map by the Museum of the City of New York', url: `${ROOT}/randel-composite-map`, when: 'Images © Museum of the City of New York, shown from its server' },
    { name: 'Commissioners’ Plan of 1811, composite map by the Museum of the City of New York', url: `${ROOT}/`, when: 'The Greatest Grid' },
  ],
};
