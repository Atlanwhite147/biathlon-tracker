/** En-tete d'une course : site, format, statut, chiffres cles. */
import type { AthleteState, RaceView } from '../../data/types';
import {
  categoryLabel,
  flagEmoji,
  formatDateTimeLong,
  formatKm,
  nationName,
  raceName,
  shootingPatternLabel,
} from '../format';
import { HashLink } from '../router';
import { ShareButton, StatusPill } from '../components/common';

function natCodeOf(country: string): string {
  return /^[A-Za-z]{3}$/.test(country) ? country.toUpperCase() : '';
}

export function RaceHeader({
  race,
  athletes,
}: {
  race: RaceView;
  athletes: AthleteState[];
}) {
  const nat = natCodeOf(race.country);
  const country = nat ? nationName(nat, race.country) : race.country;
  const flag = flagEmoji(nat);
  const discipline = race.disciplineLabel || race.discipline;
  const category = categoryLabel(
    race.category === 'hommes' ? 'SM' : race.category === 'femmes' ? 'SW' : 'MX',
  );
  const penalty =
    race.penaltySeconds > 0
      ? `${Math.round(race.penaltySeconds / 60)} min par cible manquée`
      : 'Tour de pénalité';

  return (
    <header className="race-head">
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
        <div className="race-head__actions">
          <StatusPill state={race.state} />
          <ShareButton path={`/race/${race.raceId}`} />
        </div>
      </div>

      <div className="race-head__title-row">
        <div>
          {flag ? (
            <p className="race-head__flag" aria-hidden="true">
              {flag}
            </p>
          ) : null}
          <h1 className="race-head__title">
            {raceName(discipline, category)}
          </h1>
          <p className="race-head__sub">
            {country}
            {race.location ? ` · ${race.location}` : ''}
          </p>
        </div>
        <HashLink to={`/site/${race.venueId}`} className="button button--ghost race-head__site">
          Fiche du site
        </HashLink>
      </div>

      <dl className="race-meta">
        <div className="race-meta__item">
          <dt>Départ</dt>
          <dd className="tnum">{formatDateTimeLong(race.startTime)}</dd>
        </div>
        <div className="race-meta__item">
          <dt>Distance</dt>
          <dd className="tnum">
            {formatKm(race.km)} · {athletes.length} athlète{athletes.length > 1 ? 's' : ''}
          </dd>
        </div>
        <div className="race-meta__item" title={`${race.stages} passages au pas de tir · ${penalty}`}>
          <dt>Pas de tir</dt>
          <dd className="tnum">{race.stages} · {shootingPatternLabel(race.shootingPattern)}</dd>
        </div>
      </dl>
    </header>
  );
}
