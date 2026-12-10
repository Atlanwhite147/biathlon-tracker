/** Bandeau de tete du calendrier : direct en cours et prochain depart. */
import type { RaceEntry } from '../season';
import {
  categoryLabel,
  disciplineLabel,
  formatDateTimeLong,
  formatKm,
  formatTime,
  hasDistance,
  levelLabel,
  nationName,
  raceName,
} from '../format';
import { HashLink } from '../router';
import { Countdown, LiveDot } from '../components/common';
import { useNow } from '../hooks';

function raceTitle(entry: RaceEntry): string {
  return raceName(
    disciplineLabel(entry.competition.DisciplineId),
    categoryLabel(entry.competition.catId),
  );
}

export function NextUp({
  live,
  next,
  hasCalendar,
}: {
  live: RaceEntry[];
  next: RaceEntry | null;
  hasCalendar: boolean;
}) {
  const now = useNow(1000);
  if (live.length === 0 && !next) {
    if (!hasCalendar) return null;
    return (
      <section className="spotlight spotlight--calm" aria-label="État de la saison">
        <div className="upnext upnext--wide">
          <p className="eyebrow">Saison</p>
          <p className="upnext__title">Toutes les courses du calendrier sont terminées.</p>
          <p className="upnext__meta">
            Les résultats restent consultables course par course depuis la liste ci-dessous.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="spotlight" aria-label="Direct et prochain départ">
      {live.length > 0 ? (
        <div className="spotlight__live">
          <p className="spotlight__label">
            <LiveDot />
            En direct
          </p>
          {live.slice(0, 2).map((entry) => (
            <HashLink
              key={entry.competition.RaceId}
              to={`/race/${entry.competition.RaceId}`}
              className="live-banner"
            >
              <span className="live-banner__top">
                <span className="live-banner__level">{levelLabel(entry.event.Level)}</span>
                <span className="live-banner__time tnum">
                  Départ {formatTime(entry.competition.StartTime)}
                </span>
              </span>
              <span className="live-banner__title">{raceTitle(entry)}</span>
              <span className="live-banner__venue">
                {entry.event.ShortDescription || entry.event.Organizer} ·{' '}
                {nationName(entry.event.Nat, entry.event.NatLong)}
                {hasDistance(entry.competition.km) ? ` · ${formatKm(entry.competition.km)}` : ''}
              </span>
              <span className="live-banner__cta">
                Suivre le direct
                <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path
                    d="M3 8h9M8.5 3.5 13 8l-4.5 4.5"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
            </HashLink>
          ))}
        </div>
      ) : null}

      {next ? (
        <div className="upnext">
          <p className="eyebrow">Prochain départ</p>
          <p className="upnext__title">
            {raceTitle(next)}
            <span className="upnext__sep" aria-hidden="true">
              {' '}
              —{' '}
            </span>
            <span className="upnext__venue">{next.event.ShortDescription || next.event.Organizer}</span>
          </p>
          <p className="upnext__meta">
            {levelLabel(next.event.Level)} · {formatDateTimeLong(next.competition.StartTime)}
            {hasDistance(next.competition.km) ? ` · ${formatKm(next.competition.km)}` : ''}
          </p>
          <Countdown target={next.start} now={now} />
          <HashLink className="button button--primary upnext__cta" to={`/race/${next.competition.RaceId}`}>
            Voir la course
          </HashLink>
        </div>
      ) : null}
    </section>
  );
}
