// One small line drawing per map, shown in its colored circle in place of a letter.
// Drawn on a 24-unit grid with a 2-unit round stroke, so they read as one family at 28 pixels.
import { h } from './util.js';

const P = d => ['path', { d }], C = (cx, cy, r) => ['circle', { cx, cy, r }], R = (x, y, width, height, rx = 0) => ['rect', { x, y, width, height, rx }];

export const icons = {
  compare: [P('M5 20v-7M12 20V5M19 20v-10M3 20h18')],                                          // bars of different heights
  people: [C(9, 8, 3.2), P('M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6'), C(17, 9, 2.4), P('M16.5 14.1A5 5 0 0 1 21.5 19')],
  tree: [C(12, 9, 6), P('M12 15v7M9 22h6')],
  park: [C(8, 10, 3.6), P('M8 13.6V20'), C(16, 8, 3.6), P('M16 11.6V20M3 20h18')],
  mountain: [P('M2 20 9 8l4 6 3-4 6 10Z')],
  clock: [C(12, 12, 9), P('M12 7v5l3.5 2')],
  flow: [C(5.5, 18.5, 2.2), P('M7.3 17C10 10.5 14 7 20 6M16 3.5 20 6l-2.6 3.8')],
  bus: [R(5, 3, 14, 15, 3), P('M5 11h14M7.5 18v3M16.5 18v3'), C(8.5, 14.5, .6), C(15.5, 14.5, .6)],
  warning: [P('M12 3.5 21.5 20h-19ZM12 10v4.5M12 17.4v.1')],
  bike: [C(6, 16, 3.6), C(18, 16, 3.6), P('M6 16l4-7h5l3 7M10 9l3 7M13.5 6h3')],
  road: [P('M8.5 3 5 21M15.5 3 19 21M12 4v2.5M12 10.5v3M12 17.5v3')],
  buildings: [P('M3 21V10h5v11M8 21V4h8v17M16 21v-8h5v8M2 21h20M11 8h2M11 12h2M11 16h2')],
  growth: [P('M3 21h18M5 21v-4h3.5v4M10.2 21v-7.5h3.5V21M15.5 21V10H19v11M3.5 12.5 8 8l3 2.5 6.5-6.5M13.5 4h4v4')],
  calendar: [R(3, 5, 18, 16, 2), P('M3 10h18M8 3v4M16 3v4')],
  blocks: [R(3.5, 3.5, 7, 7, 1), R(13.5, 3.5, 7, 7, 1), R(3.5, 13.5, 7, 7, 1), R(13.5, 13.5, 7, 7, 1)],
  bird: [P('M3 19c5 .5 13 0 14.5-8.5L21 8.8l-3.3-1.4A4 4 0 0 0 10 8.5C9.5 12 6.5 15 3 19Z'), P('M8.5 13.5c2.5 1 5 .3 6-2M10 19v2.5M13 18v3.5'), C(14.3, 8, .5)],
  'house-key': [P('M3 11.5 12 4l9 7.5M5.5 10v10h13V10'), C(10, 14, 1.8), P('M11.8 14H16M15 14v2')],
  'house-plus': [P('M3 11.5 12 4l9 7.5M5.5 10v10h13V10M12 12.5v5M9.5 15h5')],
  drop: [P('M12 3c3.2 4.6 6 8 6 11.2a6 6 0 0 1-12 0C6 11 8.8 7.6 12 3Z')],
  speech: [P('M4 5h16v11H10l-5 4v-4H4Z')],
  restroom: [C(6.5, 5.5, 2), R(4.5, 10, 4, 10, 2), P('M12 3v18'), C(17.5, 5.5, 2), P('M17.5 10l-3.5 8h7Z')],
  cap: [P('M2 9l10-5 10 5-10 5ZM6 11v5c3 2.5 9 2.5 12 0v-5M22 9v6')],
  cart: [P('M2.5 4h2.6l2.3 11h10.7l2-8H6.2'), C(9, 19, 1.4), C(17, 19, 1.4)],
  smoke: [P('M3 21V12l5 3v-3l5 3V8h4v13ZM2 21h20M15 5.5a2 2 0 0 1 3-1.7A2.5 2.5 0 0 1 22 5'), C(13.2, 4.2, 1.2)],   // a factory with smoke drifting from its stack
  palette: [P('M12 3.5a8.5 8.5 0 1 0 0 17c1.4 0 2-.9 2-1.9 0-1.6-1.2-2.1-.4-3.3.7-1 1.9-.8 3.2-.8 2.3 0 3.7-1.3 3.7-3.5C20.5 6.7 16.7 3.5 12 3.5Z'), C(8, 11, .6), C(11, 7.5, .6), C(15.5, 8.5, .6)],   // a painter's palette
  plug: [P('M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0ZM12 17v4')],   // an electric plug
  scroll: [P('M6 4h11a3 3 0 0 1 0 6H8'), P('M6 4a3 3 0 0 0 0 6v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V10'), P('M10 14h6M10 17h4')],   // an old rolled map
  frame: [R(3, 4, 18, 16, 1.5), P('M3 16l5-5 4 4 3-3 6 6'), C(15.5, 8.5, 1.5)],   // a framed picture
  bridge: [P('M2 17h20M6.5 20V5M17.5 20V5M6.5 6c2.5 8 8.5 8 11 0M2 13c2.2-1.2 3.6-3.7 4.5-7M22 13c-2.2-1.2-3.6-3.7-4.5-7')],
  anchor: [C(12, 5, 2.4), P('M12 7.4V21M8 11h8M4 13c0 5 3.5 8 8 8s8-3 8-8')],
  sun: [C(12, 12, 4), P('M12 2.5v2.5M12 19v2.5M2.5 12h2.5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M18.7 5.3l-1.8 1.8M7.1 16.9l-1.8 1.8')],
  rain: [P('M7 14a4 4 0 0 1-.4-8A5.5 5.5 0 0 1 17 6.6 3.8 3.8 0 0 1 17 14Z'), P('M8 17.5l-1 3M12.5 17.5l-1 3M17 17.5l-1 3')],   // a cloud with rain falling
  case: [R(3, 7.5, 18, 12.5, 2), P('M8.5 7.5V5a1.5 1.5 0 0 1 1.5-1.5h4A1.5 1.5 0 0 1 15.5 5v2.5M3 13h18M12 11.8v2.4')],                  // a briefcase
  gauge: [P('M4.5 18.5a9 9 0 1 1 15 0M12 14l4-5.5'), C(12, 14.5, 1.4)],                      // a dial with its needle
  bin: [P('M4 7h16M9 7V4h6v3M6 7l1.2 13h9.6L18 7M10 11v5M14 11v5')],
  sign: [P('M12 21V3M5 5h12l3 2.5L17 10H5zM9 21h6')],
  column: [P('M3 9l9-6 9 6zM5 20h14M3 21h18M7 9v11M12 9v11M17 9v11')],
  ticket: [P('M4 6h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4zM14 6v2M14 11v2M14 16v2')],
  tag: [P('M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z'), C(7.5,7.5,1.5)],
  glass: [P('M4 4h16l-8 9zM12 13v7M8 20h8M7 7.5h10')],
  paw: [C(6, 11, 1.7), C(10, 6.5, 1.8), C(14.5, 6.5, 1.8), C(18.3, 11, 1.7), P('M12.2 11.5c2.6 0 5 3.2 5 5.4 0 1.7-1.3 2.6-2.8 2.4-1.5-.2-2.9-.2-4.4 0-1.5.2-2.8-.7-2.8-2.4 0-2.2 2.4-5.4 5-5.4Z')],
  shadow: [P('M4 13V7l4-3.5L12 7v6ZM12 13l9 7.5H11L4 13'), C(19, 5, 2)],                      // a house, its shadow, and the sun
  wrench: [P('M14.5 6.5a4.5 4.5 0 0 1 5.6-1.2L17 8.4l.6 2 2 .6 1.2-1.2a4.6 4.6 0 0 1-6.4 4.4L8 20.5a2.1 2.1 0 0 1-3-3L11.3 11a4.6 4.6 0 0 1 3.2-4.5Z')],
  scaffold: [P('M3 5h18v4H3ZM5 9v12M12 9v12M19 9v12M5 20l7-9M12 20l7-9')],                      // a shed's roof on braced posts
  rat: [P('M21.5 15.5c-1.5-4-4.5-6-8.5-6-5 0-8 3-8 7.5h14.5c1.2 0 2-.5 2-1.5Z'), C(16, 8.5, 2), P('M5 17c-2.5 0-3-1.8-2-3.5s.5-3.5-1-4')],   // a rat with its tail behind it
  siren: [P('M6 18v-6a6 6 0 0 1 12 0v6M4 18h16v3H4ZM12 2v2M4.2 5.2l1.4 1.4M19.8 5.2l-1.4 1.4M12 10v4')],   // an emergency light on its base
  globe: [C(12, 12, 9), P('M3 12h18M12 3c-5 5.5-5 12.5 0 18M12 3c5 5.5 5 12.5 0 18')],                    // a globe
  grade: [P('M5 3h14v18H5Z'), P('M8.8 16.5 12 7.5l3.2 9M9.9 13.5h4.2')],                                       // the grade card in a restaurant's window
  fork: [P('M7 3v18M4 3v5a3 3 0 0 0 6 0V3M17 21V3c-2.5 1.5-3.5 4.5-3.5 7.5V14H17')],                       // a fork and a knife
  music: [C(6.5, 17.5, 3), C(17, 15.5, 3), P('M9.5 17.5V6L20 3.5v12')],                              // two joined notes
  book: [P('M12 6.5C10 5 7 4.5 3 4.5v13.5c4 0 7 .5 9 2 2-1.5 5-2 9-2V4.5c-4 0-7 .5-9 2ZM12 6.5V20')],
  ballot: [P('M3 12h18v9H3Z'), P('M7 12V3h10v9'), P('M9.5 7.5l2 2 3.5-3.5')],
  columns: [P('M3 21h18M4 18h16M6 18v-7M10 18v-7M14 18v-7M18 18v-7M3 10l9-6 9 6Z')],
};

/** The drawing for a map, sized to its circle. */
export const icon = name => h('svg', { viewBox: '0 0 24 24', class: 'icon', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
  icons[name].map(([tag, attrs]) => h(tag, attrs)));
