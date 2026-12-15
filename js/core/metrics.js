// Every neighborhood measure the site knows. Add one here (and to scripts/build.py) and it
// appears in maps A and C, and optionally in profiles.
import { fmt } from './util.js';
const ACS = { name: 'American Community Survey, 5-year estimates, via Census Reporter', url: 'https://censusreporter.org/' };
const TREES = { name: 'Forestry Tree Points, NYC Parks', url: 'https://data.cityofnewyork.us/d/hn5i-inap' };
export const metrics = [
  { id: 'income', label: 'Household income', long: 'Median household income', fmt: fmt.usd, tick: fmt.usdShort, strip: true, src: ACS, note: 'Half of households earn more than this, half less.' },
  { id: 'burden', label: 'Rent burden', long: 'Renters paying 30% or more of income on rent', fmt: fmt.pct, tick: fmt.pct, strip: true, src: ACS, note: 'Housing agencies call 30% or more “rent burdened”.' },
  { id: 'density', label: 'Population density', long: 'Residents per square mile', fmt: fmt.int, tick: fmt.short, strip: true, src: ACS, note: 'Counts where people live, not where they work or visit.' },
  { id: 'nocar', label: 'Homes without a car', long: 'Households with no car', fmt: fmt.pct, tick: fmt.pct, strip: true, src: ACS, note: 'Some households choose not to own a car; others cannot afford one.' },
  { id: 'transit', label: 'Transit commuters', long: 'Workers who commute by public transit', fmt: fmt.pct, tick: fmt.pct, strip: true, src: ACS, note: 'Includes people who work from home in the total.' },
  { id: 'college', label: 'College degrees', long: 'Adults 25+ with a bachelor’s degree', fmt: fmt.pct, tick: fmt.pct, src: ACS, note: 'Bachelor’s degree or higher.' },
  { id: 'trees', label: 'Trees', long: 'City-managed trees per square mile', fmt: fmt.int, tick: fmt.short, strip: true, src: TREES, note: 'Mostly street trees. Forests inside parks and trees on private land are not counted.' },
];
export const metric = id => metrics.find(m => m.id === id) || metrics[0];
export { ACS, TREES };
