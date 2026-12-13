/**
 * Lecture de la saison : donnees du hook `useSeason`, chaines d'evenements
 * et courses, prochaine course, courses en direct.
 */
import type { IbuCompetition, IbuEvent, RaceState } from '../data/types';
import { competitionState } from './format';

export interface SeasonData {
  events: IbuEvent[];
  competitions: Record<string, IbuCompetition[]>;
  loading: boolean;
  error: string | null;
  /** true quand les donnees viennent du snapshot statique de secours. */
  stale?: boolean;
  refresh: () => void;
}

export interface RaceEntry {
  event: IbuEvent;
  competition: IbuCompetition;
  state: RaceState;
  start: number;
}

export function competitionsOf(season: SeasonData, eventId: string): IbuCompetition[] {
  return season.competitions[eventId] ?? [];
}

export function competitionStart(competition: IbuCompetition): number {
  const value = Date.parse(competition.StartTime);
  return Number.isFinite(value) ? value : Number.POSITIVE_INFINITY;
}

/** Toutes les courses de la saison, evenement associe. */
export function allRaces(season: SeasonData, now = Date.now()): RaceEntry[] {
  const entries: RaceEntry[] = [];
  for (const event of season.events) {
    for (const competition of competitionsOf(season, event.EventId)) {
      entries.push({
        event,
        competition,
        state: competitionState(competition, now),
        start: competitionStart(competition),
      });
    }
  }
  return entries;
}

/** Prochaine course a venir (ou en cours si rien ne suit). */
export function nextRace(season: SeasonData, now: number): RaceEntry | null {
  const candidates = allRaces(season, now)
    .filter((entry) => entry.state !== 'finished' && entry.start > now)
    .sort((a, b) => a.start - b.start);
  return candidates[0] ?? null;
}

/** Courses en cours, triees par heure de depart. */
export function liveRaces(season: SeasonData, now: number): RaceEntry[] {
  return allRaces(season, now)
    .filter((entry) => entry.state === 'live')
    .sort((a, b) => a.start - b.start);
}

/** Course la plus recente d'un evenement (deja commencee de preference). Selecteur public de saison. */
export function latestRaceOfEvent(
  season: SeasonData,
  eventId: string,
  now: number,
): RaceEntry | null {
  const event = season.events.find((item) => item.EventId === eventId);
  if (!event) return null;
  const races = competitionsOf(season, eventId)
    .map((competition) => ({
      event,
      competition,
      state: competitionState(competition, now),
      start: competitionStart(competition),
    }))
    .sort((a, b) => a.start - b.start);
  const past = races.filter((race) => race.start <= now);
  return past[past.length - 1] ?? races[0] ?? null;
}
