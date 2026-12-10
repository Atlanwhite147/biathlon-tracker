/**
 * Normalisation des payloads IBU vers le modele de l'application.
 *
 * Regles :
 *  - on ne fabrique jamais un tir qui n'est pas dans la donnee ;
 *  - un champ absent reste null plutot que d'etre invente ;
 *  - les valeurs estimees (progression) sont explicitement bornees et
 *    documentees comme des estimations.
 */

import type {
  AthleteShooting,
  AthleteState,
  DisciplineId,
  IbuCompetition,
  IbuEvent,
  IbuRacePayload,
  IbuResultRow,
  RaceState,
  RaceView,
  VenueProfile,
} from '../data/types';
import { venueForEvent } from '../data/venues';
import { parseRaceTime } from './time';

/* ------------------------------------------------------------------ */
/* Libelles et valeurs par defaut                                      */
/* ------------------------------------------------------------------ */

const DISCIPLINE_LABELS: Record<string, string> = {
  IN: 'Individuel',
  SI: 'Individuel court',
  SP: 'Sprint',
  PU: 'Poursuite',
  MS: 'Mass start',
  RL: 'Relais',
  SR: 'Super sprint',
  MR: 'Relais mixte',
};

/** Nombre de pas de tir quand la competition ne le precise pas. */
const DEFAULT_STAGES: Record<string, number> = {
  IN: 4,
  SI: 4,
  SP: 2,
  PU: 4,
  MS: 4,
  RL: 2,
  SR: 2,
  MR: 2,
};

/** Alternance couche/debout standards par discipline. */
const DEFAULT_PATTERN: Record<string, string> = {
  IN: 'PPSS',
  SI: 'PPSS',
  SP: 'PS',
  PU: 'PPSS',
  MS: 'PPSS',
  RL: 'PS',
  SR: 'PS',
  MR: 'PS',
};

/** Allure de reference (secondes par km) utilisee seulement en estimation. */
const NOMINAL_PACE: Record<string, number> = {
  IN: 145,
  SI: 145,
  SP: 160,
  PU: 157,
  MS: 155,
  RL: 155,
  SR: 165,
  MR: 155,
};

/** Temps moyen passe au pas de tir (chargement compris), en secondes. */
const RANGE_SECONDS = 28;

const MAX_STAGES = 10;

/* ------------------------------------------------------------------ */
/* Aides internes                                                      */
/* ------------------------------------------------------------------ */

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** Nombre de pas de tir d'une competition (champ API ou discipline). */
export function competitionStages(competition: IbuCompetition | null | undefined): number {
  const declared = toNumber(competition?.NrShootings);
  if (declared !== null && declared > 0) return clamp(Math.trunc(declared), 1, MAX_STAGES);

  const positions =
    typeof competition?.ShootingPositions === 'string'
      ? competition.ShootingPositions.replace(/[^PS]/gi, '').length
      : 0;
  if (positions > 0) return clamp(positions, 1, MAX_STAGES);

  const discipline = String(competition?.DisciplineId ?? '');
  return clamp(DEFAULT_STAGES[discipline] ?? 2, 1, MAX_STAGES);
}

/** Alternance couche/debout, ex "PPSS" ; complete si l'API est muette. */
export function competitionShootingPattern(competition: IbuCompetition | null | undefined): string {
  const stages = competitionStages(competition);
  const declared =
    typeof competition?.ShootingPositions === 'string'
      ? competition.ShootingPositions.toUpperCase().replace(/[^PS]/g, '')
      : '';
  const discipline = String(competition?.DisciplineId ?? '');
  const fallback = DEFAULT_PATTERN[discipline] ?? 'PS';

  return Array.from({ length: stages }, (_, index) => {
    const declaredChar = declared[index];
    if (declaredChar === 'P' || declaredChar === 'S') return declaredChar;
    const fallbackChar = fallback[index % fallback.length];
    if (fallbackChar === 'P' || fallbackChar === 'S') return fallbackChar;
    return index % 2 === 0 ? 'P' : 'S';
  }).join('');
}

export function disciplineLabel(discipline: string | null | undefined): string {
  if (!discipline) return 'Course';
  return DISCIPLINE_LABELS[discipline] ?? 'Course';
}

/* ------------------------------------------------------------------ */
/* Tirs                                                                */
/* ------------------------------------------------------------------ */

/**
 * "0+1" -> un AthleteShooting par pas de tir.
 *
 * Chaque nombre est un nombre de cibles MANQUEES. `shots` contient 5 balles
 * (les tirs rates a la fin), ou davantage si l'athlete a depasse 5 manques
 * (cas theorie : l'API ne doit pas le produire, on garde la donnee brute).
 * Le nombre de pas de tir vient de NrShootings / ShootingPositions.
 */
export function parseShootings(
  value: string | null | undefined,
  stages = 0,
  pattern = '',
): AthleteShooting[] {
  if (typeof value !== 'string') return [];
  const tokens = value.split('+');

  const shooting: AthleteShooting[] = [];
  tokens.forEach((rawToken, index) => {
    const token = rawToken.trim();
    // Segment vide ou non numerique : probablement une donnee en cours
    // d'ecriture. On l'ignore plutot que d'inventer des tirs.
    if (!/^\d+$/.test(token)) return;

    const misses = clamp(Number(token), 0, 99);
    const length = Math.max(5, misses);
    const hits = Math.max(0, length - misses);
    const shots = Array.from({ length }, (_, shotIndex) => shotIndex < hits);

    const position = pattern[index];
    const prone = position === 'S' ? false : position === 'P' ? true : index % 2 === 0;

    shooting.push({ stage: index, prone, shots });
  });

  // `stages` sert au contrat d'appel (verifier la coherence) ; on ne cree
  // jamais de pas de tir supplementaire sans donnee correspondante.
  void stages;
  return shooting;
}

/* ------------------------------------------------------------------ */
/* Estimation de duree / progression                                   */
/* ------------------------------------------------------------------ */

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

/** Duree totale attendue de la course, en secondes (estimation). */
function expectedDuration(
  competition: IbuCompetition | null | undefined,
  finishedTimes: number[],
  rowCount: number,
  stages: number,
): number {
  // Des que suffisamment de concurrents ont termine, leur mediane est la
  // meilleure reference : elle vient de la vraie course, pas d'une formule.
  const enoughFinishers = finishedTimes.length >= Math.max(5, Math.ceil(rowCount / 3));
  if (enoughFinishers) {
    const reference = median(finishedTimes);
    if (reference !== null && reference > 300) return reference;
  }

  const km = toNumber(competition?.km) ?? 0;
  const discipline = String(competition?.DisciplineId ?? '');
  const pace = NOMINAL_PACE[discipline] ?? 155;
  const courseSeconds = km > 0 ? km * pace : 1500;
  return courseSeconds + stages * RANGE_SECONDS;
}

/* ------------------------------------------------------------------ */
/* Athletes                                                            */
/* ------------------------------------------------------------------ */

function athleteName(row: IbuResultRow): string {
  const direct = (row.Name ?? '').trim();
  if (direct !== '') return direct;
  const composed = [row.FamilyName, row.GivenName].filter((part): part is string => Boolean(part && part.trim())).join(' ');
  if (composed !== '') return composed;
  return (row.ShortName ?? '').trim() || row.IBUId || 'Inconnu';
}

function parseRank(value: unknown): number | null {
  const numeric = toNumber(value);
  if (numeric === null) return null;
  const rank = Math.trunc(numeric);
  return rank > 0 ? rank : null;
}

/**
 * Lignes de resultats -> etats athletes.
 *
 * `now` est injectable pour les tests (progression estimee).
 */
export function normalizeAthletes(
  rows: IbuResultRow[] | null | undefined,
  competition: IbuCompetition | null | undefined,
  now: number = Date.now(),
): AthleteState[] {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const stages = competitionStages(competition);
  const pattern = competitionShootingPattern(competition);
  const validRows = rows.filter((row): row is IbuResultRow => Boolean(row) && typeof row === 'object');

  const finishedTimes = validRows
    .map((row) => parseRaceTime(row.TotalTime))
    .filter((value): value is number => value !== null && value > 0);
  const leaderTime = finishedTimes.length > 0 ? Math.min(...finishedTimes) : null;
  const expected = expectedDuration(competition, finishedTimes, validRows.length, stages);
  const penaltySeconds = toNumber(competition?.PenaltySeconds) ?? 0;

  return validRows.map((row) => {
    const shooting = parseShootings(row.Shootings, stages, pattern);
    const parsedMisses = shooting.reduce(
      (sum, stage) => sum + stage.shots.filter((hit) => !hit).length,
      0,
    );
    const shootingTotalField = toNumber(row.ShootingTotal);
    const misses = shooting.length > 0 ? parsedMisses : (shootingTotalField ?? 0);

    const rank = parseRank(row.Rank);
    const totalFromField = parseRaceTime(row.TotalTime);
    // Certaines lignes n'exposent que Result ("20:12.6") ; les libelles
    // DNS/DNF/LAP ne sont pas des temps.
    const totalFromResult =
      totalFromField === null && typeof row.Result === 'string' && /^\d/.test(row.Result.trim())
        ? parseRaceTime(row.Result)
        : null;
    const totalTime = totalFromField ?? totalFromResult;

    let behind = parseRaceTime(row.Behind);
    if (totalTime !== null && leaderTime !== null) {
      if (Math.abs(totalTime - leaderTime) < 0.05) behind = 0;
      else if (behind === null) behind = totalTime - leaderTime;
    }
    if (behind !== null) behind = Math.max(0, behind);

    const startMs = row.StartTime ? Date.parse(row.StartTime) : Number.NaN;
    const hasStart = Number.isFinite(startMs);
    const irm = typeof row.IRM === 'string' ? row.IRM.trim().toUpperCase() : '';

    const done = shooting.length;
    const elapsedSeconds = hasStart ? Math.max(0, (now - startMs) / 1000) : 0;
    const timeFraction = expected > 0 ? clamp(elapsedSeconds / expected, 0, 0.999) : 0;
    // Un athlete qui a passe k pas de tir a parcouru au moins k boucles sur
    // les n+1 que compte la course (il reste une boucle apres le dernier tir).
    const lowerBound = clamp(done / (stages + 1), 0, 0.95);

    let phase: AthleteState['phase'];
    let progress: number;
    let shootingStage: number | null = null;

    if (totalTime !== null || irm === 'DNF' || irm === 'LAP' || irm === 'DSQ') {
      // Temps final connu : course terminee. Un abandon (DNF/LAP/DSQ) n'est
      // plus en piste non plus ; sa progression reste une estimation.
      phase = 'finished';
      progress = totalTime !== null ? 1 : clamp(Math.max(lowerBound, timeFraction), 0, 0.999);
    } else if (irm === 'DNS' || !hasStart || now < startMs) {
      phase = 'waiting';
      progress = 0;
    } else if (done < stages) {
      // L'API ne dit pas quand un athlete est sur le pas de tir : on deduit
      // une fenetre autour du passage estime (progression par le temps).
      const boundary = (done + 1) / (stages + 1);
      const window = clamp(RANGE_SECONDS / expected, 0.008, 0.08);
      const onRange = timeFraction >= boundary - window * 0.5 && timeFraction <= boundary + window;
      if (onRange) {
        phase = 'shooting';
        shootingStage = done;
        progress = boundary;
      } else {
        phase = 'course';
        progress = clamp(Math.max(lowerBound, timeFraction), 0, 0.999);
      }
    } else {
      phase = 'course';
      progress = clamp(Math.max(lowerBound, timeFraction), 0, 0.999);
    }

    const bibValue = toNumber(row.Bib);
    return {
      ibuId: row.IBUId ?? '',
      name: athleteName(row),
      shortName: (row.ShortName ?? '').trim() || athleteName(row),
      familyName: (row.FamilyName ?? '').trim() || athleteName(row).split(' ')[0] || '',
      nat: row.Nat ?? '',
      bib: bibValue !== null ? Math.trunc(bibValue) : null,
      rank,
      totalTime,
      behind,
      shooting,
      misses,
      // En individuel la sanction est du temps (PenaltySeconds), ailleurs des
      // tours de penalite : on ne compte des tours que dans ce second cas.
      penaltyLaps: penaltySeconds > 0 ? 0 : misses,
      progress,
      phase,
      shootingStage,
    };
  });
}

/* ------------------------------------------------------------------ */
/* Course                                                              */
/* ------------------------------------------------------------------ */

function categoryFromCompetition(competition: IbuCompetition | null | undefined): RaceView['category'] {
  const catId = String(competition?.catId ?? '').toUpperCase();
  if (catId === 'SM') return 'hommes';
  if (catId === 'SW') return 'femmes';
  if (catId === 'MX') return 'mixte';

  const description = `${competition?.Description ?? ''} ${competition?.ShortDescription ?? ''}`.toLowerCase();
  if (description.includes('mixed') || description.includes('relais mixte')) return 'mixte';
  if (description.includes('women') || description.includes('ladies')) return 'femmes';
  return 'hommes';
}

function computeRaceState(
  competition: IbuCompetition | null | undefined,
  now: number,
): RaceState {
  const text = String(competition?.StatusText ?? '').trim().toLowerCase();
  const schedule = String(competition?.ScheduleStatus ?? '').trim().toLowerCase();
  const result = String(competition?.ResultStatus ?? '').trim().toLowerCase();

  const finished =
    schedule === 'finished' ||
    ['final', 'official', 'unofficial', 'provisional', 'disqualified'].includes(text) ||
    result === 'official' ||
    result === 'unofficial';
  if (finished) return 'finished';

  const live =
    competition?.IsLive === true ||
    ['live', 'running', 'started', 'in progress', 'in_progress'].includes(text) ||
    ['live', 'running', 'started', 'in_progress'].includes(schedule);
  if (live) return 'live';

  const startMs = competition?.StartTime ? Date.parse(competition.StartTime) : Number.NaN;
  if (!Number.isFinite(startMs)) return 'upcoming';
  if (now < startMs) return 'upcoming';
  if (now <= startMs + 3 * 3600_000) return 'live';
  return 'finished';
}

function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function formatKm(km: number): string {
  if (!Number.isFinite(km) || km <= 0) return '';
  return `${Number.isInteger(km) ? km : km.toFixed(1).replace('.', ',')} km`;
}

function resolveVenue(
  event: IbuEvent | null | undefined,
  eventId: string,
): { id: string; name: string; country: string } {
  const organizer = (event?.Organizer ?? '').trim();
  const nat = (event?.Nat ?? '').trim();

  let profile: VenueProfile | null = null;
  try {
    // Stub d'un autre agent : peut lever tant que le catalogue n'est pas pret.
    profile = venueForEvent(eventId, organizer, nat);
  } catch {
    profile = null;
  }

  return {
    id: profile?.id || slugify(organizer || eventId) || 'unknown',
    name: profile?.name || organizer || (event?.ShortDescription ?? '').trim(),
    country: profile?.country || (event?.NatLong ?? '').trim() || nat,
  };
}

/**
 * Payload course -> vue de course (titre francais, categorie, etat).
 * `event` vient du meme payload (payload.SportEvt) et sert au site.
 */
export function normalizeRace(
  payload: IbuRacePayload,
  event?: IbuEvent | null,
  now: number = Date.now(),
): RaceView {
  const competition = (payload?.Competition ?? {}) as IbuCompetition;
  const evt = event ?? payload?.SportEvt ?? null;
  const raceId = (payload?.RaceId ?? competition.RaceId ?? '').trim();
  // RaceId = EventId + categorie (2) + discipline (2) quand l'evenement manque.
  const eventId = (evt?.EventId ?? '').trim() || (raceId.length > 4 ? raceId.slice(0, -4) : raceId);

  const km = toNumber(competition.km) ?? 0;
  const discipline = (competition.DisciplineId ?? 'SP') as DisciplineId;
  const category = categoryFromCompetition(competition);
  const venue = resolveVenue(evt, eventId);

  const label = disciplineLabel(discipline);
  const kmLabel = formatKm(km);
  const title = [label, kmLabel, category].filter((part) => part !== '').join(' ') +
    (venue.name ? ` — ${venue.name}` : '');

  return {
    raceId,
    eventId,
    title,
    discipline,
    disciplineLabel: label,
    category,
    venueId: venue.id,
    venueName: venue.name,
    country: venue.country,
    startTime: competition.StartTime ?? evt?.FirstCompetitionDate ?? '',
    state: computeRaceState(competition, now),
    km,
    stages: competitionStages(competition),
    shootingPattern: competitionShootingPattern(competition),
    penaltySeconds: Math.max(0, toNumber(competition.PenaltySeconds) ?? 0),
    location: (competition.Location ?? '').trim() || (evt?.ShortDescription ?? '').trim(),
  };
}
