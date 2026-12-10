/** Ecran Course : en-tete, scene 3D, chronometrage et tirs en direct. */
import { useMemo, useState } from 'react';
import { useLiveRace } from '../../lib/useLive';
import { useDocumentTitle } from '../hooks';
import { formatDateTimeLong, formatTimeWithSeconds } from '../format';
import { HashLink } from '../router';
import { venueOrNull } from '../venue-access';
import { EmptyState, ErrorCard, LiveCountdown, Skeleton } from '../components/common';
import { RaceHeader } from './RaceHeader';
import { ScenePanel } from './ScenePanel';
import type { SceneFocus } from './ScenePanel';
import { TimingTable } from './TimingTable';
import { StartList } from './StartList';
import { ShootingFeed } from './ShootingFeed';

export function RaceScreen({ raceId }: { raceId: string }) {
  const [attempt, setAttempt] = useState(0);
  return (
    <RaceLive
      key={`${raceId}:${attempt}`}
      raceId={raceId}
      onRetry={() => setAttempt((value) => value + 1)}
    />
  );
}

function RaceLive({ raceId, onRetry }: { raceId: string; onRetry: () => void }) {
  const { snapshot, error, loading } = useLiveRace(raceId);
  const [focus, setFocus] = useState<SceneFocus>('overview');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);

  const venueId = snapshot?.race.venueId ?? null;
  const venue = useMemo(() => (venueId ? venueOrNull(venueId) : null), [venueId]);

  const athletes = snapshot?.athletes ?? [];
  const selected = athletes.find((athlete) => athlete.ibuId === selectedId) ?? null;
  const hovered = athletes.find((athlete) => athlete.ibuId === hoverId) ?? null;

  useDocumentTitle(
    snapshot
      ? `${snapshot.race.disciplineLabel} ${snapshot.race.category} — ${snapshot.race.venueName} · Biathlon Tracker`
      : 'Course en direct · Biathlon Tracker',
  );

  const handleSelect = (ibuId: string) => {
    const next = selectedId === ibuId ? null : ibuId;
    setSelectedId(next);
    if (next === null) return;
    const athlete = athletes.find((item) => item.ibuId === next);
    if (!athlete) return;
    if (athlete.phase === 'shooting') setFocus('range');
    else if (athlete.phase === 'course') setFocus('track');
  };

  if (!snapshot) {
    return (
      <div className="race race--pending">
        <div className="race-head__top">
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
        </div>

        <header className="pending-head">
          <p className="eyebrow">Course</p>
          <h1>Chronométrage en direct</h1>
          <p className="pending-head__id tnum">{raceId}</p>
        </header>

        {loading ? (
          <div className="pending-block">
            <p className="calendar__loading-text">Connexion au flux de la course…</p>
            <Skeleton rows={6} />
          </div>
        ) : null}

        {error ? (
          <ErrorCard
            title="Le flux de cette course est injoignable"
            message={error}
            onRetry={onRetry}
          >
            <p className="error-card__hint">
              Le serveur de résultats n'a pas répondu. Vous pouvez réessayer ou revenir au
              calendrier.
            </p>
          </ErrorCard>
        ) : null}

        {!loading && !error ? (
          <EmptyState title="Aucune donnée reçue pour cette course.">
            <p>
              Cette course n'est pas encore ouverte par le service de chronométrage. Réessayez
              quelques minutes avant le départ.
            </p>
            <button type="button" className="button button--ghost" onClick={onRetry}>
              Réessayer
            </button>
            <HashLink to="/" className="button button--ghost">
              Retour au calendrier
            </HashLink>
          </EmptyState>
        ) : null}
      </div>
    );
  }

  const { race } = snapshot;
  const start = Date.parse(race.startTime);
  const upcoming = race.state === 'upcoming';

  return (
    <div className="race">
      <RaceHeader
        race={race}
        athletes={athletes}
        updatedAt={snapshot.updatedAt}
        stale={snapshot.stale}
      />

      {snapshot.stale ? (
        <p className="notice notice--warn" role="status">
          <strong>Données figées.</strong> Le flux live ne répond plus ; le dernier pointage date
          du {formatDateTimeLong(snapshot.updatedAt)} ({formatTimeWithSeconds(snapshot.updatedAt)}).
          <button type="button" className="notice__action" onClick={onRetry}>
            Réessayer
          </button>
        </p>
      ) : null}

      {error && !snapshot.stale ? (
        <p className="notice notice--warn" role="status">
          <strong>Connexion interrompue.</strong> Dernières données reçues à{' '}
          {formatTimeWithSeconds(snapshot.updatedAt)}.
          <button type="button" className="notice__action" onClick={onRetry}>
            Réessayer
          </button>
        </p>
      ) : null}

      <div className="race-layout">
        <ScenePanel
          venue={venue}
          venueName={race.venueName}
          athletes={athletes}
          focus={focus}
          onFocus={setFocus}
          selected={selected}
          hovered={hovered}
          onSelectAthlete={handleSelect}
          live={race.state === 'live'}
        />

        <div className="race-panels">
          {upcoming ? (
            <>
              <section className="panel panel--countdown" aria-labelledby="countdown-title">
                <div className="panel__head">
                  <div>
                    <h2 id="countdown-title">Avant le départ</h2>
                    <p className="panel__hint">
                      {formatDateTimeLong(race.startTime)} · {race.venueName}
                    </p>
                  </div>
                </div>
                {Number.isFinite(start) ? (
                  <LiveCountdown target={start} />
                ) : (
                  <p className="panel__empty">Heure de départ non communiquée.</p>
                )}
              </section>
              <StartList
                athletes={athletes}
                stages={race.stages}
                km={race.km}
                category={race.category === 'hommes' ? 'SM' : race.category === 'femmes' ? 'SW' : 'MX'}
              />
            </>
          ) : (
            <>
              <TimingTable
                athletes={athletes}
                stages={race.stages}
                pattern={race.shootingPattern}
                penaltySeconds={race.penaltySeconds}
                selectedId={selectedId}
                onSelect={handleSelect}
                onHover={setHoverId}
              />
              <ShootingFeed
                athletes={athletes}
                pattern={race.shootingPattern}
                live={race.state === 'live'}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
