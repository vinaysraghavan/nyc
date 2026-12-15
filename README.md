# Legible City

An interactive atlas of New York City for everyday questions: thirteen maps built from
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

| | Question | Form |
|---|---|---|
| A | How does my neighborhood compare? | Choropleth, seven measures |
| B | Who lives where? | Dot density |
| C | What if the map showed people instead of land? | Animated cartogram |
| D | Do richer neighborhoods have more trees? | Bivariate map and scatterplot |
| E | Would I have to evacuate for a hurricane? | Category map and address lookup |
| F | When does each part of the city wake up? | Symbols over 24 hours |
| G | Where do people go from this station? | Flow map |
| H | Can I use the subway without stairs? | Network map |
| I | Where do people get hurt on our streets? | Heatmap to single events |
| J | Is there a bike near me right now? | Live feed |
| K | How tall is the city? | 3D buildings |
| L | When was my block built? | Hexagons over time |
| M | What do neighbors complain about? | Diverging choropleth |

The reasoning behind each form, more ideas, and rejected ideas are in
[docs/VISUALIZATIONS.md](docs/VISUALIZATIONS.md).

## Add a map

Write one file in `js/layers/` and list it in `js/layers/index.js`. The panel, legend,
tooltips, table, quiz, share links, themes, and cleanup come for free.
See [docs/ADDING_A_MAP.md](docs/ADDING_A_MAP.md).

## Refresh the data

```bash
python3 -m venv .venv && .venv/bin/pip install -r scripts/requirements.txt
```

```bash
.venv/bin/python scripts/fetch.py --refresh && .venv/bin/python scripts/build.py
```

Set the period at the top of `scripts/fetch.py` first. Raw downloads (about 140 MB) stay in
`.cache/`, which git ignores. The finished files in `data/` total about 6 MB. Numbers in the
site's text are computed from the same files, so they update too. Re-read the "Places to
look" notes after a refresh, because those are written by hand.

## Test

```bash
./tests/run.sh
```

That covers the data and the logic. Two more suites drive the real app. Open the site
(the tab must stay visible) and run these in the browser console:

```js
(await import('/tests/smoke.js')).run()   // every map, every control
(await import('/tests/flows.js')).run()   // search, compare, guess, table, themes, shared links
```

## Outside services used while browsing

- **OpenFreeMap**: background map and building shapes. Without it, data still draws on a plain background, except map K.
- **NYC GeoSearch**: receives the text typed into address search.
- **Citi Bike (Lyft)**: live station feed, map J only.

## Credits

Data: NYC Open Data, State of New York Open Data, MTA, U.S. Census Bureau via Census
Reporter, and OpenStreetMap contributors. Maps drawn with
[MapLibre GL JS](https://maplibre.org/) (BSD-3-Clause, in `vendor/`). Not affiliated with
the City of New York or the MTA.
