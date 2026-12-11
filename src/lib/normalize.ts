/**
 * Normalisation des payloads IBU vers le modele de l'application.
 *
 * Regles :
 *  - on ne fabrique jamais un tir qui n'est pas dans la donnee ;
 *  - un champ absent reste null plutot que d'etre invente ;
 *  - les valeurs estimees (progression) sont explicitement bornees et
 *    documentees comme des estimations.
 */

import type { AthleteLeg,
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

// Meme table que le calendrier : voir src/data/disciplines.json.
import DISCIPLINES from '../data/disciplines.json';

const DISCIPLINE_LABELS: Record<string, string> = DISCIPLINES;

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
/**
 * Nombre de relayeurs (1 hors relais). Un relais compte 4 passages, chacun
 * avec ses deux pas de tir : le classement porte sur les equipes, pas sur les
 * athletes pris separement.
 */
export function competitionLegs(competition: IbuCompetition | null | undefined): number {
  const declared = toNumber(competition?.NrLegs);
  const discipline = String(competition?.DisciplineId ?? '').toUpperCase();
  const relay =
    discipline === 'RL' || discipline === 'MR' || discipline === 'SR' || (declared !== null && declared > 1);
  if (!relay) return 1;
  return clamp(Math.trunc(declared ?? 4), 2, 6);
}

export function isRelayRace(competition: IbuCompetition | null | undefined): boolean {
  return competitionLegs(competition) > 1;
}

export function competitionStages(competition: IbuCompetition | null | undefined): number {
  const legs = competitionLegs(competition);
  const declared = toNumber(competition?.NrShootings);
  if (declared !== null && declared > 0) {
    return clamp(Math.trunc(declared) * legs, 1, MAX_STAGES);
  }

  const positions =
    typeof competition?.ShootingPositions === 'string'
      ? competition.ShootingPositions.replace(/[^PS]/gi, '').length
      : 0;
  if (positions > 0) return clamp(positions * legs, 1, MAX_STAGES);

  const discipline = String(competition?.DisciplineId ?? '');
  return clamp((DEFAULT_STAGES[discipline] ?? 2) * legs, 1, MAX_STAGES);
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

  const legs = competitionLegs(competition);
  const perLeg = Math.max(1, Math.round(stages / legs));
  const sequence = Array.from({ length: perLeg }, (_, index) => {
    const declaredChar = declared[index];
    if (declaredChar === 'P' || declaredChar === 'S') return declaredChar;
    const fallbackChar = fallback[index % fallback.length];
    if (fallbackChar === 'P' || fallbackChar === 'S') return fallbackChar;
    return index % 2 === 0 ? 'P' : 'S';
  }).join('');
  // Un relais enchaine les memes deux pas de tir a chaque passage.
  return sequence.repeat(legs);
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

/**
 * Tirs d'un relais.
 *
 * L'API change de forme sur les relais : `Shootings` vaut par exemple
 * `"0+1 0+1"`, soit un groupe par pas de tir, separe par une espace. Dans
 * chaque groupe, seul le dernier nombre est le nombre de cibles manquees
 * (le premier est un code a zero). Verification sur le relais de Hochfilzen :
 * la somme des derniers nombres des quatre relayeurs retombe exactement sur
 * le `ShootingTotal` de l'equipe (8 manques pour la Norvege).
 */
export function parseRelayShootings(
  value: string | null | undefined,
  pattern = '',
  stageOffset = 0,
): AthleteShooting[] {
  if (typeof value !== 'string') return [];
  const groups = value.trim().split(/\s+/).filter(Boolean);

  const shooting: AthleteShooting[] = [];
  for (const group of groups) {
    const numbers = group
      .split('+')
      .map((token) => token.trim())
      .filter((token) => /^\d+$/.test(token));
    if (numbers.length === 0) continue;

    const misses = clamp(Number(numbers[numbers.length - 1]), 0, 99);
    // Un relais dispose de 8 balles par pas de tir (5 + 3 de rechange).
    const length = Math.max(8, misses);
    const hits = Math.max(0, length - misses);
    const shots = Array.from({ length }, (_, shotIndex) => shotIndex < hits);
    const index = shooting.length;
    const position = pattern[index];
    const prone = position === 'S' ? false : position === 'P' ? true : index % 2 === 0;
    shooting.push({ stage: stageOffset + index, prone, shots });
  }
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

  const km = parseKm(competition?.km);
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
/**
 * Relais : le classement porte sur les equipes. L'API renvoie une ligne
 * d'equipe (`IsTeam`) suivie d'une ligne par relayeur ; on recompose les huit
 * pas de tir a partir des relayeurs, dans l'ordre des passages.
 */
/**
 * Position physique sur la boucle 3D : une course de `laps` tours se deroule
 * sur une seule boucle simulee, donc le `progress` abstrait (0 a 1 sur toute
 * la course) doit etre ramene dans [0, 1[ a chaque tour. Le stade est a 0 :
 * c'est la que se trouve le pas de tir.
 */
function loopProgress(progress: number, laps: number): number {
  const value = (progress * Math.max(1, laps)) % 1;
  return value < 0 ? value + 1 : value;
}

function normalizeRelayTeams(
  rows: IbuResultRow[],
  competition: IbuCompetition | null | undefined,
): AthleteState[] {
  const pattern = competitionShootingPattern(competition);
  const legs = competitionLegs(competition);
  const teams = rows.filter((row) => row.IsTeam === true);
  const source = teams.length > 0 ? teams : rows.filter((row) => !row.Leg || row.Leg === 0);
  if (source.length === 0) return [];

  const byBib = new Map<string, IbuResultRow[]>();
  for (const row of rows) {
    // Une ligne d'equipe porte Leg = 0 (ou pas de Leg du tout) : elle ne doit
    // pas etre comptee comme un relayeur.
    if (row.IsTeam || (row.Leg ?? 0) < 1) continue;
    const key = String(row.Bib ?? '');
    if (!key) continue;
    const list = byBib.get(key) ?? [];
    list.push(row);
    byBib.set(key, list);
  }

  const times = source
    .map((row) => parseRaceTime(row.TotalTime))
    .filter((value): value is number => value !== null && value > 0);
  const leaderTime = times.length > 0 ? Math.min(...times) : null;
  const penaltySeconds = toNumber(competition?.PenaltySeconds) ?? 0;

  return source.map((row) => {
    const key = String(row.Bib ?? '');
    const teamLegs = (byBib.get(key) ?? [])
      .slice()
      .sort((a, b) => (a.Leg ?? 0) - (b.Leg ?? 0));

    const shooting: AthleteShooting[] = [];
    const legDetails: AthleteLeg[] = [];
    teamLegs.forEach((legRow, index) => {
      const legStages = parseRelayShootings(
        legRow.Shootings,
        pattern.slice(index * 2, index * 2 + 2),
        index * 2,
      );
      shooting.push(...legStages);
      legDetails.push({
        leg: legRow.Leg ?? index + 1,
        name: athleteName(legRow),
        nat: legRow.Nat ?? '',
        time: parseRaceTime(legRow.TotalTime),
        shooting: legStages,
      });
    });

    // Repli : l'API ne detaille pas toujours les relayeurs, la ligne d'equipe
    // porte alors le cumul par position (couche / debout).
    const fallback = shooting.length === 0 ? parseRelayShootings(row.Shootings, 'PS') : [];
    const finalShooting = shooting.length > 0 ? shooting : fallback;
    const misses = finalShooting.reduce(
      (sum, stage) => sum + stage.shots.filter((hit) => !hit).length,
      0,
    );

    const totalTime = parseRaceTime(row.TotalTime);
    let behind = parseRaceTime(row.Behind);
    if (totalTime !== null && leaderTime !== null) {
      if (Math.abs(totalTime - leaderTime) < 0.05) behind = 0;
      else if (behind === null) behind = totalTime - leaderTime;
    }
    if (behind !== null) behind = Math.max(0, behind);

    const irm = typeof row.IRM === 'string' ? row.IRM.trim().toUpperCase() : '';
    const finished = totalTime !== null;
    const phase: AthleteState['phase'] = finished
      ? 'finished'
      : irm === 'DNS'
        ? 'waiting'
        : 'course';
    const progress = finished ? 1 : clamp(finalShooting.length / (legs * 2 + 1), 0, 0.95);

    return {
      ibuId: row.IBUId ?? `team-${key}`,
      name: athleteName(row),
      shortName: (row.ShortName ?? '').trim() || athleteName(row),
      familyName: (row.FamilyName ?? '').trim() || athleteName(row),
      nat: row.Nat ?? '',
      bib: toNumber(row.Bib) !== null ? Math.trunc(toNumber(row.Bib) as number) : null,
      rank: parseRank(row.Rank),
      totalTime,
      behind,
      shooting: finalShooting,
      misses,
      penaltyLaps: penaltySeconds > 0 ? 0 : misses,
      progress,
      loopT: loopProgress(progress, legs * 2 + 1),
      phase,
      shootingStage: null,
      legs: legDetails,
    };
  });
}

export function normalizeAthletes(
  rows: IbuResultRow[] | null | undefined,
  competition: IbuCompetition | null | undefined,
  now: number = Date.now(),
): AthleteState[] {
  if (!Array.isArray(rows) || rows.length === 0) return [];

  const valid = rows.filter((row): row is IbuResultRow => Boolean(row) && typeof row === 'object');
  if (isRelayRace(competition)) return normalizeRelayTeams(valid, competition);

  const stages = competitionStages(competition);
  const pattern = competitionShootingPattern(competition);
  const validRows = valid;

  // Departs echalonnes : l'API donne l'heure de depart de chacun. On la
  // ramene a un decalage en secondes, indispensable au replay (sinon tout le
  // monde part a t = 0 et la course parait durer 20 minutes au lieu de 50).
  const startStamps = validRows
    .map((row) => (row.StartTime ? Date.parse(row.StartTime) : Number.NaN))
    .filter((value): value is number => Number.isFinite(value) && value > 0);
  const firstStart = startStamps.length > 0 ? Math.min(...startStamps) : null;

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
      loopT: loopProgress(progress, stages + 1),
      phase,
      shootingStage,
      startOffset:
        hasStart && firstStart !== null ? Math.max(0, (startMs - firstStart) / 1000) : null,
      startTime: typeof row.StartTime === 'string' ? row.StartTime : null,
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

/** "4x7.5" (relais) -> 30 ; "12.5" -> 12.5 ; "7,5" -> 7.5. */
export function parseKm(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const text = String(value ?? '').trim();
  const relay = text.match(/^(\d+)\s*[x×]\s*([\d.,]+)$/i);
  if (relay) {
    const legs = Number(relay[1]);
    const perLeg = Number(relay[2].replace(',', '.'));
    if (Number.isFinite(legs) && Number.isFinite(perLeg)) return legs * perLeg;
  }
  const plain = Number(text.replace(',', '.'));
  return Number.isFinite(plain) ? plain : 0;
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

  const km = parseKm(competition.km);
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
