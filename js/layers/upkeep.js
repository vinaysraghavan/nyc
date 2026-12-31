import { noData, ramps } from '../core/colors.js';
import { contains, fmt } from '../core/util.js';
import { keys, ramp } from '../core/legend.js';
import { bars } from '../core/charts.js';
import { buildingAt } from './buildings.js';

const breaks = [1, 3, 8, 20];                                  // open violations for every ten homes
const NONE = { light: '#e3eee7', dark: '#2b3a33' };            // a building with nothing open: calm, and not the grey of missing data
const PLURAL = { heat: 'heat and water', mold: 'mold and leaks', pest: 'pests', lead: 'lead paint', fire: 'fire and gas safety', wall: 'walls, floors, and windows', else: 'other problems' };
const get = k => ['coalesce', ['get', k], 0], all = p => (p.B || 0) + (p.C || 0);
const PICK = { all: ['+', get('B'), get('C')], C: get('C') }, counted = s => PICK[s.kind] || get(s.kind), count = (p, s) => s.kind === 'all' ? all(p) : p[s.kind] || 0;
const rate = s => ['/', ['*', 10, counted(s)], ['max', 1, ['get', 'u']]];
const close = (ctx, d) => ctx.map.getZoom() >= d.zoom;
const what = s => s.kind === 'all' ? 'hazardous violations' : s.kind === 'C' ? 'immediately hazardous violations' : `violations for ${PLURAL[s.kind]}`;
const violations = n => `${n ? fmt.int(n) : 'No'} open violation${n === 1 ? '' : 's'}`;
/** Violations for every ten homes, in words. */
export const per10 = (n, homes) => { const r = 10 * n / Math.max(1, homes); return r && r < .1 ? 'fewer than 0.1' : fmt.one(r); };
/** The kinds of problem a building has, most common first. */
export const problems = (p, kinds) => Object.keys(kinds).filter(k => p[k]).sort((a, b) => p[b] - p[a]);
const month = t => new Date(`${t}-15T12:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
const day = t => new Date(`${t}T12:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
const homes = n => n ? `${fmt.int(n)} home${n === 1 ? '' : 's'}` : 'Homes not recorded';

export default {
  id: 'upkeep', icon: 'wrench', topic: 'people',
  question: 'Is that building well kept?', form: 'Open housing violations, building by building', placeZoom: 16,
  controls: [
    { id: 'kind', type: 'select', label: 'Show', default: 'all', options: [{ value: 'all', label: 'All hazardous violations' }, { value: 'C', label: 'Only the most urgent' }, { value: 'heat', label: 'Heat and water' }, { value: 'mold', label: 'Mold and leaks' }, { value: 'pest', label: 'Pests' }, { value: 'lead', label: 'Lead paint' }, { value: 'fire', label: 'Fire and gas safety' }, { value: 'wall', label: 'Walls, floors, and windows' }] },
    { id: 'step', type: 'hidden', default: null },
  ],
  load: async ctx => ({ ...await ctx.data('upkeep'), mine: null }),
  guess: (d, { upkeep: s }) => ({ prompt: 'Out of every 100 private apartment buildings, how many have no hazardous violations open?', min: 0, max: 100, step: 1, start: 40, close: 5, answer: Math.round(s.clean_pct), fmt: v => `${v} buildings` }),
  finding: (d, { upkeep: s }) => `About ${fmt.pct(s.clean_pct)} of private buildings with three or more homes have no hazardous violations open from the past three years. The trouble is concentrated: 5% of buildings hold ${fmt.pct(s.top5_pct)} of the ${fmt.int(Math.round(s.open / 1000) * 1000)} open violations. After damaged walls, floors, and windows, the most common problems are fire and gas safety, then pests.`,
  mount(ctx, d) {
    const z = d.zoom, edge = ctx.theme === 'dark' ? '#16181b' : '#fff', src = { source: 'upkeep', 'source-layer': 'upkeep' };
    ctx.geojson('upkeep-hex', d.hex); ctx.tiles('upkeep', 'upkeep', z, d.tiles);
    ctx.layer({ id: 'upkeep-hex', type: 'fill', source: 'upkeep-hex', maxzoom: z, paint: { 'fill-color': '#888', 'fill-opacity': .9 } }, 'roads');
    ctx.layer({ id: 'upkeep-each', type: 'fill', ...src, minzoom: z, paint: { 'fill-color': '#888' } }, 'roads');
    ctx.layer({ id: 'upkeep-edge', type: 'line', ...src, minzoom: z + 1, paint: { 'line-color': edge, 'line-width': ['interpolate', ['linear'], ['zoom'], z + 1, .3, z + 4, 1.5] } }, 'roads');
    ctx.layer({ id: 'upkeep-mine', type: 'line', ...src, minzoom: z, filter: ['==', ['id'], -1], layout: { 'line-join': 'round' }, paint: { 'line-color': ctx.theme === 'dark' ? '#fff' : '#17181a', 'line-width': 3 } });
    ctx.hover(['upkeep-each', 'upkeep-hex'], f => {
      const p = f.properties, s = ctx.state, n = count(p, s);
      if (f.layer.id === 'upkeep-hex') return { big: per10(n, p.u), title: `${what(s)} for every 10 homes`, sub: `${fmt.int(p.clean || 0)} of the ${fmt.int(p.n)} building${p.n === 1 ? '' : 's'} here ha${(p.clean || 0) === 1 ? 's' : 've'} none open` };
      if (p.p) return { title: p.a, sub: 'Public housing. NYCHA handles repairs, and its problems are not in this list.' };
      return { big: violations(n), title: p.a, sub: [homes(p.u), s.kind === 'all' && p.C && `${fmt.int(p.C)} immediately hazardous`].filter(Boolean).join('. ') };
    }, 0);
    let was = close(ctx, d); ctx.on('zoomend', () => { if (close(ctx, d) !== was) { was = close(ctx, d); ctx.refresh(true); } });
  },
  update(ctx, d, s) {
    const t = ctx.theme, n = counted(s), r = rate(s), color = ['case', ['==', n, 0], NONE[t], ['step', r, ...ramps.heat[t].flatMap((c, i) => i ? [breaks[i - 1], c] : [c])]];
    ctx.paint('upkeep-hex', { 'fill-color': color }); ctx.paint('upkeep-each', { 'fill-color': ['case', ['has', 'p'], noData[t], color] });
    const only = s.step == null ? null : ['all', ['!', ['has', 'p']], ...(s.step === 0 ? [['==', n, 0]] : [['>', n, 0], ['>=', r, breaks[s.step - 2] ?? 0], ['<', r, breaks[s.step - 1] ?? 1e9]])];
    for (const id of ['upkeep-hex', 'upkeep-each', 'upkeep-edge']) ctx.map.setFilter(id, only);
  },
  /** Once the map settles, find and outline the building at the chosen spot. */
  onPlace(ctx, d, place) {
    d.mine = null; d.asked = place; ctx.map.setFilter('upkeep-mine', ['==', ['id'], -1]);
    if (!place) return;
    ctx.map.once('idle', () => {
      if (!ctx.alive || d.asked !== place || !close(ctx, d)) return;
      const f = buildingAt(ctx, 'upkeep-each', place.ll);
      d.mine = f ? f.properties : false; if (f) ctx.map.setFilter('upkeep-mine', ['==', ['id'], f.id]);
      ctx.updatePlace();
    });
  },
  answer(ctx, d, place) {
    const m = d.mine, s = ctx.summary.upkeep, area = d.hex.features.find(f => contains(f.geometry, place.ll))?.properties;
    const around = area ? `Around here, there are ${per10(all(area), area.u)} for every 10 homes. The city’s average is ${fmt.one(s.per10)}.` : '';
    if (!m) return m === null ? (area || null) && { headline: `${per10(all(area), area.u)} hazardous violations for every 10 homes nearby`, text: `The city’s average is ${fmt.one(s.per10)}. Zoom in and click a building to see its own.` }
      : { headline: 'No apartment building on record here', text: `This map covers buildings with three or more homes, and smaller ones only if they have open violations. ${around}` };
    if (m.p) return { headline: 'This is public housing', text: 'The New York City Housing Authority makes the repairs here. Residents report problems to it, and those reports are not in this list.', list: [['Address', m.a], ['Homes', fmt.int(m.u)]] };
    const n = all(m), top = problems(m, d.kinds).slice(0, 3);
    return {
      headline: n ? `${fmt.int(n)} hazardous violation${n === 1 ? '' : 's'} still open` : 'No hazardous violations open',
      text: `${n ? `That is ${m.u ? `${per10(n, m.u)} for every 10 homes in this building` : 'for a building with no count of homes on record'}. ` : 'City inspectors have found none here in the past three years that are still open. '}${around}`,
      list: [['Address', m.a, `https://hpdonline.nyc.gov/hpdonline/building/${m.j}/overview`], m.u && ['Homes', fmt.int(m.u)], m.C && ['Immediately hazardous', fmt.int(m.C)],
        top.length && ['Most common problems', top.map(k => `${d.kinds[k]} (${fmt.int(m[k])})`).join(', ')], m.t && ['Latest one found', month(m.t)], m.o && ['Registered owner', m.o], m.g && ['Managed by', m.g]].filter(Boolean),
    };
  },
  legend(ctx, d, s) {
    const t = ctx.theme, near = close(ctx, d), pick = i => ctx.set({ step: i == null ? null : i + 1 });
    return [ramp(`Open ${what(s)} for every 10 homes`, ramps.heat[t], breaks.map(String), { only: s.step ? s.step - 1 : null, pick }),
      keys(null, [{ label: 'None open', color: NONE[t] }], { only: s.step === 0 ? 0 : null, pick: i => ctx.set({ step: i == null ? null : 0 }) }),
      near && s.step == null && keys(null, [{ label: 'Public housing, not in this list', color: noData[t] }])].filter(Boolean);
  },
  chart(ctx, d, s) {
    const k = ctx.summary.upkeep.kinds, t = ctx.theme;
    return bars('Open hazardous violations, by kind of problem', Object.entries(d.kinds).map(([id, label]) => ({ label, value: k[id], color: s.kind in k && s.kind !== id ? noData[t] : ramps.heat[t][3] })).sort((a, b) => b.value - a.value), fmt.int);
  },
  table: (ctx, d) => ({ title: 'Open hazardous violations by neighborhood', columns: [{ key: 'name', label: 'Neighborhood' }, { key: 'homes', label: 'Homes', fmt: fmt.int }, { key: 'n', label: 'Open violations', fmt: fmt.int }, { key: 'rate', label: 'For every 10 homes', fmt: fmt.one }, { key: 'clean', label: 'Buildings with none', fmt: fmt.pct }],
    rows: ctx.ntas.features.filter(f => d.by_nta[f.properties.nta]).map(f => { const v = d.by_nta[f.properties.nta]; return { name: f.properties.name, homes: v.u, n: all(v), rate: 10 * all(v) / v.u, clean: 100 * v.clean / v.n }; }).sort((a, b) => b.rate - a.rate) }),
  views: [
    { label: 'Belmont and Fordham, the Bronx', text: 'These neighborhoods have the most open violations for their size: more than 10 for every 10 homes.', camera: { center: [-73.893, 40.8565], zoom: 13.6 }, state: { kind: 'all', step: null } },
    { label: 'Stuyvesant Town, Manhattan', text: 'With Peter Cooper Village next door, it has more than 11,000 homes and only about 50 hazardous violations.', camera: { center: [-73.977, 40.7318], zoom: 14.8 }, state: { kind: 'all', step: null } },
    { label: 'Lead paint', text: 'It was banned in New York City homes in 1960, so it lingers in older buildings, where it is most dangerous to small children.', camera: { center: [-73.94, 40.76], zoom: 10.8 }, state: { kind: 'lead', step: null } },
  ],
  read: 'From afar, each hexagon is about two blocks wide, and its color shows how many hazardous violations are open for every 10 homes in the private apartment buildings there. Zoom in to see each building. A violation is a broken rule that a city inspector saw in person, usually after a tenant’s complaint. Click a building, or search for an address, for its problems and the company registered as its owner.',
  caveats: [
    'Open does not always mean unrepaired. A violation stays open until the owner certifies the repair or an inspector confirms it, and many owners never file the paperwork. Violations found before 2024 are left out for that reason.',
    'Most inspections follow a complaint. Where tenants don’t know whom to call, or fear their landlord, problems can go unrecorded.',
    'Only the two hazardous classes are counted: hazardous, and immediately hazardous. Minor ones, such as a missing notice, are left out.',
    'In a small building, a few violations make a high rate. Look at the number of homes too.',
    'Public housing is shown in grey because NYCHA tracks its own repairs. Houses with one or two homes appear only if they have open violations, and are left out of the hexagons and totals.',
    'Owners’ names are shown only when a company is registered. Where a person owns the building in their own name, this map leaves it out.',
  ],
  sources: s => [
    { name: 'Housing Maintenance Code Violations, Department of Housing Preservation and Development', url: 'https://data.cityofnewyork.us/d/wvxf-dwi5', when: `Found from ${day(s.upkeep.from)} to ${day(s.upkeep.to)}, and still open` },
    { name: 'Buildings Subject to HPD Jurisdiction', url: 'https://data.cityofnewyork.us/d/kj4p-ruqc', when: `${fmt.int(s.upkeep.buildings)} private buildings with ${fmt.int(s.upkeep.homes)} homes` },
    { name: 'Registration Contacts, for owners and managers', url: 'https://data.cityofnewyork.us/d/feu5-w2e2' },
    { name: 'Building Footprints, City of New York', url: 'https://data.cityofnewyork.us/d/5zhs-2jue', when: 'Outlines' },
  ],
};
