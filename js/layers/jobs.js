import { ramps } from '../core/colors.js';
import { fmt } from '../core/util.js';
import { keys, ramp } from '../core/legend.js';
import { bars } from '../core/charts.js';
import { stepColor } from './areas.js';
import { colors as hues } from './parks.js';

const kindColors = t => [2, 1, 6, 3, 0, 4].map(i => hues(t)[i]);
const FROM = { 8: 0, 12: 12 };                                             // the map zoom where each set of dots takes over
const size = { 8: [9, .8, 12, 1.6], 12: [12, 1, 15, 2.6, 18, 6] };
const step = (ctx, d) => Object.keys(d.tiles).filter(z => ctx.map.getZoom() >= FROM[z]).at(-1);
const breaks = [.25, .5, 1, 2, 5];
const sum = a => a.reduce((x, y) => x + y, 0);
/** For one neighborhood, how many people go to (or come from) each other one, and each place outside the city. */
export function flow(d, i, way) {
  const inside = way === 'go' ? d.od[i] : d.od.map(r => r[i]), outside = (way === 'go' ? d.away : d.into)[i];
  return { inside, outside, total: sum(inside) + sum(outside) };
}
const best = (d, f) => f.inside.reduce((a, v, i) => v > f.inside[a] ? i : a, 0);

export default {
  id: 'jobs', icon: 'case', topic: 'moving',
  question: 'Where do people work?', form: 'Jobs across the city, and who travels to them', placeZoom: 13,
  controls: [
    { id: 'show', type: 'segmented', label: 'Show', default: 'dots', options: [{ value: 'dots', label: 'All jobs' }, { value: 'go', label: 'Where residents work' }, { value: 'come', label: 'Where workers live' }] },
    { id: 'hood', type: 'select', label: 'Neighborhood', default: 'QN0301', options: [], when: s => s.show !== 'dots' },
    { id: 'only', type: 'hidden', default: null },
  ],
  async load(ctx) {
    const d = await ctx.data('jobs'), at = Object.fromEntries(d.hoods.map((id, i) => [id, i])), p = Object.fromEntries(ctx.ntas.features.map(f => [f.properties.nta, f.properties]));
    const out = { ...d, at, names: d.hoods.map(id => p[id].name), boro: d.hoods.map(id => p[id].boro), held: d.by_kind.map(sum), workers: d.od.map((r, i) => sum(r) + sum(d.away[i])) };
    this.controls[1].options = d.hoods.map((value, i) => ({ value, label: out.names[i] })).sort((a, b) => a.label.localeCompare(b.label));
    if (!(ctx.state.hood in at)) ctx.state.hood = this.controls[1].default;
    return out;
  },
  guess: (d, { jobs: s }) => ({ prompt: 'One in five New Yorkers lives in Manhattan. Out of every 100 jobs in the city, about how many are there?', min: 0, max: 100, step: 1, start: 20, close: 5, answer: Math.round(100 * s.boro.Manhattan / s.n), fmt: v => `${v} jobs` }),
  finding(d, { jobs: s }) {
    const top = [...d.held].sort((a, b) => b - a); let c = 0, n = 0; while (c < s.n / 2) c += top[n++];
    return `Manhattan has ${fmt.pct(100 * s.boro.Manhattan / s.n)} of the city’s ${fmt.one(s.n / 1e6)} million jobs. Just ${n} of the city’s neighborhoods hold half of them. ${fmt.pct(s.from_outside)} of the people who work in the city live outside it, and only ${fmt.pct(s.same_hood)} of working New Yorkers have a job in their own neighborhood.`;
  },
  mount(ctx, d) {
    const t = ctx.theme, dark = t === 'dark', sets = Object.keys(d.tiles).map(Number), cs = kindColors(t);
    ctx.geojson('job-areas', ctx.ntas);
    ctx.layer({ id: 'job-areas', type: 'fill', source: 'job-areas', layout: { visibility: 'none' }, paint: { 'fill-color': '#888', 'fill-opacity': .92 } }, 'roads');
    ctx.layer({ id: 'job-line', type: 'line', source: 'job-areas', layout: { visibility: 'none' }, paint: { 'line-color': dark ? '#16181b' : '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, .5, 14, 2] } });
    ctx.layer({ id: 'job-mine', type: 'line', source: 'job-areas', layout: { visibility: 'none', 'line-join': 'round' }, filter: ['==', ['get', 'nta'], ''], paint: { 'line-color': dark ? '#fff' : '#17181a', 'line-width': 3 } });
    for (const [i, z] of sets.entries()) {
      ctx.tiles(`jobs-${z}`, 'jobs', z, d.tiles[z]);
      ctx.layer({ id: `jobs-${z}`, type: 'circle', source: `jobs-${z}`, 'source-layer': 'jobs', minzoom: FROM[z], maxzoom: FROM[sets[i + 1]] ?? 24, paint: {
        'circle-color': ['match', ['get', 'g'], ...cs.slice(0, -1).flatMap((c, k) => [k, c]), cs.at(-1)], 'circle-radius': ['interpolate', ['exponential', 1.6], ['zoom'], ...size[z]], 'circle-opacity': .85 } });
    }
    ctx.hover(['job-areas'], f => {
      const { nta, name } = f.properties, i = d.at[nta], s = ctx.state, me = d.at[s.hood]; if (i == null) return { title: name, sub: 'Too few workers to show' };
      const r = flow(d, me, s.show), v = r.inside[i], people = `${fmt.int(v)} ${v === 1 ? 'person' : 'people'}`;
      return { big: people, title: name, sub: i === me ? 'live and work in this neighborhood' : `${s.show === 'go' ? `travel here to work from ${d.names[me]}` : `live here and work in ${d.names[me]}`}. Click to switch to this neighborhood.` };
    }, 0);
    let was = step(ctx, d); ctx.on('zoomend', () => { const now = step(ctx, d); if (now !== was) { was = now; if (ctx.state.show === 'dots') ctx.refresh(true); } });
  },
  update(ctx, d, s) {
    const dots = s.show === 'dots', see = v => v ? 'visible' : 'none';
    for (const z of Object.keys(d.tiles)) { ctx.map.setLayoutProperty(`jobs-${z}`, 'visibility', see(dots)); ctx.map.setFilter(`jobs-${z}`, s.only == null ? null : ['==', ['get', 'g'], s.only]); }
    for (const id of ['job-areas', 'job-line', 'job-mine']) ctx.map.setLayoutProperty(id, 'visibility', see(!dots));
    if (dots) return;
    const r = flow(d, d.at[s.hood], s.show), share = ['match', ['get', 'nta'], ...d.hoods.flatMap((id, i) => [id, 100 * r.inside[i] / r.total]), -1];
    ctx.paint('job-areas', { 'fill-color': stepColor(ctx.theme, share, breaks, ramps[s.show === 'go' ? 'blue' : 'amber'][ctx.theme], ['>=', share, 0]) });
    ctx.map.setFilter('job-mine', ['==', ['get', 'nta'], s.hood]);
    const sel = document.getElementById('c-hood'); if (sel) sel.value = s.hood;
  },
  onClick(ctx, d, e) {
    if (ctx.state.show === 'dots') return false;
    const f = ctx.pick(e.point, ['job-areas'], 0); if (!f || !(f.properties.nta in d.at)) return false;
    ctx.set({ hood: f.properties.nta }); return true;
  },
  onPlace(ctx, d, place, { opening } = {}) { const id = place?.nta?.properties.nta; if (id in d.at && !(opening && ctx.state.hood !== this.controls[1].default)) ctx.set({ hood: id }); },
  answer(ctx, d, place) {
    const i = d.at[place.nta?.properties.nta]; if (i == null) return null;
    const go = flow(d, i, 'go'), come = flow(d, i, 'come'), k = d.by_kind[i], a = best(d, go), b = best(d, come), held = d.held[i], own = d.workers[i];
    return { headline: `${d.names[i]} has ${fmt.int(held)} jobs.`, text: `${fmt.int(own)} working people live here, so on a workday ${held > own ? 'more people come in than go out' : 'more people go out than come in'}.`,
      list: [...(held ? [['Most common kind of job here', d.kinds[k.indexOf(Math.max(...k))]]] : []), ...(go.total ? [['Residents most often work in', `${d.names[a]}, ${fmt.pct(100 * go.inside[a] / go.total)}`], ['Residents who work outside the city', fmt.pct(100 * sum(go.outside) / go.total)]] : []),
        ...(come.total ? [['Workers most often live in', `${d.names[b]}, ${fmt.pct(100 * come.inside[b] / come.total)}`], ['Workers who live outside the city', fmt.pct(100 * sum(come.outside) / come.total)]] : [])] };
  },
  legend(ctx, d, s) {
    const { jobs } = ctx.summary;
    if (s.show === 'dots') return keys(`One dot is ${d.per[step(ctx, d)]} jobs`, d.kinds.map((label, i) => ({ label, color: kindColors(ctx.theme)[i], shape: 'dot', n: fmt.pct(100 * jobs.kinds[i] / jobs.n) })), { only: s.only, pick: only => ctx.set({ only }), hint: 'Click a kind of job to see it alone. Zoom in for more dots.' });
    const me = d.names[d.at[s.hood]];
    return [ramp(s.show === 'go' ? `Share of working people from ${me}` : `Share of people who work in ${me}`, ramps[s.show === 'go' ? 'blue' : 'amber'][ctx.theme], breaks.map(b => `${b}%`)), keys(null, [{ label: me, color: 'var(--ink)', shape: 'ring' }], { hint: 'Click any neighborhood to switch to it.' })];
  },
  chart(ctx, d, s) {
    if (s.show === 'dots') { const o = d.held.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).slice(0, 10); return bars('Neighborhoods with the most jobs', o.map(([value, i]) => ({ label: d.names[i], value })), fmt.int); }
    const i = d.at[s.hood], r = flow(d, i, s.show), c = ramps[s.show === 'go' ? 'blue' : 'amber'][ctx.theme][3];
    const all = [...r.inside.map((value, k) => ({ label: d.names[k], value, color: c })), ...r.outside.map((value, k) => ({ label: d.outside[k], value, color: 'var(--axis)' }))].filter(x => x.value).sort((a, b) => b.value - a.value).slice(0, 10);
    return bars(`${s.show === 'go' ? `Where ${fmt.int(r.total)} working people from ${d.names[i]} go` : `Where ${fmt.int(r.total)} people who work in ${d.names[i]} live`} (gray is outside the city)`, all, fmt.int);
  },
  table: (ctx, d) => ({ title: 'Jobs and working residents by neighborhood', columns: [{ key: 'name', label: 'Neighborhood' }, { key: 'held', label: 'Jobs here', fmt: fmt.int }, { key: 'own', label: 'Working residents', fmt: fmt.int }, ...d.kinds.map((label, k) => ({ key: 'k' + k, label, fmt: fmt.int })), { key: 'to', label: 'Residents most often work in' }, { key: 'boro', label: 'Borough' }],
    rows: d.hoods.map((_, i) => ({ name: d.names[i], boro: d.boro[i], held: d.held[i], own: d.workers[i], to: d.workers[i] ? d.names[best(d, flow(d, i, 'go'))] : '', ...Object.fromEntries(d.by_kind[i].map((v, k) => ['k' + k, v])) })) }),
  views: [
    { label: 'Midtown fills up every workday', text: 'The neighborhood around Times Square has about 658,000 jobs. Roughly four in ten of its workers live outside the city, from New Jersey to Connecticut.', camera: { center: [-73.94, 40.73], zoom: 10.2 }, state: { show: 'come', hood: 'MN0502', only: null } },
    { label: 'Hospitals and home care', text: 'Health care and social services is the largest single industry in the Census Bureau’s list, and it is spread across every borough. Clusters mark the big hospitals and home care agencies.', camera: { center: [-73.94, 40.73], zoom: 10.4 }, state: { show: 'dots', only: 1 } },
    { label: 'Making and moving things', text: 'Look for the airports, Hunts Point, Maspeth, and Sunset Park, where warehouses and workshops still cluster.', camera: { center: [-73.89, 40.72], zoom: 10.8 }, state: { show: 'dots', only: 4 } },
    { label: 'Borough Park works close to home', text: 'About three in ten working people here have a job in the neighborhood, among the highest shares in the city.', camera: { center: [-73.97, 40.67], zoom: 11 }, state: { show: 'go', hood: 'BK1202', only: null } },
  ],
  read: 'Each dot stands for a number of jobs, placed in a building on the right block and colored by kind of work. Switch to a neighborhood to see where the people who live there work, or where the people who work there live. Darker or brighter shading means a larger share. The bars include places outside the city.',
  caveats: [
    'Dots are placed by chance among a block’s larger buildings. Do not read one as a real workplace.',
    'Employers report where a job is based. Cleaners, home health aides, and builders often work somewhere else, and some employers list every job at a main office.',
    'People who work for themselves are not counted, which leaves out many taxi and delivery drivers, and so are most jobs paid off the books. Undercounts are larger in immigrant neighborhoods.',
    'It shows the workplace on record, not the daily trip. Someone who works from home still counts as traveling to the office.',
    'The Census Bureau slightly scrambles these numbers to protect privacy. Small flows between two neighborhoods are rough estimates.',
    'New Yorkers who work in Connecticut, Pennsylvania, or farther away are missing. New Jersey and the rest of New York State are included.',
  ],
  sources: ({ jobs: s }) => [
    { name: 'LEHD Origin-Destination Employment Statistics (LODES 8), U.S. Census Bureau', url: 'https://lehd.ces.census.gov/data/', when: `${s.year}, all jobs` },
    { name: '2020 Census Blocks, Department of City Planning', url: 'https://data.cityofnewyork.us/d/wmsu-5muw' },
    { name: 'Building shapes, for placing dots', url: 'https://data.cityofnewyork.us/d/5zhs-2jue' },
  ],
};
