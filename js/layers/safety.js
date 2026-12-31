import { categories, ramps, noData } from '../core/colors.js';
import { contains, fmt, metres } from '../core/util.js';
import { ramp, keys } from '../core/legend.js';
import { bars, columns } from '../core/charts.js';

const KINDS = ['police', 'fire', 'ems', 'hosp'];
const KIND = { police: 'Police station houses', fire: 'Firehouses', ems: 'Ambulance (EMS) stations', hosp: 'Hospitals with an emergency room' };
const color = (t, k) => categories[t][KINDS.indexOf(k)];
const area = { light: '#5c6066', dark: '#aab0b7' };                       // neutral, so every color on the map belongs to a station or a time
const STROKE = ['Comprehensive Stroke Center', 'Thrombectomy-capable stroke center', 'Primary stroke center'];
const nearest = (d, ll, ok) => d.stations.filter(ok).map(s => [metres(ll, s.ll), s]).sort((a, b) => a[0] - b[0])[0];
const hospital = h => [h.ed ? (h.standalone ? 'Emergency room, separate from its hospital' : 'Emergency room') : 'No emergency room',
  h.stroke != null && STROKE[h.stroke], h.psych && 'Psychiatric emergency program', h.public && 'Public: NYC Health + Hospitals',
  h.beds > 20 && `${fmt.int(h.beds)} beds`].filter(Boolean);
const TIMES = { fire: [210, 240, 270, 300], ems: [390, 450, 510, 570], police: [240, 270, 300, 330] };      // seconds: color breaks
const AREAS = { precinct: 'Police precincts', company: 'Fire company areas' };
const BY = { fire: 'Firefighters', ems: 'Ambulance', police: 'Police' };
const WHAT = { fire: 'to reach a building fire', ems: 'to reach a life-threatening medical call', police: 'to reach a critical crime in progress' };
const WHEN = { all: 'At any time', 0: 'Overnight, midnight to 6 a.m.', 1: 'Morning, 6 a.m. to noon', 2: 'Afternoon, noon to 6 p.m.', 3: 'Evening, 6 p.m. to midnight' };
const DURING = ['between midnight and 6 a.m.', 'between 6 a.m. and noon', 'between noon and 6 p.m.', 'between 6 p.m. and midnight'];
const timed = s => s.show === 'time', end = s => s.when === 'all' ? '' : s.when, during = s => s.when === 'all' ? '' : ` ${DURING[s.when]}`;
const usual = (city, s) => s.when === 'all' ? city[`${s.by}_median`] : city.parts[s.by][s.when];      // citywide
const hour = i => i === 0 ? 'Midnight' : i === 12 ? 'Noon' : `${i % 12} ${i < 12 ? 'a.m.' : 'p.m.'}`;
export const clock = s => s == null ? 'not enough calls' : `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, '0')} s`;
const precinctPage = st => `https://www.nyc.gov/site/nypd/bureaus/patrol/precincts/${st.slug}-precinct.page`;
const sourceOf = (s, d) => !timed(s) && s.area === 'company' ? d.companies : d.precincts;
const inside = (fc, ll) => fc.features.find(f => contains(f.geometry, ll));
const company = p => `${{ E: 'Engine', L: 'Ladder', S: 'Squad' }[p.t]} ${p.n}`;

export default {
  id: 'safety', icon: 'siren', topic: 'services',
  question: 'Who comes when I call 911?', form: 'Police, firefighters, ambulances, hospitals, and how fast help arrives', placeZoom: 14,
  controls: [
    { id: 'show', type: 'segmented', label: 'Show', default: 'who', options: [{ value: 'who', label: 'Who comes?' }, { value: 'time', label: 'How fast does help arrive?' }] },
    { id: 'area', type: 'select', label: 'Areas', default: 'precinct', when: s => !timed(s), options: Object.entries(AREAS).map(([value, label]) => ({ value, label })) },
    { id: 'by', type: 'segmented', label: 'Who is coming', default: 'fire', when: timed, options: Object.entries(BY).map(([value, label]) => ({ value, label })) },
    { id: 'when', type: 'select', label: 'Time of day', default: 'all', when: timed, options: ['all', '0', '1', '2', '3'].map(value => ({ value, label: WHEN[value] })) },
    { id: 'only', type: 'hidden', default: null },
  ],
  load: ctx => ctx.data('safety'),
  guess: (d, s) => ({ prompt: 'Once a call about a building fire reaches the Fire Department’s dispatchers, how long do firefighters typically take to get there?', min: 1, max: 15, step: .5, start: 8, answer: Math.round(s.safety.fire_median / 30) / 2, close: 1, fmt: v => `${v} minutes` }),
  finding: (d, { safety: f }) => {
    const [fast, slow] = f.fire_range;
    return `In the twelve months to September 2026, firefighters typically reached a building fire in ${clock(f.fire_median)}. An ambulance reached a life-threatening call in ${clock(f.ems_median)}, and police reached a critical crime in progress in ${clock(f.police_median)}. It depends on where you are: by precinct, fire times ran from ${clock(fast[0])} to ${clock(slow[0])}.`;
  },
  mount(ctx, d) {
    const t = ctx.theme, dark = t === 'dark', edge = dark ? '#16181b' : '#fff', ink = dark ? '#fff' : '#17181a';
    ctx.geojson('safety-areas', d.precincts);
    ctx.layer({ id: 'safety-areas', type: 'fill', source: 'safety-areas', paint: { 'fill-color': area[t], 'fill-opacity': dark ? .12 : .06 } }, 'roads');
    ctx.layer({ id: 'safety-mine', type: 'fill', source: 'safety-areas', filter: ['==', ['id'], -1], paint: { 'fill-color': area[t], 'fill-opacity': dark ? .35 : .25 } }, 'roads');
    ctx.layer({ id: 'safety-edges', type: 'line', source: 'safety-areas', layout: { 'line-join': 'round' }, paint: { 'line-color': ink, 'line-opacity': .55, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, .5, 14, 1.8] } });     // above the streets, which would hide it downtown
    ctx.geojson('safety-names', { type: 'FeatureCollection', features: [] });
    ctx.layer({ id: 'safety-names', type: 'symbol', source: 'safety-names', minzoom: 10.5, layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 10.5, 10, 15, 15] }, paint: { 'text-color': ink, 'text-halo-color': edge, 'text-halo-width': 1.6 } });
    ctx.geojson('safety-stations', { type: 'FeatureCollection', features: d.stations.map((s, i) => ({ type: 'Feature', properties: { i, k: KINDS.indexOf(s.k), e: s.ed ? 1 : 0 }, geometry: { type: 'Point', coordinates: s.ll } })) });
    const z = (a, b, c) => ['interpolate', ['linear'], ['zoom'], 9, a, 12, b, 16, c];
    ctx.layer({ id: 'safety-stations', type: 'circle', source: 'safety-stations', filter: ['!=', ['get', 'k'], 3], paint: {
      'circle-color': ['match', ['get', 'k'], 0, color(t, 'police'), 1, color(t, 'fire'), color(t, 'ems')],
      'circle-radius': z(2.6, 4.5, 9), 'circle-stroke-color': edge, 'circle-stroke-width': z(.8, 1.4, 2) } });
    // Hospitals are larger, on top. Those without an emergency room are hollow: a hospital, but not where an ambulance goes.
    // Map styles allow zoom only at the top of an expression, so the two get a layer each.
    ctx.layer({ id: 'safety-er', type: 'circle', source: 'safety-stations', filter: ['all', ['==', ['get', 'k'], 3], ['==', ['get', 'e'], 1]], paint: {
      'circle-color': color(t, 'hosp'), 'circle-radius': z(4, 6.5, 12), 'circle-stroke-color': edge, 'circle-stroke-width': z(1, 1.8, 2.6) } });
    ctx.layer({ id: 'safety-hosp', type: 'circle', source: 'safety-stations', filter: ['all', ['==', ['get', 'k'], 3], ['==', ['get', 'e'], 0]], paint: {
      'circle-color': edge, 'circle-radius': z(3, 5, 9), 'circle-stroke-color': color(t, 'hosp'), 'circle-stroke-width': z(1.4, 2.2, 3) } });
    ctx.hover(['safety-er', 'safety-hosp', 'safety-stations', 'safety-areas'], f => {
      if (f.layer.id !== 'safety-areas') {
        const s = d.stations[f.properties.i];
        if (s.k === 'hosp') return { title: s.name, sub: [s.at, ...hospital(s)].join('. ') + '.' };
        return { title: s.name, sub: [s.at, s.phone && `Phone, not for emergencies: ${s.phone}`, s.k === 'ems' && 'Ambulances are based here, but most wait for calls at posts around the neighborhood'].filter(Boolean).join('. ') + '.' };
      }
      const p = f.properties, s = ctx.state, a = s.area, k = s.by + end(s), st = d.stations[p.st];
      if (timed(s)) return { big: clock(p[k]), title: precinct(p.n), sub: p[k] != null ? `Typical time ${WHAT[s.by]}${during(s)}, from ${fmt.int(p[`${s.by}_n${end(s)}`])} calls in a year` : 'Too few calls in a year for a steady figure' };
      if (a === 'precinct') return { big: precinct(p.n), title: st ? `Station house: ${st.at}` : '', sub: 'Click for everyone who answers a call here' };
      return { big: company(p), title: st ? `From the firehouse at ${st.at}` : '', sub: 'Click for everyone who answers a call here' };
    });
  },
  update(ctx, d, s, patch) {
    if (patch && !('only' in patch) && ('show' in patch || 'by' in patch)) s.only = timed(s) ? KINDS.indexOf(s.by) : null;      // with times, start from that service's own stations
    const t = ctx.theme, a = s.by + end(s), fast = timed(s), fc = sourceOf(s, d);
    ctx.map.getSource?.('safety-areas')?.setData(fc);
    ctx.map.getSource?.('safety-names')?.setData({ type: 'FeatureCollection', features: fc === d.precincts ? d.precincts.features.map(f => ({ type: 'Feature', properties: { t: String(f.id) }, geometry: { type: 'Point', coordinates: f.properties.at } })) : [] });
    ctx.paint('safety-areas', fast
      ? { 'fill-color': ['case', ['has', a], ['step', ['get', a], ...ramps.heat[t].flatMap((c, i) => i ? [TIMES[s.by][i - 1], c] : [c])], noData[t]], 'fill-opacity': .78 }
      : { 'fill-color': area[t], 'fill-opacity': t === 'dark' ? .12 : .06 });
    const show = k => s.only == null || s.only === k;
    for (const [id, k] of [['safety-stations', null], ['safety-er', 3], ['safety-hosp', 3]])
      ctx.map.setLayoutProperty(id, 'visibility', k === null ? (s.only === 3 ? 'none' : 'visible') : show(k) ? 'visible' : 'none');
    ctx.map.setFilter('safety-stations', s.only == null || s.only === 3 ? ['!=', ['get', 'k'], 3] : ['==', ['get', 'k'], s.only]);
    this.mark(ctx, d);
  },
  mark(ctx, d) {                                 // shade the area that covers the chosen spot
    const f = ctx._place && inside(sourceOf(ctx.state, d), ctx._place.ll);
    ctx.map.setFilter('safety-mine', ['==', ['id'], f && !timed(ctx.state) ? f.id : -1]);
  },
  compares: true,
  onPlace(ctx, d, place) { ctx._place = place; this.mark(ctx, d); },
  answer(ctx, d, place, s) {
    const ll = place.ll, p = inside(d.precincts, ll); if (!p) return null;
    const c = inside(d.companies, ll), far = st => st ? `, ${fmt.miles(metres(ll, st.ll))} away` : '';
    const ps = d.stations[p.properties.st], cs = c && d.stations[c.properties.st];
    const near = nearest(d, ll, s => s.k === 'fire'), ems = nearest(d, ll, s => s.k === 'ems'), er = nearest(d, ll, s => s.ed);
    const city = ctx.summary.safety, q = p.properties, k = end(s);
    if (timed(s)) return {
      headline: q[s.by + k] == null ? `Too few calls in the ${precinct(p.id)} for a steady figure` : `${s.by === 'ems' ? 'An ambulance' : BY[s.by]} typically arrive${s.by === 'ems' ? 's' : ''} in ${clock(q[s.by + k])} here`,
      text: `This is for the whole ${precinct(p.id)}. ${during(s) ? `B${DURING[s.when].slice(1)}, it takes` : 'It takes'} ${clock(usual(city, s))} citywide.`,
      list: Object.keys(BY).map(b => [BY[b], `${clock(q[b + k])} (city: ${clock(usual(city, { ...s, by: b }))})`]),
    };
    return {
      headline: c ? `The ${precinct(p.id)} and ${company(c.properties)} cover this spot` : `The ${precinct(p.id)} covers this spot`,
      text: 'In an emergency, call 911. Dispatchers send the nearest free units. These are the ones assigned to this spot.',
      list: [
        ['Police precinct', `${precinct(p.id)}, ${ps.at}${far(ps)}`, precinctPage(ps)],
        ['Precinct phone, not for emergencies', ps.phone],
        ...(c ? [['Fire company whose area this is', `${company(c.properties)}${cs ? `, ${cs.at}${far(cs)}` : ''}`]] : []),
        ...(near && near[1] !== cs ? [['Nearest firehouse', `${near[1].name}, ${near[1].at}, ${fmt.miles(near[0])} away`]] : []),
        ...(er ? [['Nearest emergency room', `${er[1].name}, ${er[1].at}, ${fmt.miles(er[0])} away`]] : []),
        ...(ems ? [['Nearest ambulance station', `${ems[1].name}, ${fmt.miles(ems[0])} away`]] : []),
        ['Typical time for firefighters in this precinct', `${clock(q.fire)} (city: ${clock(city.fire_median)})`],
        ['Typical time for an ambulance in this precinct', `${clock(q.ems)} (city: ${clock(city.ems_median)})`],
        ['Typical time for police in this precinct', `${clock(q.police)} (city: ${clock(city.police_median)})`],
      ],
    };
  },
  legend(ctx, d, s) {
    const t = ctx.theme, a = s.area;
    const stations = keys('Stations and hospitals', KINDS.map(k => ({ label: KIND[k], color: color(t, k), shape: 'dot', n: fmt.int(d.stations.filter(x => x.k === k && (k !== 'hosp' || x.ed)).length) })),
      { only: s.only, pick: only => ctx.set({ only }), hint: `Click one to see it alone. Hollow purple dots are the ${d.stations.filter(x => x.k === 'hosp' && !x.ed).length} hospitals with no emergency room.` });
    if (timed(s)) return [ramp(`Typical time ${WHAT[s.by]}${during(s)}, by police precinct`, ramps.heat[t], TIMES[s.by].map(v => `${v / 60} min`)), keys(null, [{ label: 'Too few calls for a steady figure', color: noData[t] }]), stations];
    const n = a === 'precinct' ? d.precincts.features.length : sourceOf(s, d).features.length;
    return [keys(AREAS[a], [{ label: a === 'precinct' ? `${n} precincts, each with its own station house` : `${n} areas, each belonging to one engine, ladder, or squad company`, color: area[t] }]), stations];
  },
  chart(ctx, d, s) {
    const k = s.by + end(s), city = ctx.summary.safety;
    if (!timed(s)) return bars('Typical time for help to arrive, citywide', Object.keys(BY).map(b => ({ set: { show: 'time', by: b }, label: `${BY[b]} ${WHAT[b]}`, value: city[`${b}_median`] / 60 })), v => clock(v * 60));
    const rows = d.precincts.features.filter(f => f.properties[k] != null).sort((x, y) => x.properties[k] - y.properties[k]), pick = f => ({ ll: f.properties.at, label: precinct(f.id), value: f.properties[k] / 60 });
    return [columns(`Typical time ${WHAT[s.by]}, by hour of the day, citywide`, city.hours[s.by].map(v => v / 60), { label: hour, fmt: v => clock(v * 60), ...(s.when === 'all' ? {} : { within: [6 * s.when, 6 * s.when + 5] }), ticks: [0, 6, 12, 18], onpick: i => ctx.set({ when: String(Math.floor(i / 6)) }) }),
      bars(`Fastest, citywide, and slowest precincts${during(s)}`, [...rows.slice(0, 3).map(pick), { label: 'Whole city', value: usual(city, s) / 60, color: 'var(--axis)' }, ...rows.slice(-3).map(pick)], v => clock(v * 60))];
  },
  table: (ctx, d) => ({ title: 'Precincts and response times', columns: [{ key: 'name', label: 'Precinct' }, { key: 'at', label: 'Station house' }, { key: 'phone', label: 'Phone' },
    { key: 'fire', label: 'Firefighters, typical', fmt: clock, blank: true }, { key: 'ems', label: 'Ambulance, typical', fmt: clock, blank: true }, { key: 'police', label: 'Police, typical', fmt: clock, blank: true }],
  rows: d.precincts.features.map(f => { const st = d.stations[f.properties.st]; return { ll: st.ll, name: precinct(f.id), at: st.at, phone: st.phone, fire: f.properties.fire, ems: f.properties.ems, police: f.properties.police }; }) }),
  views: [
    { label: 'Eastern Queens', text: 'In the 105th Precinct, at the city’s eastern edge, firefighters took about five and a half minutes to reach a building fire, the longest of any precinct. In Bedford-Stuyvesant’s 81st Precinct it was just over three.', camera: { center: [-73.83, 40.69], zoom: 10.6 }, state: { show: 'time', by: 'fire', when: 'all' } },
    { label: 'Ambulance times', text: 'An ambulance took longest in the 106th Precinct, in Ozone Park and Howard Beach, at nearly ten minutes. In Bay Ridge’s 68th Precinct it was under six.', camera: { center: [-73.93, 40.65], zoom: 10.6 }, state: { show: 'time', by: 'ems', when: 'all' } },
    { label: 'Midtown’s firehouses', text: 'Firehouses sit only a few blocks apart in Manhattan, where tall buildings and crowds need many companies close at hand.', camera: { center: [-73.985, 40.755], zoom: 13.4 }, state: { show: 'who', area: 'company' } },
    { label: 'The Rockaways', text: 'St. John’s Episcopal, in Far Rockaway, is the only emergency room on the peninsula. From Breezy Point, at the far western tip, the closest ones are across the water in Brooklyn.', camera: { center: [-73.84, 40.59], zoom: 11.4 }, state: { show: 'who', area: 'precinct', only: 3 } },
    { label: 'A precinct for a park', text: 'Central Park has a police precinct of its own, the 22nd, with its station house on the 86th Street transverse road.', camera: { center: [-73.966, 40.782], zoom: 13.2 }, state: { show: 'who', area: 'precinct' } },
  ],
  read: 'Dots are police station houses, firehouses, ambulance stations, and hospitals. Large purple dots are hospitals with an emergency room. Pick which areas to show: police precincts, or the area each fire company looks after. Switch to “How fast does help arrive?” to color each precinct by how long firefighters, ambulances, or police typically took to get there, at any time or in one part of the day. Click anywhere, or search for an address, for everyone who covers that spot.',
  caveats: [
    'Times start when a call reaches the dispatchers of the Fire Department or the police and end when the first unit says it has arrived. The first moments of the 911 call itself are not counted.',
    '“Typical” is the median: half of the calls were answered faster, half slower. Fire times are for building fires only. Ambulance times are for calls the City codes as life-threatening.',
    'Police times are for calls the NYPD codes as critical crimes in progress, such as a robbery, a break-in, or an assault with a weapon. Most calls to the police are less urgent and wait longer. Officers’ calls for help and alerts from gunshot sensors are left out.',
    'The three services start their clocks and sort their calls in different ways, so compare places or times of day, not one service with another. About one police call in 17 has no arrival time on record, and those are left out.',
    'The Fire Department tags its calls by police precinct, so all times are shown by precinct. A precinct needs at least 30 calls to be colored.',
    'The City divides its land among fire companies, and each area belongs to one engine, ladder, or squad company. A building fire brings several companies, usually the nearest free engines and ladders, so the company whose area it is may not be the only one, or even the first, to arrive.',
    'Ambulances take each patient to the hospital their condition needs, such as a stroke, burn, or trauma center, so it is not always the closest emergency room. The map shows emergency rooms and certified stroke centers, but not trauma centers.',
    'Ambulances are based at stations, but most wait for calls at street posts across their area, so the nearest station says little about how close an ambulance is.',
  ],
  sources: s => [
    { name: 'Police precincts, Department of City Planning', url: 'https://data.cityofnewyork.us/d/y76i-bdw7' },
    { name: 'Fire company areas, Department of City Planning', url: 'https://data.cityofnewyork.us/d/bst7-5464' },
    { name: 'Precinct station houses and phones, NYPD', url: 'https://www.nyc.gov/site/nypd/bureaus/patrol/precincts-landing.page' },
    { name: 'Firehouses and ambulance stations, Facilities Database, Department of City Planning', url: 'https://data.cityofnewyork.us/d/ji82-xba5' },
    { name: 'Hospitals and their certified services, New York State Department of Health', url: 'https://health.data.ny.gov/d/vn5v-hh5r', when: `December 2026. ${fmt.int(s.safety.hospitals)} hospitals, ${fmt.int(s.safety.er)} with an emergency room` },
    { name: 'Fire incident dispatch data, FDNY', url: 'https://data.cityofnewyork.us/d/8m42-w767', when: 'October 2025 to September 2026' },
    { name: 'EMS incident dispatch data, FDNY', url: 'https://data.cityofnewyork.us/d/76xm-jjuj', when: 'October 2025 to September 2026' },
    { name: 'Calls for service, NYPD, this year', url: 'https://data.cityofnewyork.us/d/n2zq-pubd', when: `January to September 2026. ${fmt.int(s.safety.police_calls)} critical calls in both lists` },
    { name: 'Calls for service, NYPD, past years', url: 'https://data.cityofnewyork.us/d/d6zx-ckhd', when: 'October to December 2025' },
  ],
};
function precinct(n) {
  if (n === 22) return 'Central Park Precinct';
  if (n === 14) return 'Midtown South Precinct';
  if (n === 18) return 'Midtown North Precinct';
  const k = n % 100 >= 11 && n % 100 <= 13 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th';
  return `${n}${k} Precinct`;
}
export { precinct };
