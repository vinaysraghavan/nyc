// Thousands of dots moving along gentle curves, drawn on a canvas over the map. Drawing them as map features would be too slow.
const mercator = lat => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) * 180 / Math.PI, LONGEST = 128;

/** Unpack a day of rides: when each starts, in minutes (below zero if it was already under way as the day began), how long it takes, its two ends, and its kind (0 or 1). */
export function unpack(day) {
  const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)), pairs = s => { const b = bytes(s), out = new Uint16Array(b.length / 2); for (let i = 0; i < out.length; i++) out[i] = b[2 * i] | b[2 * i + 1] << 8; return out; };
  const from = pairs(day.from), to = pairs(day.to), packed = bytes(day.took), start = new Float32Array(from.length), first = [0];
  // The records give the minute. Spread the rides within it, so they don't all set off at once.
  let i = 0; day.per.forEach((n, m) => { for (let k = 0; k < n; k++) start[i++] = m - day.lead + k / n; first.push(i); });
  return { from, to, start, first, lead: day.lead, took: packed.map(v => v & 127), kind: packed.map(v => v >> 7), n: from.length };
}
/** Call f(ride) for each ride under way at a minute. */
export function under(r, t, f) {
  const a = r.first[Math.max(0, Math.floor(t) + r.lead - LONGEST)] ?? r.n, b = r.first[Math.min(r.first.length - 1, Math.floor(t) + r.lead + 1)] ?? r.n;
  for (let i = a; i < b; i++) if (r.start[i] <= t && r.start[i] + r.took[i] > t) f(i);
}
/** Bikes gained or lost at each stop from rides alone, from the start of the day to a minute. */
export function tide(r, stops, t) {
  const out = new Int32Array(stops), into = new Int32Array(stops);
  for (let i = 0; i < r.n && r.start[i] <= t; i++) { if (r.start[i] >= 0) out[r.from[i]]++; if (r.start[i] + r.took[i] <= t) into[r.to[i]]++; }
  return { out, into };
}

export class Swarm {
  constructor(map, { colors, stops }) {
    this.map = map; this.colors = colors; this.time = 0; this.keep = null; this.on = false; this.faint = false;
    this.x = stops.map(p => p[0]); this.y = stops.map(p => mercator(p[1]));
    const c = this.canvas = document.createElement('canvas'); c.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none'; c.setAttribute('aria-hidden', 'true');
    map.getCanvas().after(c); this.redraw = () => this.draw(); map.on('render', this.redraw);
  }
  /** Turns map positions into pixels. Without a tilt the map is flat, and three points settle the sum for all the others. */
  #placer() {
    const { map } = this, lat = y => (2 * Math.atan(Math.exp(y * Math.PI / 180)) - Math.PI / 2) * 180 / Math.PI;
    if (map.getPitch() > 0) return (x, y) => { const p = map.project([x, lat(y)]); return [p.x, p.y]; };
    const c = map.getCenter(), x0 = c.lng, y0 = mercator(c.lat), o = map.project([x0, lat(y0)]), a = map.project([x0 + .1, lat(y0)]), b = map.project([x0, lat(y0 + .1)]);
    const ax = (a.x - o.x) * 10, ay = (a.y - o.y) * 10, bx = (b.x - o.x) * 10, by = (b.y - o.y) * 10;
    return (x, y) => [o.x + (x - x0) * ax + (y - y0) * bx, o.y + (x - x0) * ay + (y - y0) * by];
  }
  draw() {
    const c = this.canvas, w = c.clientWidth, h = c.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    if (!this.on || !this.rides) return;
    const r = this.rides, at = this.#placer(), z = this.map.getZoom(), size = Math.min(4.2, Math.max(1.1, .75 * 1.45 ** (z - 10))), t = this.time, spots = [[], []];
    const along = (i, k) => {                                // the curve bends to one side, so rides in opposite directions pass each other
      const a = r.from[i], b = r.to[i], x = this.x[a], y = this.y[a], dx = this.x[b] - x, dy = this.y[b] - y, bow = .24 * 2 * k * (1 - k);
      return at(x + dx * k - dy * bow, y + dy * k + dx * bow);
    };
    under(r, t, i => {
      if (this.keep && !this.keep(i)) return;
      const k = (t - r.start[i]) / r.took[i], head = along(i, k);
      if (head[0] < -40 || head[1] < -40 || head[0] > w + 40 || head[1] > h + 40) return;
      spots[r.kind[i]].push(head, along(i, Math.max(0, k - 1 / r.took[i])));
    });
    g.lineCap = 'round';
    spots.forEach((s, kind) => {
      g.strokeStyle = g.fillStyle = this.colors[kind];
      g.globalAlpha = this.faint ? .12 : .4; g.lineWidth = size * 1.1; g.beginPath(); for (let i = 0; i < s.length; i += 2) { g.moveTo(...s[i + 1]); g.lineTo(...s[i]); } g.stroke();
      g.globalAlpha = this.faint ? .4 : 1; g.beginPath(); for (let i = 0; i < s.length; i += 2) { g.moveTo(s[i][0] + size, s[i][1]); g.arc(s[i][0], s[i][1], size, 0, 7); } g.fill();
    });
  }
  /** Go to a minute of the day: smoothly over `ms` when it is just ahead, as while playing, and at once otherwise. */
  go(to, ms) {
    cancelAnimationFrame(this.frame);
    const from = this.time, ahead = to - from, jump = () => { this.time = to; this.draw(); };
    if (!(ahead > 0 && ahead <= 25) || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return jump();
    const t0 = performance.now(), run = n => { const k = Math.min(1, Math.max(0, (n - t0) / ms)); this.time = from + ahead * k; this.draw(); if (k < 1) this.frame = requestAnimationFrame(run); };
    this.frame = requestAnimationFrame(run);
  }
  remove() { cancelAnimationFrame(this.frame); this.map.off('render', this.redraw); this.canvas.remove(); }
}
