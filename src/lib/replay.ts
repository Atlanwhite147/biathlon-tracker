/**
 * Moteur de reconstitution (« replay ») d'une course de biathlon terminee.
 *
 * Ce que l'on sait, et qui est officiel :
 *  - le temps final de chaque athlete (`AthleteState.totalTime`) ;
 *  - ses tirs, pas de tir par pas de tir (`AthleteState.shooting`), donc le
 *    nombre exact de cibles manquees a chaque passage.
 *
 * Ce que l'on ne sait pas : les temps de passage. Ils sont donc ESTIMES. La
 * reconstitution repose sur trois choix, assumes et documentes :
 *
 *  1. Duree d'un pas de tir : 28 s de base + 6 s par cible manquee en couche,
 *     32 s + 7 s par cible manquee debout (temps de mise en joue et de
 *     rechargement compris).
 *  2. Sanction des cibles manquees : 22 s de boucle de penalite par manque
 *     (sprint, poursuite, mass start) ; en individuel, la course ajoute son
 *     temps de penalite (`race.penaltySeconds`, 60 s) sans boucle. Le choix
 *     se fait sur les donnees de l'athlete (`penaltyLaps`) et de la course
 *     (`penaltySeconds`).
 *  3. Ski : tout le temps restant (temps final moins tirs moins penalites)
 *     est reparti sur les portions de piste entre les pas de tir, avec un
 *     profil legerement plus rapide au premier tour et plus lent dans le
 *     dernier, puis NORMALISE pour que la somme des segments retombe
 *     exactement sur le temps final.
 *
 * Consequence : la position d'un athlete entre deux passages au pas de tir
 * est plausible, pas exacte. L'interface doit l'annoncer clairement
 * (« reconstitution »).
 *
 * Reperes de progression : `progress` va de 0 (ligne de depart) a 1 (ligne
 * d'arrivee). Chaque tour de piste se termine au pas de tir : le pas de tir
 * i se situe donc a `(i + 1) / (nombre de pas de tir + 1)`. Pendant un tir
 * (et pendant la boucle de penalite qui le suit) la progression reste
 * immobile, ce qui correspond a un athlete arrete au stand.
 *
 * Le depart : si le snapshot porte une heure de depart par athlete
 * (`startTime` ISO ou `startOffset` en secondes, champs optionnels hors
 * contrat), elle est utilisee comme decalage reel. Sinon, faute d'information,
 * tous les athletes partent a t = 0 et la duree du replay va du premier
 * depart au dernier arrive. Les snapshots actuels ne portent pas cette
 * information : le cas « tous a t = 0 » est donc le cas courant.
 *
 * Complexite : `buildReplay` construit une fois les segments de chaque
 * athlete ; `at()` est lineaire par athlete (recherche binaire dans ses
 * segments, puis tri du classement reconstruit).
 */

import type { AthleteShooting, AthleteState, LiveRaceSnapshot } from '../data/types';
import { formatRaceTime } from './time';

export type ReplayMode = 'continuous' | 'facts';

export interface ReplayFrame {
  t: number;
  athletes: AthleteState[];
  leaderId: string | null;
}

export interface ReplayHighlight {
  t: number;
  kind: 'start' | 'shooting' | 'lead' | 'finish';
  label: string;
  athleteId?: string;
  stage?: number;
}

export interface Replay {
  duration: number;
  highlights: ReplayHighlight[];
  at(t: number, mode: ReplayMode): ReplayFrame;
  /**
   * true si au moins un athlete part apres le premier. Absent ou false :
   * les heures de depart individuelles manquaient, tout le monde part a t = 0.
   */
  staggeredStarts?: boolean;
}

/* ------------------------------------------------------------------ */
/* Constantes de modelisation                                          */
/* ------------------------------------------------------------------ */

/** Pas de tir couche : 28 s de base, 6 s par cible manquee. */
const PRONE_BASE = 28;
const PRONE_PER_MISS = 6;

/** Pas de tir debout : 32 s de base, 7 s par cible manquee. */
const STANDING_BASE = 32;
const STANDING_PER_MISS = 7;

/** Boucle de penalite : environ 22 s par tour. */
const PENALTY_LAP_SECONDS = 22;

/** Temps de penalite de secours si la course ne le precise pas (individuel). */
const FALLBACK_PENALTY_SECONDS = 60;

/** Part maximale du temps final consacree aux tirs et penalites (garde-fou). */
const MAX_FIXED_SHARE = 0.9;

/** Fenetre de certitude du mode « faits reels », en secondes. */
const CERTAINTY_WINDOW = 2;

/** Nombre de athletes du classement retenus comme « temps fort » au tir. */
const CONTENDER_COUNT = 5;

/** Duree minimale pendant laquelle un nouveau leader doit se maintenir. */
const LEAD_STABILITY = 3;

/** Duree minimale d'un replay exploitable, en secondes. */
const MIN_DURATION = 1;

/** Profil de ski : premier tour plus rapide, dernier plus lent. */
const SKI_FIRST_WEIGHT = 0.94;
const SKI_LAST_WEIGHT = 1.06;

/* ------------------------------------------------------------------ */
/* Structures internes                                                 */
/* ------------------------------------------------------------------ */

type SegmentKind = 'ski' | 'shoot';
type PenaltyModel = 'laps' | 'time' | 'none';

interface Segment {
  kind: SegmentKind;
  /** debut du segment, en secondes depuis le depart de l'athlete */
  start: number;
  /** fin du segment, en secondes depuis le depart de l'athlete */
  end: number;
  /** progression au debut du segment, dans [0, 1] */
  from: number;
  /** progression a la fin du segment, dans [0, 1] */
  to: number;
  /** index du pas de tir, null pour un segment de ski */
  stage: number | null;
  /** nombre de pas de tir termines a cet instant */
  done: number;
}

interface Timeline {
  athlete: AthleteState;
  /** decalage de depart, en secondes depuis le premier depart (t = 0) */
  start: number;
  /** temps de course officiel, en secondes */
  totalTime: number;
  /** instant global d'arrivee, en secondes */
  finish: number;
  segments: Segment[];
  shooting: AthleteShooting[];
  /** `prefixes[n]` = les n premiers pas de tir, precalcules une fois */
  prefixes: AthleteShooting[][];
  /** `missPrefix[n]` = cibles manquees apres n pas de tir */
  missPrefix: number[];
  /** `lapPrefix[n]` = tours de penalite effectues apres n pas de tir */
  lapPrefix: number[];
  /** cibles manquees par pas de tir */
  missByStage: number[];
  model: PenaltyModel;
}

/** Etat d'un athlete a un instant precis, avant classement. */
interface AthleteSnapshot {
  phase: AthleteState['phase'];
  progress: number;
  shootingStage: number | null;
  done: number;
  /** temps ecoule depuis son depart, null s'il n'est pas parti */
  elapsed: number | null;
  finished: boolean;
}

interface RankedRow {
  timeline: Timeline;
  snapshot: AthleteSnapshot;
  /** instant ou l'athlete a atteint sa progression courante */
  arrival: number;
  rank: number;
  behind: number;
}

/* ------------------------------------------------------------------ */
/* Petites aides numeriques                                            */
/* ------------------------------------------------------------------ */

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

function sum(values: number[]): number {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

/* ------------------------------------------------------------------ */
/* Construction des chronologies                                       */
/* ------------------------------------------------------------------ */

/**
 * Decalage de depart reel si la donnee le porte, sinon 0.
 * Le contrat `AthleteState` ne prevoit pas ce champ : on lit donc, sans
 * l'exiger, une eventuelle heure de depart ajoutee par le producteur du
 * snapshot. L'absence d'information est le cas normal et donne 0.
 */
function readStartOffset(athlete: AthleteState, raceStartMs: number): number {
  const extra = athlete as AthleteState & { startOffset?: unknown; startTime?: unknown };

  if (typeof extra.startOffset === 'number' && Number.isFinite(extra.startOffset)) {
    return extra.startOffset;
  }

  if (typeof extra.startTime === 'string' && Number.isFinite(raceStartMs)) {
    const parsed = Date.parse(extra.startTime);
    if (Number.isFinite(parsed)) return Math.max(0, (parsed - raceStartMs) / 1000);
  }

  return 0;
}

/** Position de style « couche / debout » pour un libelle. */
function positionWord(prone: boolean): string {
  return prone ? 'couché' : 'debout';
}

/** Nombre de cibles manquees dans un pas de tir. */
function missesOf(stage: AthleteShooting | undefined): number {
  if (!stage || !Array.isArray(stage.shots)) return 0;
  let misses = 0;
  for (const hit of stage.shots) if (!hit) misses += 1;
  return misses;
}

/**
 * Construit les segments d'un athlete.
 *
 * Ordre : ski, pas de tir (+ penalite), ski, pas de tir (+ penalite), ...,
 * ski final. Les durees de ski sont calculees par difference pour que la
 * somme des segments egale exactement le temps final officiel.
 */
function buildTimeline(athlete: AthleteState, start: number, penaltySeconds: number): Timeline {
  const totalTime = Math.max(0, athlete.totalTime ?? 0);
  const declared = Array.isArray(athlete.shooting) ? athlete.shooting : [];

  // On normalise les index de pas de tir : le tableau fait foi par son ordre.
  const shooting: AthleteShooting[] = declared.map((stage, index) => ({
    stage: index,
    prone: Boolean(stage?.prone),
    shots: Array.isArray(stage?.shots) ? [...stage.shots] : [],
  }));

  const missByStage = shooting.map((stage) => missesOf(stage));
  const totalMisses = sum(missByStage);

  // Modele de sanction : la course qui chronometre une penalite (individuel)
  // prime ; sinon on compte des tours de penalite par cible manquee.
  const model: PenaltyModel =
    penaltySeconds > 0 ? 'time' : totalMisses > 0 || athlete.penaltyLaps > 0 ? 'laps' : 'none';

  const perMiss =
    model === 'laps'
      ? PENALTY_LAP_SECONDS
      : model === 'time'
        ? penaltySeconds > 0
          ? penaltySeconds
          : FALLBACK_PENALTY_SECONDS
        : 0;

  // Cout fixe de chaque pas de tir : tir + sanction eventuelle.
  const costs = shooting.map((stage, index) => {
    const misses = missByStage[index] ?? 0;
    const base = stage.prone ? PRONE_BASE : STANDING_BASE;
    const per = stage.prone ? PRONE_PER_MISS : STANDING_PER_MISS;
    return {
      shoot: base + per * misses,
      penalty: model === 'none' ? 0 : misses * perMiss,
    };
  });

  let fixed = sum(costs.map((cost) => cost.shoot + cost.penalty));

  // Garde-fou : un temps final anormalement court ne doit pas produire des
  // durees de ski negatives. On comprime tirs et penalites a 90 % du total.
  const cap = totalTime * MAX_FIXED_SHARE;
  if (fixed > cap && fixed > 0) {
    const ratio = cap / fixed;
    for (const cost of costs) {
      cost.shoot *= ratio;
      cost.penalty *= ratio;
    }
    fixed = cap;
  }

  const legs = shooting.length + 1;
  const remaining = Math.max(0, totalTime - fixed);

  // Profil de ski : le premier tour est plus rapide, le dernier plus lent.
  const weights = Array.from({ length: legs }, (_, index) => {
    if (legs <= 1) return 1;
    const ramp = index / (legs - 1);
    return SKI_FIRST_WEIGHT + (SKI_LAST_WEIGHT - SKI_FIRST_WEIGHT) * ramp;
  });
  const weightSum = sum(weights) || 1;

  const segments: Segment[] = [];
  let cursor = 0;

  for (let leg = 0; leg < legs; leg += 1) {
    const from = leg / legs;
    const to = (leg + 1) / legs;
    const duration = (remaining * weights[leg]) / weightSum;
    segments.push({
      kind: 'ski',
      start: cursor,
      end: cursor + duration,
      from,
      to,
      stage: null,
      done: leg,
    });
    cursor += duration;

    if (leg < shooting.length) {
      const cost = costs[leg];
      const block = cost.shoot + cost.penalty;
      segments.push({
        kind: 'shoot',
        start: cursor,
        end: cursor + block,
        from: to,
        to,
        stage: leg,
        done: leg,
      });
      cursor += block;
    }
  }

  // Le dernier segment est cale sur le temps final exact : la somme des
  // durees retombe sur `totalTime` a la precision du flottant.
  const last = segments[segments.length - 1];
  if (last) last.end = totalTime;

  // Les segments de duree nulle (temps final degenere) sont ecartes : ils
  // rendraient la recherche binaire ambigue.
  const playable = segments.filter((segment) => segment.end - segment.start > 1e-6);
  if (playable.length === 0) {
    playable.push({
      kind: 'ski',
      start: 0,
      end: totalTime,
      from: 0,
      to: 1,
      stage: null,
      done: 0,
    });
  }

  const prefixes: AthleteShooting[][] = [[]];
  const missPrefix = [0];
  const lapPrefix = [0];
  for (let index = 0; index < shooting.length; index += 1) {
    prefixes.push(shooting.slice(0, index + 1));
    missPrefix.push((missPrefix[index] ?? 0) + (missByStage[index] ?? 0));
    const laps = model === 'laps' ? (missByStage[index] ?? 0) : 0;
    lapPrefix.push((lapPrefix[index] ?? 0) + laps);
  }

  return {
    athlete,
    start,
    totalTime,
    finish: start + totalTime,
    segments: playable,
    shooting,
    prefixes,
    missPrefix,
    lapPrefix,
    missByStage,
    model,
  };
}

/* ------------------------------------------------------------------ */
/* Lecture d'une chronologie                                           */
/* ------------------------------------------------------------------ */

/** Segment actif a l'instant local donne (recherche binaire). */
function segmentAt(timeline: Timeline, local: number): Segment | null {
  const segments = timeline.segments;
  let low = 0;
  let high = segments.length - 1;

  while (low <= high) {
    const middle = (low + high) >> 1;
    const segment = segments[middle];
    if (local < segment.start) high = middle - 1;
    else if (local >= segment.end) low = middle + 1;
    else return segment;
  }

  return null;
}

/** Etat d'un athlete a `local` secondes de son propre depart. */
function snapshotAt(timeline: Timeline, local: number): AthleteSnapshot {
  if (local < 0) {
    return { phase: 'waiting', progress: 0, shootingStage: null, done: 0, elapsed: null, finished: false };
  }

  if (local >= timeline.totalTime) {
    return {
      phase: 'finished',
      progress: 1,
      shootingStage: null,
      done: timeline.shooting.length,
      elapsed: timeline.totalTime,
      finished: true,
    };
  }

  const segment = segmentAt(timeline, local);

  // Filet de securite : ne doit pas arriver, les segments couvrent [0, total].
  if (!segment) {
    return {
      phase: 'course',
      progress: clamp01(local / (timeline.totalTime || 1)),
      shootingStage: null,
      done: 0,
      elapsed: local,
      finished: false,
    };
  }

  if (segment.kind === 'shoot') {
    return {
      phase: 'shooting',
      progress: segment.from,
      shootingStage: segment.stage,
      done: segment.done,
      elapsed: local,
      finished: false,
    };
  }

  const span = segment.end - segment.start;
  const ratio = span > 0 ? clamp01((local - segment.start) / span) : 0;

  return {
    phase: 'course',
    progress: segment.from + (segment.to - segment.from) * ratio,
    shootingStage: null,
    done: segment.done,
    elapsed: local,
    finished: false,
  };
}

/**
 * Instant (temps local) ou l'athlete a atteint pour la premiere fois la
 * progression `progress`. Sert au calcul des ecarts : on compare deux
 * athletes au meme point du parcours, pas a la meme heure.
 */
function arrivalAt(timeline: Timeline, progress: number): number {
  if (progress <= 0) return 0;
  if (progress >= 1) return timeline.totalTime;

  for (const segment of timeline.segments) {
    if (segment.kind === 'ski') {
      if (progress <= segment.to + 1e-9) {
        const span = segment.to - segment.from;
        const ratio = span > 1e-9 ? clamp01((progress - segment.from) / span) : 0;
        return segment.start + ratio * (segment.end - segment.start);
      }
    } else if (progress <= segment.from + 1e-9) {
      return segment.start;
    }
  }

  return timeline.totalTime;
}

/** Progression d'un athlete a l'instant global `t`, -1 s'il n'est pas parti. */
function progressAt(timeline: Timeline, t: number): number {
  const local = t - timeline.start;
  if (local < 0) return -1;
  if (local >= timeline.totalTime) return 1;

  const segment = segmentAt(timeline, local);
  if (!segment) return -1;
  if (segment.kind === 'shoot') return segment.from;

  const span = segment.end - segment.start;
  const ratio = span > 0 ? clamp01((local - segment.start) / span) : 0;
  return segment.from + (segment.to - segment.from) * ratio;
}

/** L'athlete est-il dans une fenetre « certaine » autour d'un fait officiel ? */
function isCertain(timeline: Timeline, t: number): boolean {
  const local = t - timeline.start;

  if (local < -CERTAINTY_WINDOW) return false;
  if (local > timeline.totalTime + CERTAINTY_WINDOW) return false;

  // Depart et arrivee : la seule incertitude est la seconde pres.
  if (Math.abs(local) <= CERTAINTY_WINDOW) return true;
  if (Math.abs(local - timeline.totalTime) <= CERTAINTY_WINDOW) return true;

  // Pas de tir : la presence au stand est certaine, l'instant de chaque balle
  // ne l'est pas. On garde donc toute la fenetre du tir, plus deux secondes.
  for (const segment of timeline.segments) {
    if (segment.kind !== 'shoot') continue;
    if (local >= segment.start - CERTAINTY_WINDOW && local <= segment.end + CERTAINTY_WINDOW) {
      return true;
    }
  }

  return false;
}

/* ------------------------------------------------------------------ */
/* Classement reconstruit                                              */
/* ------------------------------------------------------------------ */

function tieBreak(a: AthleteState, b: AthleteState): number {
  const bibA = a.bib ?? Number.MAX_SAFE_INTEGER;
  const bibB = b.bib ?? Number.MAX_SAFE_INTEGER;
  if (bibA !== bibB) return bibA - bibB;
  return a.ibuId < b.ibuId ? -1 : a.ibuId > b.ibuId ? 1 : 0;
}

/**
 * Ordre sur le parcours : progression decroissante, puis instant d'arrivee
 * au point courant croissant (a progression egale, celui qui est passe le
 * premier est devant). Sans ce second critere, tous les athletes arretes au
 * meme pas de tir seraient ex aequo et le leader scintillerait.
 */
function comparePosition(
  progressA: number,
  arrivalA: number,
  athleteA: AthleteState,
  progressB: number,
  arrivalB: number,
  athleteB: AthleteState,
): number {
  if (Math.abs(progressA - progressB) > 1e-9) return progressB - progressA;
  if (Math.abs(arrivalA - arrivalB) > 1e-9) return arrivalA - arrivalB;
  return tieBreak(athleteA, athleteB);
}

/** Comparaison de deux athletes sur la piste : le plus avance d'abord. */
function compareRows(a: RankedRow, b: RankedRow): number {
  return comparePosition(
    a.snapshot.progress,
    a.arrival,
    a.timeline.athlete,
    b.snapshot.progress,
    b.arrival,
    b.timeline.athlete,
  );
}

/** Leader reconstruit a un instant global (null si personne n'est parti). */
function leaderAt(timelines: Timeline[], t: number): Timeline | null {
  let best: Timeline | null = null;
  let bestProgress = -1;
  let bestArrival = 0;

  for (const timeline of timelines) {
    const progress = progressAt(timeline, t);
    if (progress < 0) continue;

    const arrival = arrivalAt(timeline, progress);

    if (best === null) {
      best = timeline;
      bestProgress = progress;
      bestArrival = arrival;
      continue;
    }

    const order = comparePosition(
      progress,
      arrival,
      timeline.athlete,
      bestProgress,
      bestArrival,
      best.athlete,
    );
    if (order < 0) {
      best = timeline;
      bestProgress = progress;
      bestArrival = arrival;
    }
  }

  return best;
}

/** Identifiants des athletes du top `count` a l'instant global donne. */
function contendersAt(timelines: Timeline[], t: number, count: number): Set<string> {
  const ranked = timelines
    .map((timeline) => {
      const progress = progressAt(timeline, t);
      return { timeline, progress, arrival: progress < 0 ? 0 : arrivalAt(timeline, progress) };
    })
    .filter((entry) => entry.progress >= 0)
    .sort((a, b) =>
      comparePosition(
        a.progress,
        a.arrival,
        a.timeline.athlete,
        b.progress,
        b.arrival,
        b.timeline.athlete,
      ),
    )
    .slice(0, count);

  return new Set(ranked.map((entry) => entry.timeline.athlete.ibuId));
}

/* ------------------------------------------------------------------ */
/* Temps forts                                                         */
/* ------------------------------------------------------------------ */

function shootingHighlightLabel(timeline: Timeline, stage: number): string {
  const shooting = timeline.shooting[stage];
  const name = timeline.athlete.shortName || timeline.athlete.name;
  const misses = timeline.missByStage[stage] ?? 0;
  const result = misses === 0 ? 'sans faute' : `${misses} manque${misses > 1 ? 's' : ''}`;
  return `Tir ${stage + 1} ${positionWord(Boolean(shooting?.prone))} — ${name}, ${result}`;
}

function kindOrder(kind: ReplayHighlight['kind']): number {
  if (kind === 'start') return 0;
  if (kind === 'shooting') return 1;
  if (kind === 'lead') return 2;
  return 3;
}

/**
 * Chapitres du replay : depart, tirs des hommes en vue (top 5 au moment du
 * passage, plus ceux du vainqueur), changements de leader stables et arrivee
 * du vainqueur. Tries par instant croissant, sans doublon.
 */
function buildHighlights(
  timelines: Timeline[],
  duration: number,
  staggered: boolean,
): ReplayHighlight[] {
  const list: ReplayHighlight[] = [];

  // Vainqueur : le temps de course le plus court.
  let winner: Timeline | null = null;
  for (const timeline of timelines) {
    if (!winner || timeline.totalTime < winner.totalTime) winner = timeline;
  }

  list.push({
    t: 0,
    kind: 'start',
    label: staggered ? 'Premier départ' : 'Départ de la course',
  });

  // Un chapitre par passage au pas de tir des athletes en vue : la liste
  // complete (102 athletes x 2 tirs) serait illisible sur la timeline.
  for (const timeline of timelines) {
    for (const segment of timeline.segments) {
      if (segment.kind !== 'shoot' || segment.stage === null) continue;

      const instant = timeline.start + segment.start;
      if (instant > duration) continue;

      const isWinner = timeline === winner;
      if (!isWinner && !contendersAt(timelines, instant, CONTENDER_COUNT).has(timeline.athlete.ibuId)) {
        continue;
      }

      list.push({
        t: instant,
        kind: 'shooting',
        label: shootingHighlightLabel(timeline, segment.stage),
        athleteId: timeline.athlete.ibuId,
        stage: segment.stage,
      });
    }
  }

  // Changements de leader : balayage au pas de 0,25 s a 1 s, puis filtrage
  // des bascules trop breves (moins de 3 s) pour eviter le scintillement.
  const step = Math.max(0.25, duration / 4000);
  const changes: Array<{ t: number; timeline: Timeline }> = [];
  let current = leaderAt(timelines, 0);

  for (let instant = step; instant <= duration; instant += step) {
    const next = leaderAt(timelines, instant);
    if (!next) continue;
    if (current && next !== current) {
      changes.push({ t: instant, timeline: next });
      current = next;
    } else if (!current) {
      current = next;
    }
  }

  let leaderId = leaderAt(timelines, 0)?.athlete.ibuId ?? null;
  for (let index = 0; index < changes.length; index += 1) {
    const change = changes[index];
    const following = changes[index + 1];
    const stable = !following || following.t - change.t >= LEAD_STABILITY;

    if (!stable) continue;
    // Premieres secondes : simple tri du peloton au depart, pas un fait.
    if (change.t < 1) continue;
    // Retour au leader precedent apres une bascule trop breve : doublon.
    if (change.timeline.athlete.ibuId === leaderId) continue;

    leaderId = change.timeline.athlete.ibuId;
    list.push({
      t: Math.min(change.t, duration),
      kind: 'lead',
      label: `Nouveau leader — ${change.timeline.athlete.name}`,
      athleteId: change.timeline.athlete.ibuId,
    });
  }

  if (winner) {
    list.push({
      t: Math.min(winner.finish, duration),
      kind: 'finish',
      label: `Arrivée — ${winner.athlete.name} en ${formatRaceTime(winner.totalTime)}`,
      athleteId: winner.athlete.ibuId,
    });
  }

  list.sort((a, b) => a.t - b.t || kindOrder(a.kind) - kindOrder(b.kind));

  const seen = new Set<string>();
  return list.filter((highlight) => {
    const key = [
      highlight.kind,
      highlight.athleteId ?? '',
      highlight.stage ?? '',
      highlight.t.toFixed(2),
    ].join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/* ------------------------------------------------------------------ */
/* Diagnostic (tests)                                                  */
/* ------------------------------------------------------------------ */

export interface ReplaySegmentView {
  kind: 'ski' | 'shoot';
  start: number;
  end: number;
  duration: number;
  stage: number | null;
}

/** Chronologies construites, pour l'inspection et les tests. */
const timelinesByReplay = new WeakMap<Replay, Timeline[]>();

/**
 * Segments reconstruits d'un athlete (ski et pas de tir), dans l'ordre.
 * Diagnostic uniquement : la somme des durees egale son temps final.
 */
export function replaySegments(replay: Replay, ibuId: string): ReplaySegmentView[] {
  const timelines = timelinesByReplay.get(replay);
  const timeline = timelines?.find((item) => item.athlete.ibuId === ibuId);
  if (!timeline) return [];

  return timeline.segments.map((segment) => ({
    kind: segment.kind,
    start: segment.start,
    end: segment.end,
    duration: segment.end - segment.start,
    stage: segment.stage,
  }));
}

/* ------------------------------------------------------------------ */
/* Point d'entree                                                      */
/* ------------------------------------------------------------------ */

/**
 * Construit le replay d'une course terminee.
 * Renvoie null si moins de deux athletes ont un temps final exploitable.
 */
export function buildReplay(snapshot: LiveRaceSnapshot): Replay | null {
  if (!snapshot || !Array.isArray(snapshot.athletes)) return null;

  const usable = snapshot.athletes.filter(
    (athlete): athlete is AthleteState =>
      Boolean(athlete) &&
      typeof athlete.ibuId === 'string' &&
      Number.isFinite(athlete.totalTime) &&
      (athlete.totalTime ?? 0) > 0,
  );

  if (usable.length < 2) return null;

  const race = snapshot.race;
  const penaltySeconds = Math.max(0, Number(race?.penaltySeconds) || 0);
  const raceStartMs = race?.startTime ? Date.parse(race.startTime) : Number.NaN;

  // Depart : on retranche le premier depart pour que le replay commence a 0.
  const rawStarts = usable.map((athlete) => readStartOffset(athlete, raceStartMs));
  const firstStart = Math.min(...rawStarts);

  const timelines = usable.map((athlete, index) =>
    buildTimeline(athlete, rawStarts[index] - firstStart, penaltySeconds),
  );

  // Ordre stable : heure de depart puis dossard (deterministe d'un build a
  // l'autre, utile pour les tests et pour la scene).
  timelines.sort((a, b) => a.start - b.start || tieBreak(a.athlete, b.athlete));

  const duration = Math.max(0, ...timelines.map((timeline) => timeline.finish));
  if (duration < MIN_DURATION) return null;

  const staggered = timelines.some((timeline) => timeline.start > 0.5);
  const highlights = buildHighlights(timelines, duration, staggered);

  const at = (t: number, mode: ReplayMode): ReplayFrame => {
    const instant = clamp(Number.isFinite(t) ? t : 0, 0, duration);
    const ranked: RankedRow[] = [];
    const pending: Array<{ timeline: Timeline; snapshot: AthleteSnapshot }> = [];

    for (const timeline of timelines) {
      const snapshot = snapshotAt(timeline, instant - timeline.start);
      if (snapshot.phase === 'waiting') {
        pending.push({ timeline, snapshot });
      } else {
        ranked.push({
          timeline,
          snapshot,
          arrival: arrivalAt(timeline, snapshot.progress),
          rank: 0,
          behind: 0,
        });
      }
    }

    ranked.sort(compareRows);

    const leader = ranked[0] ?? null;
    for (let index = 0; index < ranked.length; index += 1) {
      const row = ranked[index];
      row.rank = index + 1;

      if (index === 0 || !leader) {
        row.behind = 0;
        continue;
      }

      // Ecart au point de progression : instant ou l'athlete a atteint ce
      // point moins instant ou le leader l'a atteint. Positif = l'athlete est
      // passe apres le leader, donc derriere. Deux athletes dans le meme
      // secteur (meme pas de tir) ont un ecart sous-estime, comme sur un
      // chrono intermediaire.
      const point = row.snapshot.progress;
      row.behind = Math.max(0, arrivalAt(row.timeline, point) - arrivalAt(leader.timeline, point));
    }

    const toAthlete = (timeline: Timeline, snapshot: AthleteSnapshot): AthleteState => ({
      ...timeline.athlete,
      rank: null,
      totalTime:
        snapshot.phase === 'waiting'
          ? null
          : snapshot.finished
            ? timeline.totalTime
            : snapshot.elapsed,
      behind: null,
      shooting: timeline.prefixes[snapshot.done] ?? timeline.shooting,
      misses: timeline.missPrefix[snapshot.done] ?? 0,
      penaltyLaps: timeline.lapPrefix[snapshot.done] ?? 0,
      progress: snapshot.progress,
      phase: snapshot.phase,
      shootingStage: snapshot.shootingStage,
    });

    const athletes: AthleteState[] = [];

    for (const row of ranked) {
      if (mode === 'facts' && !isCertain(row.timeline, instant)) continue;
      const athlete = toAthlete(row.timeline, row.snapshot);
      athlete.rank = row.rank;
      athlete.behind = row.behind;
      athletes.push(athlete);
    }

    if (mode === 'continuous') {
      for (const entry of pending) athletes.push(toAthlete(entry.timeline, entry.snapshot));
    }

    // `leaderId` suit le classement complet, meme en mode « faits reels » ou
    // le leader peut ne pas figurer dans `athletes` (il n'est pas dans une
    // fenetre certaine). L'identite du leader reste un fait, sa visibilite non.
    return { t: instant, athletes, leaderId: leader?.timeline.athlete.ibuId ?? null };
  };

  const replay: Replay = { duration, highlights, at, staggeredStarts: staggered };
  timelinesByReplay.set(replay, timelines);
  return replay;
}
