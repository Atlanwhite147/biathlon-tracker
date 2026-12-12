/**
 * Mode « simulation TV » du direct : suit un groupe (une nation) avec un
 * affichage dedie a la position sur la boucle, aux pointages et aux tirs.
 *
 * Les positions viennent des pointages intermediaires REELS de la session
 * siwidata (codes I11N, R2SN, FINN...). Quand un athlete n'a pas encore de
 * pointage, on affiche la progression estimee par le chrono en la marquant
 * « est. » : aucune position GPS ni aucune interpolation n'est inventee.
 */
import { useMemo } from 'react';
import type { AthleteState } from '../../data/types';
import type { LivePassing } from '../../lib/liveShootings';
import { passingPosition } from '../../lib/liveShootings';
import { parseRaceTime, formatGap } from '../../lib/time';
import { stageLabel } from '../format';
import { ShotPips } from '../components/common';
import { useNow } from '../hooks';

interface Props {
  athletes: AthleteState[];
  passings: Map<string, LivePassing>;
  lastShotAt: number | null;
  lastPassingAt: number | null;
  pattern: string;
  stages: number;
  nation: string;
  onNation: (nation: string) => void;
  onSelect: (ibuId: string) => void;
  live: boolean;
}

function clock(at: number): string {
  return new Date(at).toLocaleTimeString('fr-FR', {
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
}

function age(now: number, at: number | null): string {
  if (!at) return 'en attente des premiers pointages';
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 5) return "pointage à l'instant";
  if (seconds < 60) return `pointage il y a ${seconds} s`;
  return `pointage il y a ${Math.floor(seconds / 60)} min`;
}

function phaseLabel(athlete: AthleteState): string {
  switch (athlete.phase) {
    case 'waiting': return 'Pas parti';
    case 'shooting': return 'Au tir';
    case 'finished': return 'Arrivé';
    default: return 'En course';
  }
}

interface Position {
  overall: number;
  label: string;
  at: number | null;
  estimated: boolean;
}

/** Position sur le parcours : pointage officiel sinon estimation marquee. */
function positionOf(
  athlete: AthleteState,
  passings: Map<string, LivePassing>,
  laps: number,
): Position {
  const passing = passings.get(athlete.ibuId);
  const parsed = passing ? passingPosition(passing.code) : null;
  if (passing && parsed) {
    const overall = parsed.lap === 0 ? 1 : Math.min(1, (parsed.lap - 1 + parsed.fraction) / laps);
    return { overall, label: parsed.label, at: passing.at, estimated: false };
  }
  return {
    overall: Math.max(0, Math.min(1, athlete.progress)),
    label: 'Position estimée d’après le chrono',
    at: null,
    estimated: true,
  };
}

export function TvMode({
  athletes, passings, lastShotAt, lastPassingAt, pattern, stages, nation, onNation, onSelect, live,
}: Props) {
  const now = useNow(5000);
  const laps = Math.max(1, stages + 1);
  const nations = useMemo(() => {
    const counts = new Map<string, number>();
    for (const athlete of athletes) {
      const code = (athlete.nat || '').trim();
      if (code) counts.set(code, (counts.get(code) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0], 'fr'));
  }, [athletes]);

  const group = useMemo(() => {
    const list = athletes.filter((athlete) => athlete.nat === nation);
    return list.sort((a, b) => {
      const ra = a.rank ?? 999;
      const rb = b.rank ?? 999;
      if (ra !== rb) return ra - rb;
      return (a.bib ?? 999) - (b.bib ?? 999);
    });
  }, [athletes, nation]);

  const positions = useMemo(
    () => group.map((athlete) => ({ athlete, position: positionOf(athlete, passings, laps) })),
    [group, passings, laps],
  );

  return (
    <section className="panel panel--tv" aria-labelledby="tv-title">
      <div className="panel__head">
        <div>
          <h2 id="tv-title">Simulation TV</h2>
          <p className="panel__hint">Position sur la boucle · pointages et tirs réels</p>
        </div>
        <p className="tv__status" aria-live="polite">
          {live ? <span className="tv__dot" aria-hidden="true" /> : null}
          <span className="tv__age tnum">{age(now, lastPassingAt)}</span>
        </p>
      </div>

      <div className="tv__nations" role="group" aria-label="Nation suivie">
        {nations.map(([code, count]) => (
          <button
            key={code}
            type="button"
            className={`tv__nation${code === nation ? ' is-active' : ''}`}
            aria-pressed={code === nation}
            onClick={() => onNation(code)}
          >
            {code}
            <span className="tv__nation-count tnum">{count}</span>
          </button>
        ))}
      </div>

      {/* Graphique de parcours : les pastilles sont les derniers pointages
          officiels, celles cerclées sont des estimations. */}
      <div className="tv__track-wrap">
        <div className="tv__track-head">
          <span className="tv__track-title">Où sont les {nation}</span>
          <span className="tv__track-sub">{group.length} athlète{group.length > 1 ? 's' : ''} suivi{group.length > 1 ? 's' : ''}</span>
        </div>
        <div className="tv__track" aria-label="Position des athlètes sur le parcours">
          {Array.from({ length: laps }, (_, index) => (
            <span className="tv__lap" key={index} style={{ left: `${(index / laps) * 100}%`, width: `${100 / laps}%` }}>
              <span className="tv__lap-label tnum">T{index + 1}</span>
            </span>
          ))}
          {Array.from({ length: stages }, (_, index) => (
            <span className="tv__range" key={index} style={{ left: `${((index + 1) / laps) * 100}%` }} title={stageLabel(index, pattern)} />
          ))}
          {positions.map(({ athlete, position }) => (
            <span
              key={athlete.ibuId}
              className={`tv__marker${position.estimated ? ' is-est' : ''}`}
              style={{ left: `${position.overall * 100}%` }}
              title={`${athlete.bib ?? ''} ${athlete.name} · ${position.label}`}
            >
              {athlete.bib ?? '·'}
            </span>
          ))}
        </div>
        <div className="tv__track-foot">
          <span>Départ</span>
          <span>Pas de tir</span>
          <span>Arrivée</span>
        </div>
      </div>

      {group.length === 0 ? (
        <p className="panel__empty">Aucun athlète de cette nation au départ.</p>
      ) : (
        <ul className="tv__list">
          {positions.map(({ athlete, position }) => {
            const passing = passings.get(athlete.ibuId);
            const gap = passing?.behind ? parseRaceTime(passing.behind) : null;
            const gapLabel = gap !== null && gap > 0 ? formatGap(gap) : (athlete.behind !== null ? formatGap(athlete.behind) : '');
            const rank = passing?.rank ?? athlete.rank;
            const lastStage = athlete.shooting[athlete.shooting.length - 1];
            const lastTime = lastStage?.recordedAt?.filter((value) => value > 0).pop() ?? null;
            return (
              <li key={athlete.ibuId} className="tv__row">
                <button type="button" className="tv__hit" onClick={() => onSelect(athlete.ibuId)}>
                  <span className="tv__bib tnum">{athlete.bib ?? '—'}</span>
                  <span className="tv__who">
                    <span className="tv__name">{athlete.familyName || athlete.name}</span>
                    <span className={`tv__phase tv__phase--${athlete.phase}`}>{phaseLabel(athlete)}</span>
                  </span>
                  <span className="tv__rank tnum">
                    {rank !== null && rank !== undefined ? `${rank}` : 'nc'}
                    {gapLabel ? <span className="tv__gap tnum">{gapLabel}</span> : null}
                  </span>
                  <span className="tv__pos">
                    <span className="tv__pos-head">
                      {position.label}
                      {position.estimated ? <span className="tv__est">est.</span> : null}
                    </span>
                    <span className="tv__pos-bar">
                      <span
                        className={`tv__pos-dot${position.estimated ? ' is-est' : ''}`}
                        style={{ left: `${position.overall * 100}%` }}
                      />
                    </span>
                    <span className="tv__pos-time tnum">
                      {position.at ? clock(position.at) : 'pointage non publié'}
                    </span>
                  </span>
                  <span className="tv__shots">
                    {athlete.shooting.length > 0 ? (
                      athlete.shooting.map((entry) => (
                        <span className="tv__shot" key={entry.stage} title={stageLabel(entry.stage, pattern)}>
                          <ShotPips shots={entry.shots} size="sm" />
                        </span>
                      ))
                    ) : (
                      <span className="tv__no-shot">Aucun tir publié</span>
                    )}
                    {lastTime ? <span className="tv__shot-time tnum">dernière balle {clock(lastTime)}</span> : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <p className="tv__note">
        Pastilles pleines : derniers pointages officiels de la session IBU. Pastilles cerclées :
        position estimée d'après le chrono. {lastShotAt ? 'Tirs horodatés en direct.' : ''}
      </p>
    </section>
  );
}
