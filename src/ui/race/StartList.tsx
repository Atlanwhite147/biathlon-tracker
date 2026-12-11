/** Liste de depart affichee avant le premier chrono. */
import type { AthleteState } from '../../data/types';
import { categoryLabel, formatKm, formatTime, hasDistance } from '../format';

function startStamp(athlete: AthleteState): number | null {
  if (!athlete.startTime) return null;
  const stamp = Date.parse(athlete.startTime);
  return Number.isFinite(stamp) ? stamp : null;
}

export function StartList({
  athletes,
  stages,
  km,
  category,
}: {
  athletes: AthleteState[];
  stages: number;
  km: number;
  category: string;
}) {
  const rows = [...athletes].sort((a, b) => {
    const ta = startStamp(a);
    const tb = startStamp(b);
    if (ta !== null && tb !== null && ta !== tb) return ta - tb;
    if (ta !== null && tb === null) return -1;
    if (ta === null && tb !== null) return 1;
    if (a.bib !== null && b.bib !== null) return a.bib - b.bib;
    if (a.bib !== null) return -1;
    if (b.bib !== null) return 1;
    return a.name.localeCompare(b.name, 'fr');
  });

  if (athletes.length === 0) {
    return (
      <section className="panel panel--table" aria-labelledby="startlist-title">
        <div className="panel__head">
          <div>
            <h2 id="startlist-title">Liste de départ</h2>
            <p className="panel__hint">
              {categoryLabel(category)}
              {hasDistance(km) ? ` · ${formatKm(km)}` : ''} · {stages} pas de tir
            </p>
          </div>
        </div>
        <p className="panel__empty">
          La liste de départ n'est pas encore publiée par l'IBU. Elle apparaît dès que le service
          de chronométrage ouvre la course, en général la veille au soir.
        </p>
      </section>
    );
  }

  const withStart = rows.filter((athlete) => startStamp(athlete) !== null).length;

  return (
    <section className="panel panel--table" aria-labelledby="startlist-title">
      <div className="panel__head">
        <div>
          <h2 id="startlist-title">Liste de départ</h2>
          <p className="panel__hint">
            {categoryLabel(category)}
            {hasDistance(km) ? ` · ${formatKm(km)}` : ''} · {stages} pas de tir
          </p>
        </div>
        <p className="panel__count tnum">
          {rows.length} engagé{rows.length > 1 ? 's' : ''}
          {withStart > 0 ? ` · ${withStart} horaire${withStart > 1 ? 's' : ''}` : ''}
        </p>
      </div>

      <div className="table-scroll">
        <table className="timing timing--startlist">
          <caption className="sr-only">
            Liste de départ, {rows.length} athlètes engagés
          </caption>
          <thead>
            <tr>
              <th scope="col" className="col-bib">
                Dossard
              </th>
              <th scope="col" className="col-name">
                Athlète
              </th>
              <th scope="col" className="col-nat">
                Nat.
              </th>
              <th scope="col" className="col-time">
                Départ
              </th>
              <th scope="col" className="col-state">
                État
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((athlete) => {
              const stamp = startStamp(athlete);
              return (
                <tr key={athlete.ibuId}>
                  <td className="cell-bib tnum">
                    {athlete.bib !== null ? (
                      <span className="bib">{athlete.bib}</span>
                    ) : (
                      <span className="muted" title="Dossard non publié">
                        nc
                      </span>
                    )}
                  </td>
                  <td className="cell-name">
                    <span className="athlete-static">{athlete.name}</span>
                    {athlete.legs && athlete.legs.length > 0 ? (
                      <span className="startlist-legs">
                        {athlete.legs.map((leg) => `${leg.leg}. ${leg.name}`).join(' · ')}
                      </span>
                    ) : null}
                  </td>
                  <td className="cell-nat">
                    <span className="nat-code">{athlete.nat}</span>
                  </td>
                  <td className="cell-time cell-start tnum">
                    {stamp !== null ? (
                      formatTime(athlete.startTime)
                    ) : (
                      <span className="muted" title="Horaire de départ non communiqué">
                        nc
                      </span>
                    )}
                  </td>
                  <td className="cell-state">
                    <span className="phase--waiting">Au départ</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {withStart === 0 ? (
        <p className="timing__foot">
          Horaires individuels non communiqués : l'ordre des dossards fait foi.
        </p>
      ) : null}
    </section>
  );
}
