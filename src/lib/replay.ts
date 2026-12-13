/**
 * Moteur de reconstitution (« replay ») d'une course de biathlon terminee.
 *
 * Ce que l'on sait, et qui est officiel :
 *  - le temps final de chaque athlete (`AthleteState.totalTime`) ;
 *  - ses tirs, pas de tir par pas de tir (`AthleteState.shooting`), donc le
 *    nombre exact de cibles manquees a chaque passage ;
 *  - en relais, le temps cumule a chaque passage de relais et les tirs de
 *    chaque relayeur (lignes `Leg > 0` du flux IBU) ;
 *  - l'heure de depart individuelle quand l'IBU la publie (`startTime` ISO ou
 *    `startOffset` en secondes).
 *
 * Ce que l'on ne sait pas : les temps de passage sur la piste, sauf en relais
 * ou les passages de relais sont chronometres. Ils sont donc ESTIMES. La
 * reconstitution repose sur quatre choix, assumes et documentes :
 *
 *  1. Duree d'un pas de tir : 28 s de base + 6 s par cible manquee en couche,
 *     32 s + 7 s par cible manquee debout (temps de mise en joue et de
 *     rechargement compris).
 *  2. Sanction des cibles manquees : 22 s de boucle de penalite par manque
 *     (sprint, poursuite, mass start) ; en individuel, la course ajoute son
 *     temps de penalite (`race.penaltySeconds`, 60 s) sans boucle, et ce
 *     temps est impute au ski qui suit le tir : l'athlete ne s'arrete pas.
 *     Le choix se fait sur les donnees de l'athlete (`penaltyLaps`) et de la
 *     course (`penaltySeconds`).
 *  3. Ski : tout le temps restant (temps final moins tirs moins penalites)
 *     est reparti sur les portions de piste entre les pas de tir, avec un
 *     profil legerement plus rapide au premier tour et plus lent dans le
 *     dernier. En relais, la duree de chaque passage est le temps officiel
 *     du relayeur : seules les portions de ski internes sont estimees.
 *  4. La somme des segments d'un athlete retombe exactement sur son temps
 *     final officiel (dernier segment cale dessus).
 *
 * Consequence : la position d'un athlete entre deux passages au pas de tir
 * est plausible, pas exacte. L'interface doit l'annoncer clairement
 * (« reconstitution ») et ne jamais presenter un ecart interpole comme une
 * donnee officielle.
 *
 * Reperes de progression : `progress` va de 0 (ligne de depart) a 1 (ligne
 * d'arrivee). Chaque tour de piste se termine au pas de tir : le pas de tir
 * i se situe donc a `(i + 1) / (nombre de pas de tir + 1)`, pour toutes les
 * courses, relais compris (les passages ne changent que les durees).
 *
 * Position 3D : chaque etat emis porte `loopT`, la position sur la boucle
 * physique, egale a `wrap01(progress * (nombre de pas de tir + 1))`. Elle
 * vaut 0 au stade, donc a chaque entree au pas de tir, et evite que la scene
 * ne fasse sauter l'athlete du debut du trace au tapis de tir. 0 aussi pour
 * `waiting` et `finished`.
 *
 * Le depart : si le snapshot porte une heure de depart par athlete
 * (`startTime` ISO ou `startOffset` en secondes, champs optionnels), elle est
 * utilisee comme decalage reel, a condition qu'elle existe pour TOUS les
 * athletes retenus. Des heures partielles ne sont pas completes par une
 * valeur inventee : le replay repasse alors en depart simultane et l'annonce
 * (`ReplayStartInfo.missing`). Sans aucune heure, tous partent a t = 0.
 *
 * Complexite : `buildReplay` construit une fois les segments, les fenetres de
 * certitude et les bornes d'arrivee de chaque athlete. `at()` fait une
 * recherche binaire par athlete, trie le classement reconstruit, puis met en
 * cache la derniere image demandee (le panneau et la scene lisent la meme).
 */

import type { AthleteLeg, AthleteShooting, AthleteState, LiveRaceSnapshot } from '../data/types';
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
  /**
   * true quand l'instant du fait est reconstitue (passage au tir, bascule de
   * leader). false pour un instant officiel (depart, arrivee).
   */
  estimated?: boolean;
}

/** Comment les athletes prennent le depart, et d'ou vient l'information. */
export interface ReplayStartInfo {
  mode: 'staggered' | 'simultaneous';
  /** true si les heures viennent des donnees IBU pour tous les athletes */
  published: boolean;
  /** format officiel de la course : intervalles, depart groupe, inconnu */
  format: 'interval' | 'mass' | 'unknown';
  /** ecart entre le premier et le dernier depart, en secondes */
  spread: number;
  /** athletes sans heure de depart alors que d'autres en ont une */
  missing: number;
  /** premier athlete a s'elancer, null si le replay n'a pas d'athlete */
  firstId: string | null;
}

export interface Replay {
  duration: number;
  highlights: ReplayHighlight[];
  /** etat complet des athletes engages (relais recomposes en equipes) */
  roster: AthleteState[];
  /** nombre de pas de tir du format, utile aux panneaux */
  stages: number;
  /** comment le depart a ete reconstitue */
  start: ReplayStartInfo;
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

/** Part maximale du temps final consacree aux tirs et penalites (garde-fou). */
const MAX_FIXED_SHARE = 0.9;

/** Fenetre de certitude du mode « faits reels », en secondes. */
const CERTAINTY_WINDOW = 2;

/** Nombre d'athletes du classement retenus comme « temps fort » au tir. */
const CONTENDER_COUNT = 5;

/** Duree minimale pendant laquelle un nouveau leader doit se maintenir. */
const LEAD_STABILITY = 3;

/** Nombre maximal de changements de leader retenus comme chapitres. */
const MAX_LEAD_HIGHLIGHTS = 24;

/** Nombre maximal d'echantillons pour suivre les bascules de leader. */
const LEAD_SAMPLE_CAP = 5000;

/** Duree minimale d'un replay exploitable, en secondes. */
const MIN_DURATION = 1;

/** Ecart minimal entre deux departs pour parler de departs echelonnes. */
const STAGGER_THRESHOLD = 0.5;

/** Profil de ski : premier tour plus rapide, dernier plus lent. */
const SKI_FIRST_WEIGHT = 0.94;
const SKI_LAST_WEIGHT = 1.06;

/** Formats ou le depart groupe est la regle officielle. */
const MASS_START_DISCIPLINES = new Set(['RL', 'MR', 'MS']);

/** Formats a depart individuel (intervalles publies par l'IBU). */
const INTERVAL_DISCIPLINES = new Set(['SP', 'IN', 'PU']);

/** Formats de relais : les lignes `Leg > 0` decrivent des passages. */
const RELAY_DISCIPLINES = new Set(['RL', 'MR']);

/* ------------------------------------------------------------------ */
/* Structures internes                                                 */
/* ------------------------------------------------------------------ */

type SegmentKind = 'ski' | 'shoot' | 'penalty';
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

/** Borne d'arrivee : instant ou une progression est atteinte pour la 1re fois. */
interface ArrivalAnchor {
  progress: number;
  time: number;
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
  /** bornes (progress, instant) triees, pour les ecarts */
  anchors: ArrivalAnchor[];
  /** fenetres locales ou l'etat est certain, triees et fusionnees */
  certain: Array<[number, number]>;
  /**
   * Nombre de tours de la boucle physique : une portion de ski par pas de tir,
   * plus la derniere. `loopT = progress * loopCount` modulo 1 donne la position
   * sur la boucle 3D et vaut 0 a chaque entree au stand.
   */
  loopCount: number;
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

interface LeadRun {
  timeline: Timeline;
  start: number;
  end: number;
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

/** Ramene une valeur dans [0, 1) : position sur une boucle fermee. */
function wrap01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const wrapped = value % 1;
  return wrapped < 0 ? wrapped + 1 : wrapped;
}

/**
 * Position sur la boucle physique. 0 et 1 designent le meme point : les
 * erreurs d'arrondi (7/9 * 9 = 6.999999999999999 en relais) ne doivent pas
 * placer l'athlete juste avant le stand au lieu du stand lui-meme. On ramene
 * donc a 0 toute valeur a moins d'un millionieme d'un tour des bornes.
 */
function loopPosition(progress: number, loopCount: number): number {
  const value = wrap01(progress * loopCount);
  return value < 1e-6 || value > 1 - 1e-6 ? 0 : value;
}

/* ------------------------------------------------------------------ */
/* Depart : lecture des heures publiees                                */
/* ------------------------------------------------------------------ */

/** Instant ISO exploitable (annee >= 2000), sinon NaN. */
function parseStartTime(value: unknown): number {
  if (typeof value !== 'string') return Number.NaN;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return Number.NaN;
  // L'API renvoie parfois "0001-01-01T00:00:00" pour une heure absente.
  if (parsed < Date.UTC(2000, 0, 1)) return Number.NaN;
  return parsed;
}

/**
 * Decalages de depart, en secondes depuis le premier depart.
 * Aucune valeur inventee : si un athlete n'a pas d'heure exploitable, on
 * renonce aux departs echelonnes pour toute la course et on le signale.
 */
function resolveStarts(
  athletes: AthleteState[],
  discipline: string,
): { offsets: number[]; info: ReplayStartInfo } {
  const format: ReplayStartInfo['format'] = MASS_START_DISCIPLINES.has(discipline)
    ? 'mass'
    : INTERVAL_DISCIPLINES.has(discipline)
      ? 'interval'
      : 'unknown';

  const numeric: number[] = [];
  const absolute: number[] = [];
  let numericCount = 0;
  let absoluteCount = 0;

  for (const athlete of athletes) {
    const offsets = athlete as AthleteState & { startOffset?: unknown };
    const numericValue =
      typeof offsets.startOffset === 'number' && Number.isFinite(offsets.startOffset)
        ? offsets.startOffset
        : null;
    const absoluteValue = parseStartTime((athlete as AthleteState & { startTime?: unknown }).startTime);

    if (numericValue !== null) {
      numericCount += 1;
      numeric.push(numericValue);
    } else {
      numeric.push(Number.NaN);
    }

    if (Number.isFinite(absoluteValue)) {
      absoluteCount += 1;
      absolute.push(absoluteValue);
    } else {
      absolute.push(Number.NaN);
    }
  }

  const total = athletes.length;
  let published = false;
  let raw: number[] = athletes.map(() => 0);

  if (numericCount === total) {
    published = true;
    raw = numeric;
  } else if (absoluteCount === total) {
    published = true;
    const first = Math.min(...absolute);
    raw = absolute.map((value) => Math.max(0, (value - first) / 1000));
  }

  const missing = published ? 0 : Math.max(0, total - Math.max(numericCount, absoluteCount));

  if (!published) {
    return {
      offsets: athletes.map(() => 0),
      info: { mode: 'simultaneous', published: false, format, spread: 0, missing, firstId: null },
    };
  }

  // Garde-fou : une heure aberrante (plus de six heures d'ecart) est ignoree.
  const spread = Math.max(...raw) - Math.min(...raw);
  if (!Number.isFinite(spread) || spread > 6 * 3600) {
    return {
      offsets: athletes.map(() => 0),
      info: { mode: 'simultaneous', published: false, format, spread: 0, missing: total, firstId: null },
    };
  }

  const firstIndex = raw.indexOf(Math.min(...raw));
  return {
    offsets: raw,
    info: {
      mode: spread > STAGGER_THRESHOLD ? 'staggered' : 'simultaneous',
      published: true,
      format,
      spread,
      missing: 0,
      firstId: athletes[firstIndex]?.ibuId ?? null,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Relais : recomposition des equipes et des passages                  */
/* ------------------------------------------------------------------ */

function renumber(stages: AthleteShooting[], offset: number): AthleteShooting[] {
  return stages.map((stage, index) => ({
    stage: offset + index,
    prone: Boolean(stage?.prone),
    shots: Array.isArray(stage?.shots) ? [...stage.shots] : [],
  }));
}

function missesOf(stage: AthleteShooting | undefined): number {
  if (!stage || !Array.isArray(stage.shots)) return 0;
  let misses = 0;
  for (const hit of stage.shots) if (!hit) misses += 1;
  return misses;
}

/**
 * Relais : le snapshot peut contenir la ligne d'equipe (`Leg = 0`) et une
 * ligne par relayeur (`Leg = 1..4`). L'equipe est le competitor : les autres
 * lignes du meme dossard sont des passages, pas des athletes a classer.
 *
 * La ligne d'equipe est celle qui porte le temps cumule le plus long du
 * dossard. Ses tirs sont recomposes dans l'ordre des passages quand ils sont
 * detailles par relayeur ; ses `legs` portent les temps officiels.
 */
function composeRelayTeams(athletes: AthleteState[]): AthleteState[] {
  const groups = new Map<string, AthleteState[]>();

  for (const athlete of athletes) {
    if (athlete.bib === null) return athletes;
    const key = String(athlete.bib);
    const list = groups.get(key) ?? [];
    list.push(athlete);
    groups.set(key, list);
  }

  // Aucun dossard en double : les lignes sont deja des competitors.
  if (groups.size === athletes.length) return athletes;

  const teams: AthleteState[] = [];

  for (const rows of groups.values()) {
    // La ligne d'equipe porte le temps cumule le plus long. En cas d'egalite
    // avec le dernier relayeur, l'API place la ligne d'equipe en premier :
    // c'est donc la premiere ligne au temps maximal qui fait foi.
    let maxTime = 0;
    for (const row of rows) maxTime = Math.max(maxTime, row.totalTime ?? 0);

    const team = rows.find((row) => (row.totalTime ?? 0) >= maxTime - 1e-6) ?? rows[0];
    if (!team) continue;

    const legRows = rows
      .filter((row) => row !== team)
      .sort((a, b) => (a.totalTime ?? 0) - (b.totalTime ?? 0));

    const declared = Array.isArray(team.shooting) ? team.shooting : [];

    // Tirs deja complets (8 pas de tir) : on n'invente rien.
    if (legRows.length === 0 || declared.length >= legRows.length * 2) {
      teams.push(team);
      continue;
    }

    const shooting: AthleteShooting[] = [];
    const legs: AthleteLeg[] = [];

    legRows.forEach((row, index) => {
      const stages = renumber(Array.isArray(row.shooting) ? row.shooting : [], shooting.length);
      shooting.push(...stages);
      legs.push({
        leg: index + 1,
        name: row.name,
        nat: row.nat,
        time: Number.isFinite(row.totalTime) ? row.totalTime : null,
        shooting: stages,
      });
    });

    // Passages incomplets : la ligne retenue comme equipe porte le dernier
    // passage (cas d'un snapshot sans ligne d'equipe). On ne l'invente pas,
    // on ajoute ses tirs officiels en fin de sequence.
    if (shooting.length < legRows.length * 2 && declared.length > 0) {
      const stages = renumber(declared, shooting.length);
      shooting.push(...stages);
      legs.push({
        leg: legs.length + 1,
        name: team.name,
        nat: team.nat,
        time: Number.isFinite(team.totalTime) ? team.totalTime : null,
        shooting: stages,
      });
    }

    const misses = shooting.reduce((acc, stage) => acc + missesOf(stage), 0);
    const penaltySeconds = Number(
      (team as AthleteState & { penaltySeconds?: unknown }).penaltySeconds ?? 0,
    );

    teams.push({
      ...team,
      shooting,
      misses,
      penaltyLaps: penaltySeconds > 0 ? 0 : misses,
      legs,
    });
  }

  return teams.sort((a, b) => (a.bib ?? 0) - (b.bib ?? 0));
}

/* ------------------------------------------------------------------ */
/* Construction des chronologies                                       */
/* ------------------------------------------------------------------ */

/**
 * Bornes de passage de relais, en secondes locales. On garde 0 puis les
 * temps cumules strictement croissants et inferieurs au temps final ; la
 * derniere borne est calee sur le temps final.
 */
function sanitizeAnchors(times: number[] | null, totalTime: number): number[] {
  if (!times || times.length < 2) return [0, totalTime];

  const anchors = [0];
  for (const time of times) {
    if (!Number.isFinite(time)) return [0, totalTime];
    if (time <= anchors[anchors.length - 1] + 0.5) return [0, totalTime];
    if (time > totalTime + 0.5) return [0, totalTime];
    anchors.push(time);
  }

  if (anchors.length < 3) return [0, totalTime];
  anchors[anchors.length - 1] = totalTime;
  return anchors;
}

/**
 * Construit les segments d'un athlete.
 *
 * Ordre : ski, pas de tir, boucle de penalite eventuelle, ski, ..., ski
 * final. Les durees de ski sont calculees par difference pour que la somme
 * des segments egale exactement le temps final officiel.
 */
function buildTimeline(
  athlete: AthleteState,
  start: number,
  penaltySeconds: number,
  legTimes: number[] | null,
): Timeline {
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

  const costs = shooting.map((stage) => {
    const misses = missByStage[stage.stage] ?? 0;
    const base = stage.prone ? PRONE_BASE : STANDING_BASE;
    const per = stage.prone ? PRONE_PER_MISS : STANDING_PER_MISS;
    return {
      shoot: base + per * misses,
      loop: model === 'laps' ? misses * PENALTY_LAP_SECONDS : 0,
      timePenalty: model === 'time' ? misses * Math.max(0, penaltySeconds) : 0,
    };
  });

  const stageCount = shooting.length;
  const anchors = sanitizeAnchors(legTimes, totalTime);
  const legCount = anchors.length > 1 ? anchors.length - 1 : 1;
  const perLeg = stageCount / legCount;
  const relayLegs = legCount > 1 && Number.isInteger(perLeg) && perLeg > 0;

  interface Plan {
    start: number;
    end: number;
    stageStart: number;
    stageCount: number;
  }

  const plans: Plan[] = relayLegs
    ? Array.from({ length: legCount }, (_, index) => ({
        start: anchors[index],
        end: anchors[index + 1],
        stageStart: index * perLeg,
        stageCount: perLeg,
      }))
    : [{ start: 0, end: totalTime, stageStart: 0, stageCount }];

  interface Block {
    kind: SegmentKind;
    duration: number;
    stage: number | null;
    done: number;
    /** index du pas de tir que ce ski rejoint (stageCount pour le ski final) */
    toStage: number;
  }

  const blocks: Block[] = [];

  for (const plan of plans) {
    const budget = Math.max(0, plan.end - plan.start);

    let fixed = 0;
    for (let k = 0; k < plan.stageCount; k += 1) {
      const cost = costs[plan.stageStart + k];
      fixed += cost.shoot + cost.loop + cost.timePenalty;
    }

    // Garde-fou : un temps final anormalement court ne doit pas produire des
    // durees de ski negatives. On comprime tirs et penalites a 90 % du total.
    const cap = budget * MAX_FIXED_SHARE;
    const scale = fixed > cap && fixed > 0 ? cap / fixed : 1;
    fixed *= scale;

    const portions = plan.stageCount + 1;
    const weights = Array.from({ length: portions }, (_, index) => {
      if (portions <= 1) return 1;
      const ramp = index / (portions - 1);
      return SKI_FIRST_WEIGHT + (SKI_LAST_WEIGHT - SKI_FIRST_WEIGHT) * ramp;
    });
    const weightSum = sum(weights) || 1;
    const skiTotal = Math.max(0, budget - fixed);

    for (let k = 0; k < portions; k += 1) {
      // Le temps de penalite (individuel) est impute au ski qui suit le tir :
      // l'athlete ne s'arrete pas, il skie plus longtemps.
      const carried = k > 0 ? costs[plan.stageStart + k - 1].timePenalty * scale : 0;

      blocks.push({
        kind: 'ski',
        duration: (skiTotal * weights[k]) / weightSum + carried,
        stage: null,
        done: plan.stageStart + k,
        toStage: plan.stageStart + k,
      });

      if (k < plan.stageCount) {
        const stage = plan.stageStart + k;
        const cost = costs[stage];

        blocks.push({
          kind: 'shoot',
          duration: cost.shoot * scale,
          stage,
          done: stage,
          toStage: stage,
        });

        if (cost.loop > 0) {
          blocks.push({
            kind: 'penalty',
            duration: cost.loop * scale,
            stage,
            done: stage + 1,
            toStage: stage,
          });
        }
      }
    }
  }

  // Deux portions de ski consecutives (derniere boucle d'un passage de relais
  // puis premiere boucle du suivant) ne sont separees par aucun tir : on les
  // fusionne. Sans cela la progression reculerait au passage de relais.
  const merged: Block[] = [];
  for (const block of blocks) {
    const previous = merged[merged.length - 1];
    if (block.kind === 'ski' && previous && previous.kind === 'ski') {
      previous.duration += block.duration;
      previous.toStage = block.toStage;
      continue;
    }
    merged.push({ ...block });
  }

  // Progression : le ski qui mene au pas de tir i va de i/(n+1) a (i+1)/(n+1).
  // Grille unique pour toutes les courses, relais compris : `loopT` reste
  // continu et nul a chaque entree au stand.
  const step = stageCount > 0 ? 1 / (stageCount + 1) : 1;
  const segments: Segment[] = [];
  let cursor = 0;
  let progress = 0;

  for (const block of merged) {
    const duration = Math.max(0, block.duration);
    const from = progress;
    const to = block.kind === 'ski' ? Math.min(1, (block.toStage + 1) * step) : progress;

    segments.push({
      kind: block.kind,
      start: cursor,
      end: cursor + duration,
      from,
      to,
      stage: block.stage,
      done: block.done,
    });

    cursor += duration;
    progress = to;
  }

  // Le dernier segment est cale sur le temps final exact : la somme des
  // durees retombe sur `totalTime` a la precision du flottant.
  const last = segments[segments.length - 1];
  if (last) {
    last.end = totalTime;
    if (last.start > totalTime) last.start = totalTime;
  }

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

  // Bornes d'arrivee : la premiere fois que chaque progression est atteinte.
  const arrivalAnchors: ArrivalAnchor[] = [{ progress: 0, time: 0 }];
  for (const segment of playable) {
    const previous = arrivalAnchors[arrivalAnchors.length - 1];
    if (segment.from > previous.progress + 1e-9) {
      arrivalAnchors.push({ progress: segment.from, time: segment.start });
    }
  }
  arrivalAnchors.push({ progress: 1, time: totalTime });

  // Fenetres certaines : depart, arrivee et chaque passage au stand, plus ou
  // moins deux secondes. En dehors, la position est interpolee.
  const windows: Array<[number, number]> = [
    [-CERTAINTY_WINDOW, CERTAINTY_WINDOW],
    [totalTime - CERTAINTY_WINDOW, totalTime + CERTAINTY_WINDOW],
  ];
  for (const segment of playable) {
    if (segment.kind !== 'shoot') continue;
    windows.push([segment.start - CERTAINTY_WINDOW, segment.end + CERTAINTY_WINDOW]);
  }
  windows.sort((a, b) => a[0] - b[0]);
  const certain: Array<[number, number]> = [];
  for (const window of windows) {
    const previous = certain[certain.length - 1];
    if (previous && window[0] <= previous[1] + 1e-9) {
      previous[1] = Math.max(previous[1], window[1]);
    } else {
      certain.push([window[0], window[1]]);
    }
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
    anchors: arrivalAnchors,
    certain,
    // Une portion de ski par pas de tir : la boucle physique repasse a 0 au
    // stand a chaque passage, sur une grille commune a toutes les courses.
    loopCount: stageCount + 1,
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

  if (segment.kind === 'penalty') {
    // Boucle de penalite : l'athlete est reparti du stand, les tirs du pas
    // de tir sont donc connus, mais il n'a pas encore repris la piste.
    return {
      phase: 'course',
      progress: segment.from,
      shootingStage: null,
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
 *
 * Recherche binaire dans les bornes precalculees, puis interpolation lineaire
 * a l'interieur d'un segment de ski.
 */
function arrivalAt(timeline: Timeline, progress: number): number {
  if (progress <= 0) return 0;
  if (progress >= 1) return timeline.totalTime;

  const anchors = timeline.anchors;
  let low = 0;
  let high = anchors.length - 1;

  while (low <= high) {
    const middle = (low + high) >> 1;
    if (anchors[middle].progress <= progress) low = middle + 1;
    else high = middle - 1;
  }

  const before = anchors[Math.max(0, high)];
  const after = anchors[Math.min(anchors.length - 1, high + 1)];
  if (!before || !after) return timeline.totalTime;
  if (Math.abs(after.progress - before.progress) < 1e-9) return before.time;

  const ratio = clamp01((progress - before.progress) / (after.progress - before.progress));
  return before.time + ratio * (after.time - before.time);
}

/** Progression d'un athlete a l'instant global `t`, -1 s'il n'est pas parti. */
function progressAt(timeline: Timeline, t: number): number {
  const local = t - timeline.start;
  if (local < 0) return -1;
  if (local >= timeline.totalTime) return 1;

  const segment = segmentAt(timeline, local);
  if (!segment) return -1;
  if (segment.kind !== 'ski') return segment.from;

  const span = segment.end - segment.start;
  const ratio = span > 0 ? clamp01((local - segment.start) / span) : 0;
  return segment.from + (segment.to - segment.from) * ratio;
}

/** L'athlete est-il dans une fenetre « certaine » autour d'un fait officiel ? */
function isCertain(timeline: Timeline, local: number): boolean {
  const windows = timeline.certain;
  for (const window of windows) {
    if (local < window[0]) return false;
    if (local <= window[1]) return true;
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

function positionWord(prone: boolean): string {
  return prone ? 'couche' : 'debout';
}

function shortNameOf(timeline: Timeline): string {
  return timeline.athlete.shortName || timeline.athlete.name;
}

function shootingHighlightLabel(timeline: Timeline, stage: number): string {
  const shooting = timeline.shooting[stage];
  const misses = timeline.missByStage[stage] ?? 0;
  const result = misses === 0 ? 'sans faute' : `${misses} manque${misses > 1 ? 's' : ''}`;
  return `Tir ${stage + 1} ${positionWord(Boolean(shooting?.prone))} · ${shortNameOf(timeline)} · ${result}`;
}

function kindOrder(kind: ReplayHighlight['kind']): number {
  if (kind === 'start') return 0;
  if (kind === 'shooting') return 1;
  if (kind === 'lead') return 2;
  return 3;
}

/**
 * Suites de leaders : on echantillonne le classement, puis on compresse les
 * bascules en passages stables. Une bascule qui ne tient pas `LEAD_STABILITY`
 * secondes est ignoree, ce qui evite les scintillements au passage au stand
 * (ou plusieurs athletes atteignent le meme point a quelques dixiemes pres).
 */
function leadRuns(timelines: Timeline[], duration: number): LeadRun[] {
  const step = Math.min(1, Math.max(0.25, duration / LEAD_SAMPLE_CAP));
  const runs: LeadRun[] = [];
  let current: LeadRun | null = null;

  for (let instant = 0; instant <= duration + 1e-9; instant += step) {
    const leader = leaderAt(timelines, Math.min(instant, duration));
    if (!leader) continue;

    if (!current) {
      current = { timeline: leader, start: Math.min(instant, duration), end: Math.min(instant, duration) };
    } else if (current.timeline !== leader) {
      runs.push(current);
      current = { timeline: leader, start: Math.min(instant, duration), end: Math.min(instant, duration) };
    } else {
      current.end = Math.min(instant, duration);
    }
  }

  if (current) {
    current.end = duration;
    runs.push(current);
  }

  return runs;
}

/**
 * Chapitres du replay : depart, tirs des athletes en vue (top 5 au moment du
 * passage, plus ceux du vainqueur), changements de leader stables et arrivee
 * du vainqueur. Tries par instant croissant, sans doublon.
 */
function buildHighlights(
  timelines: Timeline[],
  duration: number,
  start: ReplayStartInfo,
): ReplayHighlight[] {
  const list: ReplayHighlight[] = [];

  // Vainqueur : le temps de course le plus court.
  let winner: Timeline | null = null;
  for (const timeline of timelines) {
    if (!winner || timeline.totalTime < winner.totalTime) winner = timeline;
  }

  const first = start.firstId
    ? timelines.find((timeline) => timeline.athlete.ibuId === start.firstId) ?? null
    : null;

  const startLabel =
    start.mode === 'staggered'
      ? `Premier depart · ${first ? shortNameOf(first) : 'dossard inconnu'}`
      : start.format === 'mass'
        ? 'Depart groupe'
        : 'Depart simultane';

  list.push({ t: 0, kind: 'start', label: startLabel, estimated: start.mode === 'simultaneous' && !start.published });

  // Un chapitre par passage au pas de tir des athletes en vue : la liste
  // complete (102 athletes x 2 tirs) serait illisible sur la timeline.
  const seenStages = new Set<string>();
  const shootingCandidates: Array<{ timeline: Timeline; instant: number; stage: number }> = [];

  for (const timeline of timelines) {
    for (const segment of timeline.segments) {
      if (segment.kind !== 'shoot' || segment.stage === null) continue;
      const instant = timeline.start + segment.start;
      if (instant > duration) continue;
      shootingCandidates.push({ timeline, instant, stage: segment.stage });
    }
  }

  shootingCandidates.sort((a, b) => a.instant - b.instant);

  let contenders = new Set<string>();
  let contendersAtInstant = Number.NaN;

  for (const candidate of shootingCandidates) {
    const { timeline, instant, stage } = candidate;
    const isWinner = timeline === winner;

    if (!isWinner) {
      if (!Number.isFinite(contendersAtInstant) || Math.abs(instant - contendersAtInstant) > 0.5) {
        contenders = contendersAt(timelines, instant, CONTENDER_COUNT);
        contendersAtInstant = instant;
      }
      if (!contenders.has(timeline.athlete.ibuId)) continue;
    }

    const key = `${timeline.athlete.ibuId}|${stage}`;
    if (seenStages.has(key)) continue;
    seenStages.add(key);

    list.push({
      t: instant,
      kind: 'shooting',
      label: shootingHighlightLabel(timeline, stage),
      athleteId: timeline.athlete.ibuId,
      stage,
      estimated: true,
    });
  }

  // Changements de leader : on garde les passages stables, on ignore le tri
  // initial du peloton et les retours au leader precedent.
  const runs = leadRuns(timelines, duration);
  const stable: LeadRun[] = [];
  for (let index = 0; index < runs.length; index += 1) {
    const run = runs[index];
    const duration_ = run.end - run.start;
    const isFirst = index === 0;
    const isLast = index === runs.length - 1;
    if (!isFirst && !isLast && duration_ < LEAD_STABILITY) continue;
    const previous = stable[stable.length - 1];
    if (previous && previous.timeline === run.timeline) {
      previous.end = run.end;
      continue;
    }
    stable.push({ ...run });
  }

  const changes = stable.slice(1).filter((run) => run.start >= 1);

  // Trop de bascules : on garde les plus longues pour rester lisible.
  const retained =
    changes.length > MAX_LEAD_HIGHLIGHTS
      ? [...changes]
          .sort((a, b) => b.end - b.start - (a.end - a.start))
          .slice(0, MAX_LEAD_HIGHLIGHTS)
          .sort((a, b) => a.start - b.start)
      : changes;

  let previousId: string | null = stable[0]?.timeline.athlete.ibuId ?? null;
  for (const run of retained) {
    const id = run.timeline.athlete.ibuId;
    if (id === previousId) continue;
    previousId = id;
    list.push({
      t: Math.min(run.start, duration),
      kind: 'lead',
      label: `Nouveau leader · ${run.timeline.athlete.name}`,
      athleteId: id,
      estimated: true,
    });
  }

  if (winner) {
    list.push({
      t: Math.min(winner.finish, duration),
      kind: 'finish',
      label: `Arrivee · ${winner.athlete.name} en ${formatRaceTime(winner.totalTime)}`,
      athleteId: winner.athlete.ibuId,
      estimated: false,
    });
  }

  list.sort((a, b) => a.t - b.t || kindOrder(a.kind) - kindOrder(b.kind));

  const seen = new Set<string>();
  return list.filter((highlight) => {
    const key = [
      highlight.kind,
      highlight.athleteId ?? '',
      highlight.kind === 'shooting' || highlight.kind === 'lead' ? '' : highlight.stage ?? '',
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
  kind: SegmentKind;
  start: number;
  end: number;
  duration: number;
  stage: number | null;
}

/** Chronologies construites, pour l'inspection et les tests (voir `replaySegments`). */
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
  const discipline = String(race?.discipline ?? '');
  const penaltySeconds = Math.max(0, Number(race?.penaltySeconds) || 0);

  // Relais : les lignes par relayeur deviennent des passages de l'equipe.
  const competitors = RELAY_DISCIPLINES.has(discipline) ? composeRelayTeams(usable) : usable;

  if (competitors.length < 2) return null;

  // Depart : heures IBU si elles existent pour tout le monde, sinon simultane.
  const { offsets, info } = resolveStarts(competitors, discipline);

  const timelines = competitors.map((athlete, index) => {
    const legs = Array.isArray(athlete.legs) ? athlete.legs : [];
    const legTimes =
      legs.length >= 2
        ? legs
            .map((leg) => leg.time)
            .filter((time): time is number => typeof time === 'number' && Number.isFinite(time))
        : null;

    const enriched: AthleteState = {
      ...athlete,
      startOffset: offsets[index] ?? 0,
    };

    return buildTimeline(enriched, offsets[index] ?? 0, penaltySeconds, legTimes);
  });

  // Ordre stable : heure de depart puis dossard (deterministe d'un build a
  // l'autre, utile pour les tests et pour la scene).
  timelines.sort((a, b) => a.start - b.start || tieBreak(a.athlete, b.athlete));

  const duration = Math.max(0, ...timelines.map((timeline) => timeline.finish));
  if (duration < MIN_DURATION) return null;

  const staggered = timelines.some((timeline) => timeline.start > STAGGER_THRESHOLD);
  const start: ReplayStartInfo = {
    ...info,
    mode: staggered ? 'staggered' : 'simultaneous',
    spread: info.published ? Math.max(...offsets) - Math.min(...offsets) : 0,
  };
  const highlights = buildHighlights(timelines, duration, start);

  const stages = timelines.reduce(
    (max, timeline) => Math.max(max, timeline.shooting.length),
    Math.max(0, Number(race?.stages) || 0),
  );

  let cacheT = Number.NaN;
  let cacheMode: ReplayMode | null = null;
  let cacheFrame: ReplayFrame | null = null;

  const at = (t: number, mode: ReplayMode): ReplayFrame => {
    const instant = clamp(Number.isFinite(t) ? t : 0, 0, duration);

    // Le panneau et la scene demandent la meme image au meme instant : on la
    // renvoie telle quelle, ce qui garantit un affichage identique et evite
    // de recalculer deux fois.
    if (cacheFrame && cacheMode === mode && cacheT === instant) return cacheFrame;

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
      // chrono intermediaire. Cet ecart est reconstitue, sauf a l'arrivee ou
      // il vaut exactement la difference des temps officiels.
      const point = row.snapshot.progress;
      row.behind = Math.max(0, arrivalAt(row.timeline, point) - arrivalAt(leader.timeline, point));
    }

    const toAthlete = (timeline: Timeline, snapshot: AthleteSnapshot): AthleteState => {
      const athlete: AthleteState & { loopT?: number | null } = {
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
      };

      // Position sur la boucle physique, pour la scene 3D : continue pendant le
      // ski, nulle a chaque entree au stand. Sans elle, `progress` projete sur
      // une seule boucle ferait sauter l'athlete du debut du trace au stand.
      athlete.loopT =
        snapshot.phase === 'waiting' || snapshot.finished
          ? 0
          : loopPosition(snapshot.progress, timeline.loopCount);

      return athlete;
    };

    const athletes: AthleteState[] = [];

    for (const row of ranked) {
      if (mode === 'facts' && !isCertain(row.timeline, instant - row.timeline.start)) continue;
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
    const frame: ReplayFrame = { t: instant, athletes, leaderId: leader?.timeline.athlete.ibuId ?? null };

    cacheT = instant;
    cacheMode = mode;
    cacheFrame = frame;
    return frame;
  };

  const roster = timelines
    .map((timeline) => timeline.athlete)
    .sort((a, b) => (a.bib ?? 999) - (b.bib ?? 999) || a.name.localeCompare(b.name, 'fr'));

  const replay: Replay = {
    duration,
    highlights,
    roster,
    stages,
    start,
    at,
    staggeredStarts: staggered,
  };
  timelinesByReplay.set(replay, timelines);
  return replay;
}
