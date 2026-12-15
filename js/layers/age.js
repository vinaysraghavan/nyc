import { ramps } from '../core/colors.js';
import { contains, fmt } from '../core/util.js';
import { ramp } from '../core/legend.js';
import { columns } from '../core/charts.js';
import { stepColor } from './areas.js';

const pct = [20, 40, 60, 80, 95], yrs = [1910, 1925, 1940, 1960, 1980];
export default {
  id: 'age', bullet: 'L', topic: 'buildings',
  question: 'When was my block built?', form: 'The city filling in, decade by decade', placeZoom: 13.5,
  controls: [
    { id: 'show', type: 'segmented', label: 'Show', default: 'grow', options: [{ value: 'grow', label: 'Built by a given decade' }, { value: 'typical', label: 'Typical year built' }] },
    { id: 'dec', type: 'time', label: 'Decade', min: 0, max: 13, default: 4, speed: 1000, when: s => s.show === 'grow', fmt: v => v === 0 ? 'Before 1900' : `By ${1900 + 10 * v - 1}` },
  ],
  load: ctx => ctx.data('age'),
  guess: d => ({ prompt: 'Which decade gave New York the most of the buildings still standing today?', options: ['1900s', '1920s', '1950s', '2000s'], answer: ['1900s', '1920s', '1950s', '2000s'].indexOf(d.decades[d.hist.indexOf(Math.max(...d.hist))]) }),
  finding(d, s) { const i = d.hist.indexOf(Math.max(...d.hist)); return `${fmt.pct(100 * d.hist[i] / s.age.total)} of today’s dated buildings went up in the ${d.decades[i]} alone, as new subway lines opened up farmland in Brooklyn, Queens, and the Bronx. Half of all buildings were finished by ${s.age.median}.`; },
  mount(ctx, d) {
    ctx.geojson('age', d.hex);
    ctx.layer({ id: 'age', type: 'fill', source: 'age', paint: { 'fill-color': '#888', 'fill-opacity': .88 } }, 'roads');
    ctx.hover(['age'], f => { const p = f.properties, k = ctx.state.dec; return ctx.state.show === 'grow' ? { big: fmt.pct(100 * p['c' + k] / p.n), title: `of ${fmt.int(p.n)} buildings here`, sub: k === 0 ? 'were built before 1900' : `were standing by ${1900 + 10 * k - 1}` } : { big: String(p.med), title: 'Typical year built', sub: `${fmt.int(p.n)} buildings here` }; }, 0);
  },
  update(ctx, d, s) {
    const c = ramps.amber[ctx.theme];
    ctx.paint('age', s.show === 'grow' ? { 'fill-color': stepColor(ctx.theme, ['*', 100, ['/', ['get', 'c' + s.dec], ['get', 'n']]], pct, c), 'fill-opacity': ['case', ['==', ['get', 'c' + s.dec], 0], 0, .88] }
      : { 'fill-color': ['step', ['get', 'med'], c[5], ...yrs.flatMap((y, i) => [y, c[4 - i]])], 'fill-opacity': .88 });
  },
  answer(ctx, d, place) {
    const f = d.hex.features.find(f => contains(f.geometry, place.ll)); if (!f) return null;
    const p = f.properties; return { headline: `Typically built around ${p.med}`, text: `${fmt.int(p.n)} buildings are within about two blocks. ${fmt.pct(100 * p.c4 / p.n)} of them were standing by 1939.` };
  },
  legend: (ctx, d, s) => s.show === 'grow' ? ramp('Share of today’s buildings already standing', ramps.amber[ctx.theme], pct.map(fmt.pct)) : ramp('Typical year built', [...ramps.amber[ctx.theme]].reverse(), yrs.map(String)),
  chart: (ctx, d, s) => columns('Buildings standing today, by decade built', d.hist, { label: i => i === 0 ? 'Pre-1900' : d.decades[i], fmt: fmt.int, upTo: s.show === 'grow' ? s.dec : d.hist.length, ticks: [0, 5, 9, 13], onpick: dec => ctx.set({ dec, show: 'grow' }) }),
  views: [
    { label: 'Along the elevated lines', text: 'Set the slider to 1909, then 1929, and watch Queens and the Bronx fill in.', camera: { center: [-73.89, 40.79], zoom: 11 }, state: { show: 'grow', dec: 3 } },
    { label: 'Staten Island', text: 'Much of it was built after the Verrazzano-Narrows Bridge opened in 1964.', camera: { center: [-74.15, 40.58], zoom: 11.2 }, state: { show: 'typical' } },
  ],
  read: 'The city is divided into equal hexagons about two blocks wide. Move the slider, or press play, to see what share of each hexagon’s present-day buildings already stood at that time. The bars show the same decades for the whole city.',
  caveats: ['Only buildings standing today are counted. Anything demolished is invisible, so older periods look emptier than they really were.', 'Many dates before about 1940 are city estimates, often rounded to years such as 1899, 1920, or 1930.', 'Each building counts once, so a garage weighs as much as a skyscraper.'],
  sources: s => [{ name: 'PLUTO, Department of City Planning', url: 'https://data.cityofnewyork.us/d/64uk-42ks', when: `${fmt.int(s.age.total)} buildings with a recorded year. ${fmt.int(s.age.undated_lots)} lots have none` }],
};
