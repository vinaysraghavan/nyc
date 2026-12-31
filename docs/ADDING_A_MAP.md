# Adding a map

1. Create `js/layers/yourmap.js` exporting the object below, and add a drawing for it to `js/core/icons.js`:
   a few strokes on a 24-unit grid, in the style of the others, and not one another map already uses.
2. Import it in `js/layers/index.js` and add it to `layers`.
3. If it needs data, add a download to `scripts/fetch.py` and an output to `scripts/build.py`.
4. Run `./tests/run.sh`, then the browser suites described in the README.

```js
import { keys } from '../core/legend.js';

export default {
  id: 'fountains', icon: 'fountain', topic: 'services', // topic ids are in index.js; draw the icon in js/core/icons.js
  question: 'Where can I fill a water bottle?',           // what a person would ask
  form: 'Every public drinking fountain',                 // one line for the index
  controls: [{ id: 'open', type: 'toggle', label: 'Only fountains open today', default: true }],

  load: ctx => ctx.data('fountains'),                     // reads data/fountains.json, cached
  finding: (data, summary) => `There are ${data.features.length} public fountains.`,

  mount(ctx, data) {                                      // once: add sources and layers
    ctx.geojson('fountains', data);
    ctx.layer({ id: 'fountains', type: 'circle', source: 'fountains', paint: { 'circle-color': '#257de0' } });
    ctx.hover(['fountains'], f => ({ title: f.properties.name, sub: 'Drinking fountain' }));
  },
  update(ctx, data, state) {                              // after mount and on every change
    ctx.map.setFilter('fountains', state.open ? ['==', ['get', 'open'], true] : null);
  },
  legend: () => keys(null, [{ label: 'Fountain', color: '#257de0', shape: 'dot' }]),

  read: 'Each dot is one fountain.',
  caveats: ['Winter closures may not be recorded.', 'A listed fountain may be broken.'],
  sources: summary => [{ name: 'Source name', url: 'https://…', when: 'Period covered' }],
};
```

## Optional parts

| Key | What it does |
|---|---|
| `guess(data, summary)` | Quiz shown first. Return `{prompt, options, answer}` or `{prompt, min, max, step, start, answer, close, fmt}`. Compute `answer` from data. Charts and legend counts wait until the visitor answers or skips. |
| `chart(ctx, data, state, place)` | A chart from `core/charts.js`: `bars`, `columns`, or `lines`, or a list of them. Bars lead to the map; see below. |
| `table(ctx, data, state)` | `{title, columns, rows}` for the sortable table and CSV. Columns with `fmt` are numeric. The first cell leads to the map; see below. |
| `answer(ctx, data, place, state)` | `{headline, text}` about the place someone clicked or searched for. Add `list`, rows of `[label, value, link]`, when there are several facts. This is what makes a map personal. |
| `onPlace(ctx, data, place, {opening, flying})` | React when a place is chosen or cleared. Also runs when the map opens with a place already chosen, with `opening` set. `flying` is set when the map is already moving to the place, as after a search. |
| `onClick(ctx, data, event)` | Handle a map click yourself. Return `true` to stop the profile opening. |
| `compares` | Set to `true` if the map has `onPlace` but its `answer` needs only the spot, not anything `onPlace` found. When two neighborhoods are compared, the card then answers for both. |
| `views` | "Places to look": `{label, text, camera, state}`. The words stay on the map as a note, with buttons to the next place. |
| `limits` | `{bounds, minZoom}`, either or both: if the subject reaches beyond the city, or if its tiles start closer in than zoom 8 (on a phone the whole city opens at about 8.8). |
| `was` | `{oldId: state}`, if the map replaced another, so old links still work. |
| `find(data, text)` | Extra matches for the search box, as `{name, sub, set}`. Choosing one applies the settings in `set`, or goes to `ll` if that is given instead. `findLabel` changes the box’s hint. |
| `camera` | Starting view. Leave it out to keep the visitor's current view. |
| `placeZoom` | How far to zoom in after a search. |

Control types: `select`, `segmented`, `toggle`, `range`, `time` (the play bar over the map),
and `hidden` (state with no widget, such as a legend filter). State is saved in the address
bar automatically. Don't use `map`, `at`, `vs`, or `view` as control ids.
Give a control `when: state => …` to hide it in views where it does nothing.

## Bars and rows that lead to the map

A bar in `bars`, or a row in a table, becomes a button when it stands for something on the map (`js/core/links.js`). One named
for a neighborhood or a borough goes there, and one named for a choice in a menu picks it, with nothing to write. Otherwise add
one of these to the item: `ll`, a spot to go to; `nta`, a neighborhood's code; `set`, settings to apply (clicking again clears
them); or `view`, a camera, for places outside the city. Add `still: true` if a label only happens to match.

What the pointer is on is outlined by itself, using the layers given to `ctx.hover`.

Anything added with `ctx.source`, `ctx.geojson`, `ctx.layer`, or `ctx.on` is removed for you.
Register timers and animation frames with `ctx.onDispose`. `ctx.layer(spec, 'roads')` puts
area fills beneath streets, the default puts marks beneath labels, and `'top'` goes over everything.

To add a neighborhood measure instead of a map, add one entry to `js/core/metrics.js` and
compute it in `scripts/build.py`. The neighborhood map picks it up.

## Very large datasets

For more shapes than a browser can hold at once, write them as map tiles with `TileWriter` (shapes) or `write_dots` or `write_points` (points) in
`scripts/tiles.py` and add them with `ctx.tiles(id, folder, zoom, have)`. Only the tiles in view are downloaded. See `buildings()` in
`scripts/build.py` and `js/layers/age.js`.

For height, `ctx.heights(id, zooms, bounds, folder)` adds the elevation tiles in `data/land/`, or water depth with the folder `'depth'`.
`ctx.heightAt(lngLat, zoom, folder)` returns feet above sea level, or feet of water, at one spot. See `js/layers/land.js`.

## Grouping maps from one source

To keep the home page short, maps that share a source can form a collection: one card that opens its own page.
See `js/layers/streets-plan/index.js`. Give the maps the collection's `id` as their `topic`, and add
the collection to `collections` in `js/layers/index.js`.

## Before you ship it

- Is it a rate, not a raw count, if it colors areas?
- Does the headline make sense to someone who has never read a map legend?
- Do the caveats name the real weakness of the data?
- Does it work in light and dark, on a phone, and from the keyboard?
- Did you look at every place named in `views` and confirm the text is true?
