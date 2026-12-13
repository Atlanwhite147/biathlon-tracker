/** Logique de filtrage du calendrier (niveau, categorie, discipline, statut, recherche). */
import type { DisciplineId, IbuEvent, RaceState } from '../../data/types';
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
/**
 * 'ALL' = toutes les disciplines, sinon un code de discipline de l'IBU.
 * L'API sert aussi des codes hors de l'union nominale (SQ, M6, H1...) : on
 * les accepte tels quels plutot que d'inventer un libelle ou un code.
 */
export type DisciplineFilter = 'ALL' | DisciplineId | (string & {});
export type StateFilter = 'all' | RaceState;

export interface Filters {
  level: LevelFilter;
  gender: GenderFilter;
  discipline: DisciplineFilter;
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
  discipline: 'ALL',
  state: 'all',
  query: '',
};

export function filtersActive(filters: Filters): boolean {
  return (
    filters.level !== 'all' ||
    filters.gender !== 'all' ||
    filters.discipline !== 'ALL' ||
    filters.state !== 'all' ||
    filters.query.trim().length > 0
  );
}

export function raceMatches(entry: RaceEntry, filters: Filters): boolean {
  if (filters.state !== 'all' && entry.state !== filters.state) return false;
  if (filters.gender !== 'all' && genderKey(entry.competition.catId) !== filters.gender) return false;
  if (filters.discipline !== 'ALL' && entry.competition.DisciplineId !== filters.discipline) return false;
  return true;
}

/**
 * Disciplines reellement presentes dans la saison, avec leur libelle francais
 * et le nombre de courses publiees : aucune valeur n'est inventee, tout vient
 * des selecteurs de la saison. Tri alphabetique francais pour les chips.
 */
export function seasonDisciplines(
  season: SeasonData,
): Array<{ value: DisciplineFilter; label: string; count: number }> {
  const counts = new Map<string, number>();
  for (const event of season.events) {
    for (const competition of competitionsOf(season, event.EventId)) {
      counts.set(competition.DisciplineId, (counts.get(competition.DisciplineId) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([value, count]) => ({ value, label: disciplineLabel(value), count }))
    .sort((a, b) => a.label.localeCompare(b.label, 'fr-FR'));
}

/** Texte cherche : ville, pays, mais aussi discipline et categorie. */
function haystack(event: IbuEvent, races: RaceEntry[], filters: Filters): string {
  // La recherche ne porte que sur les courses de la discipline demandee :
  // sinon un evenement remonterait pour une discipline masquee par le filtre.
  const visible =
    filters.discipline === 'ALL'
      ? races
      : races.filter((entry) => entry.competition.DisciplineId === filters.discipline);
  const details = visible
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
  // Sans cette ligne, activer la discipline laisserait des courses non
  // correspondantes dans les cartes d'evenement.
  const raceFilterActive =
    filters.gender !== 'all' || filters.state !== 'all' || filters.discipline !== 'ALL';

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
      if (query && !haystack(event, races, filters).includes(query)) return false;
      if (raceFilterActive && !races.some((race) => raceMatches(race, filters))) return false;
      return true;
    })
    .map(({ event, races }) => ({
      event,
      races: raceFilterActive ? races.filter((race) => raceMatches(race, filters)) : races,
    }))
    .sort((a, b) => Date.parse(a.event.StartDate) - Date.parse(b.event.StartDate));
}
