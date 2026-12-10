/** En-tete permanent : marque, navigation, acces au direct. */
import type { Route } from '../router';
import { HashLink } from '../router';
import { LiveDot, RingMark } from './common';

export function SiteHeader({
  route,
  liveRaceId,
}: {
  route: Route;
  liveRaceId: string | null;
}) {
  const onCalendar = route.kind === 'calendar';
  const onLiveRace =
    liveRaceId !== null && route.kind === 'race' && route.raceId === liveRaceId;

  return (
    <header className="topbar">
      <div className="topbar__inner">
        <HashLink to="/" className="brand" aria-label="Biathlon Tracker, retour au calendrier">
          <RingMark className="brand__mark" />
          <span className="brand__text">
            <span className="brand__title">
              Biathlon<span className="brand__accent">Tracker</span>
            </span>
            <span className="brand__sub">Calendrier · direct · 3D</span>
          </span>
        </HashLink>

        <nav className="topbar__nav" aria-label="Navigation principale">
          <HashLink
            to="/"
            className="navlink"
            aria-current={onCalendar ? 'page' : undefined}
          >
            Calendrier
          </HashLink>
          {liveRaceId ? (
            <HashLink
              to={`/race/${liveRaceId}`}
              className="navlink navlink--live"
              aria-current={onLiveRace ? 'page' : undefined}
            >
              <LiveDot />
              Direct
            </HashLink>
          ) : null}
        </nav>
      </div>
    </header>
  );
}
