# Visualization brainstorm

Every idea starts with a question a New Yorker might ask. The question picks the
visual form; the form is never picked first. **Built** ideas are in the site
today, in the order the home page lists them.

## Built

| Question | Form | Why this form |
|---|---|---|
| How does my neighborhood compare? | Choropleth with a switchable measure | Rates over areas are what choropleths do well. Counts are never mapped this way. |
| Who lives where? | Dot density (1 dot = 20 people, then 5, then 1 as you zoom in) | Shows mixing inside a neighborhood, which one color per area would hide. Each dot lands inside a residential building, so large housing complexes spread out instead of piling up. A switch colors the dots by age instead. Ages have an order, so their colors run in order too, from yellow to blue. Dots show the mix but make it hard to judge “more than usual,” so a second age view shades neighborhoods above or below the city average for one group. |
| Where are the city’s ethnic enclaves? | Areas colored by region for the group that stands out most, a shaded map for any one group, and dots for well-known names | One published rule decides every enclave, so none is picked or left out by hand. Names and residents are separate views, because a name can outlast its community. Shares are averaged with neighbors, and areas with a wide margin of error are dropped. |
| Where is the city’s affordable housing? | Sized circles, one color per kind, with NYCHA grounds shaded | Several programs often pay for one building, so each is counted once, under its main program, and pointing at it names the rest. The City’s own tally since 2014 is a separate view, because it mixes new homes with preserved ones and overlaps the first. Buildings with only a tax break are hidden at first: most have no income limits. The chart and answers give shares of all homes, so big neighborhoods do not look needier than they are. |
| Is that building well kept? | Hexagon rates, then building outlines + address lookup | Counts would only show where big buildings are, so color shows open violations for every 10 homes. Buildings with none get a calm color of their own, and public housing is grey because its problems are recorded elsewhere. Only company owners are named, never people. |
| What dogs live in my neighborhood? | Top breed by ZIP code, one breed against the city’s average, name labels and circles, or a rate | Counts would put every breed in the same crowded ZIP codes, so one breed is shown by its share of local dogs next to the city’s, and left out where there are too few dogs to tell. Names are drawn as words, because the word is the fact. |
| Where is housing being built? | Sized circles + year slider | Circles show single projects, which a shaded neighborhood would hide. Totals subtract homes that were lost. |
| What trees grow on my block? | One dot per tree, by kind or trunk size | The question is about single trees, so each has its own dot. From afar, one in four is drawn, and the key says so. |
| Can I walk to a park? | Category map with gaps shaded + address lookup | Parks alone look plentiful. Shading the homes beyond a walk shows who goes without. State and national parks count toward that walk, so they share the map. Most national sites are one building, so each gets a dot that shrinks away as its outline becomes visible. |
| Where can I go birdwatching? | Bird photos ringed by color and sized by how much there is to see, with a playable month slider, photo cards, and a calendar | Photos turn a list of names into something to look for. Each place shows the bird that stands out there that month, not the most common one, which would be a robin nearly everywhere. Raw sightings only show where birdwatchers go: Central Park would win every month. Dividing by the number of visits gives what one visit is likely to find. Months with few visits are gray, not low. Playing the year makes migration visible. Codes used by only a few people may be homes, so they are left out, and owls cannot be looked up because crowds harm them. |
| Where can I reach the water? | Dots colored by kind, with ferry routes and waterfront parks | People come with one errand in mind (a ferry, a beach, a place to launch), so each kind can be seen alone, and an address lists the closest of each. Ferries to New Jersey are dotted, with hollow landings, so they read as other companies’ boats outside the city’s count. Fishing spots are the most common and least equipped, so they are smaller and plain. Marinas are left out of the share of homes near the water because many are private. |
| What is the ground beneath me? | Shaded relief, water depth, contours, 3D, and category maps | Elevation and geology share one map because each explains the other: the ridge across Brooklyn and Queens is where the ice stopped. Each of the 23 rock and deposit types has its own color, more than other maps allow, so related types share a hue, thin lines divide them, and pointing at one names it. Watersheds are traced from the ground heights to the first named water downhill, because the federal watershed map joins the Hudson, Harlem, and lower East Rivers into one. The two agree closely elsewhere. |
| Could my block flood? | Shaded areas for two rainstorms, or ordered evacuation zones + address lookup | Rain and storm surge flood different places, so one map with a switch shows the contrast. A personal yes/no question needs an answer, so an address gets one for every kind of storm. Depth is in steps people can picture, and land reached by the tide gets its own color. |
| How hot does my block get? | Diverging heat grid around the city average, and a choropleth of risk | “7° hotter than average” means more than a surface temperature nobody feels directly. The middle value of two dozen days keeps one odd morning from shaping the map. A blue dot marks the coolest spot nearby, so the answer is something to act on. |
| When does my block get sun? | Hours-of-sun grid, then live building shadows + address lookup | From afar the question is how much, so each square shows hours in a day. Up close the question is when, so a clock moves real shadows. Shade is dark and sun is bright in both themes. The lookup answers for each side of a building, because opposite sides of one address can have very different light. |
| When does each part of the city wake up? | Proportional symbols over 24 hours | Counts at points: area encodes riders, time is a slider you control. |
| Where do people go from this station? | Origin–destination flow map | Shows connections, one origin at a time to avoid a hairball. Filled ends are step-free and hollow ones are not, so access reads as part of the trip. A second switch shows every step-free station, where the gaps matter as much as the stations. |
| Where do people work? | Dot density by kind of job, and a choropleth centered on one neighborhood | Dots show how tightly jobs cluster without letting large areas dominate. Lines between 200 neighborhoods would be a tangle, so visitors pick one and see its share everywhere else. |
| How slow is my bus? | Route lines by speed + hour slider | The two directions sit side by side, since one is often slower. Slow stands out; fast recedes. |
| Where do people get hurt on our streets? | Heatmap that resolves to individual crashes | Pattern from afar, individual events up close. |
| Where are all the Citi Bikes? | Live gauges, moving dots, flow lines | The only live layer, labeled with the time of its last update. A real day of rides in motion shows the rush hours better than any total could, and one station's flows bring it down to a block. |
| How is my street shared? | Lines drawn at true width, colored by one measure at a time | Up close, each street and its sidewalks are drawn as wide as they really are, so the split between roadway and sidewalk is seen, not read. One measure at a time keeps the colors simple: width, sidewalks, bike lanes, or bus lanes. Sidewalk widths were measured for the site from the City's traced outlines. |
| How old is that bridge, and is it free? | Lines and dots, colored by one of three facts | Sixty-odd crossings people know by name are lines, and some 1,400 small road bridges are dots, so the famous ones are not lost. Tunnels are dashed. Tolls compare the cost of going there and back, because the Port Authority charges one way and the MTA both ways. Its rates change on January 3, 2027, so the map picks them by date. |
| How tall is the city? | 3D extrusion | Height is the data, so the third dimension is justified. |
| What was here before the grid? | Historic map overlay + fade slider | A then-and-now comparison works best when both are in one place: fading the old map lets the eye find today’s streets in it, so the grid’s erasure of farms, roads, and hills is seen, not told. |
| How did the city grow? | Timelapse of half-block squares, new ones in a contrasting color, with train lines, shoreline, borders, and events | Change is easiest to see as motion, but motion alone is hard to remember. Each stage has a name, a color, and a short text, and the slider can stop anywhere. Squares are drawn from one small grid, so 220,000 of them recolor in a few milliseconds. |
| When was my block built? | Hexagon grid that resolves to single buildings + time slider + histogram | Equal-size cells remove the bias of uneven boundaries from afar. Up close, the question is about one building, so each gets its own outline and year. |
| What can be built on my block? | Category map or stepped shading + address lookup | Zoning codes are hard to read, so color gives the use, stripes mean two uses, and the lookup turns the size limit into square feet. |
| Why is there scaffolding here? | Dots by reason, or by time up + address lookup | The question is about one building, so the answer names the likeliest reason and says how sure it is. Gray marks sheds the records can’t explain. A second view swaps reasons for time, because “how long?” is the next thing people ask. |
| How much energy does that building use? | Sized dots, then building outlines + address lookup | Dot size shows total energy and color shows use for each square foot, so big and wasteful aren’t confused. Grades get their own view, colored from blue to red. The lookup compares a building only with its own kind, because a hospital will always use more than a warehouse. |
| Is there lead in my pipes or water? | Hexagons that resolve to buildings + ZIP code shares for tap water + address lookup | "Unknown" gets a strong color of its own, because a gap in the records is a finding too. The answer says how the City knows. |
| What do neighbors complain about? | Diverging choropleth (vs. city average) | "Twice the city rate" is easier to grasp than "41.3 per 1,000". |
| Are there rats on my block? | Hexagons by share of visits, resolving to one dot per property | A count would mostly show where inspectors go, so the far view uses a share and hides cells with few visits. Up close, the question is about one property and its latest visit. |
| Where can I find a restroom? | Dots + "nearest to me" lookup | A task, not a pattern, so the answer leads with the closest place and its hours. |
| Which schools are near me? | Colored shapes | Two facts matter about each school, so each gets its own channel: color for who runs it, shape for its grades. Charter schools get their own color because they are public but run on their own, and people often disagree about which side they belong on. |
| Can I walk to a grocery store? | Dots over shaded areas | A food desert depends on the distance you choose, so the map lets you switch between the national half mile and a five-minute quarter mile and watch the shading grow. Smaller stores stay on the map in gray, because they are where many people do shop. |
| How close is my library? | Dots colored by system over shaded areas | Few people know the city has three library systems, so color carries that surprise. The shading uses the same half mile as the grocery map, so the two can be compared. Research libraries are drawn hollow and left out of distances, because their books are read on site. Bookstores can be switched on in plain ink, smaller than the libraries, so the contrast (two mapped in the Bronx) shows without crowding the main story. |
| How polluted is my neighborhood? | One medium at a time: air squares, site dots, water fills, Superfund outlines + address lookup | Air, ground, and water pollution are different risks with different units, so they are never blended into one score. Air uses one amber ramp per pollutant with the trend since 2009 as the chart, because the biggest story is how much cleaner it has become. Sites are colored by how far their cleanup has come, with the State's worst drawn larger. Water is colored by what it is meant to be fit for, since nearly all of it is officially impaired. The caveats say plainly that being near a listed site is not the same as being at risk. |
| Where does my trash go? | District fills with lines to the first stop, then a regional flow map + address lookup | It is a journey, so it is told in two legs at two scales. Color answers the question people care about, burned or buried, instead of naming nine stations. Picking a place shows only its own routes. |
| Where does the city go out at night? | Dots by kind of license; circles by hour with a play button; circles for complaints | A license shows where you could go, and riders show where people were. Color marks how long a station’s night lasts, so size alone can change with the hour. |
| What do homes sell for here? | Neighborhood shades that resolve to buildings + lines over time | One price hides a lot, so the same map can show change after inflation or years of local income. Kinds of home are never averaged without saying so. |
| Who is my street named for? | Dots and lines that name themselves when close, with stories + name search | The story is the point, so every dot opens to a biography. Colored by who is honored, the map shows at a glance how few are women. |
| Is my building a landmark? | District shapes that resolve to buildings + address lookup | Unprotected buildings stay visible in gray, so a clear “no” is as easy to get as a “yes.” |
| Where do parking tickets get written? | Hexagons that resolve to blocks, with hours by kind | Tickets happen on a block face, so close up the street itself takes the color. Steps follow each kind of ticket, or rare kinds would look empty. |
| Who comes when I call 911? | Station dots over service areas, or a precinct choropleth of response times + address lookup | The question is personal, so the answer names the precinct and fire company that cover your spot, with distances. Areas switch between police precincts and fire company areas, one at a time so lines never tangle. Response times use the median, shown by precinct because that is how the Fire Department tags its calls, with too-few-calls areas left gray instead of guessed. Hospitals are larger dots on top; those with no emergency room are hollow, since they are hospitals but not where an ambulance goes. Areas are drawn in neutral gray, so every color on the map belongs to a station or a time. The three services measure their times differently, so each has a scale of its own, and an hourly chart shows when help is slower. |
| Where do my power, gas, steam, and water come from? | Points where it is made + lines that carry it, one color per system, with a switch to see one alone | All four together show how they lean on each other: most power and steam starts as gas. Alone, each can add its own context. Steam mains are not published, so the buildings that report using steam stand in for them. |
| What art and movies were made here? | Points in six kinds, with rings for art inside stations and larger ringed dots for the few best-known places | Small dots show where art is common, large ones what is famous. Names appear on zooming in. Picking one kind in the key clears the rest away. |
| Where are the city’s most praised places to eat? | Dots by number of lists, or by rank within one list, with a menu | Lists measure different things, so they are never blended into a score. The overview shows only how many lists agree. The quiz compares two lists to show that “best” depends on who is judging. |
| What grades did my local restaurants get? | A dot for each restaurant, by grade or cuisine, with search by name | Grades wear the colors of the cards in restaurant windows. Nine in ten are an A, so B’s and C’s are drawn on top to be found. No chart ranks cuisines by grade, since what a kitchen handles affects its score. |
| Where can I see a show? | Dots in seven kinds, with ringed dots for Broadway and open rings for arenas and outdoor stages + nearest-venue lookup | Related kinds share a color and differ by mark, so four colors carry seven kinds. The quiz takes on a common mix-up: most Broadway theaters are not on Broadway. |
| Which museums are near me? | Dots colored by kind, filterable + nearest-museum lookup | Color answers what a museum is about; size marks the City-supported institutions, which explains why big museums sit in every borough. The chart is per resident, because a raw count only says Manhattan. |
| Who decides what happens here? | Overlapping districts + address lookup | One layer at a time keeps the map readable; the answer lists all five at once. Names disappear when a term ends, so the map cannot go quietly out of date. |
| How did my neighborhood vote? | Choropleth of about 4,000 election districts | Districts are small enough to show real neighborhood patterns. Who led uses party hues with lightness for the margin, not a winner-take-all fill, so a close district looks close. Change compares races only across redrawn lines by spreading old votes over homes. Ballot proposals use the same map, Yes in green and No in amber, with what each would do written above the key and the share who left it blank in the answer. |

### From the Streets Plan

The report has 13 map pictures. They became seven maps, so each answers one question.

| | Question | Form | Why this form |
|---|---|---|---|
| **1** | Which streets are the most dangerous? | Lines, dots, and shaded areas | The plan ranks streets, corners, and areas separately. One map with a switch keeps them comparable. |
| **2** | Where will buses get faster? | Network map in three colors | Corridors with several projects are shown once, by the furthest along, to avoid striped lines. |
| **3** | Where are the gaps in the bike network? | Network map | The gaps are the story, so first-in-line gaps are the thickest lines. |
| **4** | Where do schools lack a place to play? | Choropleth with a dot pattern on top | A pattern lets two area measures overlap without mixing colors. |
| **5** | Where do delivery trucks go? | Lines, areas, and points | A switch separates where trucks go from ways to shift trips. |
| **6** | Which neighborhoods come first? | Choropleth with a menu | Seven of the report's maps share one shape, so they share one map. |
| **7** | Where do all the priorities meet? | Choropleth with graded lines | Width, not color, shows how many street needs overlap. |

How they were made: each picture was lined up with the City's shoreline, read by color, and matched to
street centerlines. The match rates are in `data/summary.json` under `plan.fit`. The shading has no
printed numbers, so classes are ranks, not amounts.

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
| Which buildings emit the most carbon? | 3D buildings colored by emissions | Local Law 84 / 97 | Medium |
| How good is the air? | Surface with uncertainty shown as texture | NYCCAS | Medium |
| Is my restaurant clean? | Filterable points | DOHMH inspections | Small |
| What does the city sound like by hour? | 24 small-multiple maps | 311 noise timestamps | Small |
| Where are the food-scrap bins and drinking fountains? | "Nearest to me" finder | Several NYC Open Data sets | Small |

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
