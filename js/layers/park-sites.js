// Facts about the national and state parks on the map “Can I walk to a park?”
// What each unit protects, and the year it was made a national site. Written from the Park Service's own pages for each site.
export const UNITS = {
  STLI: { since: 1924, about: 'The statue, given by France and unveiled in 1886, and Ellis Island, where about 12 million immigrants entered the country between 1892 and 1954.' },
  GATE: { since: 1972, about: 'Beaches, salt marshes, and old forts around the entrance to the harbor: Jamaica Bay and its wildlife refuge, the Rockaway beaches, Floyd Bennett Field, and shoreline on Staten Island.' },
  GOIS: { since: 2001, about: 'Two forts built to guard the harbor, Fort Jay and Castle Williams, on the island an Army and Coast Guard base for nearly two centuries.' },
  CACL: { since: 1946, about: 'A fort built before the War of 1812 at the tip of Manhattan, later a concert hall and the country’s first immigration station. Ferries to the Statue of Liberty leave from here.' },
  FEHA: { since: 1939, about: 'Where George Washington took the oath as the first president in 1789. The building standing now opened as the Custom House in 1842.' },
  AFBG: { since: 2006, about: 'Burial ground of an estimated 15,000 free and enslaved Africans in colonial New York, found during construction in 1991.' },
  STON: { since: 2016, about: 'The Stonewall Inn and Christopher Park, where the 1969 uprising helped start the modern movement for LGBTQ rights. The first national monument to it.' },
  THRB: { since: 1962, about: 'A rebuilt version of the house where Theodore Roosevelt was born in 1858, with rooms furnished as in his childhood.' },
  HAGR: { since: 1962, about: 'Alexander Hamilton’s country house, moved twice: since 2008 at the edge of St. Nicholas Park. The Park Service still holds the empty lot on Convent Avenue where it stood from 1889.' },
  GEGR: { since: 1958, about: 'Grant’s Tomb, where Ulysses S. Grant and Julia Dent Grant are buried: the largest mausoleum in North America, dedicated in 1897.' },
};
// New York State's parks in the city, written from the state parks office's page for each.
export const STATE = {
  'roberto-clemente': 'The first state park in the city, on the Harlem River in Morris Heights. Named for the baseball player after his death in 1972.',
  'denny-farrell-riverbank': 'Pools, a skating rink, and playing fields built on the roof of a sewage treatment plant on the Hudson in Harlem. Opened in 1993.',
  'gantry-plaza': 'The Long Island City waterfront, named for the restored gantries that once loaded railroad cars onto barges.',
  'marsha-p-johnson': 'Williamsburg waterfront on an old rail terminal. Renamed in 2020 for the transgender rights activist.',
  'franklin-d-roosevelt-four-freedoms': 'Louis Kahn’s memorial to Franklin D. Roosevelt at the southern tip of Roosevelt Island, finished in 2012.',
  'bayswater': 'A small park on Jamaica Bay in Far Rockaway, mostly left as marsh and woods for birds.',
  'clay-pit-ponds': 'Woods, ponds, and wetlands on land once dug for clay, in southwestern Staten Island. The city’s only state park preserve.',
  'shirley-chisholm': 'Opened in 2019 on two capped landfills beside Jamaica Bay, and named for the Brooklyn congresswoman. The largest state park in the city.',
  'hudson-river-park': 'Four miles of piers and waterfront along the Hudson, from Battery Park City to 59th Street. Run by the Hudson River Park Trust, a partnership of the state and the City.',
};
export const site = u => u.agency === 'state' ? u.url : `https://www.nps.gov/${u.code.toLowerCase()}/`;
export const short = name => name.replace(/ National .*$| State Park.*$/, '').replace('General Grant', 'Grant’s Tomb').replace('Franklin D. Roosevelt Four Freedoms', 'Four Freedoms');
/** One or two sentences on what a site is. */
export const about = u => u.agency === 'state' ? STATE[u.code] || u.type : UNITS[u.code] ? `${UNITS[u.code].about} Made a national site in ${UNITS[u.code].since}.` : u.type;
