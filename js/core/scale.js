// Map style helpers with no dependency on the map library.
/** A font the basemap's glyph server provides. */
export const FONT = ['Noto Sans Bold'];
/** Screen pixels per ground metre at New York's latitude. */
export const pxPerMetre = z => 512 * 2 ** z / (40075016.686 * Math.cos(40.72 * Math.PI / 180));
/** Circle radius that stays true to ground metres at every zoom. `r` is an expression in metres. */
export function groundRadius(r) {
  return ['interpolate', ['exponential', 2], ['zoom'], 8, ['*', r, pxPerMetre(8)], 18, ['*', r, pxPerMetre(18)]];
}
