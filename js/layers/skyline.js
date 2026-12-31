import { ramps } from '../core/colors.js';
import { fmt } from '../core/util.js';
import { ramp } from '../core/legend.js';

const FT = 3.28084, steps = [50, 100, 250, 500, 900];
export default {
  id: 'skyline', icon: 'buildings', topic: 'buildings',
  question: 'How tall is the city?', form: 'Every building in 3D',
  camera: { center: [-74.0085, 40.7085], zoom: 14.6, pitch: 60, bearing: -20 },
  controls: [{ id: 'min', type: 'range', label: 'Only show buildings taller than', min: 0, max: 1000, step: 25, default: 0, fmt: v => v === 0 ? 'any height' : `${v} feet` }],
  async load(ctx) { if (!ctx.map.getSource('openmaptiles')) throw new Error('Building shapes come from the background map, which did not load. Check your connection.'); return {}; },
  guess: () => ({ prompt: 'Midtown and the Financial District are full of skyscrapers. What sits between them?', options: ['More skyscrapers', 'Mostly low buildings', 'Mostly parks'], answer: 1 }),
  finding: () => 'Manhattan has two clusters of towers with much lower blocks between them. Zoning rules, landmark districts, transit, and land prices all helped keep the Village and SoHo low. Drag with the right mouse button, or two fingers, to turn the view.',
  mount(ctx) {
    const c = ramps.amber[ctx.theme], hgt = ['coalesce', ['get', 'render_height'], 0];
    ctx.layer({ id: 'sky', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 13, paint: {
      'fill-extrusion-color': ['step', ['*', hgt, FT], c[0], ...steps.flatMap((s, i) => [s, c[i + 1]])],
      'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 13, 0, 13.8, hgt], 'fill-extrusion-base': ['interpolate', ['linear'], ['zoom'], 13, 0, 13.8, ['coalesce', ['get', 'render_min_height'], 0]], 'fill-extrusion-opacity': .94 } });
    ctx.hover(['sky'], f => { const ft = f.properties.render_height * FT; return { big: `${fmt.int(ft)} feet`, sub: `about ${fmt.int(Math.max(1, ft / 11))} ${ft / 11 < 1.5 ? 'story' : 'stories'} at 11 feet each` }; }, 0);
    ctx.hideStreetNames();
    const hint = () => ctx.status(ctx.map.getZoom() < 13 ? 'Zoom in to see buildings' : '');
    ctx.on('zoomend', hint);
    ctx.onDispose(() => { ctx.status(''); if (ctx.map.getPitch() > 10) ctx.map.easeTo({ pitch: 0, bearing: 0, duration: 500 }); });
  },
  update(ctx, d, s) { ctx.map.setFilter('sky', s.min ? ['>=', ['*', ['coalesce', ['get', 'render_height'], 0], FT], s.min] : null); },
  legend: ctx => ramp('Height in feet', ramps.amber[ctx.theme], steps.map(String)),
  views: [
    { label: 'Financial District', text: 'Towers on streets laid out in the 1600s.', camera: { center: [-74.0105, 40.7075], zoom: 15.2, pitch: 62, bearing: 30 } },
    { label: 'Midtown', text: 'The supertall towers along 57th Street stand out from far away.', camera: { center: [-73.979, 40.7595], zoom: 14.7, pitch: 62, bearing: -28 } },
    { label: 'Greenwich Village', text: 'Low, protected blocks between two skylines.', camera: { center: [-74.002, 40.7325], zoom: 14.9, pitch: 58, bearing: 10 } },
    { label: 'Long Island City', text: 'A former factory district that rose after it was rezoned.', camera: { center: [-73.9445, 40.747], zoom: 15, pitch: 60, bearing: -60 } },
  ],
  read: 'Buildings rise to their recorded height at true scale, and color repeats the height so you can read it from any angle. Use the slider to strip away everything below a certain height.',
  caveats: ['Heights come from volunteer and city records in OpenStreetMap. Some are estimated from the number of floors, and some are missing.', 'Perspective makes near buildings look taller. Trust the color, or hover for the number.', 'New buildings can take months to appear.'],
  sources: () => [{ name: 'OpenStreetMap contributors, served by OpenFreeMap', url: 'https://www.openstreetmap.org/copyright' }],
};
