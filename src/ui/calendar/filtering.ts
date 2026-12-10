/** Logique de filtrage du calendrier (niveau, categorie, statut, recherche). */
import type { IbuEvent, RaceState } from '../../data/types';
import type { RaceEntry, SeasonData } from '../season';
import { competitionStart, competitionsOf } from '../season';
import {
  categoryLabel,
  competitionState,
  disciplineLabel,
  eventSearchText,
  genderKey,
  levelGroup,
  normalizeText,
} from '../format';
import type { LevelGroup } from '../format';

export type LevelFilter = 'all' | LevelGroup;
export type GenderFilter = 'all' | 'hommes' | 'femmes' | 'mixte';
export type StateFilter = 'all' | RaceState;

export interface Filters {
  level: LevelFilter;
  gender: GenderFilter;
  state: StateFilter;
  query: string;
}

/**
 * Vue par defaut : la Coupe du monde. C'est le circuit que suit l'utilisateur
 * au quotidien ; les autres niveaux restent a un clic dans la barre de filtres.
 */
export const DEFAULT_FILTERS: Filters = {
  level: 'worldcup',
  gender: 'all',
  state: 'all',
  query: '',
};

export function filtersActive(filters: Filters): boolean {
  return (
    filters.level !== 'all' ||
    filters.gender !== 'all' ||
    filters.state !== 'all' ||
    filters.query.trim().length > 0
  );
}

export function raceMatches(entry: RaceEntry, filters: Filters): boolean {
  if (filters.state !== 'all' && entry.state !== filters.state) return false;
  if (filters.gender !== 'all' && genderKey(entry.competition.catId) !== filters.gender) return false;
  return true;
}

/** Texte cherche : ville, pays, mais aussi discipline et categorie. */
function haystack(event: IbuEvent, races: RaceEntry[]): string {
  const details = races
    .map(
      (entry) =>
        `${disciplineLabel(entry.competition.DisciplineId)} ${categoryLabel(entry.competition.catId)}`,
    )
    .join(' ');
  return `${eventSearchText(event)} ${normalizeText(details)}`;
}

export interface FilteredEvent {
  event: IbuEvent;
  races: RaceEntry[];
}

/**
 * Applique les filtres. Un evenement sans course publiee reste visible tant
 * qu'aucun filtre ne porte sur les courses ; sinon il n'apparait que s'il a
 * au moins une course correspondante.
 */
export function filterSeason(season: SeasonData, filters: Filters, now: number): FilteredEvent[] {
  const query = normalizeText(filters.query);
  const raceFilterActive = filters.gender !== 'all' || filters.state !== 'all';

  return season.events
    .map((event) => {
      const races: RaceEntry[] = competitionsOf(season, event.EventId)
        .map((competition) => ({
          event,
          competition,
          state: competitionState(competition, now),
          start: competitionStart(competition),
        }))
        .sort((a, b) => a.start - b.start);
      return { event, races };
    })
    .filter(({ event, races }) => {
      if (filters.level !== 'all' && levelGroup(event.Level) !== filters.level) return false;
      if (query && !haystack(event, races).includes(query)) return false;
      if (raceFilterActive && !races.some((race) => raceMatches(race, filters))) return false;
      return true;
    })
    .map(({ event, races }) => ({
      event,
      races: raceFilterActive ? races.filter((race) => raceMatches(race, filters)) : races,
    }))
    .sort((a, b) => Date.parse(a.event.StartDate) - Date.parse(b.event.StartDate));
}
