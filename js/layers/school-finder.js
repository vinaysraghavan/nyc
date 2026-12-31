import { categories } from '../core/colors.js';
import { fmt, metres } from '../core/util.js';
import { keys } from '../core/legend.js';
import { bars } from '../core/charts.js';

// Color says who runs a school. Shape says which grades it has.
const types = ['Public', 'Public charter', 'Private'], colors = t => [0, 2, 1].map(i => categories[t][i]);
const shapes = ['circle', 'diamond', 'triangle', 'star', 'square'];
const kinds = ['Elementary, or through grade 8', 'Middle only', 'High, or middle and high', 'Elementary through high', 'College or university'];
const levels = { e: { name: 'elementary', title: 'grades K to 5', band: 0 }, m: { name: 'middle school', title: 'grades 6 to 8', band: 1 }, h: { name: 'high school', title: 'grades 9 to 12', band: 2 } };
const has = (r, level) => level === 'all' || (level === 'c' ? r.k === 4 : !!r[level]);
const fits = (r, s) => has(r, s.level) && (s.only == null || r.t === s.only);

const g = n => n === 0 ? 'kindergarten' : `grade ${n}`;
export function grades(r) {
  if (r.k === 4) return r.col === 2 ? 'Two-year college' : 'Four-year college or graduate school';
  if (r.un) return 'Students not sorted by grade';
  return r.lo === r.hi ? (r.lo ? `Grade ${r.lo} only` : 'Kindergarten only') : r.lo ? `Grades ${r.lo} to ${r.hi}` : `Kindergarten to ${g(r.hi)}`;
}
const type = r => r.k === 4 && r.profit ? 'Private, for profit' : types[r.t];
const size = r => r.k === 4 ? r.size || '' : `${fmt.int(r.n)} ${r.n === 1 ? 'student' : 'students'}`;
const about = r => [type(r) + (r.who ? `, ${r.who}` : '') + (r.sp ? ', special education' : ''), grades(r), size(r)].filter(Boolean).join('. ') + '.';

export default {
  id: 'school-finder', icon: 'cap', topic: 'services',
  question: 'Which schools are near me?', form: 'Every school and college, public and private', placeZoom: 14.5,
  controls: [
    { id: 'level', type: 'segmented', label: 'Show', default: 'all', options: [{ value: 'all', label: 'All' }, { value: 'e', label: 'Elementary' }, { value: 'm', label: 'Middle' }, { value: 'h', label: 'High' }, { value: 'c', label: 'College' }] },
    { id: 'only', type: 'hidden', default: null },
  ],
  load: ctx => ctx.data('schools'),
  guess: (d, s) => ({ prompt: 'Of every 100 students in the city’s schools, kindergarten through grade 12, how many go to a private school?', min: 0, max: 60, step: 1, start: 30, close: 4, answer: Math.round(s.schools.pct[2]), fmt: v => `${v} of 100` }),
  finding: (d, { schools: s }) => `The city has about ${fmt.int(Math.round(s.k12 / 50) * 50)} schools and ${fmt.int(s.colleges)} college campuses. About ${fmt.pct(s.pct[2])} of students from kindergarten through grade 12 go to private schools, and ${fmt.pct(s.pct[1])} go to charter schools, which are public and free but run on their own. College is different: ${fmt.int(s.colleges_private)} of the ${fmt.int(s.colleges)} campuses are private.`,
  mount(ctx, d) {
    const edge = ctx.theme === 'dark' ? '#16181b' : '#fff';
    for (const [t, c] of colors(ctx.theme).entries()) shapes.forEach((s, k) => stamp(ctx, `school-${ctx.theme}-${t}-${k}`, s, c, edge));
    ctx.geojson('schools', { type: 'FeatureCollection', features: d.map((r, i) => ({ type: 'Feature', properties: { i, t: r.t, k: r.k, e: r.e || 0, m: r.m || 0, h: r.h || 0 }, geometry: { type: 'Point', coordinates: r.ll } })) });
    ctx.layer({ id: 'schools', type: 'symbol', source: 'schools', layout: { 'icon-image': ['concat', `school-${ctx.theme}-`, ['get', 't'], '-', ['get', 'k']], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'symbol-sort-key': ['get', 'k'] } }, 'top');
    ctx.hover(['schools'], f => { const r = d[f.properties.i]; return { title: r.name, sub: about(r) }; });
  },
  update(ctx, d, s) {
    // Fewer on the map means each can be larger. Colleges are few, so they are always a bit larger.
    const grow = s.level === 'c' ? 1.9 : s.level === 'all' && s.only == null ? 1 : 1.25, big = v => ['case', ['==', ['get', 'k'], 4], v * 1.25, v];
    ctx.map.setLayoutProperty('schools', 'icon-size', ['interpolate', ['linear'], ['zoom'], 9, big(.24 * grow), 12, big(.48 * Math.min(grow, 1.4)), 15, big(1)]);
    ctx.map.setFilter('schools', ['all', ...(s.level === 'all' ? [] : [s.level === 'c' ? ['==', ['get', 'k'], 4] : ['==', ['get', s.level], 1]]), ...(s.only == null ? [] : [['==', ['get', 't'], s.only]])]);
  },
  answer(ctx, d, place, s) {
    const all = d.filter(r => fits(r, s)).map(r => ({ ...r, m: metres(place.ll, r.ll) })).sort((a, b) => a.m - b.m), r = all[0]; if (!r) return null;
    const near = all.filter(x => x.m < 805), n = types.map((_, t) => near.filter(x => x.t === t).length), what = s.level === 'c' ? 'colleges' : s.level === 'all' ? 'schools and colleges' : `schools with ${levels[s.level].name} grades`;
    return { headline: `${r.name}, ${fmt.miles(r.m)} away`, text: `${about(r)} Within half a mile there ${near.length === 1 ? 'is' : 'are'} ${near.length} ${near.length === 1 ? what.replace('schools and colleges', 'school or college').replace(/^(school|college)s/, '$1') : what}${near.length > 1 && s.only == null ? `: ${types.map((x, t) => n[t] && `${n[t]} ${['public', 'charter', 'private'][t]}`).filter(Boolean).join(', ')}` : ''}. Next closest:`,
      list: [...all.slice(1, 5).map(x => [x.name, fmt.miles(x.m).replace(' ', ' ')]), ...(s.level === 'c' ? [] : [['The closest may not be your zoned school', 'Look it up', 'https://schoolsearch.schools.nyc/']])] };
  },
  legend(ctx, d, s) {
    const here = d.filter(r => has(r, s.level)), c = colors(ctx.theme);
    return [keys('Color: who runs it', types.map((label, t) => { const n = here.filter(r => r.t === t).length; return { label, color: c[t], shape: 'dot', n: n ? fmt.int(n) : 'none' }; }), { only: s.only, pick: only => ctx.set({ only }), hint: s.level === 'c' ? 'Click one to see it alone.' : 'Click one to see it alone. Charter schools are free and paid for by taxes. Admission is by lottery.' }),
      keys('Shape: grades taught', kinds.map((label, k) => ({ label, color: 'var(--ink-2)', shape: ['dot', ...shapes.slice(1)][k], n: fmt.int(here.filter(r => r.k === k && fits(r, s)).length) })).filter(x => x.n !== '0'), { hint: s.level === 'all' || s.level === 'c' ? null : 'A school that spans levels shows up under each one.' })];
  },
  chart(ctx, d, s) {
    const c = colors(ctx.theme), v = s.level === 'all' || s.level === 'c' ? ctx.summary.schools.pct : ctx.summary.schools.pct_by[levels[s.level].band];
    if (s.level === 'c') return bars('College campuses', [0, 2].map(t => ({ label: types[t], value: d.filter(r => r.k === 4 && r.t === t).length, color: c[t] })), fmt.int);
    return bars(`Where students go, ${s.level === 'all' ? 'kindergarten to grade 12' : levels[s.level].title}`, types.map((label, t) => ({ label, set: { only: t }, value: v[t], color: c[t] })), fmt.pct);
  },
  table: (ctx, d) => ({ title: 'Schools and colleges', columns: [{ key: 'name', label: 'Name' }, { key: 'type', label: 'Run by' }, { key: 'kind', label: 'Level' }, { key: 'grades', label: 'Grades' }, { key: 'n', label: 'Students', fmt: fmt.int, blank: true }, { key: 'at', label: 'Address' }], rows: d.map(r => ({ ll: r.ll, name: r.name, type: type(r), kind: kinds[r.k], grades: grades(r), n: r.n ?? null, at: r.at || 'Not listed' })) }),
  views: [
    { label: 'Harlem and the South Bronx', text: 'Look for green. Charter schools teach about four in ten students here, against one in eight across the city.', camera: { center: [-73.93, 40.814], zoom: 12.9 }, state: { level: 'all', only: null } },
    { label: 'Borough Park', text: 'Mostly orange. Nearly all of these private schools are Jewish, and together they teach more children here than the public schools do.', camera: { center: [-73.993, 40.634], zoom: 13.3 }, state: { level: 'all', only: null } },
    { label: 'Upper East Side', text: 'Another cluster of private schools. About a third run from elementary through high school.', camera: { center: [-73.957, 40.776], zoom: 13.8 }, state: { level: 'all', only: null } },
    { label: 'Morningside Heights', text: 'Seven private colleges within a few blocks, with Columbia at the center.', camera: { center: [-73.961, 40.811], zoom: 14.2 }, state: { level: 'c', only: null } },
  ],
  read: 'Each mark is one school or college campus. Color shows who runs it, and shape shows the grades it teaches. Search for an address, or click the map, to see the closest ones.',
  caveats: ['This map does not show which schools your child can attend. Many public schools have zones, and others have applications or lotteries.', 'Public and charter counts are from fall 2024, and private counts are from fall 2025. Schools that opened, moved, or closed since then may be wrong.', 'Schools that share a building are drawn side by side, so a mark can sit a little off its door.', 'A school with several sites may show only its main one. This affects charter networks and District 75 special education programs most.', 'A few private schools use the same name at several addresses. They were matched by school district and grades, so some could be swapped.', 'Nursery and pre-K centers, trade schools that give no degrees, online schools, and a few small private schools with no address on file are left out.', 'Colleges include religious seminaries that grant degrees. Each campus counts once, however many students it has.'],
  sources: s => [{ name: 'Public school locations and enrollment, National Center for Education Statistics', url: 'https://nces.ed.gov/programs/edge/Geographic/SchoolLocations', when: `Fall 2024. ${fmt.int(s.schools.by[0] + s.schools.by[1])} public and charter schools` },
    { name: 'Nonpublic school enrollment by grade, New York State Education Department', url: 'https://www.p12.nysed.gov/irs/statistics/nonpublic/', when: `October 2025. ${fmt.int(s.schools.by[2])} private schools` },
    { name: 'Facilities Database, Department of City Planning', url: 'https://data.cityofnewyork.us/d/ji82-xba5', when: 'July 2026. Addresses of private schools and branch campuses' },
    { name: 'College locations and characteristics, National Center for Education Statistics', url: 'https://nces.ed.gov/ipeds/use-the-data', when: `2025–26 list, with 2024 details. ${fmt.int(s.schools.colleges)} campuses` }],
};

/** A small filled shape with a thin edge, drawn once for each color. */
function stamp(ctx, id, shape, color, edge) {
  if (ctx.map.hasImage(id)) return;
  const c = document.createElement('canvas'), n = 48, m = n / 2; c.width = c.height = n;
  const g = c.getContext('2d'); g.fillStyle = color; g.strokeStyle = edge; g.lineWidth = 4; g.lineJoin = 'round'; g.beginPath();
  const path = pts => pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y));
  if (shape === 'circle') g.arc(m, m, 17, 0, 7);
  if (shape === 'square') path([[7, 7], [41, 7], [41, 41], [7, 41]]);
  if (shape === 'diamond') path([[m, 3], [45, m], [m, 45], [3, m]]);
  if (shape === 'triangle') path([[m, 4], [45, 41], [3, 41]]);
  if (shape === 'star') path([...Array(10)].map((_, i) => { const r = i % 2 ? 11 : 22, a = Math.PI * (i / 5 - .5); return [m + r * Math.cos(a), m + 1 + r * Math.sin(a)]; }));
  g.closePath(); g.stroke(); g.fill();
  ctx.map.addImage(id, g.getImageData(0, 0, n, n), { pixelRatio: 2 });
}
