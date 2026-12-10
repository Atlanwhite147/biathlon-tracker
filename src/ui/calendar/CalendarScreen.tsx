/** Ecran Calendrier : direct, prochain depart, filtres et mois depliables. */
import { useMemo, useState } from 'react';
import type { SeasonData } from '../season';
import { liveRaces, nextRace } from '../season';
import { formatMonthTitle, monthKey } from '../format';
import { useNow } from '../hooks';
import { DEFAULT_FILTERS, filterSeason, filtersActive } from './filtering';
import type { FilteredEvent, Filters } from './filtering';
import { FilterBar } from './FilterBar';
import { NextUp } from './NextUp';
import { EventCard } from './EventCard';
import { EmptyState, ErrorCard, Skeleton } from '../components/common';

/** "2627" -> "2026 – 2027", sinon deduit des dates du calendrier. */
function seasonLabel(season: SeasonData): string {
  const events = season.events;
  if (events.length === 0) return 'Saison en cours';
  const seasonId = events[0]?.SeasonId ?? '';
  if (/^\d{4}$/.test(seasonId)) {
    return `${20}${seasonId.slice(0, 2)} – ${20}${seasonId.slice(2)}`;
  }
  const years = events
    .flatMap((event) => [Date.parse(event.StartDate), Date.parse(event.EndDate)])
    .filter((value) => Number.isFinite(value))
    .map((value) => new Date(value).getFullYear());
  if (years.length === 0) return 'Saison en cours';
  const min = Math.min(...years);
  const max = Math.max(...years);
  return min === max ? String(min) : `${min} – ${max}`;
}

export function CalendarScreen({ season }: { season: SeasonData }) {
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  // Le statut d'une course n'a pas besoin d'etre recalcule chaque seconde.
  const now = useNow(30_000);

  const filtered = useMemo(() => filterSeason(season, filters, now), [season, filters, now]);
  const next = useMemo(() => nextRace(season, now), [season, now]);
  const live = useMemo(() => liveRaces(season, now), [season, now]);

  const autoExpanded = useMemo(() => {
    const ids = new Set<string>();
    if (next) ids.add(next.event.EventId);
    for (const entry of live) ids.add(entry.event.EventId);
    return ids;
  }, [next, live]);

  const filteredActive = filtersActive(filters);

  const isExpanded = (eventId: string): boolean =>
    overrides[eventId] ?? (autoExpanded.has(eventId) || filteredActive);

  const toggle = (eventId: string): void => {
    setOverrides((previous) => ({
      ...previous,
      [eventId]: !(previous[eventId] ?? (autoExpanded.has(eventId) || filteredActive)),
    }));
  };

  const months = useMemo(() => {
    const groups: Array<{ key: string; title: string; items: FilteredEvent[] }> = [];
    for (const item of filtered) {
      const key = monthKey(item.event.StartDate);
      const last = groups[groups.length - 1];
      if (last && last.key === key) last.items.push(item);
      else groups.push({ key, title: formatMonthTitle(item.event.StartDate), items: [item] });
    }
    return groups;
  }, [filtered]);

  const raceCount = filtered.reduce((total, item) => total + item.races.length, 0);
  const totalRaceCount = useMemo(
    () => Object.values(season.competitions).reduce((total, races) => total + races.length, 0),
    [season.competitions],
  );

  const summary = filteredActive
    ? `${filtered.length} épreuve${filtered.length > 1 ? 's' : ''} · ${raceCount} / ${totalRaceCount} courses`
    : episodeSummary(filtered.length, raceCount);

  return (
    <div className="calendar">
      <header className="page-head">
        <div className="page-head__main">
          <p className="eyebrow">Saison {seasonLabel(season)}</p>
          <h1>Calendrier IBU</h1>
          <p className="page-head__sub">
            Coupe du monde, IBU Cup, juniors et grands championnats — chaque course ouvre le
            chronométrage en direct et la vue 3D du site.
          </p>
        </div>
        <p className="page-head__hint">
          <span className="page-head__hint-dot" aria-hidden="true" />
          Heures en heure locale
        </p>
      </header>

      {season.error ? (
        <ErrorCard
          title="Le calendrier n'a pas pu être chargé"
          message={season.error}
          onRetry={season.refresh}
        >
          <p className="error-card__hint">
            Vérifiez la connexion, puis relancez le chargement du calendrier.
          </p>
        </ErrorCard>
      ) : null}

      {season.loading && season.events.length === 0 ? (
        <div className="calendar__loading">
          <p className="calendar__loading-text">Chargement du calendrier…</p>
          <Skeleton rows={5} />
        </div>
      ) : null}

      {!season.loading && !season.error && season.events.length === 0 ? (
        <EmptyState title="Aucune épreuve au calendrier pour cette saison.">
          <p>
            Le calendrier officiel n'est pas encore publié. Rechargez la page dans quelques
            minutes.
          </p>
          <button type="button" className="button button--ghost" onClick={season.refresh}>
            Recharger
          </button>
        </EmptyState>
      ) : null}

      {season.events.length > 0 ? (
        <>
          <NextUp live={live} next={next} hasCalendar={season.events.length > 0} />

          <FilterBar filters={filters} onChange={setFilters} summary={summary} />

          {filtered.length === 0 ? (
            <EmptyState title="Aucune épreuve ne correspond à ces filtres." tone="warn">
              <p>
                {totalRaceCount === 0
                  ? 'Les courses de cette saison ne sont pas encore publiées.'
                  : 'Élargissez le niveau, la catégorie ou le statut pour retrouver le calendrier.'}
              </p>
              <button
                type="button"
                className="button button--ghost"
                onClick={() => setFilters(DEFAULT_FILTERS)}
              >
                Réinitialiser les filtres
              </button>
            </EmptyState>
          ) : (
            <div className="months">
              {months.map((month) => (
                <section className="month" key={month.key} aria-labelledby={`month-${month.key}`}>
                  <div className="month__head">
                    <h2 className="month__title" id={`month-${month.key}`}>
                      {month.title}
                    </h2>
                    <span className="month__count tnum">
                      {month.items.length} épreuve{month.items.length > 1 ? 's' : ''}
                    </span>
                  </div>
                  <div className="month__list">
                    {month.items.map(({ event, races }) => (
                      <EventCard
                        key={event.EventId}
                        event={event}
                        races={races}
                        expanded={isExpanded(event.EventId)}
                        onToggle={() => toggle(event.EventId)}
                        isNext={next?.event.EventId === event.EventId}
                        hasLive={races.some((race) => race.state === 'live')}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}

function episodeSummary(events: number, races: number): string {
  const eventTxt = `${events} épreuve${events > 1 ? 's' : ''}`;
  const raceTxt = `${races} course${races > 1 ? 's' : ''}`;
  return `${eventTxt} · ${raceTxt}`;
}
