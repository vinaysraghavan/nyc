// Shared by maps that draw every building from data/buildings/.
import { contains } from '../core/util.js';
import { nearest } from './streets-plan/shared.js';

const REACH = 35;   // metres, about a street's width
const lines = f => ({ f, geometry: { type: 'MultiLineString', coordinates: f.geometry.type === 'Polygon' ? f.geometry.coordinates : f.geometry.coordinates.flat() } });

/** The drawn building at a spot, or the closest one within a street's width. Main buildings win over garages. */
export function buildingAt(ctx, layer, ll) {
  const p = ctx.map.project(ll), px = REACH / (78271.5 * Math.cos(ll[1] * Math.PI / 180) / 2 ** ctx.map.getZoom());
  const near = ctx.map.queryRenderedFeatures([[p.x - px, p.y - px], [p.x + px, p.y + px]], { layers: [layer] });
  const best = fs => { const r = nearest(fs.map(lines), ll); return r.m <= REACH ? r.f.f : null; };
  return near.find(f => contains(f.geometry, ll)) || best(near.filter(f => !f.properties.g)) || best(near);
}
