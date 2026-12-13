import type { VenuePalette, VenueProfile } from './types';

/**
 * Catalogue des sites de la saison IBU 2026-2027 (SeasonId 2627).
 *
 * Les 31 evenements du calendrier se deroulent sur 25 sites distincts :
 * Pokljuka recoit quatre rendez-vous (Coupe du monde, Europeens, IBU Cup,
 * Mondiaux para), Ridnaun, Brezno-Osrblie et Martell deux chacun. Chaque site
 * n'existe donc qu'une fois ici, et `venueForEvent` resout les 31 evenements
 * vers leur site.
 *
 * Coordonnees : issues d'OpenStreetMap (requete Nominatim sur le nom du stade).
 * A defaut de stade reference, c'est la coordonnee du village qui est utilisee,
 * et le commentaire de l'entree le precise. Aucune position n'est inventee.
 *
 * Les palettes, l'orientation du pas de tir et la foule sont des choix
 * artistiques documentes, pas des releves : ils pilotent l'ambiance de la
 * scene 3D, rien de plus.
 */

/* ------------------------------------------------------------------ */
/* Identifiants et graines                                             */
/* ------------------------------------------------------------------ */

/** Slug stable : minuscules, sans accent, separateur unique "-". */
function normalizeKey(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * FNV-1a 32 bits : meme chaine -> meme graine, sur toutes les machines.
 * La graine est derivee du slug, donc stable tant que le slug ne change pas.
 */
function hashSeed(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/* ------------------------------------------------------------------ */
/* Donnees brutes (sans la graine, calculee)                           */
/* ------------------------------------------------------------------ */

type VenueSeed = Omit<VenueProfile, 'seed'>;

const VENUE_SEEDS: VenueSeed[] = [
  {
    id: 'munich',
    name: 'Munich',
    country: 'Allemagne',
    nat: 'GER',
    // Olympiapark, Munich (parc olympique).
    lat: 48.169,
    lon: 11.55,
    altitude: 520,
    palette: {
      snow: '#f2f6fa',
      ground: '#6b6f62',
      tree: '#2b4432',
      skyTop: '#3a5f8a',
      skyBottom: '#d8e4ee',
      accent: '#321a80',
    },
    lapLength: 2000,
    climb: 40,
    rangeBearing: 300,
    stands: 5,
    terrain: 'plateau',
    crowd: 0.55,
  },
  {
    id: 'kontiolahti',
    name: 'Kontiolahti',
    country: 'Finlande',
    nat: 'FIN',
    // Kontiolahden ampumahiihtokeskus (stade).
    lat: 62.72,
    lon: 29.815,
    altitude: 124,
    palette: {
      snow: '#e8eef6',
      ground: '#2c3a34',
      tree: '#16302a',
      skyTop: '#1b2b45',
      skyBottom: '#8fa6bd',
      accent: '#2f6fd0',
    },
    lapLength: 3000,
    climb: 78,
    rangeBearing: 60,
    stands: 7,
    terrain: 'nordic',
    crowd: 0.85,
  },
  {
    id: 'hochfilzen',
    name: 'Hochfilzen',
    country: 'Autriche',
    nat: 'AUT',
    // Village de Hochfilzen, Tyrol (le stade est au nord du village).
    lat: 47.47,
    lon: 12.618,
    altitude: 1010,
    palette: {
      snow: '#f2f6fb',
      ground: '#4a5240',
      tree: '#1e3b2c',
      skyTop: '#2a5f9e',
      skyBottom: '#cfe0ee',
      accent: '#c8102e',
    },
    lapLength: 3200,
    climb: 90,
    rangeBearing: 100,
    stands: 8,
    terrain: 'alpine',
    crowd: 0.75,
  },
  {
    id: 'sjusjoen',
    name: 'Sjusjoen',
    country: 'Norvege',
    nat: 'NOR',
    // Sjusjoen skisenter, Ringsaker.
    lat: 61.116,
    lon: 10.741,
    altitude: 729,
    palette: {
      snow: '#e7eef6',
      ground: '#2f3d31',
      tree: '#132a1f',
      skyTop: '#1a2d47',
      skyBottom: '#93aabf',
      accent: '#ba0c2f',
    },
    lapLength: 2900,
    climb: 85,
    rangeBearing: 200,
    stands: 4,
    terrain: 'nordic',
    crowd: 0.5,
  },
  {
    id: 'le-grand-bornand',
    name: 'Le Grand-Bornand',
    country: 'France',
    nat: 'FRA',
    // Stade de biathlon Sylvie-Becaert.
    lat: 45.941,
    lon: 6.432,
    altitude: 928,
    palette: {
      snow: '#f7fafd',
      ground: '#55503f',
      tree: '#20392a',
      skyTop: '#2f6ba8',
      skyBottom: '#d9e8f4',
      accent: '#1d4ed8',
    },
    lapLength: 3000,
    climb: 100,
    rangeBearing: 285,
    stands: 8,
    terrain: 'alpine',
    crowd: 0.82,
  },
  {
    id: 'vuokatti',
    name: 'Vuokatti',
    country: 'Finlande',
    nat: 'FIN',
    // Vuokatin Urheiluopisto, Sotkamo.
    lat: 64.138,
    lon: 28.286,
    // Altitude non fournie par l'API : altitude du village de Vuokatti.
    altitude: 170,
    palette: {
      snow: '#e9f1f9',
      ground: '#33403a',
      tree: '#14302b',
      skyTop: '#193450',
      skyBottom: '#8ea6bd',
      accent: '#0f5ea8',
    },
    lapLength: 2800,
    climb: 65,
    rangeBearing: 30,
    stands: 5,
    terrain: 'nordic',
    crowd: 0.55,
  },
  {
    id: 'obertilliach',
    name: 'Obertilliach',
    country: 'Autriche',
    nat: 'AUT',
    // Village d'Obertilliach, Tyrol oriental (stade en sortie de village).
    lat: 46.71,
    lon: 12.615,
    altitude: 1385,
    palette: {
      snow: '#f6f9fc',
      ground: '#4e5344',
      tree: '#1e3a2b',
      skyTop: '#2b6096',
      skyBottom: '#d7e6f2',
      accent: '#c8102e',
    },
    lapLength: 2800,
    climb: 90,
    rangeBearing: 170,
    stands: 4,
    terrain: 'alpine',
    crowd: 0.45,
  },
  {
    id: 'pokljuka',
    name: 'Pokljuka',
    country: 'Slovenie',
    nat: 'SLO',
    // Sportni center Triglav Pokljuka.
    lat: 46.344,
    lon: 13.922,
    altitude: 1340,
    palette: {
      snow: '#eaf1f7',
      ground: '#3d4a3c',
      tree: '#173024',
      skyTop: '#244a68',
      skyBottom: '#b6cdd9',
      accent: '#2557a7',
    },
    lapLength: 3200,
    climb: 110,
    rangeBearing: 160,
    stands: 6,
    terrain: 'plateau',
    crowd: 0.6,
  },
  {
    id: 'arber',
    name: 'Arber',
    country: 'Allemagne',
    nat: 'GER',
    // Grosser Arber, Bayerisch Eisenstein (secteur sports d'hiver).
    lat: 49.121,
    lon: 13.138,
    altitude: 970,
    palette: {
      snow: '#f4f7fb',
      ground: '#4b5246',
      tree: '#1b3227',
      skyTop: '#2c5c8f',
      skyBottom: '#d3e3f2',
      accent: '#2b6cb0',
    },
    lapLength: 3000,
    climb: 105,
    rangeBearing: 210,
    stands: 7,
    terrain: 'plateau',
    crowd: 0.8,
  },
  {
    id: 'ruhpolding',
    name: 'Ruhpolding',
    country: 'Allemagne',
    nat: 'GER',
    // Chiemgau Arena.
    lat: 47.715,
    lon: 12.648,
    altitude: 710,
    palette: {
      snow: '#eef2f7',
      ground: '#3f4a38',
      tree: '#17301f',
      skyTop: '#24425f',
      skyBottom: '#b9cbd9',
      accent: '#1f7a4d',
    },
    lapLength: 3300,
    climb: 95,
    rangeBearing: 340,
    stands: 14,
    terrain: 'forest',
    crowd: 1,
  },
  {
    id: 'antholz-anterselva',
    name: 'Antholz-Anterselva',
    country: 'Italie',
    nat: 'ITA',
    // Südtirol Arena, Anterselva.
    lat: 46.884,
    lon: 12.154,
    altitude: 1634,
    palette: {
      snow: '#fbfcfe',
      ground: '#5a5f4e',
      tree: '#22402f',
      skyTop: '#3a7fbf',
      skyBottom: '#e2eef8',
      accent: '#0b6fb8',
    },
    lapLength: 3200,
    climb: 100,
    rangeBearing: 200,
    stands: 9,
    terrain: 'alpine',
    crowd: 0.85,
  },
  {
    id: 'goms',
    name: 'Goms',
    country: 'Suisse',
    nat: 'SUI',
    // Munster, Goms (Nordic Arena Goms).
    lat: 46.487,
    lon: 8.263,
    altitude: 1347,
    palette: {
      snow: '#f9fbfd',
      ground: '#545a4a',
      tree: '#20392c',
      skyTop: '#2f6fa8',
      skyBottom: '#dceaf6',
      accent: '#d52b1e',
    },
    lapLength: 3000,
    climb: 80,
    rangeBearing: 220,
    stands: 5,
    terrain: 'alpine',
    crowd: 0.5,
  },
  {
    id: 'madona',
    name: 'Madona',
    country: 'Lettonie',
    nat: 'LAT',
    // Smeceres sils, Madona.
    lat: 56.828,
    lon: 26.176,
    altitude: 160,
    palette: {
      snow: '#eaf0f6',
      ground: '#3a4636',
      tree: '#17301f',
      skyTop: '#243f57',
      skyBottom: '#b0c4d2',
      accent: '#9e1b32',
    },
    lapLength: 2700,
    climb: 55,
    rangeBearing: 90,
    stands: 4,
    terrain: 'forest',
    crowd: 0.45,
  },
  {
    id: 'martell-val-martello',
    name: 'Martell-Val Martello',
    country: 'Italie',
    nat: 'ITA',
    // Centro Biathlon di Martello, Martelltal.
    lat: 46.516,
    lon: 10.727,
    altitude: 1700,
    palette: {
      snow: '#fafcfe',
      ground: '#5b5f4d',
      tree: '#24402f',
      skyTop: '#3577b5',
      skyBottom: '#e4eff8',
      accent: '#0b6fb8',
    },
    lapLength: 3000,
    climb: 105,
    rangeBearing: 150,
    stands: 5,
    terrain: 'alpine',
    crowd: 0.45,
  },
  {
    id: 'nove-mesto-na-morave',
    name: 'Nove Mesto na Morave',
    country: 'Tchequie',
    nat: 'CZE',
    // Vysocina Arena.
    lat: 49.577,
    lon: 16.054,
    altitude: 625,
    palette: {
      snow: '#eef3f8',
      ground: '#4a5040',
      tree: '#1a3326',
      skyTop: '#2b4a6b',
      skyBottom: '#c4d6e2',
      accent: '#c8102e',
    },
    lapLength: 3000,
    climb: 85,
    rangeBearing: 250,
    stands: 10,
    terrain: 'forest',
    crowd: 0.9,
  },
  {
    id: 'ridnaun-val-ridanna',
    name: 'Ridnaun-Val Ridanna',
    country: 'Italie',
    nat: 'ITA',
    // Biathlon Schiessstand, Ridnaun/Maiern.
    lat: 46.923,
    lon: 11.276,
    altitude: 1400,
    palette: {
      snow: '#f7fafc',
      ground: '#535847',
      tree: '#1f3a2a',
      skyTop: '#2e679b',
      skyBottom: '#dbe9f3',
      accent: '#0b6fb8',
    },
    lapLength: 2900,
    climb: 95,
    rangeBearing: 190,
    stands: 4,
    terrain: 'alpine',
    crowd: 0.45,
  },
  {
    id: 'brezno-osrblie',
    name: 'Brezno-Osrblie',
    country: 'Slovaquie',
    nat: 'SVK',
    // Village d'Osrblie (stade juste au sud).
    lat: 48.759,
    lon: 19.525,
    altitude: 604,
    palette: {
      snow: '#edf2f7',
      ground: '#414a3b',
      tree: '#193024',
      skyTop: '#23425f',
      skyBottom: '#b8cbd8',
      accent: '#0b4ea2',
    },
    lapLength: 2900,
    climb: 80,
    rangeBearing: 110,
    stands: 5,
    terrain: 'forest',
    crowd: 0.5,
  },
  {
    id: 'otepaa',
    name: 'Otepaa',
    country: 'Estonie',
    nat: 'EST',
    // Tehvandi staadion.
    lat: 58.053,
    lon: 26.503,
    altitude: 149,
    palette: {
      snow: '#eaf1f8',
      ground: '#37432f',
      tree: '#16301f',
      skyTop: '#24435f',
      skyBottom: '#b8cadb',
      accent: '#0072ce',
    },
    lapLength: 2800,
    climb: 60,
    rangeBearing: 75,
    stands: 6,
    terrain: 'nordic',
    crowd: 0.7,
  },
  {
    id: 'brasov',
    name: 'Brasov',
    country: 'Roumanie',
    nat: 'ROU',
    // Stade de biathlon de Cheile Gradistei (Fundata, au sud de Brasov) :
    // c'est le site indique par l'API pour les epreuves, pas la ville de Brasov.
    lat: 45.45,
    lon: 25.296,
    // Altitude non fournie par l'API : environ 1 000 m a Cheile Gradistei.
    altitude: 1000,
    palette: {
      snow: '#f4f8fc',
      ground: '#4a4d3e',
      tree: '#1c3527',
      skyTop: '#2c5f95',
      skyBottom: '#d5e6f4',
      accent: '#f2c230',
    },
    lapLength: 2700,
    climb: 85,
    rangeBearing: 240,
    stands: 4,
    terrain: 'alpine',
    crowd: 0.5,
  },
  {
    id: 'szklarska-poreba-jakuszyce',
    name: 'Szklarska Poreba-Jakuszyce',
    country: 'Pologne',
    nat: 'POL',
    // Jakuszyce, Szklarska Poreba (secteur biathlon).
    lat: 50.817,
    lon: 15.433,
    altitude: 883,
    palette: {
      snow: '#eef3f9',
      ground: '#3f4a3a',
      tree: '#183021',
      skyTop: '#254663',
      skyBottom: '#c0d3e0',
      accent: '#dc143c',
    },
    lapLength: 2900,
    climb: 70,
    rangeBearing: 320,
    stands: 5,
    terrain: 'plateau',
    crowd: 0.55,
  },
  {
    id: 'oberhof',
    name: 'Oberhof',
    country: 'Allemagne',
    nat: 'GER',
    // Oberhof, Thuringe (Lotto Thuringen Arena am Rennsteig).
    lat: 50.707,
    lon: 10.726,
    altitude: 814,
    palette: {
      snow: '#e9eef4',
      ground: '#3a4436',
      tree: '#14291d',
      skyTop: '#1e3350',
      skyBottom: '#a8bccd',
      accent: '#d94f2b',
    },
    lapLength: 3100,
    climb: 110,
    rangeBearing: 25,
    stands: 12,
    terrain: 'forest',
    crowd: 0.97,
  },
  {
    id: 'oestersund',
    name: 'Oestersund',
    country: 'Suede',
    nat: 'SWE',
    // Ostersunds skidstadion.
    lat: 63.191,
    lon: 14.66,
    altitude: 363,
    palette: {
      snow: '#e9eff6',
      ground: '#35422f',
      tree: '#162c22',
      skyTop: '#1d3350',
      skyBottom: '#9db3c6',
      accent: '#f2c230',
    },
    lapLength: 3200,
    climb: 80,
    rangeBearing: 140,
    stands: 9,
    terrain: 'nordic',
    crowd: 0.88,
  },
  {
    id: 'idre-fjaell',
    name: 'Idre Fjaell',
    country: 'Suede',
    nat: 'SWE',
    // Idre fjall (station).
    lat: 61.888,
    lon: 12.843,
    altitude: 710,
    palette: {
      snow: '#f0f5fa',
      ground: '#3c4438',
      tree: '#1a3026',
      skyTop: '#234163',
      skyBottom: '#b3c8d8',
      accent: '#2f7d5b',
    },
    lapLength: 2800,
    climb: 70,
    rangeBearing: 180,
    stands: 4,
    terrain: 'nordic',
    crowd: 0.45,
  },
  {
    id: 'torsby',
    name: 'Torsby',
    country: 'Suede',
    nat: 'SWE',
    // Ville de Torsby, Varmland (stade de ski de fond).
    lat: 60.136,
    lon: 13.007,
    // Altitude non fournie par l'API : altitude de la ville de Torsby.
    altitude: 100,
    palette: {
      snow: '#e8eff6',
      ground: '#33402f',
      tree: '#142a1d',
      skyTop: '#1c3149',
      skyBottom: '#9cb2c4',
      accent: '#f2c230',
    },
    lapLength: 2800,
    climb: 65,
    rangeBearing: 45,
    stands: 4,
    terrain: 'forest',
    crowd: 0.45,
  },
  {
    id: 'oslo-holmenkollen',
    name: 'Oslo Holmenkollen',
    country: 'Norvege',
    nat: 'NOR',
    // Holmenkollen nasjonalanlegg, Oslo.
    lat: 59.964,
    lon: 10.666,
    altitude: 320,
    palette: {
      snow: '#e6edf5',
      ground: '#2b3a33',
      tree: '#12291f',
      skyTop: '#16233a',
      skyBottom: '#7f97ad',
      accent: '#d7263d',
    },
    lapLength: 3400,
    climb: 115,
    rangeBearing: 120,
    stands: 11,
    terrain: 'nordic',
    crowd: 0.98,
  },
];

/** Catalogue complet, graines stables derivees du slug. */
export const VENUES: VenueProfile[] = VENUE_SEEDS.map((venue) => ({
  ...venue,
  seed: hashSeed(venue.id),
}));

const BY_SLUG = new Map<string, VenueProfile>(VENUES.map((venue) => [venue.id, venue]));

/* ------------------------------------------------------------------ */
/* Resolution d'un site                                                */
/* ------------------------------------------------------------------ */

/**
 * Variantes de nom rencontrees dans l'API (Organizer, EventId, Location).
 * Les cles sont deja normalisees ; les valeurs sont des slugs du catalogue.
 */
const ALIASES: Record<string, string> = {
  munich: 'munich',
  muenchen: 'munich',
  'olympiapark-muenchen': 'munich',
  'loop-one-festival': 'munich',
  kontiolahti: 'kontiolahti',
  kontiolax: 'kontiolahti',
  joensuu: 'kontiolahti',
  hochfilzen: 'hochfilzen',
  pillersee: 'hochfilzen',
  sjusjoen: 'sjusjoen',
  'sjusjoen-skisenter': 'sjusjoen',
  'le-grand-bornand': 'le-grand-bornand',
  'le-grand-bornand-grand-bornand': 'le-grand-bornand',
  'sylvie-becaert': 'le-grand-bornand',
  vuokatti: 'vuokatti',
  sotkamo: 'vuokatti',
  obertilliach: 'obertilliach',
  pokljuka: 'pokljuka',
  bohinj: 'pokljuka',
  'sportni-center-triglav-pokljuka': 'pokljuka',
  arber: 'arber',
  'grosser-arber': 'arber',
  'bayerisch-eisenstein': 'arber',
  ruhpolding: 'ruhpolding',
  chiemgau: 'ruhpolding',
  'chiemgau-arena': 'ruhpolding',
  'antholz-anterselva': 'antholz-anterselva',
  antholz: 'antholz-anterselva',
  anterselva: 'antholz-anterselva',
  goms: 'goms',
  'munster-goms': 'goms',
  'nordic-arena-goms': 'goms',
  madona: 'madona',
  'smeceres-sils': 'madona',
  'martell-val-martello': 'martell-val-martello',
  martell: 'martell-val-martello',
  martello: 'martell-val-martello',
  martelltal: 'martell-val-martello',
  'nove-mesto-na-morave': 'nove-mesto-na-morave',
  'nove-mesto': 'nove-mesto-na-morave',
  'vysocina-arena': 'nove-mesto-na-morave',
  'ridnaun-val-ridanna': 'ridnaun-val-ridanna',
  ridnaun: 'ridnaun-val-ridanna',
  ridanna: 'ridnaun-val-ridanna',
  'brezno-osrblie': 'brezno-osrblie',
  osrblie: 'brezno-osrblie',
  brezno: 'brezno-osrblie',
  otepaa: 'otepaa',
  tehvandi: 'otepaa',
  brasov: 'brasov',
  'poiana-brasov': 'brasov',
  'cheile-gradistei': 'brasov',
  'cheile-gradistei-fundata': 'brasov',
  'szklarska-poreba-jakuszyce': 'szklarska-poreba-jakuszyce',
  'szklarska-poreba': 'szklarska-poreba-jakuszyce',
  szklarska: 'szklarska-poreba-jakuszyce',
  jakuszyce: 'szklarska-poreba-jakuszyce',
  oberhof: 'oberhof',
  rennsteig: 'oberhof',
  oestersund: 'oestersund',
  idre: 'idre-fjaell',
  'idre-fjaell': 'idre-fjaell',
  'idre-fjall': 'idre-fjaell',
  torsby: 'torsby',
  'oslo-holmenkollen': 'oslo-holmenkollen',
  holmenkollen: 'oslo-holmenkollen',
  oslo: 'oslo-holmenkollen',
};

/** Alias tries du plus long au plus court : une inclusion reste sans ambiguite. */
const ALIAS_ENTRIES = Object.entries(ALIASES).sort((a, b) => b[0].length - a[0].length);

/**
 * Codes courts susceptibles d'apparaitre dans un EventId quand l'organisateur
 * est absent (ex. "HOLM" dans un identifiant derive du stade).
 * Le tri va du plus specifique au plus general.
 */
const EVENT_CODES: Array<[string, string]> = [
  ['HOLMEN', 'oslo-holmenkollen'],
  ['OBERTIL', 'obertilliach'],
  ['OBERHOF', 'oberhof'],
  ['ANTHOLZ', 'antholz-anterselva'],
  ['POKLJ', 'pokljuka'],
  ['KONTI', 'kontiolahti'],
  ['HOCHF', 'hochfilzen'],
  ['RUHP', 'ruhpolding'],
  ['SJUS', 'sjusjoen'],
  ['VUOK', 'vuokatti'],
  ['OTEP', 'otepaa'],
  ['OSRB', 'brezno-osrblie'],
  ['BREZN', 'brezno-osrblie'],
  ['MADON', 'madona'],
  ['MARTEL', 'martell-val-martello'],
  ['RIDNA', 'ridnaun-val-ridanna'],
  ['NOVEM', 'nove-mesto-na-morave'],
  ['GOMS', 'goms'],
  ['TORSB', 'torsby'],
  ['BRASOV', 'brasov'],
  ['CHEILE', 'brasov'],
  ['JAKUS', 'szklarska-poreba-jakuszyce'],
  ['SZKL', 'szklarska-poreba-jakuszyce'],
  ['ARBER', 'arber'],
  ['OSTER', 'oestersund'],
  ['IDRE', 'idre-fjaell'],
  ['MUNIC', 'munich'],
  ['MUENCH', 'munich'],
  ['GRANDB', 'le-grand-bornand'],
  ['OSLO', 'oslo-holmenkollen'],
];

/** Slug connu pour une chaine libre, ou null. */
function resolveSlug(input: string | null | undefined): string | null {
  const key = normalizeKey(input ?? '');
  if (!key) return null;
  if (BY_SLUG.has(key)) return key;
  const direct = ALIASES[key];
  if (direct) return direct;
  for (const [alias, slug] of ALIAS_ENTRIES) {
    if (alias.length >= 4 && key.includes(alias)) return slug;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Site procedural de repli                                            */
/* ------------------------------------------------------------------ */

const FALLBACK_PALETTES: VenuePalette[] = [
  {
    snow: '#edf2f8',
    ground: '#3c4638',
    tree: '#16301f',
    skyTop: '#213f5c',
    skyBottom: '#b3c6d4',
    accent: '#2563eb',
  },
  {
    snow: '#f5f9fd',
    ground: '#535848',
    tree: '#1f3a2b',
    skyTop: '#2f6ba3',
    skyBottom: '#dbe9f4',
    accent: '#b91c1c',
  },
  {
    snow: '#e8eff7',
    ground: '#2e3c35',
    tree: '#132a21',
    skyTop: '#182c44',
    skyBottom: '#8ea6bb',
    accent: '#0f766e',
  },
];

const FALLBACK_TERRAINS: Array<VenueProfile['terrain']> = ['forest', 'alpine', 'nordic', 'plateau'];

/** Cache des sites inconnus : deux appels avec le meme nom rendent le meme objet. */
const FALLBACK_CACHE = new Map<string, VenueProfile>();

/** "id-inconnu" -> "Id Inconnu" (nom lisible, sans invention de lieu). */
function displayName(key: string): string {
  const words = key.split('-').filter(Boolean);
  if (words.length === 0) return 'Site inconnu';
  return words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

/**
 * Profil deterministe pour un site absent du catalogue.
 * lat/lon restent a 0 : aucune coordonnee n'est inventee, et la scene 3D
 * n'utilise pas la position geographique du site.
 */
function fallbackVenue(raw: string): VenueProfile {
  const key = normalizeKey(raw) || 'site-inconnu';
  const cached = FALLBACK_CACHE.get(key);
  if (cached) return cached;

  const seed = hashSeed(key);
  const profile: VenueProfile = {
    id: key,
    name: displayName(key),
    country: 'Inconnu',
    nat: 'XXX',
    lat: 0,
    lon: 0,
    altitude: 0,
    palette: FALLBACK_PALETTES[seed % FALLBACK_PALETTES.length]!,
    seed,
    lapLength: 2400 + (seed % 900),
    climb: 50 + (seed % 60),
    rangeBearing: seed % 360,
    stands: 3 + (seed % 6),
    terrain: FALLBACK_TERRAINS[seed % FALLBACK_TERRAINS.length]!,
    crowd: 0.4 + ((seed >>> 8) % 50) / 100,
  };
  FALLBACK_CACHE.set(key, profile);
  return profile;
}

/* ------------------------------------------------------------------ */
/* API publique                                                        */
/* ------------------------------------------------------------------ */

/** Site par identifiant (ou par alias), jamais d'exception. */
export function venueById(id: string): VenueProfile {
  const slug = resolveSlug(id);
  if (slug) {
    const venue = BY_SLUG.get(slug);
    if (venue) return venue;
  }
  return fallbackVenue(id);
}

/**
 * Site d'un evenement IBU, dans l'ordre :
 *  1. correspondance sur l'organisateur (nom de ville ou alias) ;
 *  2. code de ville present dans l'EventId ;
 *  3. site procedural deterministe derive de l'organisateur (ou de l'EventId).
 * Aucun throw : un evenement inconnu rend toujours un profil exploitable.
 */
export function venueForEvent(eventId: string, organizer: string, nat: string): VenueProfile {
  const organizerSlug = resolveSlug(organizer);
  if (organizerSlug) {
    const venue = BY_SLUG.get(organizerSlug);
    if (venue) return venue;
  }

  const upper = (eventId ?? '').toUpperCase();
  for (const [code, slug] of EVENT_CODES) {
    if (upper.includes(code)) {
      const venue = BY_SLUG.get(slug);
      if (venue) return venue;
    }
  }

  // Le pays seul ne suffit pas a designer un stade : on garde une graine stable
  // basee sur le nom le plus precis disponible.
  const seedSource = (organizer ?? '').trim() || (nat ?? '').trim() || eventId || 'site-inconnu';
  return fallbackVenue(seedSource);
}

/* ------------------------------------------------------------------ */
/* Presentation editoriale des sites                                   */
/* ------------------------------------------------------------------ */

/**
 * Deux lignes de presentation par site (cle = id du catalogue).
 * Separe de VenueProfile pour ne pas alourdir le contrat consomme par la 3D.
 */
/** Deux lignes de présentation par site, affichées sous le titre de la fiche. */
export const SITE_NOTES: Record<string, string> = {
  munich:
    "Festival d'ouverture sur le parc olympique, avec une piste de neige stockée au cœur de la ville.\n" +
    'Format court et spectaculaire, sans les longues montées des sites de vallée.',
  kontiolahti:
    'Stade au bord du lac Höytiäinen, à une vingtaine de kilomètres de Joensuu.\n' +
    "Froid sec de Carélie, forêt de pins et public finlandais fidèle dès l'ouverture de la saison.",
  hochfilzen:
    'Vallée de Pillersee, dans le Tyrol, à un peu plus de 1 000 mètres.\n' +
    "Piste roulante et pas de tir abrité, souvent le théâtre des premiers écarts de l'hiver.",
  sjusjoen:
    'Plateau boisé au nord de Lillehammer, sur la commune de Ringsaker.\n' +
    "Terrain d'entraînement de l'équipe norvégienne, pistes ouvertes et vent fréquent.",
  'le-grand-bornand':
    'Stade Sylvie-Becaert, au pied des Aravis en Haute-Savoie.\n' +
    'Neige de moyenne montagne, ambiance familiale et public français dense.',
  vuokatti:
    'Vuokatti, en Finlande orientale, à deux pas de Sotkamo.\n' +
    'Relief doux, forêt boréale et froid continental pour les épreuves paralympiques.',
  obertilliach:
    'Vallée de Lesach, Tyrol oriental, à près de 1 400 mètres.\n' +
    'Village-stade, piste étroite et neige naturelle fréquente en décembre.',
  pokljuka:
    'Plateau de Pokljuka, dans le parc national du Triglav.\n' +
    "Forêt d'épicéas, altitude et brouillard : un site qui récompense les habitués.",
  arber:
    'Contreforts du Grosser Arber, en forêt bavaroise, à près de 1 000 mètres.\n' +
    "Plateau exposé au vent, pistes larges et public nombreux pour une étape d'IBU Cup.",
  ruhpolding:
    "Chiemgau Arena, en Bavière, l'un des rendez-vous les plus suivis du circuit.\n" +
    'Tribunes combles, ambiance de football et neige produite sur place en janvier.',
  'antholz-anterselva':
    "Vallée d'Anterselva, dans les Dolomites, à 1 600 mètres.\n" +
    'Neige lumineuse, montagnes en fond de piste et stade adossé au versant.',
  goms:
    'Vallée de Conches, dans le Haut-Valais, à plus de 1 300 mètres.\n' +
    'Site ensoleillé et sec, pistes tracées entre les mélèzes.',
  madona:
    'Smeceres sils, près de Madona, au centre de la Lettonie.\n' +
    'Collines boisées, faible altitude et hiver souvent doux pour la Coupe junior.',
  'martell-val-martello':
    'Vallée de Martello, Tyrol du Sud, à 1 700 mètres.\n' +
    'Le site le plus haut du calendrier, neige sèche et air vif.',
  'nove-mesto-na-morave':
    'Vysočina Arena, sur les hauteurs de Nové Město na Moravě.\n' +
    'Boucle exigeante, public tchèque nombreux et conditions souvent très froides.',
  'ridnaun-val-ridanna':
    'Ridnaun-Val Ridanna, ancienne vallée minière du Tyrol du Sud.\n' +
    'Stade compact à 1 400 mètres, apprécié des équipes pour ses longs stages.',
  'brezno-osrblie':
    'Osrblie, au cœur des monts de Basse-Slovaquie.\n' +
    'Forêt dense et piste sélective, berceau du biathlon slovaque.',
  otepaa:
    'Tehvandi, à Otepää, capitale estonienne du ski de fond.\n' +
    "Collines, forêt et public nombreux à l'approche des Mondiaux 2027.",
  brasov:
    'Cheile Grădiștei, vallée des Carpates au sud de Brașov.\n' +
    'Neige de moyenne montagne et site compact pour le festival olympique de la jeunesse.',
  'szklarska-poreba-jakuszyce':
    'Jakuszyce, près de Szklarska Poręba, dans les monts Iser.\n' +
    'Plateau frontalier, hiver long et pistes tracées en forêt.',
  oberhof:
    'Arène du Rennsteig, sur la crête boisée de Thuringe.\n' +
    'Brouillard, vent et foule compacte : le site le plus imprévisible de la Coupe du monde.',
  oestersund:
    "Skidstadion d'Östersund, dans le Jämtland.\n" +
    'Site venteux et enneigé, habitué des ouvertures de saison et des longues poursuites.',
  'idre-fjaell':
    'Idre Fjäll, station de Dalécarlie adossée à la montagne.\n' +
    "Petit stade, neige abondante et public local pour une étape d'IBU Cup.",
  torsby:
    'Torsby, Värmland, au bord du lac Fryken.\n' +
    'Stade de fond reconverti, neige de forêt et petit public pour le para-biathlon.',
  'oslo-holmenkollen':
    "Stade de Holmenkollen, au-dessus d'Oslo, sous le tremplin.\n" +
    'La plus grosse ambiance du circuit, dans le froid sec de la capitale norvégienne.',
};
