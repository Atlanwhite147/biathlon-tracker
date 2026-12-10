/** Tableau de chronometrage live : rang, temps, ecart, tirs et ski. */
import type { AthleteState } from '../../data/types';
import { formatRaceTime } from '../../lib/time';
import { stageLabel } from '../format';
import { ShotPips } from '../components/common';
import { gapLabel, phaseLabel, skiTime, sortAthletes } from './athletes';

export function TimingTable({
  athletes,
  stages,
  pattern,
  penaltySeconds,
  selectedId,
  onSelect,
  onHover,
}: {
  athletes: AthleteState[];
  stages: number;
  pattern: string;
  penaltySeconds: number;
  selectedId: string | null;
  onSelect: (ibuId: string) => void;
  onHover: (ibuId: string | null) => void;
}) {
  const rows = sortAthletes(athletes);
  const stageCount = Math.max(1, stages || 2);
  // Le temps de ski n'est calculable que si la course chronometre les
  // penalites (individuel). Sinon la colonne n'aurait que des tirets.
  const showSki = rows.some((athlete) => skiTime(athlete, penaltySeconds) !== null);

  return (
    <section className="panel panel--table" aria-labelledby="timing-title">
      <div className="panel__head">
        <div>
          <h2 id="timing-title">Chronométrage</h2>
          <p className="panel__hint">Temps, écarts et tirs par pas de tir</p>
        </div>
        <p className="panel__count tnum">
          {rows.length} classé{rows.length > 1 ? 's' : ''}
        </p>
      </div>

      {rows.length === 0 ? (
        <p className="panel__empty">Aucun athlète classé pour le moment.</p>
      ) : (
        <div className="table-scroll">
          <table className="timing">
            <caption className="sr-only">
              Classement en direct de la course, {rows.length} athlètes classés
            </caption>
            <thead>
              <tr>
                <th scope="col" className="col-rank">
                  Rang
                </th>
                <th scope="col" className="col-bib">
                  Dossard
                </th>
                <th scope="col" className="col-name">
                  Athlète
                </th>
                <th scope="col" className="col-nat">
                  Nat.
                </th>
                <th scope="col" className="col-shoot">
                  Tirs
                </th>
                <th scope="col" className="col-time">
                  Temps
                </th>
                <th scope="col" className="col-gap">
                  Écart
                </th>
                {showSki ? (
                  <th scope="col" className="col-ski">
                    Ski
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((athlete) => {
                const selected = athlete.ibuId === selectedId;
                const ski = skiTime(athlete, penaltySeconds);
                return (
                  <tr
                    key={athlete.ibuId}
                    className={selected ? 'is-selected' : undefined}
                    onMouseEnter={() => onHover(athlete.ibuId)}
                    onMouseLeave={() => onHover(null)}
                    onClick={() => onSelect(athlete.ibuId)}
                  >
                    <td className="cell-rank tnum">
                      {athlete.rank !== null ? (
                        <span className={athlete.rank === 1 ? 'rank rank--first' : 'rank'}>
                          {athlete.rank}
                        </span>
                      ) : (
                        <span className="rank rank--none">—</span>
                      )}
                    </td>
                    <td className="cell-bib tnum">
                      {athlete.bib !== null ? <span className="bib">{athlete.bib}</span> : '—'}
                    </td>
                    <td className="cell-name">
                      <button
                        type="button"
                        className="athlete-button"
                        aria-pressed={selected}
                        onClick={(event) => {
                          event.stopPropagation();
                          onSelect(athlete.ibuId);
                        }}
                        onFocus={() => onHover(athlete.ibuId)}
                        onBlur={() => onHover(null)}
                      >
                        <span className="athlete-button__name athlete-button__name--long">
                          {athlete.name}
                        </span>
                        <span className="athlete-button__name athlete-button__name--short">
                          {athlete.shortName || athlete.name}
                        </span>
                        <span className={`athlete-button__phase phase--${athlete.phase}`}>
                          {phaseLabel(athlete)}
                          {athlete.misses > 0 ? (
                            <span className="athlete-button__misses">
                              {athlete.misses} manquée{athlete.misses > 1 ? 's' : ''}
                            </span>
                          ) : null}
                        </span>
                      </button>
                    </td>
                    <td className="cell-nat">
                      <span className="nat-code" title={athlete.nat}>
                        {athlete.nat}
                      </span>
                    </td>
                    <td className="cell-shoot">
                      <span className="shoot-groups">
                        {Array.from({ length: stageCount }, (_, stage) => {
                          const shooting = athlete.shooting.find((item) => item.stage === stage);
                          return (
                            <span
                              key={stage}
                              className="shoot-group"
                              title={stageLabel(stage, pattern)}
                            >
                              <span className="shoot-group__idx" aria-hidden="true">
                                {stage + 1}
                              </span>
                              <ShotPips shots={shooting?.shots} size="sm" />
                            </span>
                          );
                        })}
                      </span>
                    </td>
                    <td className="cell-time tnum">
                      {formatRaceTime(athlete.totalTime)}
                      {athlete.phase === 'shooting' ? (
                        <span className="cell-time__pulse" aria-hidden="true" />
                      ) : null}
                    </td>
                    <td className="cell-gap tnum">
                      {athlete.rank === 1 ? (
                        <span className="gap gap--lead">leader</span>
                      ) : (
                        <span className="gap">{gapLabel(athlete.behind) || '—'}</span>
                      )}
                    </td>
                    {showSki ? (
                      <td className="cell-ski tnum" title="Temps total moins les pénalités">
                        {ski !== null ? formatRaceTime(ski) : <span className="muted">—</span>}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
