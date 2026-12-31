// The walkthrough on the home page: one map at a time, each with one thing to notice and one thing to try.
// A stop borrows its camera and settings from one of the map's own "Places to look", named in `view`.
export const stops = [
  { map: 'neighborhoods', view: 'South Bronx to the Upper East Side', title: 'Two miles, two incomes', text: 'The shade shows what a typical household earns in a year. In Mott Haven it is about $28,500. Across the river on the Upper East Side it is $200,000 or more.', tip: 'Click your own neighborhood to see its profile.' },
  { map: 'people', view: 'East 96th Street, Manhattan', title: 'Who lives on each block', text: 'Each dot stands for a few people, colored by race or ethnicity. Around East 96th Street the mix changes within a few blocks.', tip: 'Zoom in until one dot is one person.' },
  { map: 'heat', view: 'Central Park and its neighbors', title: 'Trees cool the city', text: 'On a clear summer morning, Central Park stands out as much cooler than the blocks around it. That ends quickly at its edges.', tip: 'Point at the park, then at the blocks beside it.' },
  { map: 'pulse', view: 'Flushing in the morning', title: 'The city wakes up', text: 'Each circle is a subway station, and a bigger one means more people going in. It is 8 am on a weekday, and Flushing is at its busiest.', tip: 'Press play to watch the day go by.' },
  { map: 'growth', view: 'Two cities, one river', title: 'How the city grew', text: 'In 1860, New York and Brooklyn were separate cities facing each other across the East River.', tip: 'Drag the slider to see the city spread.' },
  { map: 'art', view: 'Central Park', title: 'Art around the corner', text: 'Statues, from Balto to Alice in Wonderland, share Central Park with scenes from decades of films.', tip: 'Point at a dot to see what happened there.' },
  { map: 'trash', view: 'The end of the line', title: 'Where the trash goes', text: 'More than four in ten tons of the city’s trash end up buried in Virginia. A little goes as far as Alabama.', tip: 'Press “See the numbers” in the panel to get the data as a table.' },
  { map: 'represent', view: 'A Council seat on two shores', title: 'Who decides', text: 'Every address sits in several overlapping districts, from the community board up to Congress.', tip: 'Search for your address to see who represents you.' },
];
