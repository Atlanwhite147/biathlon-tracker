/** Liste de depart affichee avant le premier chrono. */
import type { AthleteState } from '../../data/types';
import { categoryLabel, formatKm, hasDistance } from '../format';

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
  if (athletes.length === 0) return null;

  const rows = [...athletes].sort((a, b) => {
    if (a.bib !== null && b.bib !== null) return a.bib - b.bib;
    if (a.bib !== null) return -1;
    if (b.bib !== null) return 1;
    return a.name.localeCompare(b.name, 'fr');
  });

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
                État
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((athlete) => (
              <tr key={athlete.ibuId}>
                <td className="cell-bib tnum">
                  {athlete.bib !== null ? <span className="bib">{athlete.bib}</span> : '—'}
                </td>
                <td className="cell-name">
                  <span className="athlete-static">{athlete.name}</span>
                  {athlete.legs && athlete.legs.length > 0 ? (
                    <span className="startlist-legs">
                      {athlete.legs
                        .map((leg) => `${leg.leg}. ${leg.name}`)
                        .join(' · ')}
                    </span>
                  ) : null}
                </td>
                <td className="cell-nat">
                  <span className="nat-code">{athlete.nat}</span>
                </td>
                <td className="cell-time">Au départ</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
