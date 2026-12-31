// User journeys through the real interface. In the console:  (await import('/tests/flows.js')).run()
const wait = ms => new Promise(r => setTimeout(r, ms));
// A browser window in the background may draw only once a second, so allow plenty of time.
const until = async (f, ms = 25000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = f(); if (v) return v; await wait(50); } return null; };
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const click = (sel, text) => { const b = $$(sel).find(e => !text || e.textContent.includes(text)); if (!b) throw new Error(`no ${sel} "${text}"`); b.click(); return b; };

export async function run() {
  const a = window.atlas, log = [], check = (name, ok, info) => log.push({ name, ok: !!ok, ...(info !== undefined && { info }) });
  await a.activate(null); a.clearPlace();
  const onPlan = a.layers.filter(l => l.topic === 'streets-plan').length;
  check('index lists every map outside a collection', $$('.index a').length === a.layers.length - onPlan);
  click('.card', 'streets'); await until(() => $('.goals'));
  check('plan page lists goals, maps, and figures', $$('.goals li').length === 4 && $$('.index a').length === onPlan && $$('.figures dt').length > 30);
  check('plan page has a link', location.hash.includes('map=streets-plan'));
  const pick = $('#city-measure'); pick.value = 'speed'; pick.dispatchEvent(new Event('change')); check('city comparison changes', /mph/.test($('#city-measure').closest('details').textContent));
  click('#tools button[aria-label^="Switch"]'); await wait(2500); check('theme switch stays on the plan page', await until(() => $('.goals') && a.map.isStyleLoaded())); click('#tools button[aria-label^="Switch"]'); await wait(2500); await until(() => $('.goals'));
  click('.index a', 'buses'); await until(() => $('#guess .guess')); click('.back'); check('plan maps lead back to the plan', await until(() => $('.goals')));
  await a.activate(null);

  click('.index a', 'compare'); await until(() => $('#guess .guess'));
  check('chart waits for the guess', !$('#dynamic .chart'));
  click('#guess button', 'Check my guess');
  check('guess reveals finding and chart', $('#guess .result b') && $('#dynamic .chart'), $('#guess .result b')?.textContent);
  const sel = $('#c-m'); sel.value = 'nocar'; sel.dispatchEvent(new Event('change'));
  check('measure changes legend and address', $('.legend .t').textContent.includes('no car') && location.hash.includes('m=nocar'));
  click('.ramp button'); check('legend click isolates a class', $('.ramp.dimmed') && a.ctx.state.only === 0); click('.ramp button[aria-pressed=true]');

  { const f = $('#find'); await a.activate(null); f.value = 'bathroom'; f.dispatchEvent(new Event('input')); await until(() => $('#find-list [role=option]')); check('search finds a map by topic', /restroom/.test($('#find-list [role=option]')?.textContent));
    f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); check('and opens it', await until(() => a.ctx?.def.id === 'restrooms'));
    await a.activate('represent'); f.value = 'Asto'; f.dispatchEvent(new Event('input')); check('search works on the officials map', await until(() => /Astoria/.test($('#find-list').textContent))); f.value = ''; f.dispatchEvent(new Event('input')); await a.activate('neighborhoods', { m: 'nocar' }); }
  const f = $('#find'); f.value = 'Astoria'; f.dispatchEvent(new Event('input'));
  await until(() => $('#find-list [role=option]')); check('search finds neighborhoods', $('#find-list [role=option]'));
  f.value = '160 Convent Avenue'; f.dispatchEvent(new Event('input'));
  const hit = await until(() => $$('#find-list [role=option]').find(e => /convent/i.test(e.textContent)));
  check('search finds addresses', hit, hit?.textContent);
  f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  check('choosing a result opens a profile', !$('#profile').hidden && $$('#profile .strip').length >= 6, $('#profile h2')?.textContent);

  click('#profile .btn', 'Compare'); a.setPlace([-73.9442, 40.6782], null, false);
  check('comparison adds a second neighborhood', $('#profile .vs'), $('#profile .vs')?.textContent);
  check('comparison is in the link', /vs=/.test(location.hash));
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); check('Escape closes the profile', $('#profile').hidden);

  click('#body .btn', 'See the numbers');
  check('table opens with all rows', $('#table-dialog').open && $$('#table-dialog tbody tr').length === 197);
  const first = () => $('#table-dialog tbody td').textContent, before = first(); click('#table-dialog th button', 'Neighborhood'); click('#table-dialog th button', 'Neighborhood');
  check('table sorts', first() !== before); $('#table-dialog').close();

  await a.activate('pulse'); click('.play'); const h0 = a.ctx.state.hour; await wait(2200);
  check('time plays', a.ctx.state.hour !== h0, `${h0} to ${a.ctx.state.hour}`); click('.play'); const h1 = a.ctx.state.hour; await wait(1200); check('time pauses', a.ctx.state.hour === h1);

  await a.activate('trips'); a.setPlace([-73.9442, 40.6782], null, false); check('trips follow the chosen place', a.ctx.state.from !== '611', $('#profile .answer b')?.textContent); a.clearPlace();
  location.hash = '#map=access'; check('a link to the old stair-free map opens this one', await until(() => a.ctx?.state.all === true && /map=trips/.test(location.hash)), location.hash);
  a.set({ from: '611', free: true }); const ends = a.map.getSource('ends').serialize().data.features; check('stair-free trips end only at step-free stations', ends.length > 5 && ends.every(f => f.properties.free === 1), ends.length);
  a.set({ from: '609' }); check('a station with stairs says why no trips show', /is not step-free/.test($('.legend').textContent), $('.legend').textContent);

  await a.activate('age'); a.set({ show: 'typical' }); check('buttons follow a setting changed elsewhere', $('#controls input:checked').parentElement.textContent === 'Year built');
  a.map.jumpTo({ center: [-73.98565, 40.74844], zoom: 16 }); await until(() => a.map.areTilesLoaded() && a.map.queryRenderedFeatures({ layers: ['age-each'] }).length > 50);
  check('buildings appear up close', a.map.queryRenderedFeatures({ layers: ['age-each'] }).length > 50 && $('.legend').textContent.includes('Year built'));
  a.setPlace([-73.98565, 40.74844], null, false); check('a place names its own building and year', await until(() => /Built (in|around) 193/.test($('#profile .answer b')?.textContent)), $('#profile .answer')?.textContent);
  a.clearPlace(); a.map.jumpTo({ center: [-73.95, 40.7], zoom: 10 }); await a.activate('trips');
  const t0 = document.documentElement.dataset.theme || ''; click('#tools button[aria-label^="Switch"]'); await until(() => a.ctx && a.map.getLayer('flow') && (document.documentElement.dataset.theme !== t0));
  check('theme switch keeps the map and its data', await until(() => a.ctx && a.map.getLayer('flow'))); click('#tools button[aria-label^="Switch"]'); await wait(1500); await until(() => a.ctx);

  const says = () => $('#profile .answer')?.textContent || '';
  await a.activate('street-trees'); a.setPlace([-73.9745, 40.6905], null, true);
  check('tree map names the nearest tree', await until(() => /Nearest tree: .+inches? across.+within about a block/.test(says())), says());
  await a.activate('parks'); a.setPlace([-73.9654, 40.7829], null, true); check('park map knows you are in a park', await until(() => /This is Central Park/.test(says())), says());
  a.setPlace([-73.8255, 40.6155], null, false); check('park map knows a national park', await until(() => /This is Gateway/.test(says())), says());
  a.set({ gap: false }); check('checkboxes follow a setting changed elsewhere', $('#c-gap').checked === false); a.set({ gap: true });
  a.clearPlace(); a.set({ only: 6 }); check('state parks can be seen alone', a.map.getFilter('nps-dots').flat(9).includes(6) && a.map.getFilter('parks').includes(6)); a.set({ only: null });
  a.setPlace([-73.828, 40.872], null, true); check('park map flags homes beyond a walk', await until(() => /Beyond a short walk/.test(says())), says()); a.clearPlace();
  await a.activate('zoning'); a.setPlace([-73.9857, 40.7484], null, true); check('zoning map explains a district', await until(() => /C6-4.5.+New homes can be allowed.+Special Midtown District/.test(says())), says()); a.clearPlace();
  await a.activate('lead'); a.setPlace([-73.9442, 40.6782], null, true); check('lead map reads one building’s pipe', await until(() => /(lead|Lead|unknown).+Within about two blocks, \d+ of \d+ pipes/.test(says()) && !/^Pipes around/.test(says())), says());
  await a.activate('housing', { show: 'done', year: 2026 }); a.setPlace([-73.948, 40.746], null, true); check('housing map lists projects nearby', await until(() => /homes added within half a mile.+Long Island City.+gained/.test(says())), says());
  await a.activate('bus-speed', { route: 'all', hour: 15 }); a.setPlace([-73.9857, 40.7484], null, true); check('bus map ranks nearby routes', await until(() => /is slowest here, at \d\.\d mph/.test(says())), says());
  await a.activate('restrooms'); check('restroom map finds the nearest', await until(() => /away.+Next closest/.test(says())), says());
  a.set({ water: true }); check('and the nearest drinking fountain', await until(() => /closest drinking fountain is in .+ away/.test(says())), says());
  await a.activate('restrooms', { show: 'new' }); check('modular button finds a new unit', await until(() => /Modular.+Open the door/.test(says())), says());
  await a.activate('school-finder', { level: 'h' }); check('school map finds high schools nearby', await until(() => /away.+Within half a mile there (is|are).+high school grades.+Next closest/.test(says())), says());
  await a.activate('school-finder', { level: 'c' }); check('college button finds a college', await until(() => /(college|graduate school).+Next closest/.test(says())), says());
  await a.activate('groceries', { walk: 'half' }); a.setPlace([-73.9857, 40.7484], null, true); check('grocery map names the closest store', await until(() => /away.+smaller food stores?.+Next closest/.test(says())), says());
  await a.activate('groceries', { walk: 'half', markets: true }); check('market toggle names the closest market', await until(() => /closest farmers market is .+(Greenmarket|Market|Farm ?stand).+away/i.test(says())), says());
  a.setPlace([-74.09, 40.638], null, true); check('grocery map finds a food desert', await until(() => /In a food desert.+poverty line/.test(says())), says()); a.setPlace([-73.9857, 40.7484], null, true);   // later checks use this place
  await a.activate('art'); const box = $('#find'); box.value = 'hitch'; box.dispatchEvent(new Event('input')); const film = $('#find-list li'); check('search finds a film', /^Hitch.*places/.test(film?.textContent), film?.textContent);
  film.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); check('choosing a film lists its places', a.ctx.state.title === 'Hitch' && $$('.spots li').length >= 7 && /title=Hitch/.test(location.hash), location.hash); box.value = '';
  await a.activate('venues'); box.value = 'vanguard'; box.dispatchEvent(new Event('input')); const hall = $('#find-list li'); check('search finds a venue', /^Village Vanguard/.test(hall?.textContent), hall?.textContent);
  hall.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); check('choosing a venue goes there', Math.abs(a.place?.ll[0] + 74.0017) < .002, a.place?.ll); box.value = ''; a.setPlace([-73.9857, 40.7484], null, true);
  await a.activate('enclaves'); a.set({ only: 1 }); const who = $('#c-group'); who.value = 'Haitian'; who.dispatchEvent(new Event('change', { bubbles: true })); check('choosing a group lists its largest communities', a.ctx.state.only == null && $$('.spots li').length > 0 && /Flatbush|Canarsie/.test($('.spots').textContent), $('.spots')?.textContent);
  await a.activate('inspections'); const eat = $('#c-cuisine'); eat.value = 'Thai'; eat.dispatchEvent(new Event('change', { bubbles: true })); a.set({ only: 1 });
  check('restaurants filter by cuisine and grade together', JSON.stringify(a.map.getFilter('inspections')).match(/"c".*"g"/) && eat.options.length > 60);
  a.set({ show: 'cuisine' }); check('changing the coloring clears the pick', a.ctx.state.only === null && a.ctx.state.cuisine === 'Thai'); a.set({ show: 'grade', cuisine: 'all' });
  { const was = a.place, f = a.ctx.def.find(a.data, 'katz')[0]; a.setPlace(f.ll, f.name, true); check('a restaurant found by name tells its own grade', await until(() => /^Katz.*grade/.test($('#profile .answer b')?.textContent)), says()); if (was) a.setPlace(was.ll, was.label, false); else a.clearPlace(); }
  await a.activate('restaurants'); a.set({ only: 0 }); const menu = $('#c-list'); menu.value = 'nyt'; menu.dispatchEvent(new Event('change', { bubbles: true })); check('switching restaurant lists clears the pick and shows the top ten', a.ctx.state.list === 'nyt' && a.ctx.state.only == null && $$('.spots li').length === 10, JSON.stringify(a.ctx.state));
  await a.activate('libraries'); check('library map names the closest branch', await until(() => /away.+Public Library.+Next closest/.test(says())), says());
  await a.activate('libraries', { books: true }); check('bookstore toggle names the closest bookstore', await until(() => /closest bookstore on the map is .+ away/.test(says())), says());
  await a.activate('streets', { show: 'sidewalk' }); a.setPlace([-73.9857, 40.7484], null, true); check('street map describes the closest street', await until(() => /Between the curbs.+Sidewalks.+Closest bike route/.test(says())), says());
  a.setPlace([-73.9857, 40.7484], null, true);
  await a.activate('represent'); check('five districts, each with a link', await until(() => document.querySelectorAll('#profile .answer li a').length === 5), says());
  await a.activate('land'); check('land map gives height and rock', await until(() => /About \d+ feet above sea level.+Glacial till.+Manhattan Formation/.test(says())), says()); a.clearPlace();
  a.setPlace([-73.98565, 40.74844], null, true); await wait(2500); await a.activate('age'); check('a place carries over to the next map', await until(() => /Built (in|around) 193/.test($('#profile .answer b')?.textContent)), says()); a.clearPlace();
  await a.activate('land'); for (const [name, at, want] of [['harbor', [-74.0455, 40.6066], /About \d+ feet deep/], ['lake', [-73.9656, 40.657], /Up to about 7 feet deep.*Prospect Park Lake/], ['pond with no figure', [-73.9626, 40.7855], /Depth not published.*Central Park Reservoir/]]) { a.setPlace(at, null, true); check(`land map gives depth: ${name}`, await until(() => want.test(says())), says()); } a.clearPlace();
  await a.activate('birds'); check('the bird map starts in May with a month slider', $('#timebar output').textContent === 'May' && a.ctx.state.bird === 'all');
  { const f = a.ctx.def.find(a.data, 'brant')[0]; a.set(f.set); a.set({ month: 1 }); check('a bird found by name fills the menu and the chart', $('#c-bird').value === 'Brant' && /Brant/.test($('#dynamic').textContent)); a.set({ bird: 'all', month: 5 }); }
  { const tiles = [...document.querySelectorAll('.flock button')]; tiles[7].click(); check('a photo button picks a group of birds', a.ctx.state.bird === 'group-6' && /Warblers: kinds on a typical visit/.test($('#dynamic').textContent)); document.querySelector('.cards button').click(); check('a photo card opens that bird with its photo credit', !!$('.hero img') && /Photo, cropped: .+(CC|Public domain)/.test($('.hero').textContent)); a.set({ bird: 'all' }); const c = a.map.getCenter(), z = a.map.getZoom(); a.map.jumpTo({ center: [-73.95, 40.72], zoom: 10 }); check('photos are drawn on the map', await until(() => a.map.queryRenderedFeatures({ layers: ['bird-photos'] }).length > 5)); a.map.jumpTo({ center: c, zoom: z }); }
  { await a.activate('birds', { bird: 'Wood Duck' }); check('a link to one bird opens on it', a.ctx.state.bird === 'Wood Duck' && $('#c-bird').value === 'Wood Duck'); await a.activate('birds', { bird: 'group-99' }); check('a link to a bird that is not listed opens on all birds', a.ctx.state.bird === 'all'); }
  { [...document.querySelectorAll('#guess button')].find(b => b.textContent === 'Just show me')?.click(); const opts = [...document.querySelectorAll('.spot .opts button')]; opts[0].click(); check('the photo quiz marks the answer', opts.length === 4 && document.querySelectorAll('.spot .right').length === 1 && /1 right/.test($('.spot').textContent)); }
  { const was = a.place, f = a.ctx.def.find(a.data, 'central park')[0]; a.setPlace(f.ll, f.name, true); check('a birding place lists its usual birds', await until(() => /Central Park.*A typical visit in May finds.*More common here than elsewhere/.test($('#profile .answer')?.textContent)), says()); if (was) a.setPlace(was.ll, was.label, false); else a.clearPlace(); }
  { const was = a.place; await a.activate('growth'); const lit = () => { const c = a.data.canvas, p = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < p.length; i += 4) n += p[i] > 0; return n; }, all = lit();
    a.set({ year: 11 }); const then = lit(); check('stepping back to 1860 removes later land', all > 200000 && then > 5000 && then < 20000 && $('#timebar output').textContent === '1860', `${all} ${then}`);
    document.querySelectorAll('.eras button')[3].click(); check('picking a stage moves the slider and tells its story', $('#timebar output').textContent === '1930' && /The subway city/.test($('.era').textContent) && /Holland Tunnel/.test($('.era').textContent));
    a.setPlace([-73.8830, 40.7490], null, true); check('a place tells when it was first built on', await until(() => /First built on.*Part of New York City.*Since 1898.*First train line/.test($('#profile .answer')?.textContent)), says()); if (was) a.setPlace(was.ll, was.label, false); else a.clearPlace(); }
  { const was = a.place, box = t => $('#profile .answer')?.textContent || '';
    await a.activate('flooding'); a.setPlace([-73.829, 40.653], null, true); check('flood map tells tide from rain', await until(() => /high tide by 2080/i.test(box())), box());
    a.set({ storm: '1' }); a.set({ only: 2 }); a.set({ storm: '0' }); check('the smaller storm drops the tide filter', a.ctx.state.only === null && a.map.getLayoutProperty('flood-0-13', 'visibility') === 'visible' && a.map.getLayoutProperty('flood-1-13', 'visibility') === 'none');
    a.set({ storm: 'h' }); check('the hurricane view gives a zone and hides the rain', await until(() => /hurricane Zone 1/.test(box())) && a.map.getLayoutProperty('evac', 'visibility') === 'visible' && a.map.getLayoutProperty('flood-0-13', 'visibility') === 'none' && /Order of evacuation/.test($('#dynamic').textContent), box());
    a.clearPlace(); await a.activate('heat'); a.setPlace([-73.822, 40.688], null, true); check('heat map answers and points to a cooler spot', await until(() => /hotter than the city average/.test(box()) && a.map.queryRenderedFeatures({ layers: ['heat-cool'] }).length === 1), box());
    a.set({ only: 4 }); a.set({ show: 'risk' }); check('heat risk view replaces the picture', a.ctx.state.only === null && a.map.getLayoutProperty('heat', 'visibility') === 'none' && a.map.getLayoutProperty('heat-risk', 'visibility') === 'visible');
    a.clearPlace(); await a.activate('sheds'); a.setPlace([-73.97949, 40.72631], null, true); check('shed map explains the shed at an address', await until(() => /probably here for facade or roof repairs/.test(box()) && /605 East 9 Street/.test(box()) && /16 years/.test(box())), box());
    a.set({ only: 4 }); a.set({ show: 'age' }); check('sheds switch from reason to time', a.ctx.state.only === null && /Time since the first permit/.test($('#dynamic').textContent));
    a.setPlace([-73.9654, 40.7829], null, true); check('no shed in Central Park', await until(() => /No permitted shed/.test(box())), box());
    a.clearPlace(); await a.activate('energy'); a.setPlace([-73.98566, 40.74844], null, true); check('energy map finds the Empire State Building', await until(() => /energy (as|than) a typical office/.test(box()) && /79 out of 100, grade B/.test(box())), box());
    a.set({ step: 2 }); a.set({ show: 'grade', kind: '0' }); check('energy grades and kinds filter together', a.ctx.state.step === null && JSON.stringify(a.map.getFilter('energy-each')).includes('"k"'));
    a.setPlace([-73.9654, 40.7829], null, true); check('no energy report in Central Park', await until(() => /No energy report/.test(box())), box());
    a.clearPlace(); a.map.jumpTo({ center: [-73.95, 40.72], zoom: 11 }); await a.activate('sun'); check('from afar the sun map has no clock', $('#timebar').hidden && /Hours of direct sun on December 21/.test($('#dynamic').textContent));
    a.setPlace([-73.98566, 40.74844], null, true); check('sun map reads the sides of the Empire State Building', await until(() => /side gets the most sun/.test(box()) && /sets by/.test(box())), box());
    check('close up, the clock appears', await until(() => !$('#timebar').hidden && a.ctx.state.near === 1)); a.set({ month: 6, time: 78 }); check('a new month changes the answer', await until(() => /On June 21/.test(box())), box());
    check('its key names the moment', /June 21, 1:00 p\.m\./.test($('#dynamic').textContent)); a.set({ tall: true }); check('buildings rise in 3D', a.map.getLayoutProperty('sun-tall', 'visibility') === 'visible' && a.map.getLayoutProperty('sun-flat', 'visibility') === 'none'); await wait(800); await a.activate('heat'); check('leaving the 3D view lays the map flat', a.map.getPitch() === 0); await a.activate('sun');
    a.setPlace([-73.9654, 40.7829], null, true); check('open ground gets one reading', await until(() => /Direct sun here: about/.test(box())), box());
    a.clearPlace(); await a.activate('upkeep'); a.setPlace([-73.8935, 40.8562], null, true); check('upkeep map names a building, its problems, and its owner', await until(() => /hazardous violations? still open/.test(box()) && /450 East 184 Street/.test(box()) && /184th Realty Group LLC/.test(box())), box());
    a.set({ kind: 'pest' }); check('one kind of problem at a time', /violations for pests for every 10 homes/.test($('#dynamic').textContent));
    a.setPlace([-73.9654, 40.7829], null, true); check('no apartment building in Central Park', await until(() => /No apartment building/.test(box())), box());
    a.clearPlace(); await a.activate('trash'); a.setPlace([-73.905, 40.853], null, true); check('trash map follows a Bronx block to Virginia', await until(() => /buried in Virginia, about 675 miles away/.test(box()) && /Harlem River Yard/.test(box()) && /Atlantic Waste Landfill/.test(box())), box());
    a.set({ leg: 'last' }); check('the end of the line pulls back to show it', await until(() => a.map.getZoom() < 7) && a.map.getLayoutProperty('trash-far', 'visibility') === 'visible' && a.data.stops.length > 12);
    a.setPlace([-73.9857, 40.7484], null, true); check('a new place starts from its first stop', a.ctx.state.leg === 'first' && await until(() => a.map.getZoom() > 11));
    a.set({ leg: 'last' }); await wait(1600); a.set({ what: 'paper' }); check('other materials return to the city', a.ctx.state.leg === 'first' && await until(() => a.map.getZoom() > 8.5) && $('input[name="leg"]').closest('.control').hidden && /goes first to West 59th Street paper pier/.test(box()), box());
    a.clearPlace(); a.set({ what: 'refuse', leg: 'last' }); await wait(1600); a.setPlace([-73.905, 40.853], null, false); await wait(1600); check('a shared link keeps the end of the line', a.ctx.state.leg === 'last' && a.map.getZoom() < 7.5, a.map.getZoom());
    a.clearPlace(); a.set({ what: 'refuse' }); a.set({ leg: 'last' }); await wait(1600); await a.activate('dogs'); check('the next map opens on the city, not half the country', a.map.getZoom() > 8.5, a.map.getZoom());
    a.setPlace([-73.825, 40.76], null, true); check('dog map names the top dogs and what stands out', await until(() => /top dogs in 1135\d/.test(box()) && /stand out here/.test(box()) && /Closest dog run/.test(box())), box());
    a.set({ breed: 'Shiba inu' }); check('one breed against the city', /Shiba inu, compared with the city/.test($('#dynamic').textContent)); a.set({ show: 'name', name: 'Luna' }); check('dogs with one name', await until(() => a.map.queryRenderedFeatures({ layers: ['dog-names'] }).length > 0) && /Dogs named Luna/.test($('#dynamic').textContent));
    a.clearPlace(); await a.activate('honors'); a.setPlace([-73.99212, 40.72524], 'Joey Ramone Place', true); check('street name map tells one story', await until(() => /Joey Ramone Place/.test(box()) && /Named in/.test(box())), box());
    a.set({ story: 'Sports' }); check('stories can be filtered', await until(() => a.map.queryRenderedFeatures({ layers: ['honors'] }).every(f => f.properties.k5 === 1)));
    a.clearPlace(); await a.activate('landmarks'); a.setPlace([-73.9955, 40.6963], null, true); check('landmark map says yes in Brooklyn Heights', await until(() => /this building is protected/.test(box()) && /Brooklyn Heights Historic District/.test(box())), box());
    a.setPlace([-73.9442, 40.6010], null, true); check('landmark map says no elsewhere', await until(() => /not a landmark/.test(box())), box());
    a.clearPlace(); await a.activate('tickets'); a.setPlace([-73.9802, 40.7573], null, true); check('ticket map reads one block', await until(() => /tickets on this block in a year/.test(box()) && /West 47 Street/.test(box())), box());
    a.set({ kind: 'clean' }); check('one kind of ticket shows its hours', await until(() => /When tickets for street cleaning/.test($('#dynamic').textContent) || /guess/.test($('#dynamic').textContent)));
    a.clearPlace(); await a.activate('lead'); a.set({ show: 'tap' }); a.setPlace([-73.879, 40.717], null, true); check('tap water near an address', await until(() => /of tests near here found some lead/.test(box())), box());
    a.set({ show: 'bad' }); check('back to pipes', await until(() => /Tap water tests nearby/.test(box())), box());
    a.clearPlace(); await a.activate('inspections'); a.map.jumpTo({ center: [-73.989, 40.721], zoom: 14 }); a.set({ outside: 'road' }); check('only restaurants with roadway tables', await until(() => { const f = a.map.queryRenderedFeatures({ layers: ['inspections'] }); return f.length > 0 && f.every(x => x.properties.o >= 2); }));
    a.set({ outside: 'all' });
    a.clearPlace(); await a.activate('sales'); a.setPlace([-73.932, 40.684], null, true); check('sales map prices a neighborhood', await until(() => /In Bedford-Stuyvesant/.test(box()) && /typical home sold for \$/.test(box())), box());
    a.set({ show: 'income', kind: 'coop' }); check('sales map answers for one kind of home', await until(() => /co-op/.test(box())), box());
    a.clearPlace(); await a.activate('night'); a.setPlace([-73.984, 40.7275], null, true); check('night map counts places to drink', await until(() => /places to get a drink within a quarter mile/.test(box()) && /people enter from midnight/.test(box())), box());
    a.set({ show: 'crowds', hour: 7 }); check('night map reads the nearest station', await until(() => /people enter from midnight to 4 am/.test(box()) && /1 am to 2 am/.test(box())), box());
    a.set({ show: 'noise' }); check('night map counts complaints', await until(() => /complaints within a quarter mile/.test(box())), box());
    a.clearPlace(); await a.activate('safety'); check('the 911 map starts with who comes', $('#c-when').closest('.control').hidden && !$('#c-area').closest('.control').hidden);
    a.set({ show: 'time', by: 'police' }); check('response times show that service’s own stations', a.ctx.state.only === 0 && !$('#c-when').closest('.control').hidden); a.set({ when: '1' });
    a.setPlace([-73.9857, 40.7484], null, true); check('response times answer for a place and time of day', await until(() => /Police typically arrive in/.test(box()) && /Between 6 a\.m\. and noon, it takes/.test(box())), box()); a.set({ show: 'who' });
    a.clearPlace(); await a.activate('jobs'); check('the job map starts with dots and no menu', $('#c-hood').closest('.control').hidden); a.set({ show: 'go' });
    a.setPlace([-73.9857, 40.7484], null, true); check('a place picks its neighborhood on the job map', await until(() => a.ctx.state.hood === 'MN0501' || /has [\d,]+ jobs/.test(box())) && $('#c-hood').value === a.ctx.state.hood, `${a.ctx.state.hood} ${box()}`); a.clearPlace();
    await a.activate('rats'); a.setPlace([-73.921, 40.699], null, true); check('rat map lists properties close by', await until(() => /(close by|No inspections this close)/.test(box())), box()); check('its key switches to properties up close', /Latest first visit/.test($('#dynamic').textContent));
    if (was) a.setPlace(was.ll, was.label, false); else a.clearPlace(); }
  await a.activate('affordable'); a.set({ only: 2 }); a.set({ show: 'plan' }); check('switching to the City’s plans clears the pick and offers incomes', a.ctx.state.only === null && !$('#c-income').closest('.control').hidden && $('#c-tax').closest('.control').hidden && a.map.getLayoutProperty('aff-homes', 'visibility') === 'none');
  a.set({ income: 'low' }); check('an income level filters and resizes the plan', /"low"/.test(JSON.stringify(a.map.getFilter('aff-plan'))) && /"low"/.test(JSON.stringify(a.map.getPaintProperty('aff-plan', 'circle-radius')))); a.set({ show: 'kind', income: 'all' });
  { const was = a.place, f = a.ctx.def.find(a.data, 'queensbridge')[0]; a.setPlace(f.ll, f.name, true); check('a housing development found by name counts homes nearby', await until(() => /affordable homes within half a mile.*Queensbridge/.test($('#profile .answer')?.textContent)), says()); if (was) a.setPlace(was.ll, was.label, false); else a.clearPlace(); }
  await a.activate('bridges'); a.set({ only: 0 }); a.set({ show: 'toll' }); check('coloring bridges another way clears the pick', a.ctx.state.only === null && a.ctx.state.show === 'toll');
  { const was = a.place, f = a.ctx.def.find(a.data, 'verraz')[0]; a.setPlace(f.ll, f.name, true); check('a bridge found by name tells its age and toll', await until(() => /Verrazzano.*1964.*each way/.test($('#profile .answer')?.textContent)), says());
    const s = a.ctx.def.find(a.data, 'gowanus exp')[0]; a.setPlace(s.ll, s.name, true); check('a smaller bridge found by name tells its own', await until(() => /^Gowanus Expressway.*right here/.test($('#profile .answer b')?.textContent)), says()); if (was) a.setPlace(was.ll, was.label, false); else a.clearPlace(); }
  await a.activate('waterfront'); a.setPlace([-74.013, 40.702], null, true); check('water map names the closest of each kind', await until(() => /(is the closest|right here).+Ferry landing.+Boat launch.+Swimming beach.+Fishing spot.+Waterfront park/.test(says())), says()); a.clearPlace();
  await a.activate('waterfront', { only: 0 }); [...document.querySelectorAll('button')].find(b => b.textContent === 'Just show me')?.click(); check('ferries alone show riders by landing', await until(() => /NYC Ferry boardings/.test(document.body.textContent) && a.map.getLayoutProperty('water-beaches', 'visibility') === 'none' && a.map.getLayoutProperty('water-lines', 'visibility') === 'visible' && a.map.getLayoutProperty('water-routes', 'visibility') === 'visible'));
  a.map.jumpTo({ center: [-74.018, 40.738], zoom: 12.2 }); check('boats to New Jersey are drawn', await until(() => a.map.queryRenderedFeatures({ layers: ['water-routes'] }).length > 5 && a.map.queryRenderedFeatures({ layers: ['water-across'] }).length > 5));
  await a.activate('land', { show: 'watershed' }); a.setPlace([-73.845, 40.745], null, true); check('land map names the watershed', await until(() => /East River, by way of Flushing Creek/.test(says())) && $$('.keys button').length === 10, says()); a.clearPlace();
  await a.activate('land', { tilt: 5 }); check('hills rise in 3D', await until(() => a.map.getTerrain()?.exaggeration === 5 && a.map.getPitch() > 50));
  a.map.jumpTo({ pitch: 40 }); { const r = document.querySelector('#c-tilt'); r.value = 8; r.dispatchEvent(new Event('input', { bubbles: true })); } check('the slider makes hills taller and keeps the angle', await until(() => a.map.getTerrain()?.exaggeration === 8) && Math.abs(a.map.getPitch() - 40) < 1); await a.activate('zoning'); check('and lie flat again afterward', await until(() => !a.map.getTerrain() && a.map.getPitch() < 1));
  a.setPlace([-73.9712, 40.7745], null, true); await wait(2500); await a.activate('street-trees'); check('Central Park trees show up', await until(() => /Nearest tree.+There are \d\d+ trees/.test(says())), says()); a.clearPlace();
  await a.activate('people'); for (const [z, n] of [[10, '20 people'], [13, '5 people'], [15.5, 'one person']]) { a.map.jumpTo({ center: [-73.948, 40.787], zoom: z }); check(`one dot is ${n} at zoom ${z}`, await until(() => document.querySelector('#panel, body').textContent.includes(`One dot is ${n}`) && a.map.queryRenderedFeatures({ layers: ['dots-8', 'dots-12', 'dots-14'] }).length > 10)); }
  a.set({ by: 'age' }); check('age offers a comparison', !document.querySelector('[name=as]')?.closest('.control')?.hidden); a.set({ as: 'compare', step: 4 }); a.set({ group: '0' });
  check('comparing ages swaps dots for neighborhoods', a.ctx.state.step === null && a.map.getLayoutProperty('areas', 'visibility') === 'visible' && a.map.getLayoutProperty('dots-8', 'visibility') === 'none' && /Under 18, compared with 20% citywide/.test($('#dynamic').textContent) && /as=compare/.test(location.hash), $('#dynamic').textContent);
  a.set({ by: 'race' }); check('race goes back to dots', a.map.getLayoutProperty('areas', 'visibility') === 'none' && a.map.getLayoutProperty('dots-8', 'visibility') === 'visible');
  click('#tools button[aria-label^="Switch"]'); await a.activate('heat'); check('a map opened while light and dark swap is the one you get', a.ctx?.def.id === 'heat' && !!a.map.getLayer('heat'));
  click('#tools button[aria-label^="Switch"]'); click('#tools button[aria-label^="Switch"]'); click('#tools button[aria-label^="Switch"]'); await a.activate('rats'); await wait(1500); check('swapping several times quickly still ends on the right map', a.ctx?.def.id === 'rats' && !!a.map.getSource('picked'));
  await a.activate('people', { only: '2' }); click('#tools button[aria-label^="Switch"]'); await wait(2500);
  check('theme switch keeps the picked group', await until(() => a.ctx?.state.only === 2 && a.map.getLayer('dots-8'))); click('#tools button[aria-label^="Switch"]'); await wait(2500); await until(() => a.ctx);
  { a.set({ only: null }); const at = { center: [-73.990, 40.633], zoom: 15.5 }; a.map.jumpTo(at); $$('#controls input[name=by]')[1].click(); const dots = () => a.map.queryRenderedFeatures({ layers: ['dots-14'] });
    check('dots can show age', await until(() => /Under 18/.test($('.legend').textContent) && !/Hispanic/.test($('.legend').textContent) && dots().length > 100 && dots().every(f => f.properties.a >= 0 && f.properties.a < 5)), $('.legend').textContent);
    $$('.keys button')[4].click(); check('one age group can be seen alone', await until(() => a.ctx.state.band === 4 && dots().length > 10 && dots().every(f => f.properties.a === 4))); $$('#controls input[name=by]')[0].click(); check('and race is unfiltered after', a.ctx.state.only === null && !a.map.getFilter('dots-14')); }
  location.hash = '#map=national-parks&only=1'; check('an old link to national and state parks opens the merged map', await until(() => a.ctx?.def.id === 'parks' && a.ctx.state.only === 6 && a.ctx.state.gap === false));
  // Citi Bike: a day in motion, one station's rides, and where they go.
  { const inked = () => { const c = $('#map canvas[aria-hidden]'); if (!c?.width) return 0; const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < px.length; i += 4) if (px[i]) n++; return n; };
    a.clearPlace(); await a.activate('bikes', { show: 'day' }, { keepView: true }); a.map.jumpTo({ center: [-73.98, 40.74], zoom: 12.5, pitch: 0, bearing: 0 }); await until(() => a.data?.rides); a.set({ time: 82 }); await wait(900);
    const busy = inked(); check('a day of rides moves over the map', busy > 5000, busy); a.set({ time: 0 }); await wait(400); check('and is quiet at 4 am', inked() > 0 && inked() < busy / 5, inked());
    a.set({ time: 82 }); await wait(600); a.set({ from: '6140.05' }); await wait(600); check('one station shows only its rides', inked() > 0 && inked() < busy / 5, inked());
    click('#dynamic .keys button', 'Show every ride again'); await wait(400); check('and lets go of it', a.ctx.state.from == null && inked() > busy / 2);
    a.map.easeTo({ pitch: 50, duration: 0 }); await wait(600); check('rides follow a tilted map', inked() > busy / 5, inked()); a.map.easeTo({ pitch: 0, duration: 0 });
    a.set({ show: 'go', from: '5980.10' }); check('and where its riders go', await until(() => /From E 17 St & Broadway/.test($('#dynamic').textContent)));
    check('a station can be found by name', a.layers.find(l => l.id === 'bikes').find(a.data, 'w 21 st and 6').some(x => x.name === 'W 21 St & 6 Ave'));
    await a.activate('bikes', { show: 'go', from: '5980.1' }); check('a link keeps its station', a.ctx.state.from === '5980.10', a.ctx.state.from);
    await a.activate('parks'); check('the moving dots are cleaned up', !$('#map canvas[aria-hidden]')); }
  // The walkthrough: every stop, back and forth, skipping a topic, leaving, and coming back.
  { const { stops } = await import('../js/core/tour.js'), n = stops.length, name = i => a.layers.find(l => l.id === stops[i].map).question, box = () => $('#caption').textContent, at = i => document.title.startsWith(name(i)) && $(`#caption [aria-label="Map ${i + 1} of ${n}"]`);
    const press = t => click('#caption button', t), here = i => until(() => a.ctx?.def.id === stops[i].map), hour = stops.findIndex(s => s.map === 'pulse');
    await a.activate(null); if ($('.again')) click('.again'); else click('.start');
    const lost = []; for (let i = 0; i < n; i++) { if (!at(i) || $('#caption').hidden || !box().includes(stops[i].tip)) lost.push(stops[i].map); if (i < n - 1) press('Next'); }
    check('the walkthrough shows every stop, even clicked through fast', !lost.length, lost.join(' ')); check('and settles on the last one', await here(n - 1));
    press('See all'); check('and ends on the list of maps', await until(() => $('.start') && $('#caption').hidden)); check('ready to start again', /New here/.test($('.start').textContent));
    click('.start'); await here(0); const topic = $('#caption small').textContent.split(',')[0]; press('Skip topic'); check('a topic can be skipped', !$('#caption small').textContent.startsWith(topic) && / 1 of /.test($('#caption small').textContent), $('#caption small').textContent);
    while (!at(hour)) press('Next'); await here(hour);
    a.set({ hour: 12 }); check('the walkthrough note stays while trying things', !$('#caption').hidden); a.setPlace([-73.9442, 40.6782], null, false); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); check('Escape closes the profile first', !a.place && !$('#caption').hidden);
    press('Next'); press('←'); check('the walkthrough goes back', at(hour) && await here(hour));
    await a.activate('parks'); check('opening another map ends the walkthrough', $('#caption').hidden);
    await a.activate(null); check('and the home page leads back to it', /Continue/.test($('.start').textContent) && $('.start').textContent.includes(name(hour)), $('.start').textContent); click('.start'); check('at the same map', at(hour) && await here(hour)); await a.activate(null); }
  // Charts, tables, and places to look lead to the map.
  { const skip = () => $$('#guess button').find(b => /Just show/.test(b.textContent))?.click(), bar = t => $$('.bar').find(b => b.getAttribute('aria-label').startsWith(t));
    await a.activate('neighborhoods'); skip(); await until(() => bar('Melrose')); bar('Melrose').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    check('a bar named for a neighborhood opens it', a.place?.label === 'Melrose' && /Melrose/.test($('#profile h2').textContent), a.place?.label); check('the city’s own bar is not a button', !bar('New York City'));
    await a.activate('complaints'); click('#profile .btn', 'Compare'); a.setPlace([-73.9442, 40.6782], null, false); check('comparing shows the map’s answer for both', $('#profile .there b')?.textContent, $('#profile .there')?.textContent); a.clearPlace();
    await a.activate('street-trees'); skip(); await until(() => bar('Pin oak')); bar('Pin oak').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    check('a bar can filter the map', a.ctx.state.tree != null && bar('Pin oak').getAttribute('aria-pressed') === 'true' && /Pin oak/.test($('.legend, #dynamic').textContent)); bar('Pin oak').dispatchEvent(new MouseEvent('click', { bubbles: true })); check('and let go of it', a.ctx.state.tree === null);
    await a.activate('crashes'); skip(); click('.views button', 'Late at night'); check('a place to look keeps its words on the map', !$('#caption').hidden && /Late at night/.test($('#caption').textContent) && a.ctx.state.when === '0' && $('.views button[aria-current=true]'));
    click('#caption button', 'Next'); check('and leads to the next one', !/Late at night/.test($('#caption b').textContent) && a.ctx.state.when === 'all', $('#caption b').textContent);
    a.set({ who: '1' }); check('changing a setting puts the note away', $('#caption').hidden);
    click('#body .btn', 'See the numbers'); const box = await until(() => $('#table-dialog input[type=search]')); const all = $$('#table-dialog tbody tr').length; box.value = 'harlem'; box.dispatchEvent(new Event('input'));
    check('a table can be searched', $$('#table-dialog tbody tr').length > 0 && $$('#table-dialog tbody tr').length < all && $$('#table-dialog tbody tr').every(r => /harlem/i.test(r.textContent)));
    click('#table-dialog td .link'); check('a table row goes to its place', !$('#table-dialog').open && /Harlem/.test(a.place?.label), a.place?.label); a.clearPlace(); await a.activate(null); }
  await Promise.all([a.activate('age'), a.activate('parks'), a.activate('crashes')]);
  check('fast switching ends on the last map', a.ctx?.def.id === 'crashes' && !a.map.getLayer('age') && !a.map.getLayer('areas'));
  // A shared link must open exactly what was shared, in a fresh page.
  const fr = document.createElement('iframe'); fr.style.cssText = 'position:fixed;inset:0;width:1200px;height:800px;z-index:999';
  fr.src = '/?frame#map=complaints&k=rodent&at=-73.9442,40.6782&vs=MN1001&view=-73.95,40.7,12'; document.body.append(fr);
  const w = await until(() => fr.contentWindow.atlas?.place && fr.contentWindow.atlas, 12000), d = fr.contentDocument;
  check('shared link restores map, setting, place, comparison, and view', w && w.ctx.def.id === 'complaints' && w.ctx.state.k === 'rodent' && d.querySelector('#profile .vs') && Math.abs(w.map.getZoom() - 12) < .05, w && `${w.ctx.def.id} ${w.ctx.state.k} z${w.map.getZoom().toFixed(1)} ${d.querySelector('#profile .vs')?.textContent}`);
  fr.remove();
  await a.activate(null);
  const ids = $$('[id]').map(e => e.id); check('no duplicate ids', new Set(ids).size === ids.length);
  check('every button has a name', $$('button').every(b => b.textContent.trim() || b.getAttribute('aria-label')));
  return { ok: log.every(l => l.ok), failed: log.filter(l => !l.ok), log };
}
