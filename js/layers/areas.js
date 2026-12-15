// Shared by every map that colors neighborhoods.
import { noData } from '../core/colors.js';
import { noDataKey } from '../core/legend.js';

/** Add the neighborhood polygons. `color` is a paint expression. */
export function mountAreas(ctx, color) {
  ctx.geojson('areas', ctx.ntas);
  ctx.layer({ id: 'areas-none', type: 'fill', source: 'areas', filter: ['==', ['get', 'ok'], 0], paint: { 'fill-pattern': ctx.hatch(), 'fill-opacity': .7 } }, 'roads');
  ctx.layer({ id: 'areas', type: 'fill', source: 'areas', filter: ['==', ['get', 'ok'], 1], paint: { 'fill-color': color, 'fill-opacity': .92 } }, 'roads');
  ctx.layer({ id: 'areas-line', type: 'line', source: 'areas', paint: { 'line-color': ctx.theme === 'dark' ? '#16181b' : '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, .5, 14, 2] } });
}
/** ['step'] expression from a value expression, breaks, and colors. Missing values go gray. */
export const stepColor = (theme, value, brks, colors, has) => ['case', has ?? ['!=', ['typeof', value], 'null'], ['step', ['to-number', value, 0], colors[0], ...brks.flatMap((b, i) => [b, colors[i + 1]])], noData[theme]];
/** Opacity that isolates one class when the visitor clicks the legend. */
export const isolate = (cls, only, on = .92, off = .08) => only == null ? on : ['case', ['==', cls, only], on, off];
export const classExpr = (value, brks) => ['step', ['to-number', value, 0], 0, ...brks.flatMap((b, i) => [b, i + 1])];
export const settled = ctx => ctx.ntas.features.filter(f => f.properties.ok);
export { noDataKey };
