/** Ecran Calendrier : direct, prochain depart, filtres et mois depliables. */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { SeasonData } from '../season';
import { liveRaces, nextRace } from '../season';
import { LEVEL_LABELS, disciplineLabel, formatMonthTitle, monthKey } from '../format';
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
  const live = useMemo(() => liveRaces(season, now), [season, now]);

  // Le prochain depart suit le perimetre affiche : en vue par defaut (Coupe du
  // monde), on ne propose pas une course de juniors.
  const next = useMemo(() => {
    const upcoming = filtered
      .flatMap((item) => item.races)
      .filter((race) => race.state !== 'finished' && race.start > now)
      .sort((a, b) => a.start - b.start);
    return upcoming[0] ?? nextRace(season, now);
  }, [filtered, season, now]);

  /**
   * Evenement sur lequel se poser a l'ouverture : celui qui se deroule
   * aujourd'hui, sinon le prochain rendez-vous du perimetre affiche.
   */
  const focusEvent = useMemo(() => {
    const withRaces = filtered.filter((item) => item.races.length > 0);
    const current = withRaces.find(({ event }) => {
      const start = Date.parse(event.StartDate);
      const end = Date.parse(event.EndDate);
      return Number.isFinite(start) && Number.isFinite(end) && start <= now && now <= end + 12 * 3600_000;
    });
    if (current) return current.event.EventId;
    let best: { id: string; start: number } | null = null;
    for (const item of withRaces) {
      for (const race of item.races) {
        if (race.start <= now) continue;
        if (!best || race.start < best.start) best = { id: item.event.EventId, start: race.start };
      }
    }
    return best?.id ?? null;
  }, [filtered, now]);

  // Amene une seule fois la vue sur l'evenement en cours / suivant.
  const scrolled = useRef(false);
  useEffect(() => {
    if (scrolled.current || !focusEvent || filtered.length === 0) return;
    // On laisse la mise en page se stabiliser (fin des squelettes, polices)
    // avant de mesurer : sinon la position est calculee sur une page plus
    // courte et le defilement retombe en haut.
    const timer = window.setTimeout(() => {
      const target = document.getElementById(`event-${focusEvent}`);
      if (!target) return;
      const top = target.getBoundingClientRect().top + window.scrollY - 120;
      if (top > 40) window.scrollTo({ top, behavior: 'smooth' });
      scrolled.current = true;
    }, 350);
    return () => window.clearTimeout(timer);
  }, [focusEvent, filtered.length]);

  const autoExpanded = useMemo(() => {
    const ids = new Set<string>();
    if (next) ids.add(next.event.EventId);
    if (focusEvent) ids.add(focusEvent);
    for (const entry of live) ids.add(entry.event.EventId);
    return ids;
  }, [next, live, focusEvent]);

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

  const focusEntry = filtered.find((item) => item.event.EventId === focusEvent) ?? null;
  const focusEventCity = focusEntry
    ? focusEntry.event.ShortDescription || focusEntry.event.Organizer
    : '';
  const focusEventIsCurrent = focusEntry
    ? Date.parse(focusEntry.event.StartDate) <= now
    : false;

  const raceCount = filtered.reduce((total, item) => total + item.races.length, 0);
  const totalRaceCount = useMemo(
    () => Object.values(season.competitions).reduce((total, races) => total + races.length, 0),
    [season.competitions],
  );

  // Avec un filtre actif, X compte les courses affichees (donc celles de la
  // discipline choisie) et Y toutes les courses publiees de la saison.
  const disciplineTxt =
    filters.discipline === 'ALL' ? '' : ` · ${disciplineLabel(filters.discipline)}`;
  const summary = filteredActive
    ? `${filtered.length} épreuve${filtered.length > 1 ? 's' : ''}${disciplineTxt} · ${raceCount} / ${totalRaceCount} courses`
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

      {season.stale && !season.error ? (
        <p className="calendar__stale" role="status">
          Calendrier de secours : le direct IBU est indisponible, les épreuves affichées
          proviennent du dernier relevé enregistré.
        </p>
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

          <FilterBar filters={filters} onChange={setFilters} summary={summary} season={season} />

          {filters.level !== 'all' && focusEvent ? (
            <p className="calendar__focus">
              <span className="calendar__focus-tag">{LEVEL_LABELS[filters.level]}</span>
              <span className="calendar__focus-text">
                {focusEventIsCurrent ? 'En cours en ce moment' : 'Prochain rendez-vous'} :{' '}
                <strong>{focusEventCity}</strong>
              </span>
              <button
                type="button"
                className="calendar__focus-action"
                onClick={() => setFilters({ ...filters, level: 'all' })}
              >
                Voir tout le calendrier
              </button>
            </p>
          ) : null}

          {filtered.length === 0 ? (
            <EmptyState title="Aucune épreuve ne correspond à ces filtres." tone="warn">
              <p>
                {totalRaceCount === 0
                  ? 'Les courses de cette saison ne sont pas encore publiées.'
                  : 'Élargissez le niveau, la catégorie, la discipline ou le statut pour retrouver le calendrier.'}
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
                        isNext={
                          next?.event.EventId === event.EventId || focusEvent === event.EventId
                        }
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
