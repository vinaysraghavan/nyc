// A collection: one card on the home page that opens its own page of goals, maps, and figures.
import danger from './danger.js';
import buses from './buses.js';
import cycling from './cycling.js';
import schools from './schools.js';
import freight from './freight.js';
import priority from './priority.js';
import overlap from './overlap.js';

export const maps = [danger, buses, cycling, schools, freight, priority, overlap];
export default {
  id: 'streets-plan', name: 'The Streets Plan', color: '#b0185a', facts: 'plan_facts',
  title: 'The City’s plan for its streets, 2027 to 2031',
  card: 'Seven maps and every key figure from the City’s new five-year plan.',
  intro: 'Every five years the City must say how it will change its streets. The newest plan came out in December 2026. Here is what it promises, and where.',
  source: { name: 'NYC Streets Plan 2027–2031, NYC DOT', url: 'https://www.nyc.gov/html/dot/downloads/pdf/nyc-streets-plan.pdf' },
};
