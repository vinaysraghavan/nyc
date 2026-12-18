// Every neighborhood measure the site knows. Add one here (and to scripts/build.py) and it
// appears on the neighborhood map, and optionally in profiles.
import { fmt } from './util.js';
const ACS = { name: 'American Community Survey, 5-year estimates, via Census Reporter', url: 'https://censusreporter.org/' };
const TREES = { name: 'Forestry Tree Points, NYC Parks', url: 'https://data.cityofnewyork.us/d/hn5i-inap' };
const GROCERY = { name: 'Retail Food Stores, NYS Agriculture and Markets, with PLUTO homes', url: 'https://data.ny.gov/d/9a8c-vfzj' };
const WORK = 'Out of all workers, including those who work from home.';
// In groups, for the menu. Within a group, the order is the order of the menu.
export const metrics = [
  { id: 'income', group: 'Money and housing', label: 'Household income', long: 'Median household income', fmt: fmt.usd, tick: fmt.usdShort, strip: true, src: ACS, note: 'Half of households earn more than this, half less.' },
  { id: 'poverty', group: 'Money and housing', label: 'Poverty', long: 'Residents below the poverty line', fmt: fmt.pct, tick: fmt.pct, strip: true, src: ACS, note: 'The federal poverty line is the same everywhere in the country, so it does not allow for New York’s high costs.' },
  { id: 'burden', group: 'Money and housing', label: 'Rent burden', long: 'Renters paying 30% or more of income on rent', fmt: fmt.pct, tick: fmt.pct, strip: true, src: ACS, note: 'Housing agencies call 30% or more “rent burdened”.' },
  { id: 'owners', group: 'Money and housing', label: 'Homeowners', long: 'Homes lived in by their owners', fmt: fmt.pct, tick: fmt.pct, src: ACS, note: 'Includes co-op and condo owners.' },
  { id: 'crowded', group: 'Money and housing', label: 'Crowded homes', long: 'Homes with more than one person per room', fmt: fmt.pct, tick: fmt.pct, src: ACS, note: 'Rooms include kitchens and living rooms, but not bathrooms or hallways.' },
  { id: 'offline', group: 'Money and housing', label: 'No home internet', long: 'Households with no internet subscription', fmt: fmt.pct, tick: fmt.pct, src: ACS, note: 'Some get online without paying for it, such as on free public Wi-Fi.' },
  { id: 'density', group: 'People', label: 'Population density', long: 'Residents per square mile', fmt: fmt.int, tick: fmt.short, strip: true, src: ACS, note: 'Counts where people live, not where they work or visit.' },
  { id: 'foreign', group: 'People', label: 'Born abroad', long: 'Residents born outside the United States', fmt: fmt.pct, tick: fmt.pct, src: ACS, note: 'People born in Puerto Rico, or abroad to American parents, count as born in the United States.' },
  { id: 'english', group: 'People', label: 'Limited English', long: 'Households where no one over 13 speaks English very well', fmt: fmt.pct, tick: fmt.pct, src: ACS, note: 'The Census Bureau’s “limited English speaking household”. Everyone in it may speak another language fluently.' },
  { id: 'children', group: 'People', label: 'Children', long: 'Residents under 18', fmt: fmt.pct, tick: fmt.pct, src: ACS, note: 'Share of all residents.' },
  { id: 'seniors', group: 'People', label: 'Older adults', long: 'Residents 65 and older', fmt: fmt.pct, tick: fmt.pct, src: ACS, note: 'Share of all residents.' },
  { id: 'college', group: 'People', label: 'College degrees', long: 'Adults 25+ with a bachelor’s degree', fmt: fmt.pct, tick: fmt.pct, src: ACS, note: 'Bachelor’s degree or higher.' },
  { id: 'nocar', group: 'Getting around', label: 'Homes without a car', long: 'Households with no car', fmt: fmt.pct, tick: fmt.pct, strip: true, src: ACS, note: 'Some households choose not to own a car; others cannot afford one.' },
  { id: 'transit', group: 'Getting around', label: 'Transit commuters', long: 'Workers who commute by public transit', fmt: fmt.pct, tick: fmt.pct, strip: true, src: ACS, note: WORK },
  { id: 'walkbike', group: 'Getting around', label: 'Walk or bike to work', long: 'Workers who walk or bike to work', fmt: fmt.pct, tick: fmt.pct, src: ACS, note: WORK },
  { id: 'home', group: 'Getting around', label: 'Work from home', long: 'Workers who work from home', fmt: fmt.pct, tick: fmt.pct, src: ACS, note: 'Most days, in the week before the survey.' },
  { id: 'longtrip', group: 'Getting around', label: 'Hour-long commutes', long: 'Commuters who travel an hour or more to work', fmt: fmt.pct, tick: fmt.pct, src: ACS, note: 'Each way. Out of people who travel to work, not those who work from home.' },
  { id: 'trees', group: 'Surroundings', label: 'Trees', long: 'City-managed trees per square mile', fmt: fmt.int, tick: fmt.short, strip: true, src: TREES, note: 'Mostly street trees. Forests inside parks and trees on private land are not counted.' },
  { id: 'grocery', group: 'Surroundings', label: 'Grocery stores nearby', long: 'Homes within a quarter mile of a full-size grocery store', fmt: fmt.pct, tick: fmt.pct, strip: true, src: GROCERY, note: 'In a straight line. Full-size stores are counted as on the grocery map.' },
];
export const metric = id => metrics.find(m => m.id === id) || metrics[0];
export { ACS, TREES };
