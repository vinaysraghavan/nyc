// The registry. To add a map: write a module beside this one and list it here.
// See docs/ADDING_A_MAP.md for the contract.
import neighborhoods from './neighborhoods.js';
import people from './people.js';
import enclaves from './enclaves.js';
import birds from './birds.js';
import streetTrees from './street-trees.js';
import parks from './parks.js';
import heat from './heat.js';
import flooding from './flooding.js';
import pulse from './pulse.js';
import trips from './trips.js';
import jobs from './jobs.js';
import crashes from './crashes.js';
import bikes from './bikes.js';
import skyline from './skyline.js';
import growth from './growth.js';
import age from './age.js';
import randel from './randel.js';
import sheds from './sheds.js';
import energy from './energy.js';
import sun from './sun.js';
import upkeep from './upkeep.js';
import trash from './trash.js';
import dogs from './dogs.js';
import honors from './honors.js';
import landmarks from './landmarks.js';
import tickets from './tickets.js';
import sales from './sales.js';
import night from './night.js';
import zoning from './zoning.js';
import complaints from './complaints.js';
import rats from './rats.js';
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
export const layers = [neighborhoods, people, enclaves, sales, affordable, upkeep, housing, dogs, streetTrees, parks, birds, waterfront, land, pollution, flooding, heat, sun, pulse, trips, jobs, busSpeed, crashes, bikes, streets, tickets, bridges, skyline, growth, age, landmarks, randel, zoning, sheds, energy, lead, venues, night, restaurants, inspections, museums, art, honors, libraries, complaints, trash, rats, restrooms, schoolFinder, groceries, utilities, safety, represent, votes, ...planMaps];

/** Other words people might type for a map, when its question and one-line description don't use them. */
const words = {
  sales: 'home sale price house apartment condo co-op coop real estate buy cost median market', night: 'nightlife bar club lounge drink liquor license late noise party dancing evening',
  honors: 'honorary street sign co-naming conaming history memorial biography corner way place women 9/11 september 11', landmarks: 'landmark historic district preservation lpc architecture architect style history old brownstone', tickets: 'parking ticket fine violation street cleaning alternate side hydrant meter double parked car summons',
  trash: 'garbage waste refuse landfill dump incinerator recycling compost sanitation dsny plastic paper transfer station bin', dogs: 'dog puppy pet pets breed poodle labrador pit bull shih tzu names luna license dog run animals',
  flooding: 'hurricane evacuate evacuation zone storm surge water stormwater street basement sewer rainfall climate ida sandy', jobs: 'jobs employment office industry commute commuting business economy', rats: 'rodent mice vermin pest garbage inspection',
  neighborhoods: 'income poverty rent race education commute language statistics census', people: 'race ethnicity age children seniors population density demographics census',
  enclaves: 'immigrants chinatown language ancestry', affordable: 'nycha projects rent low income lottery', housing: 'construction development apartments', 'street-trees': 'nature shade species',
  parks: 'playground green space nature', birds: 'nature wildlife', waterfront: 'ferry beach swimming kayak fishing', land: 'elevation hills geology rock soil topography watershed flood', pollution: 'air quality toxic pm2.5 asthma',
  sun: 'sunlight sunshine daylight shade shadows dark bright solar garden height', upkeep: 'landlord owner violations hpd apartment repairs mold heat hot water pests roaches mice lead tenant rent complaints maintenance',
  energy: 'electricity gas efficiency grade letter sign climate emissions carbon local law 97 84 33 benchmarking green',
  sheds: 'scaffold sidewalk shed construction facade local law 11 repair building permit',
  heat: 'temperature summer climate cool shade air conditioning trees weather', pulse: 'ridership rush hour', trips: 'mta train commute accessible elevator wheelchair', 'bus-speed': 'mta transit', crashes: 'traffic accidents pedestrian cyclist injuries deaths',
  bikes: 'citi bike share bicycle ebike dock ride cycling', streets: 'sidewalk width bus bike lanes', bridges: 'toll tunnel crossing', skyline: 'height skyscraper tallest', growth: 'history timeline subway landfill', age: 'history year old buildings',
  randel: 'history farm mannahatta grid', zoning: 'land use far height rules', lead: 'water pipes drinking health tap faucet lead test', venues: 'theater broadway music concert comedy dance', restaurants: 'food michelin best eat dining', inspections: 'outdoor dining sidewalk cafe patio outside tables roadway food health grade dining rats mice',
  museums: 'art history science', art: 'movie film tv photo sculpture', libraries: 'books bookstore reading', complaints: '311 noise rats heat parking', restrooms: 'bathroom toilet drinking water fountain bottle', 'school-finder': 'education college university kindergarten',
  groceries: 'food supermarket farmers market desert', utilities: 'electricity water gas steam energy power', safety: 'police fire ambulance hospital precinct emergency response time ems crime', represent: 'council senator assembly mayor politician community board', votes: 'election president mayor ballot results politics',
};
const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Maps about what someone typed. Every word must begin a word that describes the map; matches in the question come first. */
export function findMaps(text, most = 3) {
  const asked = plain(text).split(/[^a-z0-9.]+/).filter(Boolean), begins = (s, w) => ` ${plain(s).replace(/[^a-z0-9.]+/g, ' ')}`.includes(` ${w}`);
  if (!asked.length) return [];
  return layers.filter(l => asked.every(w => begins(`${l.question} ${l.form} ${words[l.id] || ''}`, w)))
    .map(l => [asked.every(w => begins(l.question, w)) ? 0 : 1, l]).sort((a, b) => a[0] - b[0]).slice(0, most).map(x => x[1]);
}
