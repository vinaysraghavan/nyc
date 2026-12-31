# Legible City

An interactive atlas of New York City: sixty maps built from
public data, each with a question to guess at, a plain-language finding, and an honest
list of what it can't tell you.

It is a static site with no build step and no API keys.

## Run it

```bash
python3 scripts/serve.py
```

Then open <http://localhost:8123>. To publish, serve the repository root from any static
host, such as GitHub Pages.

## The maps

| Question | Form |
|---|---|
| How does my neighborhood compare? | Choropleth, nineteen measures in four groups |
| Who lives where? | Dot density by race and ethnicity or by age, and each age group compared with the city average |
| Where are the city’s ethnic enclaves? | Where 52 ethnic groups are concentrated, by one rule for all, and how names like Little Italy compare with who lives there now |
| Where is the city’s affordable housing? | NYCHA, Mitchell-Lama, Section 8, and other homes with income limits as sized circles by kind, or what the City has built and preserved since 2014, by income |
| What do homes sell for here? | A year of sales by neighborhood and three years by building, with the change since 2016 after inflation |
| Is that building well kept? | Open housing violations by building and kind of problem, with address lookup and registered owner |
| What dogs live in my neighborhood? | Licensed dogs by ZIP code: top breeds, any one breed against the city’s average, popular names, and dog runs |
| Where is housing being built? | Sized circles, with a year slider |
| What trees grow on my block? | One dot per tree |
| Can I walk to a park? | City parks by kind, New York State’s nine parks, and the ten sites the National Park Service runs, with homes beyond a walk shaded |
| Where can I go birdwatching? | About 100 parks and shores, each with a photo of a bird that stands out there that month. Browse photo cards by type, play the year, follow one bird, see a calendar of who is here when, or try the photo quiz |
| Where can I reach the water? | Ferry landings and routes, including to New Jersey, boat launches, marinas, beaches, piers, fishing spots, and waterfront parks |
| What is the ground beneath me? | Elevation, water depth, contours, 3D hills, ten watersheds, surface deposits, and bedrock |
| Could my block flood? | Rain depth in two storms and hurricane zones, with address lookup |
| How hot does my block get? | Satellite heat grid, heat risk by ZIP code, and the coolest spot nearby |
| When does my block get sun? | Hours of direct sun by month, moving building shadows up close, and the sun on each side of a building |
| When does each part of the city wake up? | Symbols over 24 hours |
| Where do people go from this station? | Flow map, with step-free stations and trips |
| Where do people work? | Job dots by kind, and commuting to or from any neighborhood |
| How slow is my bus? | Route lines by speed, with an hour slider |
| Where do people get hurt on our streets? | Heatmap to single events |
| Where are all the Citi Bikes? | Live gauges, a day of rides in motion, and flows from any station |
| How is my street shared? | Streets at their true width, with sidewalks, bike lanes, or bus lanes |
| How old is that bridge, and is it free? | Major bridges and tunnels as lines and every other road bridge as a dot, colored by age, length, or toll |
| How tall is the city? | 3D buildings |
| How did the city grow? | Play the years 1660 to 2025 and watch land fill with buildings, train lines open and close, the shore move out, and the city’s border grow. Six stages with a short story for each |
| When was my block built? | Hexagons, then every building, over time |
| What was here before the grid? | John Randel Jr.’s farm maps of 1818 to 1820, and the 1811 Commissioners’ Plan, laid over today’s Manhattan with a fade slider |
| What can be built on my block? | Category map, or size allowed |
| Why is there scaffolding here? | Every permitted sidewalk shed, by reason or time up, with address lookup |
| How much energy does that building use? | Energy per square foot and efficiency grades for large buildings, with address lookup |
| Is there lead in my pipes or water? | Every building, by the pipe that serves it, and what home tests found in tap water |
| What do neighbors complain about? | Diverging choropleth |
| Are there rats on my block? | Hexagons, then the latest inspection of each property |
| Where can I find a restroom? | Dots, with a nearest-to-me lookup and drinking fountains |
| Which schools are near me? | Marks by who runs the school and its grades, with a nearest-to-me lookup |
| Can I walk to a grocery store? | Store dots over shaded food deserts, with a distance switch |
| Where do my power, gas, steam, and water come from? | Power plants, high-voltage lines, gas pipelines, steam plants and the buildings they heat, and the water tunnels back to the Catskills |
| What art and movies were made here? | Film and TV scenes, the spots behind famous photos, paintings, and album covers, artists' homes and haunts, public art, and art in stations |
| Where are the city’s most praised places to eat? | About 430 restaurants from the Michelin Guide, the New York Times top 100, North America’s 50 Best, the James Beard awards, and the Eater 38, one list at a time or together |
| What grades did my local restaurants get? | All 31,000 restaurants from the Health Department’s inspections, colored by grade or kind of food, with a menu of about 90 cuisines and a filter for outdoor tables |
| Where can I see a show? | About 250 Broadway and other theaters, concert halls, music clubs, dance and comedy venues, arenas, and outdoor stages, with search by name |
| Which museums are near me? | About 180 museums colored by what they collect, with the City’s Cultural Institutions Group drawn larger |
| How close is my library? | Branches colored by library system, over homes more than half a mile from one, with bookstores to switch on |
| How polluted is my neighborhood? | Air pollution in 300-metre squares with the trend since 2009, contaminated sites on the State’s cleanup list, water quality classes and sewer overflows, and federal Superfund sites |
| Where does my trash go? | The first stop for each district’s trash, paper, metal and plastic, and food scraps, and the landfills and power plants at the end of the line |
| Where do parking tickets get written? | A year of tickets block by block, by kind and hour |
| Is my building a landmark? | Every protected building and historic district, by kind, year, and style |
| Where does the city go out at night? | Every bar and restaurant with a liquor license, subway riders hour by hour on weekend nights, and noise complaints |
| Who is my street named for? | More than 4,000 honorary names, with the story behind each |
| Who comes when I call 911? | Police station houses, firehouses, ambulance stations, and hospitals with and without an emergency room; precincts and fire company areas; how fast firefighters, ambulances, and police arrive, by precinct and time of day |
| Who decides what happens here? | Five overlapping districts, with an address lookup |
| How did my neighborhood vote? | Six elections and eleven ballot proposals (2025 and 2026), district by district, with change between races |

Seven more maps come from the City's *NYC Streets Plan 2027–2031*. They sit behind one card on
the home page, on a page that also holds the plan's goals, promises, and city comparisons.

| | Question | Plan page |
|---|---|---|
| 1 | Which streets are the most dangerous? | 33, 35 |
| 2 | Where will buses get faster? | 41 |
| 3 | Where are the gaps in the bike network? | 49 |
| 4 | Where do schools lack a place to play? | 65 |
| 5 | Where do delivery trucks go? | 76 |
| 6 | Which neighborhoods come first? (seven maps in one menu) | 82–87 |
| 7 | Where do all the priorities meet? | 94 |

The reasoning behind each form, more ideas, and rejected ideas are in
[docs/VISUALIZATIONS.md](docs/VISUALIZATIONS.md).

## The walkthrough

The home page starts a walkthrough of every map except the Streets Plan's, topic by topic. Visitors can skip a topic, or leave and pick it up again.
Its stops are listed in `js/core/tour.js`; each opens one of a map's "Places to look" and adds one thing to try.

## Add a map

Write one file in `js/layers/` and list it in `js/layers/index.js`. The panel, legend,
tooltips, hover outlines, clickable charts and tables, quiz, share links, themes, and cleanup come for free.
See [docs/ADDING_A_MAP.md](docs/ADDING_A_MAP.md).

## Refresh the data

```bash
python3 -m venv .venv && .venv/bin/pip install -r scripts/requirements.txt
```

```bash
.venv/bin/python scripts/fetch.py --refresh && .venv/bin/python scripts/build.py
```

The Streets Plan maps exist only as pictures in the report, so they are read from the PDF:

```bash
.venv/bin/python -I scripts/streets_plan.py path/to/nyc-streets-plan.pdf
```

```bash
.venv/bin/python scripts/build.py plan
```

The first command also checks that the goals, promises, and other figures in `data/plan_facts.json` appear
on the pages they cite. City comparisons, the injury line chart, and the list of metrics are
pictures or lists in the report. They were entered by hand, so compare them by eye if the plan is revised. `scripts/build.py` skips these maps if the first command has not been run.

Set the period at the top of `scripts/fetch.py` first. Raw downloads (about 1.2 GB) stay in
`.cache/`, which git ignores. The finished files in `data/` total about 110 MB, of which 35 MB is one dot for every resident, 20 MB is the
outline of every building, and 7 MB is every tree, loaded only where someone zooms in. Numbers in the
site's text are computed from the same files, so they update too. Re-read the "Places to
look" notes after a refresh, because those are written by hand.

The Central Park trees in `data/trees/` come from The Nature Conservancy and the University of Vermont
([source](https://zenodo.org/records/14053441)) under CC BY-NC-SA 4.0: credit them, share changes under
the same terms, and do not use them commercially.

## Test

```bash
./tests/run.sh
```

That covers the data, the logic, and every Streets Plan map in every setting, without a browser. Two more suites drive the real app. Open the site
(the tab must stay visible) and run these in the browser console:

```js
(await import('/tests/smoke.js')).run()   // every map, every control
(await import('/tests/audit.js')).run()   // layout, contrast, and labels on every map
(await import('/tests/flows.js')).run()   // search, compare, guess, table, themes, shared links
```

## Outside services used while browsing

- **OpenFreeMap**: background map and building shapes. Without it, data still draws on a plain background, except the map of building heights.
- **NYC GeoSearch**: receives the text typed into address search.
- **Citi Bike (Lyft)**: live station feed and one month of ride records, the bike map only.
- **Museum of the City of New York**: pictures of the 1811 survey, the *before the grid* map only.

## Credits

Data: NYC Open Data, State of New York Open Data, MTA, U.S. Census Bureau via Census
Reporter, and OpenStreetMap contributors. Maps drawn with
[MapLibre GL JS](https://maplibre.org/) (BSD-3-Clause, in `vendor/`). Not affiliated with
the City of New York or the MTA.
