/** Panneau des ecarts : les trois premiers, mis en avant quand ca bouge. */
import { useEffect, useRef, useState } from 'react';
import type { AthleteState } from '../../data/types';
import type { ReplayFrame } from '../../lib/replay';
import { gapText, rankLabel } from './replayView';

/** Variation d'ecart, en secondes, jugee assez forte pour etre signalee. */
const SURGE_SECONDS = 1.5;

/** Duree d'affichage de la mise en avant, en millisecondes reelles. */
const SURGE_MS = 900;

export function ReplayGapBoard({
  frame,
  time,
  selectedId,
  onSelect,
}: {
  frame: ReplayFrame;
  time: number;
  selectedId: string | null;
  onSelect: (ibuId: string) => void;
}) {
  const previous = useRef<Map<string, number>>(new Map());
  const lastTime = useRef(0);
  const [surges, setSurges] = useState<Record<string, number>>({});

  // Les trois premiers du classement, pas les trois premiers visibles :
  // en mode faits reels, une image peut ne contenir qu'une partie du top 3.
  const rows = [...frame.athletes]
    .filter(
      (athlete): athlete is AthleteState & { rank: number } =>
        athlete.rank !== null && athlete.rank !== undefined && athlete.rank <= 3,
    )
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 3);

  useEffect(() => {
    // Retour au depart (ou nouvelle course) : on oublie les ecarts precedents.
    if (time + 0.5 < lastTime.current) previous.current.clear();
    lastTime.current = time;

    const marks: Record<string, number> = {};
    let changed = false;

    for (const athlete of rows) {
      const value = athlete.behind ?? 0;
      const before = previous.current.get(athlete.ibuId);
      previous.current.set(athlete.ibuId, value);

      if (before !== undefined && Math.abs(value - before) >= SURGE_SECONDS) {
        marks[athlete.ibuId] = performance.now();
        changed = true;
      }
    }

    if (changed) {
      setSurges((current) => ({ ...current, ...marks }));
    }
    // Les lignes sont recalculees a chaque image : `time` est le declencheur.
  }, [time]);

  return (
    <section className="replay-gaps" aria-labelledby="replay-gaps-title">
      <div className="replay-card-head">
        <div>
          <h3 id="replay-gaps-title" className="replay-card-title">
            Écarts
          </h3>
          <p className="replay-card-hint">Trois premiers, écart sur le leader</p>
        </div>
        <span className="replay-card-tag">Top 3</span>
      </div>

      {rows.length === 0 ? (
        <p className="replay-empty">Aucun classement disponible à cet instant.</p>
      ) : (
        <ol className="replay-gap-list">
          {rows.map((athlete) => {
            const leader = athlete.rank === 1;
            const mark = surges[athlete.ibuId];
            const surging = mark !== undefined && performance.now() - mark < SURGE_MS;
            const selected = athlete.ibuId === selectedId;

            return (
              <li key={athlete.ibuId}>
                <button
                  type="button"
                  className={`replay-gap-row${leader ? ' is-leader' : ''}${
                    surging ? ' is-surge' : ''
                  }${selected ? ' is-selected' : ''}`}
                  aria-pressed={selected}
                  onClick={() => onSelect(athlete.ibuId)}
                >
                  <span className={`replay-gap-row__rank${leader ? ' is-first' : ''}`}>
                    {athlete.rank !== null ? rankLabel(athlete.rank) : 'n/d'}
                  </span>
                  <span className="replay-gap-row__bib tnum">{athlete.bib ?? 'n/d'}</span>
                  <span className="replay-gap-row__name">{athlete.name}</span>
                  <span className={`replay-gap-row__gap tnum${leader ? ' is-leader' : ''}`}>
                    {leader ? 'leader' : gapText(athlete.behind)}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}

      {rows.length > 0 && rows.length < 3 ? (
        <p className="replay-card-note">
          Trois premiers incomplets : certains athlètes ne sont pas visibles à cet instant.
        </p>
      ) : null}
    </section>
  );
}
