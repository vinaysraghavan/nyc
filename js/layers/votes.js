import { ramps, diverging, noData, other } from '../core/colors.js';
import { contains, fmt } from '../core/util.js';
import { ramp, keys } from '../core/legend.js';
import { bars } from '../core/charts.js';

const RACES = { gov26: 'Governor, 2026', mayor25: 'Mayor, 2025', pres24: 'President, 2024', gov22: 'Governor, 2022', mayor21: 'Mayor, 2021', pres20: 'President, 2020' };
const AHEAD = [10, 30, 50];                 // points ahead of the runner-up
const SHARE = [20, 35, 50, 65];             // percent of the vote
const SHIFT = [-10, -3, 3, 10];             // change in the Republican's share, in points
const BOROS = ['Manhattan', 'Bronx', 'Brooklyn', 'Queens', 'Staten Island'];
const empty = { type: 'FeatureCollection', features: [] };
const pct = v => `${Math.round(v)}%`, pts = v => `${Math.abs(v).toFixed(0)} point${Math.abs(Math.round(v)) === 1 ? '' : 's'}`;
export const surname = n => n.split(' ').at(-1);

/** Rings of 1e-5 degree steps, each point stored as its step from the last (see packed() in scripts/build.py). */
export function unpack(polys) {
  return { type: 'MultiPolygon', coordinates: polys.map(rings => rings.map(r => {
    const out = []; let x = 0, y = 0;
    for (let i = 0; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; out.push([x / 1e5, y / 1e5]); }
    return out;
  })) };
}

/** Ramps by party: Democrats blue and Republicans red, as most American maps show them; anyone else green, then amber. */
export function hues(race) {
  let k = 0;
  return race.party.map(p => p === 'Democratic' ? 'blue' : p === 'Republican' ? 'heat' : ['green', 'amber'][k++] || 'amber');
}
const four = r => r.length === 6 ? [r[1], r[2], r[4], r[5]] : r.slice(1);
const five = r => r.length === 6 ? r.slice(1) : r;

/** One district's numbers: shares, who led, and by how much. */
export function tally(v) {
  const n = v.reduce((a, b) => a + b, 0), named = v.slice(0, -1);
  const order = named.map((x, i) => i).sort((a, b) => named[b] - named[a]);
  return { n, lead: order[0], ahead: n ? 100 * (named[order[0]] - named[order[1]]) / n : 0, share: v.map(x => n ? 100 * x / n : 0) };
}

function districts(race, rows) {
  return { type: 'FeatureCollection', features: rows.map((e, i) => {
    const t = tally(e.v), g = unpack(e.g);
    const xs = g.coordinates.flat(2).map(c => c[0]), ys = g.coordinates.flat(2).map(c => c[1]);
    const p = { ad: e.ad, ed: e.ed, boro: e.boro, b: e.b, n: t.n, l: t.lead, a: t.ahead, ...(e.s != null && { s: e.s }), ...Object.fromEntries(t.share.map((x, j) => [`p${j}`, x])) };
    return { type: 'Feature', id: i, properties: p, geometry: g, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], v: e.v };
  }) };
}
const get = (ctx, d, id) => d.got[id] ? Promise.resolve(d.got[id]) : ctx.data(`votes/${id}`).then(r => (d.got[id] = districts(d.byId[id], r.eds)));
const at = (fc, ll) => fc?.features.find(f => ll[0] >= f.box[0] && ll[0] <= f.box[2] && ll[1] >= f.box[1] && ll[1] <= f.box[3] && contains(f.geometry, ll));
const where = p => `Election district ${p.ed}, Assembly District ${p.ad}`, inside = p => `election district ${p.ed} of Assembly District ${p.ad}`;
const candidates = race => [...race.names.map(surname), 'Others'];

function colors(ctx, race, s) {
  const t = ctx.theme, h = hues(race), none = noData[t];
  if (s.show === 'shift') return race.before ? ['case', ['has', 's'], ['step', ['get', 's'], ...diverging[t].flatMap((c, i) => i ? [SHIFT[i - 1], c] : [c])], none] : none;
  if (s.show === 'share') {
    const r = five(ramps[h[s.who] || 'blue'][t]);
    return ['case', ['>', ['get', 'n'], 0], ['step', ['get', `p${s.who}`], ...r.flatMap((c, i) => i ? [SHARE[i - 1], c] : [c])], none];
  }
  const by = h.flatMap((hue, i) => [i, ['step', ['get', 'a'], ...four(ramps[hue][t]).flatMap((c, j) => j ? [AHEAD[j - 1], c] : [c])]]);
  return ['case', ['>', ['get', 'n'], 0], ['match', ['get', 'l'], ...by, other[t]], none];
}

export default {
  id: 'votes', icon: 'ballot', topic: 'services',
  question: 'How did my neighborhood vote?', form: 'Six elections, district by district', placeZoom: 14,
  controls: [
    { id: 'race', type: 'select', label: 'Election', default: 'pres24', options: Object.entries(RACES).map(([value, label]) => ({ value, label })) },
    { id: 'show', type: 'segmented', label: 'Show', default: 'lead', options: [{ value: 'lead', label: 'Who led' }, { value: 'share', label: 'Each candidate' }, { value: 'shift', label: 'Change' }] },
    { id: 'who', type: 'hidden', default: 0 },
  ],
  load: async ctx => {
    const { races } = await ctx.data('votes'), d = { races, byId: Object.fromEntries(races.map(r => [r.id, r])), got: {} };
    await get(ctx, d, ctx.state.race in d.byId ? ctx.state.race : 'pres24');
    return d;
  },
  guess: d => {
    const rep = r => Math.round(100 * r.city[r.party.indexOf('Republican')] / r.city.reduce((a, b) => a + b, 0));
    return { prompt: `In 2020, Donald Trump won ${rep(d.byId.pres20)}% of New York City’s votes for president. What share did he win in 2024?`, min: 10, max: 60, step: 1, start: rep(d.byId.pres20), answer: rep(d.byId.pres24), close: 2, fmt: v => `${v}%` };
  },
  finding: (d, s) => {
    const r = s.votes.rep_pct;
    return `Donald Trump’s share of the city’s vote rose from ${pct(r.pres20)} in 2020 to ${pct(r.pres24)} in 2024, and it rose in ${pct(s.votes.pres_shift_toward_rep_pct)} of election districts. Two years later the Republican for governor won ${pct(r.gov26)}, down from ${pct(r.gov22)} in 2022.`;
  },
  mount(ctx) {
    const dark = ctx.theme === 'dark';
    ctx.geojson('votes', empty);
    ctx.layer({ id: 'votes', type: 'fill', source: 'votes', paint: { 'fill-color': noData[ctx.theme], 'fill-opacity': dark ? .8 : .85 } }, 'roads');
    ctx.layer({ id: 'votes-edge', type: 'line', source: 'votes', paint: { 'line-color': dark ? '#16181b' : '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0, 12, .5, 15, 1.4] } }, 'roads');
    ctx.layer({ id: 'votes-mine', type: 'line', source: 'votes', filter: ['==', ['id'], -1], paint: { 'line-color': dark ? '#fff' : '#17181a', 'line-width': 2.5 } });
    ctx.hover(['votes'], f => {
      const p = f.properties, race = this.race(ctx), names = candidates(race), s = ctx.state;
      if (!p.n) return { title: where(p), sub: 'No votes cast here. Parks and other places where nobody lives have districts too.' };
      if (s.show === 'shift') return race.before && p.s != null
        ? { big: p.s === 0 ? 'No change' : `${pts(p.s)} ${p.s > 0 ? 'more' : 'less'} Republican`, title: where(p), sub: `than in ${this.race(ctx, race.before).day.slice(0, 4)}, in the Republican’s share of the vote` }
        : { title: where(p), sub: race.before ? 'Too few votes to compare' : 'No earlier race to compare with' };
      if (s.show === 'share') return { big: pct(p[`p${s.who}`]), title: `${names[s.who]} in ${inside(p)}`, sub: `${fmt.int(p.n)} votes cast for ${race.office.toLowerCase()}` };
      return { big: `${names[p.l]} ${pct(p[`p${p.l}`])}`, title: where(p), sub: `Ahead by ${pts(p.a)}, of ${fmt.int(p.n)} votes` };
    }, 0);
  },
  race: (ctx, id = ctx.state.race) => ctx._votes?.byId[id],
  update(ctx, d, s, patch) {
    ctx._votes = d;
    const race = d.byId[s.race];
    if (patch?.race && !patch.who) s.who = 0;
    if (s.who >= race.names.length + 1) s.who = 0;
    const fc = d.got[s.race];
    if (!fc) {                                  // each election's districts load the first time it is picked
      ctx.map.getSource?.('votes')?.setData(empty); ctx.status?.('Loading the election districts…');
      get(ctx, d, s.race).then(() => { if (ctx.alive && ctx.state.race === s.race) { ctx.status?.(''); this.update(ctx, d, ctx.state); ctx.refresh?.(); if (ctx.place) ctx.updatePlace?.(); } });
      return;
    }
    ctx.map.getSource?.('votes')?.setData(fc);
    ctx.paint('votes', { 'fill-color': colors(ctx, race, s) });
    this.mark(ctx, d);
  },
  mark(ctx, d) { const f = ctx.place && at(d.got[ctx.state.race], ctx.place.ll); ctx.map.setFilter('votes-mine', ['==', ['id'], f ? f.id : -1]); },
  onPlace(ctx, d, place) {
    ctx.place = place; this.mark(ctx, d);
    // The answer shows this spot in every race, so fetch the others too.
    if (place) Promise.all(d.races.map(r => get(ctx, d, r.id))).then(() => { if (ctx.alive) ctx.updatePlace?.(); });
  },
  answer(ctx, d, place, s) {
    const race = d.byId[s.race], f = at(d.got[s.race], place.ll);
    if (!f) return d.got[s.race] ? { headline: 'Not in an election district', text: 'Try a spot on land where people live.' } : null;
    const p = f.properties, names = race.names, t = tally(f.v);
    if (!p.n) return { headline: `No votes in ${inside(p)}`, text: 'Nobody votes here, likely because nobody lives here.' };
    const before = race.before && p.s != null ? [[`Republican’s share since ${d.byId[race.before].day.slice(0, 4)}`, `${p.s > 0 ? 'up' : 'down'} ${pts(p.s)}`]] : [];
    const others = d.races.filter(r => r.id !== race.id && d.got[r.id]).map(r => {
      const g = at(d.got[r.id], place.ll); if (!g?.properties.n) return null;
      const x = tally(g.v); return [RACES[r.id], `${surname(r.names[x.lead])} ${pct(x.share[x.lead])}`];
    }).filter(Boolean);
    return {
      headline: `${names[t.lead]} won ${pct(t.share[t.lead])} here`,
      text: `for ${race.office.toLowerCase()} in ${race.day.slice(0, 4)}, in ${inside(p)}. ${fmt.int(p.b)} ballots were cast.`,
      list: [...names.map((n, i) => [n, `${fmt.int(f.v[i])} votes, ${pct(t.share[i])}`]), ...(f.v.at(-1) ? [['Others and write-ins', `${fmt.int(f.v.at(-1))}, ${pct(t.share.at(-1))}`]] : []), ...before,
        ...(others.length ? [['The same spot in other races', '']] : []), ...others],
    };
  },
  legend(ctx, d, s) {
    const race = d.byId[s.race], h = hues(race), t = ctx.theme, names = candidates(race);
    if (s.show === 'shift') return race.before
      ? [ramp(`Change in the Republican’s share since ${d.byId[race.before].day.slice(0, 4)}, in points`, diverging[t], ['−10', '−3', '+3', '+10'], { names: ['10 or more points less', '3 to 10 points less', 'Within 3 points', '3 to 10 points more', '10 or more points more'], ends: ['Less Republican', 'More Republican'] }), keys(null, [{ label: 'Too few votes to compare, or nobody lives here', color: noData[t] }])]
      : [keys('No earlier race to compare with', [{ label: `The ${race.office.toLowerCase()}’s race of ${race.day.slice(0, 4)} had no comparable race before it on this map. Change is shown for president (2020 to 2024) and governor (2022 to 2026).`, color: noData[t] }])];
    if (s.show === 'share') return [
      keys('Pick a candidate', race.names.map((n, i) => ({ label: n, color: ramps[h[i]][t][4] })), { only: s.who, pick: who => ctx.set({ who: who ?? s.who }) }),
      ramp(`${names[s.who]}’s share of the vote`, five(ramps[h[s.who]][t]), SHARE.map(v => `${v}%`)),
    ];
    const led = new Set(d.got[s.race]?.features.filter(f => f.properties.n).map(f => f.properties.l));
    return [...race.names.map((n, i) => led.has(i) && ramp(`Where ${surname(n)} led, by points ahead`, four(ramps[h[i]][t]), AHEAD.map(String))).filter(Boolean), keys(null, [{ label: 'No votes cast', color: noData[t] }])];
  },
  chart(ctx, d, s) {
    const race = d.byId[s.race], h = hues(race), t = ctx.theme, names = candidates(race), n = race.city.reduce((a, b) => a + b, 0);
    const color = i => i < race.names.length ? ramps[h[i]][t][4] : other[t];
    const city = bars(`Citywide, ${RACES[race.id].toLowerCase()}`, race.city.map((v, i) => ({ label: names[i], value: 100 * v / n, color: color(i) })).filter(x => x.value >= .5), v => `${v.toFixed(1)}%`);
    const i = s.show === 'share' ? s.who : 0, boro = BOROS.map(b => { const v = race.boros[b], m = v.reduce((a, c) => a + c, 0); return { label: b, value: m ? 100 * v[i] / m : 0, color: color(i) }; });
    return [city, bars(`${names[i]}’s share, by borough`, boro, v => `${v.toFixed(0)}%`)];
  },
  table: (ctx, d, s) => {
    const race = d.byId[s.race], names = candidates(race);
    return { title: `${RACES[race.id]}: every election district`, columns: [{ key: 'where', label: 'District (assembly/election)' }, { key: 'boro', label: 'Borough' }, { key: 'b', label: 'Ballots', fmt: fmt.int },
      ...names.map((n, i) => ({ key: `p${i}`, label: n, fmt: v => `${v.toFixed(1)}%` })), ...(race.before ? [{ key: 's', label: 'Change in Republican share (points)', fmt: v => v == null ? '' : v.toFixed(1), blank: true }] : [])],
    rows: (d.got[s.race]?.features || []).filter(f => f.properties.n).map(f => ({ ...f.properties, where: `${f.properties.ad}/${String(f.properties.ed).padStart(3, '0')}` })) };
  },
  views: [
    { label: 'The 2025 race for mayor', text: 'Zohran Mamdani won about half the vote. He led in every borough but Staten Island, where Andrew Cuomo led.', camera: { center: [-73.94, 40.7], zoom: 10.2 }, state: { race: 'mayor25', show: 'lead' } },
    { label: 'The shift of 2024', text: 'Donald Trump’s share rose in almost every district. It rose most in parts of Queens, the Bronx, and southern Brooklyn, by more than 15 points in some neighborhoods.', camera: { center: [-73.88, 40.74], zoom: 10.6 }, state: { race: 'pres24', show: 'shift' } },
    { label: 'Governor, 2022 to 2026', text: 'Four years later, the Republican for governor did worse than in 2022 in most districts. Kathy Hochul’s share rose from 70% to 76%.', camera: { center: [-73.95, 40.66], zoom: 10.8 }, state: { race: 'gov26', show: 'shift' } },
    { label: 'Staten Island', text: 'Republicans carried Staten Island in five of these six races. In the sixth, the 2025 race for mayor, Andrew Cuomo led there.', camera: { center: [-74.15, 40.58], zoom: 11 }, state: { race: 'gov26', show: 'lead' } },
  ],
  read: 'Each shape is an election district, the few blocks that vote at one poll site: about 4,000 of them. Pick an election, then see who led each district, any one candidate’s share, or how the vote changed since the last race for the same office. Click anywhere, or search for an address, for the full result there and how the same spot voted in the other races.',
  caveats: [
    'Votes count where each voter is registered, whether they voted in person, early, or by mail.',
    'Many candidates run on more than one party’s line. Their votes on every line are added together, as the official count does. The answer for a spot lists the lines.',
    'Election district lines are redrawn often, so each race is drawn on that year’s map. To measure change, the earlier race’s votes are spread over the homes in each old district and added up within the new ones. Where lines moved, the change is an estimate.',
    'Turnout as a share of registered voters is not shown. The state’s counts of registered voters by district could not be downloaded automatically.',
    'Only general elections for president, governor, and mayor are here. Primaries for mayor use ranked-choice voting, and the Board publishes those rounds only for the whole city.',
    'Candidates with less than 2% of the citywide vote are grouped with write-ins as “others”.',
  ],
  sources: (s, d) => [{ name: 'Election results by election district, Board of Elections in the City of New York', url: 'https://www.vote.nyc/page/election-results-summary', when: 'certified results, 2020 to 2026' },
    { name: 'Election districts, Department of City Planning, one release for each year', url: 'https://www.nyc.gov/content/planning/pages/resources/datasets/election-districts' },
    { name: 'Homes per tax lot, PLUTO, Department of City Planning, to compare races across redrawn lines', url: 'https://data.cityofnewyork.us/d/64uk-42ks' }],
};
