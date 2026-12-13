/** Ecran Site : fiche du site et vue 3D plein ecran. */
import { Suspense, useMemo } from 'react';
import type { AthleteState } from '../../data/types';
import { useLiveRace } from '../../lib/useLive';
import VenueScene from '../../three/VenueSceneLazy';
import type { SeasonData } from '../season';
import { competitionStart, competitionsOf } from '../season';
import {
  STATE_LABELS,
  TERRAIN_LABELS,
  categoryLabel,
  competitionState,
  disciplineLabel,
  flagEmoji,
  formatCoordinates,
  formatDateTimeLong,
  formatKm,
  formatMetres,
  hasDistance,
  nationName,
} from '../format';
import { useDocumentTitle, useNow } from '../hooks';
import { HashLink } from '../router';
import { venueForEventOrNull, venueOrNull } from '../venue-access';
import { SITE_NOTES } from '../../data/venues';
import { EmptyState, ErrorCard, ShareButton } from '../components/common';
import { sortAthletes } from '../race/athletes';

export function SiteScreen({ venueId, season }: { venueId: string; season: SeasonData }) {
  const venue = useMemo(() => venueOrNull(venueId), [venueId]);
  const now = useNow(60_000);

  const venueEvents = useMemo(() => {
    if (!venue) return [];
    return season.events.filter((event) => {
      const resolved = venueForEventOrNull(event.EventId, event.Organizer, event.Nat);
      return resolved?.id === venue.id;
    });
  }, [season.events, venue]);

  const latestRace = useMemo(() => {
    if (!venue) return null;
    const races = venueEvents
      .flatMap((event) =>
        competitionsOf(season, event.EventId).map((competition) => ({
          event,
          competition,
          start: competitionStart(competition),
        })),
      )
      .sort((a, b) => a.start - b.start);
    const past = races.filter((race) => race.start <= now);
    return past[past.length - 1] ?? races[0] ?? null;
  }, [venue, venueEvents, season, now]);

  const { snapshot, error } = useLiveRace(latestRace?.competition.RaceId ?? null);

  useDocumentTitle(venue ? `${venue.name} · Biathlon Tracker` : 'Site · Biathlon Tracker');

  if (!venue) {
    return (
      <div className="site site--missing">
        <HashLink to="/" className="backlink">
          <svg viewBox="0 0 16 16" aria-hidden="true" fill="none">
            <path
              d="M10 3.5 5.5 8 10 12.5"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          Calendrier
        </HashLink>
        <ErrorCard
          title="Ce site est introuvable"
          message={`Aucun site de compétition ne correspond à l'identifiant « ${venueId} ».`}
        >
          <p className="error-card__hint">
            Le lien est peut-être incomplet. Reprenez le site depuis une course du calendrier.
          </p>
          <HashLink to="/" className="button button--primary">
            Revenir au calendrier
          </HashLink>
        </ErrorCard>
      </div>
    );
  }

  // Liste chronologique des courses rattachees a ce site : aucune valeur
  // inventee, une heure de depart absente reste signalee comme telle.
  const siteRaces = venueEvents
    .flatMap((event) =>
      competitionsOf(season, event.EventId).map((competition) => {
        const start = competitionStart(competition);
        return {
          raceId: competition.RaceId,
          label: `${disciplineLabel(competition.DisciplineId)}, ${categoryLabel(competition.catId)}`,
          departure: Number.isFinite(start)
            ? formatDateTimeLong(competition.StartTime)
            : 'non communiquée',
          state: competitionState(competition, now),
          start,
        };
      }),
    )
    .sort((a, b) => a.start - b.start);

  // Sur la page d'un site, aucune course n'est forcement en cours : les
  // positions reelles du dernier classement sont toutes au meme point (la
  // ligne d'arrivee), ce qui donne un tas de points superposes. On les repartit
  // donc regulierement sur le parcours, et la legende le dit clairement.
  const ranked = snapshot ? sortAthletes(snapshot.athletes).slice(0, 10) : [];
  const illustrative = ranked.length > 1 && !ranked.some((a) => (a.progress ?? 0) > 0 && (a.progress ?? 0) < 1);
  const athletes: AthleteState[] = illustrative
    ? ranked.map((athlete, index) => ({ ...athlete, phase: 'course' as const, progress: (index + 1) / (ranked.length + 1) }))
    : ranked;
  const flag = flagEmoji(venue.nat);
  const raceLabel = latestRace
    ? `${latestRace.competition.Description} — ${latestRace.event.ShortDescription}`
    : null;

  // `?bare=1` : ne garder que la scene 3D plein cadre. Sert aux captures de
  // controle des sites, une par une et sous plusieurs angles.
  const bare =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('bare') === '1';

  return (
    <div className={bare ? 'site site--bare' : 'site'}>
      <header className="site-head">
        <div className="site-head__top">
          <HashLink to="/" className="backlink">
            <svg viewBox="0 0 16 16" aria-hidden="true" fill="none">
              <path
                d="M10 3.5 5.5 8 10 12.5"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            Calendrier
          </HashLink>
          <ShareButton path={`/site/${venue.id}`} />
        </div>

        <div className="site-head__title">
          <p className="eyebrow">
            Site de compétition · {TERRAIN_LABELS[venue.terrain]}
            {flag ? (
              <span className="site-head__flag" aria-hidden="true">
                {flag}
              </span>
            ) : null}
          </p>
          <h1>{venue.name}</h1>
          <p className="site-head__country">
            {nationName(venue.nat)} · {formatCoordinates(venue.lat, venue.lon)}
          </p>
          {SITE_NOTES[venue.id] ? (
            <p className="site-head__note">{SITE_NOTES[venue.id]}</p>
          ) : null}
        </div>

        <dl className="site-facts">
          <div className="site-facts__item">
            <dt>Altitude</dt>
            <dd className="tnum">{formatMetres(venue.altitude)}</dd>
          </div>
          <div className="site-facts__item">
            <dt>Longueur du tour</dt>
            <dd className="tnum">{formatMetres(venue.lapLength)}</dd>
          </div>
          <div className="site-facts__item">
            <dt>Dénivelé</dt>
            <dd className="tnum">{formatMetres(venue.climb)}</dd>
          </div>
          <div className="site-facts__item">
            <dt>Tribunes</dt>
            <dd className="tnum">{venue.stands}</dd>
          </div>
          <div className="site-facts__item">
            <dt>Affluence</dt>
            <dd className="tnum">{Math.round(venue.crowd * 100)} %</dd>
          </div>
          {latestRace ? (
            <div className="site-facts__item site-facts__item--wide">
              <dt>Dernière course</dt>
              <dd>
                <HashLink to={`/race/${latestRace.competition.RaceId}`} className="link-inline">
                  {raceLabel}
                  {hasDistance(latestRace.competition.km)
                    ? ` · ${formatKm(latestRace.competition.km)}`
                    : ''}
                </HashLink>
              </dd>
            </div>
          ) : null}
        </dl>

        {athletes.length > 0 ? (
          <details className="site-roster">
            <summary>Les 10 derniers classés</summary>
            <ol className="site-roster__list">
              {athletes.map((athlete) => (
                <li key={athlete.ibuId} className="site-roster__row">
                  <span className="site-roster__rank tnum">{athlete.rank ?? '—'}</span>
                  <span className="site-roster__name">{athlete.name}</span>
                  <span className="site-roster__nat">{athlete.nat}</span>
                </li>
              ))}
            </ol>
          </details>
        ) : null}

        {/* Mode ?bare=1 : ce bloc de fiche est masque avec le reste de l'en-tete. */}
        {!bare && siteRaces.length > 0 ? (
          <details className="site-roster">
            <summary>Courses du site · {siteRaces.length}</summary>
            <dl className="site-facts">
              <div className="site-facts__item">
                <dt>Premier départ</dt>
                <dd>{siteRaces[0].departure}</dd>
              </div>
              <div className="site-facts__item">
                <dt>Dernier départ</dt>
                <dd>{siteRaces[siteRaces.length - 1].departure}</dd>
              </div>
            </dl>
            <ol className="site-roster__list">
              {siteRaces.map((race, index) => (
                <li key={race.raceId} className="site-roster__row">
                  <span className="site-roster__rank tnum">{index + 1}</span>
                  <span className="site-roster__name">
                    <HashLink to={`/race/${race.raceId}`} className="link-inline">
                      {race.label}
                    </HashLink>
                    <span className="site-roster__nat"> · {race.departure}</span>
                  </span>
                  <span className="site-roster__nat">{STATE_LABELS[race.state]}</span>
                </li>
              ))}
            </ol>
          </details>
        ) : null}
      </header>

      <section className="site-scene" aria-label={`Vue 3D du site de ${venue.name}`}>
        <div className="site-scene__view">
          <Suspense fallback={<p className="scene__fallback">Préparation de la scène 3D…</p>}>
            <VenueScene venue={venue} athletes={athletes} focus="overview" />
          </Suspense>
        </div>

        <div className="site-scene__foot">
          <div className="site-scene__caption">
            <p className="site-scene__caption-title">
              {snapshot && latestRace
                ? `${latestRace.competition.Description}`
                : 'Vue 3D du site'}
            </p>
            <p className="site-scene__caption-sub">
              {athletes.length === 0
                ? 'Aucun athlète à afficher pour le moment'
                : illustrative
                  ? `${athletes.length} athlètes du dernier classement, répartis à titre indicatif`
                  : `${athletes.length} athlètes du dernier classement sur le parcours`}
            </p>
          </div>
          {error ? (
            <p className="site-scene__note" role="status">
              Les derniers résultats de ce site n'ont pas pu être chargés.
            </p>
          ) : null}
        </div>
      </section>

      {latestRace || season.loading ? null : (
        <EmptyState title="Aucune course enregistrée sur ce site pour cette saison.">
          <p>
            Le site figure au catalogue, mais aucune épreuve du calendrier ne lui est encore
            rattachée. La vue 3D reste disponible.
          </p>
        </EmptyState>
      )}
    </div>
  );
}
