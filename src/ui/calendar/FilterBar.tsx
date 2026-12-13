/** Barre de filtres du calendrier : recherche, niveau, categorie, discipline, statut. */
import { useMemo } from 'react';
import type { SeasonData } from '../season';
import type { DisciplineFilter, Filters, GenderFilter, LevelFilter, StateFilter } from './filtering';
import { DEFAULT_FILTERS, filtersActive, seasonDisciplines } from './filtering';

interface ChipProps<T extends string> {
  value: T;
  current: T;
  label: string;
  onSelect: (value: T) => void;
}

function Chip<T extends string>({ value, current, label, onSelect }: ChipProps<T>) {
  const active = value === current;
  return (
    <button
      type="button"
      className={`chip${active ? ' chip--active' : ''}`}
      aria-pressed={active}
      onClick={() => onSelect(value)}
    >
      {label}
    </button>
  );
}

const LEVELS: Array<{ value: LevelFilter; label: string }> = [
  { value: 'all', label: 'Tous' },
  { value: 'worldcup', label: 'Coupe du monde' },
  { value: 'ibucup', label: 'IBU Cup' },
  { value: 'junior', label: 'Juniors' },
  { value: 'other', label: 'Autres' },
];

const GENDERS: Array<{ value: GenderFilter; label: string }> = [
  { value: 'all', label: 'Toutes' },
  { value: 'hommes', label: 'Hommes' },
  { value: 'femmes', label: 'Femmes' },
  { value: 'mixte', label: 'Mixte' },
];

const STATES: Array<{ value: StateFilter; label: string }> = [
  { value: 'all', label: 'Toutes' },
  { value: 'upcoming', label: 'À venir' },
  { value: 'live', label: 'En direct' },
  { value: 'finished', label: 'Terminées' },
];

export function FilterBar({
  filters,
  onChange,
  summary,
  season,
}: {
  filters: Filters;
  onChange: (next: Filters) => void;
  summary: string;
  season: SeasonData;
}) {
  const active = filtersActive(filters);
  // Groupe DISCIPLINE : seules les disciplines publiees dans la saison sont
  // proposees, triees par libelle francais, avec le nombre de courses reelles.
  const disciplines = useMemo(() => seasonDisciplines(season), [season]);
  return (
    <section className="filters" aria-label="Filtres du calendrier">
      <div className="filters__search">
        <label className="sr-only" htmlFor="calendar-search">
          Rechercher une ville ou un pays
        </label>
        <svg className="filters__icon" viewBox="0 0 20 20" aria-hidden="true" fill="none">
          <circle cx="9" cy="9" r="5.5" stroke="currentColor" strokeWidth="1.5" />
          <path d="m13.2 13.2 4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <input
          id="calendar-search"
          className="input"
          type="search"
          inputMode="search"
          autoComplete="off"
          placeholder="Ville ou pays"
          value={filters.query}
          onChange={(event) => onChange({ ...filters, query: event.target.value })}
        />
      </div>

      <div className="filters__row">
        <div className="filters__group" role="group" aria-label="Niveau de compétition">
          <span className="filters__label" aria-hidden="true">
            Niveau
          </span>
          <span className="filters__chips">
            {LEVELS.map((item) => (
              <Chip
                key={item.value}
                value={item.value}
                current={filters.level}
                label={item.label}
                onSelect={(value) => onChange({ ...filters, level: value })}
              />
            ))}
          </span>
        </div>

        <div className="filters__group" role="group" aria-label="Catégorie">
          <span className="filters__label" aria-hidden="true">
            Catégorie
          </span>
          <span className="filters__chips">
            {GENDERS.map((item) => (
              <Chip
                key={item.value}
                value={item.value}
                current={filters.gender}
                label={item.label}
                onSelect={(value) => onChange({ ...filters, gender: value })}
              />
            ))}
          </span>
        </div>

        <div className="filters__group" role="group" aria-label="Statut des courses">
          <span className="filters__label" aria-hidden="true">
            Statut
          </span>
          <span className="filters__chips">
            {STATES.map((item) => (
              <Chip
                key={item.value}
                value={item.value}
                current={filters.state}
                label={item.label}
                onSelect={(value) => onChange({ ...filters, state: value })}
              />
            ))}
          </span>
        </div>

        <div
          className="filters__group filters__group--discipline"
          role="group"
          aria-label="Discipline"
        >
          <span className="filters__label" aria-hidden="true">
            DISCIPLINE
          </span>
          <span className="filters__chips">
            <Chip<DisciplineFilter>
              value="ALL"
              current={filters.discipline}
              label="Toutes"
              onSelect={(value) => onChange({ ...filters, discipline: value })}
            />
            {disciplines.map((item) => (
              <Chip<DisciplineFilter>
                key={item.value}
                value={item.value}
                current={filters.discipline}
                label={`${item.label} (${item.count})`}
                onSelect={(value) => onChange({ ...filters, discipline: value })}
              />
            ))}
          </span>
        </div>
      </div>

      <div className="filters__foot">
        <p className="filters__summary" aria-live="polite">
          {summary}
        </p>
        {active ? (
          <button
            type="button"
            className="button button--ghost button--small"
            onClick={() => onChange(DEFAULT_FILTERS)}
          >
            Réinitialiser
          </button>
        ) : null}
      </div>
    </section>
  );
}
