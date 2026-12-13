/**
 * Formatage francais partage par tous les ecrans : libelles de discipline,
 * categories, niveaux, statuts, dates, durees, pays et drapeaux.
 *
 * Aucune valeur n'est inventee : les fonctions se contentent de traduire ou
 * de mettre en forme les champs fournis par l'API IBU.
 */
import type { IbuCompetition, IbuEvent, RaceState } from '../data/types';

/* ------------------------------------------------------------------ */
/* Niveaux de competition                                              */
/* ------------------------------------------------------------------ */

export type LevelGroup = 'worldcup' | 'ibucup' | 'junior' | 'other';

export function levelGroup(level: number): LevelGroup {
  if (level === 1) return 'worldcup';
  if (level === 2) return 'ibucup';
  if (level === 3) return 'junior';
  return 'other';
}

export const LEVEL_LABELS: Record<LevelGroup, string> = {
  worldcup: 'Coupe du monde',
  ibucup: 'IBU Cup',
  junior: 'Juniors',
  other: 'Autres',
};

export function levelLabel(level: number): string {
  return LEVEL_LABELS[levelGroup(level)];
}

/* ------------------------------------------------------------------ */
/* Disciplines et categories                                           */
/* ------------------------------------------------------------------ */

// Source unique des libelles : le calendrier, la page course et le script de
// snapshot lisent le meme fichier. Trois tables dupliquees avaient diverge et
// 26 % des competitions affichaient un nom different d'un ecran a l'autre.
import DISCIPLINES from '../data/disciplines.json';

const DISCIPLINE_LABELS: Record<string, string> = DISCIPLINES;

/** Codes de categorie des epreuves handisport (sitting, standing, malvoyants). */
const CATEGORY_LABELS: Record<string, string> = {
  SM: 'Hommes',
  SW: 'Femmes',
  MX: 'Mixte',
  IM: 'Hommes assis',
  IW: 'Femmes assis',
  TM: 'Hommes debout',
  TW: 'Femmes debout',
  VM: 'Hommes malvoyants',
  VW: 'Femmes malvoyantes',
  JM: 'Juniors hommes',
  JW: 'Juniors femmes',
  BM: 'Garçons',
  GW: 'Filles',
  BG: 'Filles et garçons',
  IX: 'Mixte assis',
  TX: 'Mixte debout',
  VX: 'Mixte malvoyants',
  JX: 'Mixte juniors',
};

const FEMALE_CATEGORIES = new Set(['SW', 'IW', 'TW', 'VW', 'JW', 'GW']);
const MALE_CATEGORIES = new Set(['SM', 'IM', 'TM', 'VM', 'JM', 'BM']);
const MIXED_CATEGORIES = new Set(['MX', 'BG', 'IX', 'TX', 'VX', 'JX']);

/** Les series de super sprint sont codees H1, H2, H3... */
export function disciplineLabel(id: string): string {
  if (/^H\d+$/i.test(id)) return `Série ${id.slice(1)}`;
  return DISCIPLINE_LABELS[id] ?? id;
}

export function categoryLabel(catId: string): string {
  return CATEGORY_LABELS[catId] ?? catId;
}

export type GenderKey = 'hommes' | 'femmes' | 'mixte' | 'autre';

export function genderKey(catId: string): GenderKey {
  if (MIXED_CATEGORIES.has(catId)) return 'mixte';
  if (FEMALE_CATEGORIES.has(catId)) return 'femmes';
  if (MALE_CATEGORIES.has(catId)) return 'hommes';
  return 'autre';
}

/** Libelle du pas de tir a partir de la lettre P (couche) / S (debout). */
export function stageLabel(stage: number, pattern: string): string {
  const letter = pattern[stage]?.toUpperCase();
  return `Tir ${stage + 1} · ${positionWord(letter)}`;
}

export function positionWord(letter: string | undefined): string {
  if (letter === 'P') return 'couché';
  if (letter === 'S') return 'debout';
  return 'position libre';
}

/** "PS" -> "couché · debout", "PPSS" -> "2 couché · 2 debout". */
export function shootingPatternLabel(pattern: string): string {
  if (!pattern) return 'positions non communiquées';
  const runs: Array<{ letter: string; count: number }> = [];
  for (const letter of pattern.toUpperCase()) {
    const last = runs[runs.length - 1];
    if (last && last.letter === letter) last.count += 1;
    else runs.push({ letter, count: 1 });
  }
  return runs
    .map((run) => (run.count > 1 ? `${run.count} ${positionWord(run.letter)}` : positionWord(run.letter)))
    .join(' · ');
}

/** Nom lisible d'une course, sans répéter la catégorie dans le relais mixte. */
export function raceName(discipline: string, category: string): string {
  const lower = category.toLowerCase();
  if (discipline.toLowerCase().includes(lower)) return discipline;
  return `${discipline} ${lower}`;
}

/* ------------------------------------------------------------------ */
/* Statut d'une course                                                 */
/* ------------------------------------------------------------------ */

export function competitionState(competition: IbuCompetition, now = Date.now()): RaceState {
  if (competition.IsLive) return 'live';
  const schedule = competition.ScheduleStatus ?? '';
  const result = competition.ResultStatus ?? '';
  if (/finish/i.test(schedule) || /official/i.test(result)) return 'finished';
  const start = Date.parse(competition.StartTime);
  if (Number.isFinite(start) && start > now) return 'upcoming';
  return 'live';
}

export const STATE_LABELS: Record<RaceState, string> = {
  upcoming: 'À venir',
  live: 'En direct',
  finished: 'Terminée',
};

/* ------------------------------------------------------------------ */
/* Pays et drapeaux                                                    */
/* ------------------------------------------------------------------ */

interface CountryInfo {
  iso2: string;
  name: string;
}

/**
 * Principales nations de biathlon : code CIO a 3 lettres -> code ISO2 et nom
 * francais. Hors de cette table, on retombe sur le code et le nom fournis.
 */
const COUNTRIES: Record<string, CountryInfo> = {
  ALB: { iso2: 'AL', name: 'Albanie' },
  AND: { iso2: 'AD', name: 'Andorre' },
  ARG: { iso2: 'AR', name: 'Argentine' },
  ARM: { iso2: 'AM', name: 'Arménie' },
  AUS: { iso2: 'AU', name: 'Australie' },
  AUT: { iso2: 'AT', name: 'Autriche' },
  AZE: { iso2: 'AZ', name: 'Azerbaïdjan' },
  BEL: { iso2: 'BE', name: 'Belgique' },
  BIH: { iso2: 'BA', name: 'Bosnie-Herzégovine' },
  BLR: { iso2: 'BY', name: 'Biélorussie' },
  BRA: { iso2: 'BR', name: 'Brésil' },
  BUL: { iso2: 'BG', name: 'Bulgarie' },
  CAN: { iso2: 'CA', name: 'Canada' },
  CHI: { iso2: 'CL', name: 'Chili' },
  CHN: { iso2: 'CN', name: 'Chine' },
  COL: { iso2: 'CO', name: 'Colombie' },
  CRO: { iso2: 'HR', name: 'Croatie' },
  CZE: { iso2: 'CZ', name: 'Tchéquie' },
  DEN: { iso2: 'DK', name: 'Danemark' },
  ESP: { iso2: 'ES', name: 'Espagne' },
  EST: { iso2: 'EE', name: 'Estonie' },
  FIN: { iso2: 'FI', name: 'Finlande' },
  FRA: { iso2: 'FR', name: 'France' },
  GBR: { iso2: 'GB', name: 'Grande-Bretagne' },
  GEO: { iso2: 'GE', name: 'Géorgie' },
  GER: { iso2: 'DE', name: 'Allemagne' },
  GRE: { iso2: 'GR', name: 'Grèce' },
  HUN: { iso2: 'HU', name: 'Hongrie' },
  IRL: { iso2: 'IE', name: 'Irlande' },
  ISL: { iso2: 'IS', name: 'Islande' },
  ITA: { iso2: 'IT', name: 'Italie' },
  JPN: { iso2: 'JP', name: 'Japon' },
  KAZ: { iso2: 'KZ', name: 'Kazakhstan' },
  KOR: { iso2: 'KR', name: 'Corée du Sud' },
  LAT: { iso2: 'LV', name: 'Lettonie' },
  LTU: { iso2: 'LT', name: 'Lituanie' },
  MDA: { iso2: 'MD', name: 'Moldavie' },
  MEX: { iso2: 'MX', name: 'Mexique' },
  MGL: { iso2: 'MN', name: 'Mongolie' },
  MKD: { iso2: 'MK', name: 'Macédoine du Nord' },
  NED: { iso2: 'NL', name: 'Pays-Bas' },
  NOR: { iso2: 'NO', name: 'Norvège' },
  NZL: { iso2: 'NZ', name: 'Nouvelle-Zélande' },
  POL: { iso2: 'PL', name: 'Pologne' },
  POR: { iso2: 'PT', name: 'Portugal' },
  ROU: { iso2: 'RO', name: 'Roumanie' },
  RSA: { iso2: 'ZA', name: 'Afrique du Sud' },
  RUS: { iso2: 'RU', name: 'Russie' },
  SLO: { iso2: 'SI', name: 'Slovénie' },
  SRB: { iso2: 'RS', name: 'Serbie' },
  SUI: { iso2: 'CH', name: 'Suisse' },
  SVK: { iso2: 'SK', name: 'Slovaquie' },
  SWE: { iso2: 'SE', name: 'Suède' },
  TUR: { iso2: 'TR', name: 'Turquie' },
  UKR: { iso2: 'UA', name: 'Ukraine' },
  USA: { iso2: 'US', name: 'États-Unis' },
  UZB: { iso2: 'UZ', name: 'Ouzbékistan' },
};

/** Code CIO -> emoji drapeau, ou chaine vide si le pays est inconnu. */
export function flagEmoji(nat: string | null | undefined): string {
  if (!nat) return '';
  const iso2 = COUNTRIES[nat.toUpperCase()]?.iso2;
  if (!iso2) return '';
  return String.fromCodePoint(
    ...[...iso2].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65),
  );
}

/** Nom francais d'une nation, sinon le nom fourni par l'API, sinon le code. */
export function nationName(nat: string | null | undefined, fallback?: string | null): string {
  if (!nat) return fallback ?? 'Nation inconnue';
  return COUNTRIES[nat.toUpperCase()]?.name ?? fallback ?? nat.toUpperCase();
}

/* ------------------------------------------------------------------ */
/* Dates et heures                                                     */
/* ------------------------------------------------------------------ */

const MONTH_LONG = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });
const DAY_LONG = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const DAY_MONTH = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const DAY_MONTH_YEAR = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const TIME = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
const TIME_SECONDS = new Intl.DateTimeFormat('fr-FR', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});
const FULL_DATE_TIME = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
});

function toDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

function capitalise(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function formatMonthTitle(iso: string): string {
  const date = toDate(iso);
  return date ? capitalise(MONTH_LONG.format(date)) : 'Date inconnue';
}

/** Cle de regroupement mensuel : "2026-12". */
export function monthKey(iso: string): string {
  const date = toDate(iso);
  if (!date) return 'inconnu';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function formatDayLong(iso: string | null | undefined): string {
  const date = toDate(iso);
  return date ? capitalise(DAY_LONG.format(date)) : 'Date inconnue';
}

/** "14:15" en heure locale du visiteur. */
export function formatTime(iso: string | null | undefined): string {
  const date = toDate(iso);
  return date ? TIME.format(date) : '—';
}

export function formatTimeWithSeconds(iso: string | null | undefined): string {
  const date = toDate(iso);
  return date ? TIME_SECONDS.format(date) : '—';
}

export function formatDateTimeLong(iso: string | null | undefined): string {
  const date = toDate(iso);
  return date ? capitalise(FULL_DATE_TIME.format(date)) : 'Date inconnue';
}

export function formatDayMonth(iso: string | null | undefined): string {
  const date = toDate(iso);
  return date ? DAY_MONTH.format(date) : '—';
}

/** Plage de dates d'un evenement : "10 – 13 déc. 2026", "28 févr. – 1 mars". */
export function formatDateRange(startIso: string, endIso: string): string {
  const start = toDate(startIso);
  const end = toDate(endIso);
  if (!start) return 'Dates à confirmer';
  if (!end || start.toDateString() === end.toDateString()) return DAY_MONTH_YEAR.format(start);
  if (start.getFullYear() === end.getFullYear() && start.getMonth() === end.getMonth()) {
    return `${start.getDate()} – ${DAY_MONTH_YEAR.format(end)}`;
  }
  return `${DAY_MONTH.format(start)} – ${DAY_MONTH_YEAR.format(end)}`;
}

/* ------------------------------------------------------------------ */
/* Durees                                                              */
/* ------------------------------------------------------------------ */

export interface DurationParts {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

export function durationParts(ms: number): DurationParts {
  const total = Math.max(0, Math.floor(ms / 1000));
  return {
    days: Math.floor(total / 86400),
    hours: Math.floor((total % 86400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  };
}

export function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Compte a rebours compact : "2 j 04 h 12 min" ou "04:12:33". Utilitaire public de formatage. */
export function formatCountdown(ms: number): string {
  const { days, hours, minutes, seconds } = durationParts(ms);
  if (days > 0) return `${days} j ${pad2(hours)} h ${pad2(minutes)} min`;
  if (hours > 0) return `${hours} h ${pad2(minutes)} min ${pad2(seconds)} s`;
  return `${minutes} min ${pad2(seconds)} s`;
}

/** Secondes -> "01:23:45" (chrono de course). Utilitaire public de formatage. */
export function clockFromSeconds(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return '—';
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`;
}

/* ------------------------------------------------------------------ */
/* Divers                                                              */
/* ------------------------------------------------------------------ */

/** Minuscules sans accents, pour la recherche. */
export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/** L'API renvoie parfois une chaine vide ou "0" quand la distance est inconnue. */
export function hasDistance(km: string | number | null | undefined): boolean {
  if (km === null || km === undefined) return false;
  const value = typeof km === 'number' ? km : Number(String(km).replace(',', '.'));
  return Number.isFinite(value) && value > 0;
}

export function formatKm(km: string | number | null | undefined): string {
  if (!hasDistance(km)) return 'Distance non communiquée';
  const value = typeof km === 'number' ? km : Number(String(km).replace(',', '.'));
  return `${value.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} km`;
}

export function formatMetres(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${Math.round(value).toLocaleString('fr-FR')} m`;
}

export function formatCoordinates(lat: number, lon: number): string {
  const latTxt = `${Math.abs(lat).toFixed(2)}° ${lat >= 0 ? 'N' : 'S'}`;
  const lonTxt = `${Math.abs(lon).toFixed(2)}° ${lon >= 0 ? 'E' : 'O'}`;
  return `${latTxt}, ${lonTxt}`;
}

export type TerrainKey = 'alpine' | 'forest' | 'nordic' | 'plateau';

export const TERRAIN_LABELS: Record<TerrainKey, string> = {
  alpine: 'Alpin',
  forest: 'Forestier',
  nordic: 'Nordique',
  plateau: 'Plateau',
};

/** Grand rendez-vous (Jeux, Mondiaux) deduit de la classification IBU. */
export function eventKind(event: IbuEvent): string | null {
  const haystack = `${event.EventClassificationId} ${event.Description}`.toLowerCase();
  if (haystack.includes('owg') || haystack.includes('olymp')) return 'Jeux olympiques';
  if (haystack.includes('wch') || haystack.includes('world championship')) {
    return 'Championnats du monde';
  }
  return null;
}

/** Texte integral d'un evenement pour la recherche ville / pays. */
export function eventSearchText(event: IbuEvent): string {
  return normalizeText(
    [
      event.ShortDescription,
      event.Description,
      event.Organizer,
      event.Nat,
      event.NatLong,
      nationName(event.Nat, event.NatLong),
    ].join(' '),
  );
}
