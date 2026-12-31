import { categories } from '../core/colors.js';
import { contains, h } from '../core/util.js';
import { keys } from '../core/legend.js';

const BOROUGH = ['', 'Manhattan', 'Bronx', 'Brooklyn', 'Queens', 'Staten Island'];
// `through` is the last day of the terms in the file. After it, the map stops showing names and only links to the official page.
export const offices = {
  council: { one: 'City Council', does: 'Passes city laws and the city budget, and votes on big zoning changes.', through: '2029-12-31', link: n => `https://council.nyc.gov/district-${n}/` },
  community: { one: 'Community board', does: 'Neighbors, appointed to unpaid seats, who advise on land use, street changes, and liquor licenses. Meetings are open to everyone.', link: () => 'https://www.nyc.gov/site/cau/community-boards/community-boards.page' },
  assembly: { one: 'State Assembly', does: 'Half of the state legislature. It shares control of rent laws, schools funding, and the MTA.', through: '2026-12-31', link: n => `https://nyassembly.gov/mem/?ad=${n}` },
  senate: { one: 'State Senate', does: 'The other half of the state legislature. New state laws must pass both.', through: '2026-12-31', link: n => `https://www.nysenate.gov/district/${n}` },
  congress: { one: 'U.S. House', does: 'Votes on federal laws, taxes, and spending.', through: '2027-01-02', link: () => 'https://www.house.gov/representatives/find-your-representative' },
};
const ids = Object.keys(offices), noBoard = n => n % 100 > 18;         // parks and airports have a number but no board
export const label = (k, n) => k !== 'community' ? `District\u00a0${n}` : noBoard(n) ? 'No community board' : `${BOROUGH[Math.floor(n / 100)]} ${n % 100}`;
export const named = (k, who, today = new Date().toISOString().slice(0, 10)) => who && offices[k].through && today <= offices[k].through ? who : '';
const short = (k, n) => k !== 'community' ? String(n) : noBoard(n) ? '' : String(n % 100);

export default {
  id: 'represent', icon: 'columns', topic: 'services',
  question: 'Who decides what happens here?', form: 'Your elected officials and community board', placeZoom: 13,
  controls: [{ id: 'kind', type: 'select', label: 'Show districts for', default: 'council', options: ids.map(value => ({ value, label: offices[value].one })) }],
  load: ctx => ctx.data('districts'),
  guess: () => ({ prompt: 'Each address belongs to several political districts at once. How many, from the community board up to Congress?', options: ['2', '3', '5', '9'], answer: 2 }),
  finding: (d, s) => { const c = s.districts.counts; return `Every address in New York sits in five overlapping districts. There are ${c.council} for the City Council, ${c.community} for community boards, ${c.assembly} for the State Assembly, ${c.senate} for the State Senate, and ${c.congress} for Congress. Click the map or search for an address to see yours.`; },
  mount(ctx, d) {
    const dark = ctx.theme === 'dark', ink = dark ? '#fff' : '#17181a', edge = dark ? '#16181b' : '#fff', c = categories[ctx.theme];
    ctx.geojson('districts', d.council); ctx.geojson('district-names', { type: 'FeatureCollection', features: [] });
    ctx.layer({ id: 'districts', type: 'fill', source: 'districts', paint: { 'fill-color': c[0], 'fill-opacity': dark ? .22 : .13 } }, 'roads');
    ctx.layer({ id: 'districts-mine', type: 'fill', source: 'districts', filter: ['==', ['id'], -1], paint: { 'fill-color': c[1], 'fill-opacity': .45 } }, 'roads');
    ctx.layer({ id: 'districts-edge', type: 'line', source: 'districts', layout: { 'line-join': 'round' }, paint: { 'line-color': ink, 'line-opacity': .7, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, .7, 14, 2.4] } });
    ctx.layer({ id: 'district-names', type: 'symbol', source: 'district-names', layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 9, 11, 13, 17] }, paint: { 'text-color': ink, 'text-halo-color': edge, 'text-halo-width': 2 } }, 'top');
    ctx.hover(['districts'], f => { const k = ctx.state.kind, { n, who } = f.properties; return { big: label(k, n), title: named(k, who) || offices[k].one, sub: 'Click to see everyone who represents this spot' }; }, 0);
  },
  update(ctx, d, s) {
    const fs = d[s.kind].features;
    ctx.map.getSource?.('districts').setData(d[s.kind]);
    ctx.map.getSource?.('district-names').setData({ type: 'FeatureCollection', features: fs.map(f => ({ type: 'Feature', properties: { t: short(s.kind, f.id) }, geometry: { type: 'Point', coordinates: f.properties.at } })) });
    this.mark(ctx, d, ctx.place);
  },
  holding: (d, k, ll) => d[k].features.find(f => contains(f.geometry, ll)),
  mark(ctx, d, place) { ctx.map.setFilter('districts-mine', ['==', ['id'], (place && this.holding(d, ctx.state.kind, place.ll)?.id) ?? -1]); },
  compares: true,
  onPlace(ctx, d, place) { ctx.place = place; this.mark(ctx, d, place); },
  answer(ctx, d, place) {
    const mine = ids.map(k => [k, this.holding(d, k, place.ll)]).filter(x => x[1]); if (!mine.length) return null;
    const council = mine.find(x => x[0] === 'council')?.[1], who = council && named('council', council.properties.who);
    return { headline: who ? `${who} represents this spot on the City Council` : 'Who represents this spot', text: 'Select a name or district for its official page.',
      list: mine.map(([k, f]) => { const n = f.id, w = named(k, f.properties.who); return [`${offices[k].one}, ${k === 'community' ? label(k, n).replace('No community board', 'none here') : label(k, n).toLowerCase()}`, w || (k === 'community' ? noBoard(n) ? 'Park or airport' : 'Find its meetings' : 'See who holds it'), w && f.properties.url || offices[k].link(n)]; }) };
  },
  legend: (ctx, d, s) => [keys(offices[s.kind].one, [{ label: s.kind === 'community' ? 'Community district, numbered within its borough' : 'District, with its number', color: `color-mix(in srgb, ${categories[ctx.theme][0]} ${ctx.theme === 'dark' ? 35 : 25}%, var(--surface))` }, { label: 'The one you picked', color: categories[ctx.theme][1] }]), h('p', { class: 'hint' }, offices[s.kind].does)],
  table: (ctx, d) => ({ title: 'Districts and who holds them', columns: [{ key: 'office', label: 'Office' }, { key: 'where', label: 'District' }, { key: 'who', label: 'Held by' }],
    rows: ids.flatMap(k => d[k].features.filter(f => k !== 'community' || !noBoard(f.id)).map(f => ({ ll: f.properties.at, office: offices[k].one, where: label(k, f.id), who: named(k, f.properties.who) || (k === 'community' ? 'Appointed board' : 'See official page') }))) }),
  views: [
    { label: 'Congress crosses the rivers', text: 'Five of the city’s districts for the U.S. House reach into two boroughs. The 7th joins parts of Brooklyn and Queens, and the 10th joins Lower Manhattan to Brooklyn.', camera: { center: [-73.955, 40.705], zoom: 11.3 }, state: { kind: 'congress' } },
    { label: 'One Senate seat, three boroughs', text: 'State Senate District 59 takes in parts of Queens, Brooklyn, and Manhattan, on both sides of the East River.', camera: { center: [-73.95, 40.745], zoom: 11.4 }, state: { kind: 'senate' } },
    { label: 'A Council seat on two shores', text: 'City Council District 8 covers East Harlem and part of the South Bronx, with the Harlem River between them.', camera: { center: [-73.928, 40.803], zoom: 12.6 }, state: { kind: 'council' } },
  ],
  read: 'Choose an office to see how it divides the city. Then click anywhere, or search for an address, to see all five districts for that spot. Everyone in the city also shares a mayor, a comptroller, a public advocate, a governor, and two U.S. senators.',
  caveats: ['Names were correct when this map was last built. Elections, resignations, and special elections change them. Each link goes to the official page.', 'New terms in the State Legislature and Congress begin in January 2027. From then on, this map shows districts and links without names until it is rebuilt.', 'Lines follow streets, so an address right on a border can be placed on the wrong side. The official pages have the final word.', 'Some district lines continue past the city limits. Only the part inside the city is shown.'],
  sources: s => [{ name: 'Political districts, Department of City Planning', url: 'https://data.cityofnewyork.us/d/872g-cjhh', when: 'November 2026' }, { name: 'Council members, New York City Council', url: 'https://council.nyc.gov/districts/', when: `As of ${day(s.districts.asof)}` }, { name: 'State legislators, Open States', url: 'https://open.pluralpolicy.com/data/', when: `As of ${day(s.districts.asof)}` }, { name: 'Members of Congress, congress-legislators project', url: 'https://github.com/unitedstates/congress-legislators', when: `As of ${day(s.districts.asof)}` }],
};
const day = d => new Date(`${d}T12:00`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
