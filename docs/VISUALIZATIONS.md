# Visualization brainstorm

Every idea starts with a question a New Yorker might ask. The question picks the
visual form; the form is never picked first. **Built** ideas are in the site
today, under the letter shown.

## Built

| | Question | Form | Why this form |
|---|---|---|---|
| **A** | How does my neighborhood compare? | Choropleth with a switchable measure | Rates over areas are what choropleths do well. Counts are never mapped this way. |
| **B** | Who lives where? | Dot density (1 dot = a fixed number of people) | Shows mixing inside a neighborhood, which one color per area would hide. Dots are placed only where there are homes. |
| **C** | What if the map showed people instead of land? | Animated Dorling cartogram | Big, quiet areas dominate ordinary maps. Sizing by population corrects that, and the animation keeps places recognizable. |
| **D** | Do richer neighborhoods have more street trees? | Bivariate choropleth + linked scatterplot | Two variables on one map, with the scatterplot showing how loose the relationship is. |
| **E** | Would I have to evacuate for a hurricane? | Ordered category map + address lookup | A personal yes/no question needs an answer, not just a picture. |
| **F** | When does each part of the city wake up? | Proportional symbols over 24 hours | Counts at points: area encodes riders, time is a slider you control. |
| **G** | Where do people go from this station? | Origin–destination flow map | Shows connections, one origin at a time to avoid a hairball. |
| **H** | Can I use the subway without stairs? | Network map with accessibility status | Infrastructure as a network. The gaps between accessible stations matter as much as the stations. |
| **I** | Where do people get hurt on our streets? | Heatmap that resolves to individual crashes | Pattern from afar, individual events up close. |
| **J** | Is there a bike near me right now? | Live symbols | The only live layer. Labeled with the time of its last update. |
| **K** | How tall is the city? | 3D extrusion | Height is the data, so the third dimension is justified. |
| **L** | When was my block built? | Hexagon grid + time slider + histogram | Equal-size cells remove the bias of uneven boundaries. |
| **M** | What do neighbors complain about? | Diverging choropleth (vs. city average) | "Twice the city rate" is easier to grasp than "41.3 per 1,000". |

Clicking any place also opens a **neighborhood profile**: strip plots that place
that neighborhood among all the others, with a second neighborhood for comparison.

## Next candidates

| Question | Form | Data | Effort |
|---|---|---|---|
| How far can I get in 30 minutes? | Isochrone from a dropped pin | GTFS + street network | Large: needs a routing step |
| Has my neighborhood changed since 2010? | Swipe map / slopegraph | ACS 5-year vintages, with boundary crosswalk | Medium |
| Where will heavy rain flood? | Depth raster with scenario switch | DEP stormwater flood maps | Medium |
| How hot does my street get? | Raster + heat vulnerability overlay | Landsat surface temperature, DOHMH index | Medium |
| Where does my tax money go? | Capital projects as symbols + treemap | Capital Projects Dashboard | Medium |
| Who represents me? | Address lookup across overlapping districts | Council, Assembly, Senate, Congress boundaries | Small |
| Which buildings emit the most carbon? | 3D buildings colored by emissions | Local Law 84 / 97 | Medium |
| How good is the air? | Surface with uncertainty shown as texture | NYCCAS | Medium |
| Where is housing being built? | Symbols over time | DCP Housing Database | Small |
| Is my restaurant clean? | Filterable points | DOHMH inspections | Small |
| How late is my bus? | Route lines colored by speed, small multiples by hour | MTA Bus Time speeds | Medium |
| What does the city sound like by hour? | 24 small-multiple maps | 311 noise timestamps | Small |
| Where are the food-scrap bins, toilets, fountains? | "Nearest to me" finder | Several NYC Open Data sets | Small |

## Considered and rejected

- **Choropleths of raw counts.** They mostly redraw the population map.
- **A composite "best neighborhood" score.** The weights would be our opinion dressed up as data.
- **Crime heatmaps.** They show reporting and policing patterns as much as crime, and can stigmatize places. Worth doing only with a careful design and community input.
- **3D bars on a map.** Near bars hide far ones, and perspective distorts length.
- **Rainbow color scales.** Uneven steps create false edges and fail for color-blind readers.

## Science communication rules the layers follow

1. **Lead with a question**, in plain language. The chart type is never the headline.
2. **Guess first.** Each map offers a quick prediction before the answer. Committing to a guess makes the answer more memorable.
3. **State the main finding in words** next to the map, with numbers computed from the same data.
4. **Normalize.** Per person, per area, or percent, unless the symbol itself encodes a count.
5. **Show what is uncertain.** Survey margins of error appear in profiles. Places with too few residents are hatched gray, not colored.
6. **Say what the map cannot tell you**: reporting bias, survivorship, correlation vs. cause.
7. **Make it personal.** Address search and one-click profiles on every layer.
8. **Color for everyone.** One-hue ramps for amounts, two hues around gray for above/below, checked palettes for categories.
9. **Cite everything**, with the period covered and a link to the source.
