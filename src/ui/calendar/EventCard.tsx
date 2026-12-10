/** Carte d'un evenement du calendrier, depliable sur ses courses. */
import type { IbuEvent } from '../../data/types';
import type { RaceEntry } from '../season';
import {
  categoryLabel,
  disciplineLabel,
  eventKind,
  formatDateRange,
  formatDateTimeLong,
  formatKm,
  formatTime,
  hasDistance,
  nationName,
} from '../format';
import { HashLink } from '../router';
import { LevelTag, NationTag, StatusPill, LiveDot } from '../components/common';

export function EventCard({
  event,
  races,
  expanded,
  onToggle,
  isNext,
  hasLive,
}: {
  event: IbuEvent;
  races: RaceEntry[];
  expanded: boolean;
  onToggle: () => void;
  isNext: boolean;
  hasLive: boolean;
}) {
  const kind = eventKind(event);
  const panelId = `races-${event.EventId}`;
  const city = event.ShortDescription || event.Organizer;
  const classNames = [
    'event',
    isNext ? 'event--next' : '',
    hasLive ? 'event--live' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <article className={classNames} aria-labelledby={`event-${event.EventId}`}>
      <button
        type="button"
        className="event__head"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={onToggle}
      >
        <span className="event__date tnum">
          <span className="event__range">{formatDateRange(event.StartDate, event.EndDate)}</span>
          <span className="event__country">{nationName(event.Nat, event.NatLong)}</span>
        </span>

        <span className="event__title">
          <span className="event__city" id={`event-${event.EventId}`}>
            {city}
          </span>
          <span className="event__desc">{event.Description}</span>
        </span>

        <span className="event__tags">
          {kind ? <span className="tag tag--major">{kind}</span> : null}
          <LevelTag level={event.Level} />
          {hasLive ? (
            <span className="tag tag--live">
              <LiveDot />
              En direct
            </span>
          ) : null}
        </span>

        <span className="event__side">
          <span className="event__flag">
            <NationTag nat={event.Nat} name={nationName(event.Nat, event.NatLong)} />
          </span>
          <span className="event__count tnum">
            {races.length} course{races.length > 1 ? 's' : ''}
          </span>
          <svg
            className={`chevron${expanded ? ' chevron--open' : ''}`}
            viewBox="0 0 16 16"
            aria-hidden="true"
            fill="none"
          >
            <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </span>
      </button>

      <div className="event__panel" id={panelId} hidden={!expanded}>
        {races.length === 0 ? (
          <p className="event__empty">Les courses de cet événement ne sont pas encore publiées.</p>
        ) : (
          <ul className="race-list">
            {races.map(({ competition, state }) => {
              const disc = disciplineLabel(competition.DisciplineId);
              const cat = categoryLabel(competition.catId);
              const label = `${disc}, ${cat}, départ ${formatTime(competition.StartTime)}`;
              return (
                <li key={competition.RaceId}>
                  <HashLink to={`/race/${competition.RaceId}`} className="race-row" aria-label={label}>
                    <span className={`race-row__time tnum${state === 'live' ? ' is-live' : ''}`}>
                      {formatTime(competition.StartTime)}
                    </span>
                    <span className="race-row__disc">
                      <span className="race-row__name">{disc}</span>
                      <span className="race-row__meta">
                        {hasDistance(competition.km) ? (
                          <>
                            {formatKm(competition.km)}
                            <span aria-hidden="true"> · </span>
                          </>
                        ) : null}
                        {competition.NrShootings} tir{competition.NrShootings > 1 ? 's' : ''}
                      </span>
                    </span>
                    <span className="race-row__cat">{cat}</span>
                    <span className="race-row__offset">
                      <StatusPill state={state} />
                    </span>
                    <span className="race-row__go" aria-hidden="true">
                      Suivre
                      <svg viewBox="0 0 16 16" fill="none">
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
                </li>
              );
            })}
          </ul>
        )}
        <p className="event__note tnum" title={formatDateTimeLong(event.FirstCompetitionDate)}>
          Première course : {formatDateTimeLong(event.FirstCompetitionDate)}
          {event.Altitude ? ` · ${event.Altitude} m d'altitude` : ''}
        </p>
      </div>
    </article>
  );
}
