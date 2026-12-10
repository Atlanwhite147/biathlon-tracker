/** Lecture des athletes d'une course : tri, phase, temps de ski. */
import type { AthleteState } from '../../data/types';
import { formatGap } from '../../lib/time';

/** Tri par rang ; les athletes sans rang suivent, par temps croissant. */
export function sortAthletes(athletes: AthleteState[]): AthleteState[] {
  return [...athletes].sort((a, b) => {
    if (a.rank !== null && b.rank !== null) return a.rank - b.rank;
    if (a.rank !== null) return -1;
    if (b.rank !== null) return 1;
    const ta = a.totalTime ?? Number.POSITIVE_INFINITY;
    const tb = b.totalTime ?? Number.POSITIVE_INFINITY;
    if (ta !== tb) return ta - tb;
    return (a.bib ?? 999) - (b.bib ?? 999);
  });
}

export function phaseLabel(athlete: AthleteState): string {
  switch (athlete.phase) {
    case 'waiting':
      return 'En attente';
    case 'shooting':
      return athlete.shootingStage !== null ? `Au tir ${athlete.shootingStage + 1}` : 'Au tir';
    case 'course':
      return 'En piste';
    case 'finished':
      return 'Arrivé';
    default:
      return 'En attente';
  }
}

/**
 * Temps de ski estime : temps total moins les penalites chronometrees.
 * Uniquement quand la course sanctionne les cibles manquees en minutes
 * (individuel) ; sinon l'information n'est pas fournie par le flux.
 */
export function skiTime(athlete: AthleteState, penaltySeconds: number): number | null {
  if (athlete.totalTime === null || penaltySeconds <= 0) return null;
  return Math.max(0, athlete.totalTime - athlete.penaltyLaps * penaltySeconds);
}

/** Ecart lisible : "+12.3" sous la minute, "+1:19.7" au-dela. */
export function gapLabel(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return '';
  if (seconds < 60) return formatGap(seconds);
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  return `+${minutes}:${rest.toFixed(1).padStart(4, '0')}`;
}
