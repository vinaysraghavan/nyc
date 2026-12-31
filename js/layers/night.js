import { categories, other, ramps } from '../core/colors.js';
import { classOf, fmt, metres } from '../core/util.js';
import { bubbles, keys, ramp } from '../core/legend.js';
import { bars, columns } from '../core/charts.js';
import { radiusAt } from './pulse.js';

const WALK = 402, LATE = [.1, .15, .2, .3];                    // a quarter mile, and riders after midnight for each one in the early evening
const sum = a => a.reduce((x, y) => x + y, 0), HOURS = Array.from({ length: 11 }, (_, i) => (18 + i) % 24);
const colors = t => [categories[t][1], categories[t][0], categories[t][2], categories[t][3], other[t]];
const loudColor = t => categories[t][3], loudRadius = (z, n) => Math.sqrt(n) * (z < 12 ? .55 : z < 14 ? .9 : 1.6);
/** Riders from midnight to 4 a.m. for each one from 6 to 9 p.m.: how long a station's night lasts. */
export const lateShare = hours => sum(hours.slice(6, 10)) / Math.max(1, sum(hours.slice(0, 3)));
/** "1 am to 2 am" for the hour i steps after 6 p.m. */
export const hourName = i => `${fmt.hour(HOURS[i])} to ${fmt.hour((HOURS[i] + 1) % 24)}`;
const plain = s => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, '');
const calls = n => `${fmt.int(n)} complaint${n === 1 ? '' : 's'}`;

export default {
  id: 'night', icon: 'glass', topic: 'arts',
  question: 'Where does the city go out at night?', form: 'Bars and restaurants, late subway rides, and noise', placeZoom: 15,
  controls: [
    { id: 'show', type: 'segmented', label: 'Show', default: 'places', options: [{ value: 'places', label: 'Places' }, { value: 'crowds', label: 'Late crowds' }, { value: 'noise', label: 'Noise' }] },
    { id: 'hour', type: 'time', label: 'Friday and Saturday nights', min: 0, max: 10, default: 7, speed: 1000, loop: true, when: s => s.show === 'crowds', fmt: v => fmt.hour(HOURS[v]) },
    { id: 'only', type: 'hidden', default: null },
  ],
  async load(ctx) { const d = await ctx.data('night'); if (!d.plain) { d.plain = d.n.map(plain); d.st = d.stations.map((s, i) => ({ ...s, i, late: classOf(lateShare(s.h), LATE) })); } return d; },
  findLabel: 'Find an address, bar, or restaurant',
  find(d, q) {
    const w = plain(q).trim(); if (w.length < 2) return [];
    return d.plain.map((_, i) => i).filter(i => d.plain[i].includes(w)).sort((a, b) => d.plain[b].startsWith(w) - d.plain[a].startsWith(w)).slice(0, 5).map(i => ({ name: d.n[i], sub: d.a[i], ll: [d.x[i], d.y[i]] }));
  },
  guess: () => ({ prompt: 'Which neighborhood has the most bars, lounges, and clubs?', options: ['Midtown and Times Square', 'East Village', 'Williamsburg', 'Hell’s Kitchen'], answer: 1 }),
  finding: (d, { night: s }) => `The city has about ${fmt.int(Math.round(s.kinds[0] / 100) * 100)} licensed bars, lounges, and clubs, plus ${fmt.int(Math.round((s.kinds[1] + s.kinds[2]) / 100) * 100)} restaurants and cafes that serve alcohol. The East Village has the most bars, with ${s.top_bars[0][1]}. On a typical Friday or Saturday night, about ${fmt.int(Math.round(s.late / 1000) * 1000)} people enter the subway between midnight and 4 am.`,
  mount(ctx, d) {
    const dark = ctx.theme === 'dark', edge = dark ? '#16181b' : '#fff', ink = dark ? '#fff' : '#17181a', point = (properties, coordinates) => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates } }), set = features => ({ type: 'FeatureCollection', features });
    ctx.geojson('night', set(d.n.map((n, i) => point({ i, n, k: d.k[i] }, [d.x[i], d.y[i]]))));
    ctx.geojson('night-noise', set(d.noise.map(([x, y, n, h]) => point({ n, h }, [x, y]))));
    ctx.geojson('night-crowds', set(d.st.map(s => point({ i: s.i, late: s.late, ...Object.fromEntries(s.h.map((v, j) => [`h${j}`, v])) }, [s.x, s.y]))));
    ctx.layer({ id: 'night', type: 'circle', source: 'night', layout: { 'circle-sort-key': ['-', ['get', 'k']] }, paint: { 'circle-stroke-color': edge, 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 11, .2, 14, 1.2] } });
    ctx.layer({ id: 'night-names', type: 'symbol', source: 'night', minzoom: 15.3, layout: { 'text-field': ['get', 'n'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': .8, 'text-max-width': 8, 'symbol-sort-key': ['get', 'k'] }, paint: { 'text-color': ink, 'text-halo-color': edge, 'text-halo-width': 1.5 } }, 'top');
    ctx.layer({ id: 'night-noise', type: 'circle', source: 'night-noise', layout: { 'circle-sort-key': ['-', ['get', 'n']] }, paint: { 'circle-color': loudColor(ctx.theme), 'circle-opacity': .6, 'circle-stroke-color': edge, 'circle-stroke-width': .6, 'circle-radius': ['step', ['zoom'], ['*', .55, ['sqrt', ['get', 'n']]], 12, ['*', .9, ['sqrt', ['get', 'n']]], 14, ['max', 3, ['*', 1.6, ['sqrt', ['get', 'n']]]]] } });
    ctx.layer({ id: 'night-crowds', type: 'circle', source: 'night-crowds', paint: { 'circle-color': ['match', ['get', 'late'], ...ramps.heat[ctx.theme].flatMap((c, i) => [i, c]), '#888'], 'circle-opacity': .85, 'circle-stroke-color': edge, 'circle-stroke-width': 1 } });
    ctx.hover(['night', 'night-noise', 'night-crowds'], f => {
      const p = f.properties;
      if (f.layer.id === 'night') return { title: d.n[p.i], sub: `${d.kinds[p.k]}. ${d.a[p.i]}` };
      if (f.layer.id === 'night-noise') return { big: calls(p.n), title: 'About a bar, club, or restaurant here', sub: p.n > 4 ? `Most often around ${fmt.hour(p.h)}` : 'In a year' };
      const s = d.st[p.i], h = ctx.state.hour; return { big: fmt.int(s.h[h]), title: `${s.n} (${s.r.join(' ')})`, sub: `riders entering, ${hourName(h)}` };
    }, 4);
    ctx.sizeLegendFollowsZoom();
  },
  update(ctx, d, s, patch) {
    if (patch?.show && !('only' in patch)) s.only = null;
    for (const [id, show] of [['night', 'places'], ['night-names', 'places'], ['night-noise', 'noise'], ['night-crowds', 'crowds']]) ctx.map.setLayoutProperty(id, 'visibility', s.show === show ? 'visible' : 'none');
    const c = colors(ctx.theme), big = s.only != null && s.show === 'places' ? 1.3 : 1;
    ctx.paint('night', { 'circle-color': ['match', ['get', 'k'], ...c.slice(0, -1).flatMap((x, i) => [i, x]), c.at(-1)], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 1.2 * big, 12, 2.6 * big, 16, 7] });
    const r = k => ['*', k, ['sqrt', ['get', `h${s.hour}`]]]; ctx.paint('night-crowds', { 'circle-radius': ['interpolate', ['exponential', 1.5], ['zoom'], 9, r(radiusAt(9)), 11, r(radiusAt(11)), 14, r(radiusAt(14))] });
    for (const id of ['night', 'night-names']) ctx.map.setFilter(id, s.show !== 'places' || s.only == null ? null : ['==', ['get', 'k'], s.only]);
    ctx.map.setFilter('night-crowds', ['all', ['>', ['get', `h${s.hour}`], 0], ...(s.show !== 'crowds' || s.only == null ? [] : [['==', ['get', 'late'], s.only]])]);
  },
  answer(ctx, d, place, s) {
    const away = (x, y) => metres(place.ll, [x, y]), near = d.n.map((_, i) => ({ i, m: away(d.x[i], d.y[i]) })).filter(x => x.m <= WALK).sort((a, b) => a.m - b.m), st = d.st.map(x => ({ ...x, m: away(x.x, x.y) })).reduce((a, b) => a.m <= b.m ? a : b);
    const loud = d.noise.filter(p => away(p[0], p[1]) <= WALK), heard = sum(loud.map(p => p[2])), n = [0, 0, 0, 0, 0]; for (const x of near) n[d.k[x.i]]++;
    const late = sum(st.h.slice(6, 10)), night = `about ${fmt.int(late)} people enter from midnight to 4 am`;
    if (s.show === 'crowds') return { headline: `${st.n} is ${fmt.miles(st.m)} away`, text: `On a typical Friday or Saturday night, ${night}. ${fmt.int(sum(st.h.slice(0, 3)))} enter from 6 to 9 pm.`, list: [['Trains', st.r.join(', ')], [hourName(s.hour), `${fmt.int(st.h[s.hour])} riders`]] };
    if (s.show === 'noise') return { headline: `${calls(heard)} within a quarter mile`, text: `${heard ? `They came from ${fmt.int(loud.length)} spot${loud.length === 1 ? '' : 's'} over a year. ` : 'No one called 311 about a bar, club, or restaurant here in a year. '}${n[0]} bar${n[0] === 1 ? '' : 's'}, lounges, and clubs are licensed in the same area.`.replace('1 bar, lounges, and clubs are', '1 bar, lounge, or club is') };
    const here = near.find(x => x.m < 25 && d.n[x.i] === place.label);
    return { headline: here ? d.n[here.i] : `${fmt.int(near.length)} place${near.length === 1 ? '' : 's'} to get a drink within a quarter mile`, text: `${here ? `${d.kinds[d.k[here.i]]}, at ${d.a[here.i]}${d.t[here.i] ? `. Licensed since ${d.t[here.i]}` : ''}. ` : ''}The closest subway station is ${st.n}, ${fmt.miles(st.m)} away. On a typical Friday or Saturday night, ${night}.`,
      list: [...d.kinds.map((k, i) => n[i] && [k, fmt.int(n[i])]).filter(Boolean), ...near.filter(x => d.k[x.i] === 0 && x !== here).slice(0, 4).map(x => [d.n[x.i], fmt.miles(x.m)]), ['Noise complaints nearby', `${fmt.int(heard)} in a year`]] };
  },
  legend(ctx, d, s) {
    const t = ctx.theme, z = ctx.map.getZoom(), o = { only: s.only, pick: only => ctx.set({ only }) }, S = ctx.summary.night;
    if (s.show === 'places') return keys('What the license is for', d.kinds.map((label, i) => ({ label, color: colors(t)[i], shape: 'dot', n: fmt.int(S.kinds[i]) })), { ...o, hint: 'Click one to see it alone. Zoom in for names.' });
    if (s.show === 'noise') return [bubbles('Complaints at one spot in a year', [5, 50, 300].map(n => ({ px: 2 * loudRadius(z, n), label: fmt.int(n) }))), keys(null, [{ label: 'Bar, club, or restaurant', color: loudColor(t), shape: 'dot' }])];
    return [ramp('Riders after midnight for every 100 from 6 to 9 pm', ramps.heat[t], LATE.map(v => String(Math.round(100 * v))), { ...o, ends: ['Early night', 'Late night'] }), bubbles('Circle size is riders that hour', [100, 500, 2500].map(n => ({ px: 2 * Math.sqrt(n) * radiusAt(z), label: fmt.short(n) })).filter(x => x.px < 110))];
  },
  chart(ctx, d, s) {
    const S = ctx.summary.night, name = Object.fromEntries(ctx.ntas.features.map(f => [f.properties.nta, f.properties.name]));
    if (s.show === 'crowds') return columns('Riders entering the subway, Friday and Saturday nights', S.rides, { at: s.hour, label: i => fmt.hour(HOURS[i]), fmt: fmt.int, ticks: [0, 3, 6, 10], onpick: hour => ctx.set({ hour }) });
    if (s.show === 'noise') return columns('When people complain', Array.from({ length: 24 }, (_, i) => d.noise_hours[(i + 12) % 24]), { label: i => fmt.hour((i + 12) % 24), fmt: fmt.int, ticks: [0, 6, 12, 18] });
    const k = s.only ?? 0; return bars(`${d.kinds[k]}: where there are most`, Object.entries(d.hoods).filter(([id]) => name[id]).map(([id, v]) => ({ label: name[id], value: v[k], color: colors(ctx.theme)[k] })).sort((a, b) => b.value - a.value).slice(0, 8), fmt.int);
  },
  table: (ctx, d) => ({ title: 'Nightlife by neighborhood', columns: [{ key: 'name', label: 'Neighborhood' }, ...d.kinds.map((label, i) => ({ key: `k${i}`, label, fmt: fmt.int })), { key: 'loud', label: 'Noise complaints', fmt: fmt.int }],
    rows: ctx.ntas.features.filter(f => d.hoods[f.properties.nta]).map(f => { const v = d.hoods[f.properties.nta]; return { name: f.properties.name, ...Object.fromEntries(d.kinds.map((_, i) => [`k${i}`, v[i]])), loud: v[5] }; }).sort((a, b) => b.k0 - a.k0) }),
  views: [
    { label: 'The East Village', text: 'It has more bars, lounges, and clubs than any other neighborhood. Zoom in to read their names.', camera: { center: [-73.984, 40.7275], zoom: 14.6 }, state: { show: 'places', only: 0 } },
    { label: 'Past midnight on the L', text: 'At Jefferson Street in Bushwick, nearly as many people enter from midnight to 4 am as from 6 to 9 pm.', camera: { center: [-73.932, 40.711], zoom: 12.8 }, state: { show: 'crowds', hour: 7, only: null } },
    { label: 'Watch the night go by', text: 'Press play. The Financial District quiets down early, while the Village and the Lower East Side keep going.', camera: { center: [-73.975, 40.735], zoom: 11.6 }, state: { show: 'crowds', hour: 0, only: null } },
    { label: 'Where neighbors complain', text: 'Williamsburg, Bushwick, and Ridgewood lead in calls about bars, clubs, and restaurants.', camera: { center: [-73.93, 40.706], zoom: 12.6 }, state: { show: 'noise', only: null } },
  ],
  read: '“Places” shows everyone licensed to pour drinks. “Late crowds” shows how many people enter each subway station, hour by hour, on Friday and Saturday nights. Color shows how late each station keeps going. “Noise” shows where people called 311 about a bar, club, or restaurant.',
  caveats: [
    'A license does not say how lively a place is, when it closes, or whether it is open now. The State’s categories are broad, so some “bars” are really music halls or lounges in larger buildings.',
    'Riders are counted when they enter, so late crowds mostly show where people head home from. Night workers are counted too, and people who walk, drive, or take a cab are not.',
    'Crowds are an average of ten ordinary weekends from September to November 2026. We left out Labor Day, Halloween, and Thanksgiving.',
    'Noise complaints show where people call, not how loud it is. One caller can complain many times, and an inspector does not always find a problem.',
    'Private clubs, caterers, stadium stands, and extra bars inside one business are left out. So are parties and venues with no license.',
  ],
  sources: ({ night: s }) => [
    { name: 'Active Licenses, New York State Liquor Authority', url: 'https://data.ny.gov/d/9s3h-dpkz', when: `December 2026. ${fmt.int(s.places)} places` }, { name: 'MTA Subway Hourly Ridership', url: 'https://data.ny.gov/d/5wq4-mkjj', when: `${s.nights} Friday and Saturday nights, September to November 2026` },
    { name: '311 Service Requests', url: 'https://data.cityofnewyork.us/d/erm2-nwe9', when: `December 2025 to November 2026. ${fmt.int(s.noise)} complaints about bars, clubs, and restaurants` },
  ],
};
