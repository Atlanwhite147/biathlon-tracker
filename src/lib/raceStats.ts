/**
 * Statistiques de course calculables SANS inventer la moindre donnee.
 *
 * Deux regles, issues de l'audit et de la recherche fans :
 *  - `AthleteShooting.shots` est fabrique par `parseShootings` a partir du
 *    NOMBRE de manques publie et du format (5 balles, 8 en relais). Un taux
 *    issu de ce tableau est donc un calcul « d'apres les manques publies »,
 *    jamais une mesure balle par balle. Seule la session live `recordedAt`
 *    fournit un ordre reel.
 *  - `behind` peut etre reconstitue par `gapOf` (totalTime - leaderTime).
 *    On n'utilise ici QUE les ecarts publies (`behind !== null`) et on annonce
 *    le denominateur : « N ecarts publies sur M classes ».
 */
import type { AthleteState } from '../data/types';

export interface StageRate {
  stage: number;
  balls: number;
  hits: number;
  rate: number | null;
}

export interface ShootingSummary {
  series: number;
  balls: number;
  hits: number;
  rate: number | null;
  clean: number;
  meanMisses: number | null;
  prone: { balls: number; rate: number | null };
  standing: { balls: number; rate: number | null };
  byStage: StageRate[];
  misses: number;
  /** vrai si au moins une serie porte des horodatages reels */
  timestamped: boolean;
}

function rate(hits: number, balls: number): number | null {
  return balls > 0 ? (hits / balls) * 100 : null;
}

export function shootingSummary(athletes: AthleteState[]): ShootingSummary {
  let balls = 0;
  let hits = 0;
  let series = 0;
  let clean = 0;
  let proneBalls = 0;
  let proneHits = 0;
  let standingBalls = 0;
  let standingHits = 0;
  let misses = 0;
  let timestamped = false;
  const stages = new Map<number, { balls: number; hits: number }>();

  for (const athlete of athletes) {
    for (const entry of athlete.shooting) {
      const shots = entry.shots;
      if (shots.length === 0) continue;
      series += 1;
      const stageHits = shots.filter(Boolean).length;
      const stageMisses = shots.length - stageHits;
      balls += shots.length;
      hits += stageHits;
      misses += stageMisses;
      if (stageMisses === 0) clean += 1;
      if (entry.prone) { proneBalls += shots.length; proneHits += stageHits; }
      else { standingBalls += shots.length; standingHits += stageHits; }
      const bucket = stages.get(entry.stage) ?? { balls: 0, hits: 0 };
      bucket.balls += shots.length;
      bucket.hits += stageHits;
      stages.set(entry.stage, bucket);
      if (entry.recordedAt?.some((value) => value > 0)) timestamped = true;
    }
  }

  return {
    series,
    balls,
    hits,
    rate: rate(hits, balls),
    clean,
    meanMisses: series > 0 ? misses / series : null,
    prone: { balls: proneBalls, rate: rate(proneHits, proneBalls) },
    standing: { balls: standingBalls, rate: rate(standingHits, standingBalls) },
    byStage: [...stages.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([stage, value]) => ({ stage, balls: value.balls, hits: value.hits, rate: rate(value.hits, value.balls) })),
    misses,
    timestamped,
  };
}

export interface PelotonSummary {
  classified: number;
  published: number;
  median: number | null;
  firstSecond: number | null;
  under10: number;
  under30: number;
  under60: number;
}

/** Uniquement les ecarts officiellement publies, jamais le repli `gapOf`. */
export function pelotonSummary(athletes: AthleteState[]): PelotonSummary {
  const gaps = athletes
    .filter((athlete) => athlete.behind !== null && Number.isFinite(athlete.behind))
    .map((athlete) => athlete.behind as number)
    .filter((value) => value >= 0)
    .sort((a, b) => a - b);
  const second = athletes
    .filter((athlete) => athlete.rank === 2 && athlete.behind !== null && Number.isFinite(athlete.behind))
    .map((athlete) => athlete.behind as number)[0] ?? null;
  const median = gaps.length > 0
    ? (gaps.length % 2 === 1
      ? gaps[(gaps.length - 1) / 2]
      : (gaps[gaps.length / 2 - 1] + gaps[gaps.length / 2]) / 2)
    : null;
  return {
    classified: athletes.filter((athlete) => athlete.rank !== null).length,
    published: gaps.length,
    median,
    firstSecond: second,
    under10: gaps.filter((value) => value < 10).length,
    under30: gaps.filter((value) => value < 30).length,
    under60: gaps.filter((value) => value < 60).length,
  };
}

/** Traduction du REGLEMENT (pas d'une mesure) en texte court et honnete. */
export function penaltyRule(misses: number, penaltySeconds: number): string {
  if (misses <= 0) return 'aucune cible manquée publiée';
  if (penaltySeconds > 0) {
    const seconds = misses * penaltySeconds;
    const minutes = Math.floor(seconds / 60);
    const rest = seconds % 60;
    const duration = minutes > 0 ? `${minutes} min${rest > 0 ? ` ${rest} s` : ''}` : `${rest} s`;
    return `${misses} × ${penaltySeconds} s = ${duration} de pénalité`;
  }
  return `${misses} tour${misses > 1 ? 's' : ''} de 150 m`;
}
