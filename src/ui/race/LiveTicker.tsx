/**
 * Fil du direct : les dernieres balles publiees par la session siwidata.
 *
 * Chaque ligne porte l'horodatage REEL de la balle. Contrairement au replay,
 * aucune cadence n'est reconstituee : on affiche les evenements dans l'ordre
 * ou l'IBU les a emis, et on signale les series en cours (moins de 5 balles).
 */
import { useMemo } from 'react';
import type { AthleteState } from '../../data/types';
import type { LiveShotEvent, LiveActiveShooting } from '../../lib/liveShootings';
import { stageLabel } from '../format';
import { useFreshKeys, useNow } from '../hooks';

interface Props {
  athletes: AthleteState[];
  events: LiveShotEvent[];
  active: LiveActiveShooting[];
  lastShotAt: number | null;
  pattern: string;
  onSelect: (ibuId: string) => void;
}

const VISIBLE = 8;

function clockLabel(at: number): string {
  return new Date(at).toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function ageLabel(now: number, at: number | null): string {
  if (!at) return 'session live indisponible';
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 5) return "dernière balle à l'instant";
  if (seconds < 60) return `dernière balle il y a ${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  return `dernière balle il y a ${minutes} min`;
}

export function LiveTicker({ athletes, events, active, lastShotAt, pattern, onSelect }: Props) {
  const now = useNow(1000);
  const byId = useMemo(() => new Map(athletes.map((a) => [a.ibuId, a])), [athletes]);
  const keys = useMemo(
    () => events.slice(0, VISIBLE).map((e) => `${e.ibuId}:${e.stage}:${e.shotNr}`),
    [events],
  );
  const fresh = useFreshKeys(keys);
  // Un badge rouge « En direct » à côté de « dernière balle il y a 9 min »
  // envoie deux messages contradictoires : le flux de tirs s'éteint quand il
  // n'a plus rien à dire, même si la course continue de tourner.
  const idleSeconds = lastShotAt ? (now - lastShotAt) / 1000 : Infinity;
  const running = idleSeconds < 90;

  return (
    <section className="panel panel--ticker" aria-labelledby="ticker-title">
      <div className="panel__head">
        <div>
          <h2 id="ticker-title">Fil du direct</h2>
          <p className="panel__hint">Balle par balle · horodatage réel de l'IBU</p>
        </div>
        <p className="ticker__status" aria-live="polite">
          <span className={`ticker__dot${running ? '' : ' is-idle'}`} aria-hidden="true" />
          <span className={`ticker__live${running ? '' : ' is-idle'}`}>
            {running ? 'En direct' : 'Flux en pause'}
          </span>
          <span className="ticker__age tnum">{ageLabel(now, lastShotAt)}</span>
        </p>
      </div>

      {active.length > 0 ? (
        <div className="ticker__active">
          <span className="ticker__active-label">Au pas de tir</span>
          <ul className="ticker__active-list">
            {active.slice(0, 4).map((item) => {
              const athlete = byId.get(item.ibuId);
              return (
                <li key={`${item.ibuId}:${item.stage}`}>
                  <button type="button" className="ticker__chip" onClick={() => onSelect(item.ibuId)}>
                    {athlete?.bib !== null && athlete?.bib !== undefined ? (
                      <span className="ticker__bib tnum">{athlete.bib}</span>
                    ) : null}
                    <span className="ticker__chip-name">{athlete?.familyName || athlete?.name || item.ibuId}</span>
                    <span className="ticker__chip-count tnum">{item.shots.length}/5</span>
                    <span className="ticker__pips" aria-label={`${item.shots.length} balles publiées`}>
                      {item.shots.map((hit, index) => (
                        <span key={index} className={`ticker__pip${hit ? ' is-hit' : ' is-miss'}`} />
                      ))}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {events.length === 0 ? (
        <p className="panel__empty">
          Aucune balle reçue de la session live. Les tirs publiés figurent dans le panneau Tirs.
        </p>
      ) : (
        <ul className="ticker__list">
          {events.slice(0, VISIBLE).map((event) => {
            const athlete = byId.get(event.ibuId);
            const key = `${event.ibuId}:${event.stage}:${event.shotNr}`;
            return (
              <li
                key={key}
                className={`ticker__row${fresh.has(key) ? ' is-new' : ''}`}
              >
                <button type="button" className="ticker__hit" onClick={() => onSelect(event.ibuId)}>
                  <span className="ticker__time tnum">{clockLabel(event.at)}</span>
                  <span className={`ticker__ball${event.hit ? ' is-hit' : ' is-miss'}`}>
                    {event.hit ? 'O' : 'X'}
                  </span>
                  <span className="ticker__name">
                    {athlete?.bib !== null && athlete?.bib !== undefined ? (
                      <span className="ticker__bib tnum">{athlete.bib}</span>
                    ) : null}
                    {athlete?.name || athlete?.familyName || event.ibuId}
                    <span className="ticker__nat">{athlete?.nat || ''}</span>
                  </span>
                  <span className="ticker__stage">{stageLabel(event.stage, pattern)}</span>
                  <span className="ticker__nr tnum">{event.shotNr}/5</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <p className="ticker__note">Horodatages réels de la session IBU : aucune cadence de tir inventée.</p>
    </section>
  );
}
