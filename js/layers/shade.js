// Where the sun is, and what the buildings block. Plain geometry with no map in it, so tests can run it.
// Places are in metres east and north of a point in the middle of the city.
const RAD = Math.PI / 180, LAT = 40.71, LON = -73.95, WORLD = 40075016.686 * Math.cos(LAT * RAD), LOW = 12, FOOT = .3048;
const mercY = lat => (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2, X0 = (LON + 180) / 360, Y0 = mercY(LAT);
export const toMetres = ([lon, lat]) => [((lon + 180) / 360 - X0) * WORLD, (Y0 - mercY(lat)) * WORLD];
export const toLngLat = ([x, y]) => [(x / WORLD + X0) * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * (Y0 - y / WORLD)))) / RAD];
/** The map tiles that cover a box in metres, as 'x/y'. */
export function tilesIn([x0, y0, x1, y1], zoom) {
  const n = 2 ** zoom, col = x => Math.floor((x / WORLD + X0) * n), row = y => Math.floor((Y0 - y / WORLD) * n), out = [];
  for (let x = col(x0); x <= col(x1); x++) for (let y = row(y1); y <= row(y0); y++) out.push(`${x}/${y}`);
  return out;
}

// ---------- the sun ----------
const season = month => { const g = 2 * Math.PI / 365 * (Math.round((Date.UTC(2026, month - 1, 21) - Date.UTC(2026, 0, 1)) / 864e5)); return {
  tilt: .006918 - .399912 * Math.cos(g) + .070257 * Math.sin(g) - .006758 * Math.cos(2 * g) + .000907 * Math.sin(2 * g) - .002697 * Math.cos(3 * g) + .00148 * Math.sin(3 * g),
  late: 229.18 * (.000075 + .001868 * Math.cos(g) - .032077 * Math.sin(g) - .014615 * Math.cos(2 * g) - .040849 * Math.sin(2 * g)) }; };
const seasons = Array.from({ length: 12 }, (_, i) => season(i + 1));
/** Minutes to add to the sun's own time, when noon is its highest point, to get the time on a clock on the 21st of a month. Daylight saving time runs from March to October. */
const toClock = month => -seasons[month - 1].late - 4 * (LON + 75) + (month >= 3 && month <= 10 ? 60 : 0);
/** Angle above the horizon, and direction clockwise from north, in radians. sun_at() in scripts/build.py is the same. */
export function sunAt(month, clock) {
  const { tilt } = seasons[month - 1], turn = ((clock - toClock(month)) / 4 - 180) * RAD, lat = LAT * RAD;
  return { up: Math.asin(Math.sin(lat) * Math.sin(tilt) + Math.cos(lat) * Math.cos(tilt) * Math.cos(turn)),
    way: (Math.atan2(-Math.cos(tilt) * Math.sin(turn), Math.sin(tilt) * Math.cos(lat) - Math.cos(tilt) * Math.sin(lat) * Math.cos(turn)) + 2 * Math.PI) % (2 * Math.PI) };
}
const days = Array.from({ length: 12 }, (_, i) => { const all = []; for (let t = 180; t < 1320; t++) if (sunAt(i + 1, t).up > 0) all.push(t); return [all[0], all.at(-1)]; });
/** Sunrise and sunset on the 21st of a month, in minutes after midnight. */
export const daylight = month => days[month - 1];

// ---------- buildings ----------
const area = c => { let a = 0; for (let i = 0, n = c.length; i < n; i += 2) { const j = (i + 2) % n; a += c[i] * c[j + 1] - c[j] * c[i + 1]; } return a / 2; };
const turned = c => { const out = new Float64Array(c.length); for (let i = 0; i < c.length; i += 2) { out[i] = c[c.length - 2 - i]; out[i + 1] = c[c.length - 1 - i]; } return out; };
/** Read outlines and heights from one of our map tiles (see scripts/tiles.py). Outer rings come out counterclockwise and courtyards clockwise. */
export function readTile(bytes, tx, ty, zoom) {
  let p = 0; const n = 2 ** zoom, text = new TextDecoder();
  const int = () => { let v = 0, m = 1, b; do { b = bytes[p++]; v += (b & 127) * m; m *= 128; } while (b > 127); return v; };
  const fields = (end, on) => { while (p < end) { const k = int(), kind = k & 7, v = int(); if (kind === 2) { const stop = p + v; on(k >> 3, v, stop); p = stop; } else on(k >> 3, v); } };
  const keys = [], values = [], found = []; let extent = 4096;
  fields(bytes.length, (f, _, stop) => f === 3 && fields(stop, (f, v, stop) => {
    if (f === 2) found.push([p, stop]); else if (f === 3) keys.push(text.decode(bytes.subarray(p, stop))); else if (f === 5) extent = v;
    else if (f === 4) fields(stop, (f, v) => values.push(f === 5 ? v : null));
  }));
  const high = keys.indexOf('h'), out = [], step = WORLD / n / extent, ox = (tx / n - X0) * WORLD, oy = (Y0 - ty / n) * WORLD;
  for (const [from, stop] of found) {
    p = from; const b = { id: 0, h: LOW * FOOT, rings: [] };
    fields(stop, (f, v, end) => {
      if (f === 1) b.id = v;
      else if (f === 2) while (p < end) { const k = int(), v = int(); if (k === high) b.h = values[v] * FOOT; }
      else if (f === 4) {
        let x = 0, y = 0, ring = [];
        const zig = () => { const v = int(); return v & 1 ? -(v + 1) / 2 : v / 2; };
        while (p < end) {
          const c = int(), times = c >> 3;
          if ((c & 7) === 7) { if (ring.length >= 6) b.rings.push(Float64Array.from(ring)); ring = []; continue; }
          for (let i = 0; i < times; i++) { x += zig(); y += zig(); ring.push(ox + x * step, oy - y * step); }
        }
      }
    });
    if (!b.rings.length) continue;
    // The tile lists outer rings one way round and courtyards the other. North is up here, so the first ring sets which is which.
    const outer = Math.sign(area(b.rings[0]));
    b.rings = b.rings.map(r => outer < 0 ? turned(r) : r);
    b.box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const r of b.rings) for (let i = 0; i < r.length; i += 2) { b.box[0] = Math.min(b.box[0], r[i]); b.box[1] = Math.min(b.box[1], r[i + 1]); b.box[2] = Math.max(b.box[2], r[i]); b.box[3] = Math.max(b.box[3], r[i + 1]); }
    out.push(b);
  }
  return out;
}
export function inside(b, x, y) {
  if (x < b.box[0] || x > b.box[2] || y < b.box[1] || y > b.box[3]) return false;
  let on = false;
  for (const r of b.rings) for (let i = 0, n = r.length, j = n - 2; i < n; j = i, i += 2) if (r[i + 1] > y !== r[j + 1] > y && x < (r[j] - r[i]) * (y - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) on = !on;
  return on;
}
const away = (b, x, y) => Math.hypot(Math.max(b.box[0] - x, 0, x - b.box[2]), Math.max(b.box[1] - y, 0, y - b.box[3]));

/** Add the shadows of buildings to a canvas path. `at` turns metres into pixels: [left, top, pixels per metre]. */
export function trace(path, buildings, { up, way }, [left, top, k]) {
  const dx = -Math.sin(way) / Math.tan(up), dy = -Math.cos(way) / Math.tan(up);
  for (const b of buildings) {
    const h = Math.min(b.h, 3000 * Math.tan(up)), ox = dx * h * k, oy = -dy * h * k;
    for (const r of b.rings) {
      const n = r.length, px = i => (r[i] - left) * k, py = i => (top - r[i + 1]) * k;
      // The outline on the ground, the same outline at the shadow's far end, and the strip swept by each wall.
      for (const [sx, sy] of [[0, 0], [ox, oy]]) { path.moveTo(px(0) + sx, py(0) + sy); for (let i = 2; i < n; i += 2) path.lineTo(px(i) + sx, py(i) + sy); path.closePath(); }
      for (let i = 0; i < n; i += 2) {
        const j = (i + 2) % n, ax = px(i), ay = py(i), bx = px(j), by = py(j);
        // A line from the sun leaves a building as often as it enters, so the walls on one side are enough. These go the same way round as an outer ring, so overlaps never cancel out.
        if ((bx - ax) * oy - (by - ay) * ox >= 0) continue;
        path.moveTo(ax, ay); path.lineTo(bx, by); path.lineTo(bx + ox, by + oy); path.lineTo(ax + ox, ay + oy); path.closePath();
      }
    }
  }
}

/** How high the skyline reaches in every direction from a spot on the ground, as a slope for each degree clockwise from north. */
export function skyline(buildings, x, y) {
  const sky = new Float32Array(360);
  for (const b of buildings) {
    if (b.h < away(b, x, y) * .02) continue;                                 // too low and far to block anything but the last minutes of the day
    for (const r of b.rings) for (let i = 0, n = r.length; i < n; i += 2) {
      const j = (i + 2) % n, ax = r[i] - x, ay = r[i + 1] - y, ex = r[j] - r[i], ey = r[j + 1] - r[i + 1], cross = ax * ey - ay * ex;
      let from = Math.atan2(ax, ay) / RAD, turn = Math.atan2(ax + ex, ay + ey) / RAD - from;
      if (turn > 180) turn -= 360; else if (turn < -180) turn += 360;
      if (turn < 0) { from += turn; turn = -turn; }
      for (let d = Math.ceil(from); d <= from + turn; d++) {
        const sx = Math.sin(d * RAD), sy = Math.cos(d * RAD), q = sx * ey - sy * ex; if (!q) continue;
        const far = cross / q; if (far > 0) { const k = (d % 360 + 360) % 360; sky[k] = Math.max(sky[k], b.h / far); }
      }
    }
  }
  return sky;
}
const STEP = 10;
/** The times, in minutes after midnight, when the sun clears the skyline. Each stands for the ten minutes around it. */
export function sunny(sky, month) {
  const [rise, set] = daylight(month), out = [];
  for (let t = Math.ceil(rise / STEP) * STEP; t <= set; t += STEP) { const { up, way } = sunAt(month, t); if (Math.tan(up) > sky[Math.round(way / RAD) % 360]) out.push(t); }
  return out;
}
export const hoursOf = times => times.length * STEP / 60;
/** Join times into stretches of at least 20 minutes: [[from, to], …]. */
export function stretches(times) {
  const out = [];
  for (const t of times) out.length && t - out.at(-1)[1] <= STEP ? out.at(-1)[1] = t : out.push([t, t]);
  return out.filter(([a, b]) => b - a >= STEP).map(([a, b]) => [a - STEP / 2, b + STEP / 2]);
}

const SIDES = ['North', 'Northeast', 'East', 'Southeast', 'South', 'Southwest', 'West', 'Northwest'];
/**
 * Sun on the ground at a spot. On open ground that is one reading. For a building it is one for each side that has open ground beside it,
 * from points a step away from the walls. Returns {building, sides: [{name, skies}]}.
 */
export function readings(buildings, x, y) {
  const own = buildings.find(b => inside(b, x, y)); if (!own) return { sides: [{ name: null, skies: [skyline(buildings, x, y)] }] };
  const close = buildings.filter(b => b !== own && b.id !== own.id && away(b, (own.box[0] + own.box[2]) / 2, (own.box[1] + own.box[3]) / 2) < 200), spots = SIDES.map(() => []), size = own.rings[0].length;
  let round = 0; const r = own.rings[0], wall = i => { const j = (i + 2) % size; return Math.hypot(r[j] - r[i], r[j + 1] - r[i + 1]); };
  for (let i = 0; i < size; i += 2) round += wall(i);
  const gap = Math.max(2, round / 60);
  for (let i = 0; i < size; i += 2) {
    const j = (i + 2) % size, w = wall(i); if (w < 1.5) continue;
    const ux = (r[j] - r[i]) / w, uy = (r[j + 1] - r[i + 1]) / w, side = Math.round((Math.atan2(uy, -ux) / RAD + 360) % 360 / 45) % 8;      // outward is to the right, going counterclockwise
    for (let d = gap / 2; d < w; d += gap) {
      const px = r[i] + ux * d + uy * 2.5, py = r[i + 1] + uy * d - ux * 2.5;
      if (!inside(own, px, py) && !close.some(b => inside(b, px, py))) spots[side].push([px, py]);
    }
  }
  const total = spots.reduce((n, s) => n + s.length, 0), near = buildings.filter(b => b.h >= away(b, x, y) * .02);
  return { building: own, sides: spots.map((s, i) => ({ name: SIDES[i], s })).filter(v => v.s.length >= Math.max(1, total * .12)).map(({ name, s }) => ({ name, skies: s.map(([a, b]) => skyline(near, a, b)) })) };
}
/** Average hours of sun along one side, and the stretches when at least half of it is lit. */
export function sideSun(side, month) {
  const all = side.skies.map(s => sunny(s, month)), count = new Map();
  for (const t of all.flat()) count.set(t, (count.get(t) || 0) + 1);
  return { hours: all.reduce((n, t) => n + hoursOf(t), 0) / all.length, when: stretches([...count].filter(([, n]) => n >= all.length / 2).map(([t]) => t).sort((a, b) => a - b)) };
}
