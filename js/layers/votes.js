import { ramps, diverging, noData, other } from '../core/colors.js';
import { contains, fmt, h } from '../core/util.js';
import { ramp, keys } from '../core/legend.js';
import { bars } from '../core/charts.js';

const OFFICES = { gov26: 'Governor, 2026', mayor25: 'Mayor, 2025', pres24: 'President, 2024', gov22: 'Governor, 2022', mayor21: 'Mayor, 2021', pres20: 'President, 2020' };
// Ballot proposals, in short. The official ballot text is longer. The 2026 summaries follow the ballot titles.
export const QUESTIONS = {
  prop25_1: ['Olympic sports complex', 'A change to the state constitution allowing an Olympic sports and training complex on state Forest Preserve land in the Adirondacks, with other land added to the preserve in exchange.'],
  prop25_2: ['Fast-track affordable housing', 'Speed up approval of publicly funded affordable housing, with the fastest path in the community districts that build the least of it.'],
  prop25_3: ['Simpler review for modest projects', 'A shorter approval process for modest housing and small infrastructure projects, instead of the full land-use review.'],
  prop25_4: ['Affordable housing appeals board', 'A board of the Council Speaker, the borough president, and the mayor that could overturn a City Council vote rejecting affordable housing.'],
  prop25_5: ['A digital city map', 'Replace the separate maps of streets that each borough keeps with one digital map of the city.'],
  prop25_6: ['City elections in presidential years', 'Hold city elections, such as for mayor and City Council, in the same years as presidential elections, if state law allows it.'],
  prop26_1: ['Faster permits for using public space', 'Speed up how the City grants revocable consents: permission to use public space, such as streets and sidewalks, for private purposes.'],
  prop26_2: ['Less paperwork for City contractors', 'Cut paperwork for companies that do business with the City, and require the Procurement Policy Board to meet regularly.'],
  prop26_3: ['Faster street safety projects', 'Speed up street safety projects, and change how the City disposes of property it no longer uses and leases office space.'],
  prop26_4: ['Simpler building permits', 'Simplify building permits, and move permits for building on the waterfront to the Department of Buildings.'],
  prop26_5: ['Rainy day fund targets', 'Set targets for how much the City puts into its rainy day fund, the savings it keeps for hard times.'],
};
const year = k => `20${k.slice(4, 6)}`;
const RACES = { ...OFFICES, ...Object.fromEntries(Object.entries(QUESTIONS).map(([k, [title]]) => [k, `Proposal ${k.at(-1)}, ${year(k)}: ${title}`])) };
const asked = race => race.kind === 'question';
const onWhat = race => asked(race) ? `on Proposal ${race.id.at(-1)}` : `for ${race.office.toLowerCase()}`;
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

function shapes(rows) {
  return rows.map(e => {
    const g = unpack(e.g), xs = g.coordinates.flat(2).map(c => c[0]), ys = g.coordinates.flat(2).map(c => c[1]);
    return { g, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  });
}
function districts(rows, outlines, votes = e => e.v) {
  return { type: 'FeatureCollection', features: rows.map((e, i) => {
    const v = votes(e), t = tally(v);
    const p = { ad: e.ad, ed: e.ed, boro: e.boro, b: e.b, n: t.n, l: t.lead, a: t.ahead, ...(e.s != null && { s: e.s }), ...Object.fromEntries(t.share.map((x, j) => [`p${j}`, x])) };
    return { type: 'Feature', id: i, properties: p, geometry: outlines[i].g, box: outlines[i].box, v };
  }) };
}
// Each office's districts are a file of their own. A year's proposals were on one ballot, so one file holds them all.
function get(ctx, d, id) {
  if (d.got[id]) return Promise.resolve(d.got[id]);
  if (!asked(d.byId[id])) return ctx.data(`votes/${id}`).then(r => (d.got[id] = districts(r.eds, shapes(r.eds))));
  return ctx.data(`votes/${id.split('_')[0]}`).then(r => {
    const outlines = shapes(r.eds);
    r.ids.forEach((k, j) => { d.got[k] ??= districts(r.eds, outlines, e => [...e.vs[j], 0]); });
    return d.got[id];
  });
}
/** The races the answer lists beside this one: every office, or the other proposals on the same ballot. */
const alike = (race, r) => r.kind === race.kind && (race.kind === 'office' || r.day === race.day);
const kin = (ctx, d, race) => Promise.all(d.races.filter(r => alike(race, r)).map(r => get(ctx, d, r.id))).then(() => { if (ctx.alive) ctx.updatePlace?.(); });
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
  question: 'How did my neighborhood vote?', form: `Six elections and ${Object.keys(QUESTIONS).length} ballot proposals, district by district`, placeZoom: 14,
  controls: [
    { id: 'race', type: 'select', label: 'Election', default: 'pres24', options: Object.entries(RACES).map(([value, label]) => ({ value, label, group: value in QUESTIONS ? `Ballot proposals, ${year(value)}` : 'Offices' })) },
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
    const r = Object.fromEntries(d.races.filter(x => x.party).map(x => [x.id, 100 * x.city[x.party.indexOf('Republican')] / x.city.reduce((a, b) => a + b, 0)]));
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
      const blank = asked(race) && p.b ? `. ${pct(100 * (1 - p.n / p.b))} of ballots left it blank` : '';
      if (s.show === 'shift') return race.before && p.s != null
        ? { big: Math.round(p.s) === 0 ? 'About the same' : `${pts(p.s)} ${p.s > 0 ? 'more' : 'less'} Republican`, title: where(p), sub: `than in ${this.race(ctx, race.before).day.slice(0, 4)}, in the Republican’s share of the vote` }
        : { title: where(p), sub: race.before ? 'Too few votes to compare' : 'No earlier race to compare with' };
      if (s.show === 'share') return { big: pct(p[`p${s.who}`]), title: `${names[s.who]} in ${inside(p)}`, sub: `${fmt.int(p.n)} votes cast ${onWhat(race)}${blank}` };
      return { big: `${names[p.l]} ${pct(p[`p${p.l}`])}`, title: where(p), sub: `Ahead by ${pts(p.a)}, of ${fmt.int(p.n)} votes${blank}` };
    }, 0);
  },
  race: (ctx, id = ctx.state.race) => ctx._votes?.byId[id],
  update(ctx, d, s, patch) {
    ctx._votes = d;
    if (!d.byId[s.race]) {                      // a link or a stale race list may name a vote this data does not have
      ctx.status?.(`${RACES[s.race] || 'That vote'} is not in the loaded results. Reload the page to get the latest.`);
      s.race = d.byId[this.controls[0].default] ? this.controls[0].default : d.races[0].id;
      setTimeout(() => ctx.alive && ctx.status?.(''), 8000);
      queueMicrotask(() => ctx.alive && ctx.set?.({ race: s.race }));     // after the change in progress, so the menu shows the vote drawn
      return;
    }
    const race = d.byId[s.race];
    if (patch?.race && !patch.who) s.who = 0;
    if (s.who >= race.names.length + 1) s.who = 0;
    if (ctx.place && patch?.race) kin(ctx, d, race);          // the answer lists this spot in every race of the same kind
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
  compares: true,
  onPlace(ctx, d, place) {
    ctx.place = place; this.mark(ctx, d);
    // The answer shows this spot in every race, so fetch the others too.
    if (place) kin(ctx, d, d.byId[ctx.state.race]);
  },
  answer(ctx, d, place, s) {
    const race = d.byId[s.race], f = at(d.got[s.race], place.ll);
    if (!f) return d.got[s.race] ? { headline: 'Not in an election district', text: 'Try a spot on land where people live.' } : null;
    const p = f.properties, names = race.names, t = tally(f.v);
    if (!p.n) return { headline: `No votes in ${inside(p)}`, text: 'Nobody votes here, likely because nobody lives here.' };
    const before = race.before && p.s != null ? [[`Republican’s share since ${d.byId[race.before].day.slice(0, 4)}`, Math.round(p.s) === 0 ? 'about the same' : `${p.s > 0 ? 'up' : 'down'} ${pts(p.s)}`]] : [];
    const others = d.races.filter(r => r.id !== race.id && alike(race, r) && d.got[r.id]).map(r => {
      const g = at(d.got[r.id], place.ll); if (!g?.properties.n) return null;
      const x = tally(g.v); return [RACES[r.id], `${surname(r.names[x.lead])} ${pct(x.share[x.lead])}`];
    }).filter(Boolean);
    const blank = asked(race) ? ` ${pct(100 * (1 - p.n / p.b))} of them left this question blank.` : '';
    return {
      headline: `${names[t.lead]} won ${pct(t.share[t.lead])} here`,
      text: `${onWhat(race)} in ${race.day.slice(0, 4)}, in ${inside(p)}. ${fmt.int(p.b)} ballots were cast.${blank}`,
      list: [...names.map((n, i) => [n, `${fmt.int(f.v[i])} votes, ${pct(t.share[i])}`]), ...(f.v.at(-1) ? [['Others and write-ins', `${fmt.int(f.v.at(-1))}, ${pct(t.share.at(-1))}`]] : []), ...before,
        ...(others.length ? [[asked(race) ? 'The same spot on the other proposals' : 'The same spot in other races', '']] : []), ...others],
    };
  },
  legend(ctx, d, s) {
    const race = d.byId[s.race];
    return [asked(race) && h('p', { class: 'dim' }, h('b', {}, `Proposal ${race.id.at(-1)} of ${year(race.id)} would: `), QUESTIONS[race.id][1]), ...this.keys(ctx, d, s)].filter(Boolean);
  },
  keys(ctx, d, s) {
    const race = d.byId[s.race], h = hues(race), t = ctx.theme, names = candidates(race);
    if (s.show === 'shift') return race.before
      ? [ramp(`Change in the Republican’s share since ${d.byId[race.before].day.slice(0, 4)}, in points`, diverging[t], ['−10', '−3', '+3', '+10'], { names: ['10 or more points less', '3 to 10 points less', 'Within 3 points', '3 to 10 points more', '10 or more points more'], ends: ['Less Republican', 'More Republican'] }), keys(null, [{ label: 'Too few votes to compare, or nobody lives here', color: noData[t] }])]
      : [keys('No earlier vote to compare with', [{ label: `${RACES[race.id]} has no comparable vote before it on this map. Change is shown for president (2020 to 2024) and governor (2022 to 2026).`, color: noData[t] }])];
    if (s.show === 'share') return [
      keys(asked(race) ? 'Pick an answer' : 'Pick a candidate', race.names.map((n, i) => ({ label: n, color: ramps[h[i]][t][4] })), { only: s.who, pick: who => ctx.set({ who: who ?? s.who }) }),
      ramp(`${names[s.who]}’s share of the vote`, five(ramps[h[s.who]][t]), SHARE.map(v => `${v}%`)),
    ];
    const led = new Set(d.got[s.race]?.features.filter(f => f.properties.n).map(f => f.properties.l));
    return [...race.names.map((n, i) => led.has(i) && ramp(`Where ${surname(n)} led, by points ahead`, four(ramps[h[i]][t]), AHEAD.map(String))).filter(Boolean), keys(null, [{ label: 'No votes cast', color: noData[t] }])];
  },
  chart(ctx, d, s) {
    const race = d.byId[s.race], h = hues(race), t = ctx.theme, names = candidates(race), n = race.city.reduce((a, b) => a + b, 0);
    const color = i => i < race.names.length ? ramps[h[i]][t][4] : other[t];
    const city = bars(`Citywide: ${RACES[race.id]}`, race.city.map((v, i) => ({ label: names[i], value: 100 * v / n, color: color(i) })).filter(x => x.value >= .5), v => `${v.toFixed(1)}%`);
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
    { label: 'The housing proposals', text: 'Proposal 2, to fast-track affordable housing, passed with 59% of the city’s votes. About 70% of Bronx voters said yes. Staten Island voted no.', camera: { center: [-73.93, 40.72], zoom: 10.2 }, state: { race: 'prop25_2', show: 'share', who: 0 } },
    { label: 'Moving city elections', text: 'Proposal 6, to hold city elections in presidential years, lost with 47% voting yes. Manhattan was the only borough where most voters said yes.', camera: { center: [-73.94, 40.72], zoom: 10.2 }, state: { race: 'prop25_6', show: 'lead' } },
    { label: 'The 2026 charter amendments', text: 'All five passed, with 62% to 73% voting yes. Staten Island voted no on every one. The rainy day fund came closest there, at 48% yes.', camera: { center: [-73.95, 40.68], zoom: 10 }, state: { race: 'prop26_5', show: 'share', who: 0 } },
    { label: 'Staten Island', text: 'Republicans carried Staten Island in five of these six races. In the sixth, the 2025 race for mayor, Andrew Cuomo led there.', camera: { center: [-74.15, 40.58], zoom: 11 }, state: { race: 'gov26', show: 'lead' } },
  ],
  read: 'Each shape is an election district, a few blocks whose voters share a poll site. There are about 4,100 today, and there were about 5,700 in 2020 and 2021. Pick an election or a ballot proposal, then see who led each district, any one candidate’s or answer’s share, or how the vote changed since the last race for the same office. Click anywhere, or search for an address, for the full result there and how the same spot voted in the other races.',
  caveats: [
    'Votes count where each voter is registered, whether they voted in person, early, or by mail.',
    'Many candidates run on more than one party’s line. Their votes on every line are added together, as the official count does.',
    'Election district lines are redrawn often, so each race is drawn on that year’s map. To measure change, the earlier race’s votes are spread over the homes in each old district and added up within the new ones. Where lines moved, the change is an estimate.',
    'Turnout as a share of registered voters is not shown. The state’s counts of registered voters by district could not be downloaded automatically.',
    'Only general elections for president, governor, and mayor are here. Primaries for mayor use ranked-choice voting, and the Board publishes those rounds only for the whole city.',
    'Candidates with less than 2% of the citywide vote are grouped with write-ins as “others”.',
    'Many voters skip ballot proposals: about one in six ballots in 2025, and one in seven in 2026, left each one blank. Shares here are of the Yes and No votes.',
    'Proposal 1 of 2025 changed the state constitution, so voters across the state decided it. This map shows only the city’s votes. The other proposals changed the City Charter and were decided by city voters.',
    'The descriptions of the proposals are short summaries. The 2026 ones follow the titles on the ballot. The official ballot text is longer.',
  ],
  sources: (s, d) => [{ name: 'Election results by election district, Board of Elections in the City of New York', url: 'https://www.vote.nyc/page/election-results-summary', when: 'certified results, 2020 to 2026' },
    { name: 'Election districts, Department of City Planning, one release for each year', url: 'https://www.nyc.gov/content/planning/pages/resources/datasets/election-districts' },
    { name: 'Homes per tax lot, PLUTO, Department of City Planning, to compare races across redrawn lines', url: 'https://data.cityofnewyork.us/d/64uk-42ks' }],
};
