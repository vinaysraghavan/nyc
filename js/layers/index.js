// The registry. To add a map: write a module beside this one and list it here.
// See docs/ADDING_A_MAP.md for the contract.
import neighborhoods from './neighborhoods.js';
import people from './people.js';
import enclaves from './enclaves.js';
import birds from './birds.js';
import streetTrees from './street-trees.js';
import parks from './parks.js';
import evacuation from './evacuation.js';
import pulse from './pulse.js';
import trips from './trips.js';
import crashes from './crashes.js';
import bikes from './bikes.js';
import skyline from './skyline.js';
import growth from './growth.js';
import age from './age.js';
import randel from './randel.js';
import zoning from './zoning.js';
import complaints from './complaints.js';
import lead from './lead.js';
import affordable from './affordable.js';
import housing from './housing.js';
import busSpeed from './bus-speed.js';
import restrooms from './restrooms.js';
import schoolFinder from './school-finder.js';
import groceries from './groceries.js';
import libraries from './libraries.js';
import votes from './votes.js';
import safety from './safety.js';
import pollution from './pollution.js';
import museums from './museums.js';
import utilities from './utilities.js';
import art from './art.js';
import venues from './venues.js';
import restaurants from './restaurants.js';
import streets from './streets.js';
import represent from './represent.js';
import land from './land.js';
import inspections from './inspections.js';
import bridges from './bridges.js';
import waterfront from './waterfront.js';
import streetsPlan, { maps as planMaps } from './streets-plan/index.js';

export const topics = [
  { id: 'people', name: 'People and homes', color: '#1f6fcc' },
  { id: 'environment', name: 'Nature and climate', color: '#00785a' },
  { id: 'moving', name: 'Getting around', color: '#c94f12' },
  { id: 'buildings', name: 'Buildings', color: '#8a3fb0' },
  { id: 'arts', name: 'Arts and culture', color: '#b3286a' },
  { id: 'services', name: 'City services', color: '#5c6066' },
];
/** Groups of maps from one source. Each is a single card on the home page with a page of its own. */
export const collections = [streetsPlan];
export const layers = [neighborhoods, people, enclaves, affordable, housing, streetTrees, parks, birds, waterfront, land, pollution, evacuation, pulse, trips, busSpeed, crashes, bikes, streets, bridges, skyline, growth, age, randel, zoning, lead, venues, restaurants, inspections, museums, art, libraries, complaints, restrooms, schoolFinder, groceries, utilities, safety, represent, votes, ...planMaps];
