// The registry. To add a map: write a module beside this one and list it here.
// See docs/ADDING_A_MAP.md for the contract.
import neighborhoods from './neighborhoods.js';
import people from './people.js';
import cartogram from './cartogram.js';
import trees from './trees.js';
import streetTrees from './street-trees.js';
import parks from './parks.js';
import evacuation from './evacuation.js';
import pulse from './pulse.js';
import trips from './trips.js';
import access from './access.js';
import crashes from './crashes.js';
import bikes from './bikes.js';
import skyline from './skyline.js';
import age from './age.js';
import zoning from './zoning.js';
import complaints from './complaints.js';
import streetsPlan, { maps as planMaps } from './streets-plan/index.js';

export const topics = [
  { id: 'people', name: 'People and homes', color: '#1f6fcc' },
  { id: 'environment', name: 'Nature and climate', color: '#00785a' },
  { id: 'moving', name: 'Getting around', color: '#c94f12' },
  { id: 'buildings', name: 'Buildings', color: '#8a3fb0' },
  { id: 'services', name: 'City services', color: '#5c6066' },
];
/** Groups of maps from one source. Each is a single card on the home page with a page of its own. */
export const collections = [streetsPlan];
export const layers = [neighborhoods, people, cartogram, trees, streetTrees, parks, evacuation, pulse, trips, access, crashes, bikes, skyline, age, zoning, complaints, ...planMaps];
