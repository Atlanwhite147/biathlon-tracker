/**
 * Panneau des ecarts : les trois premiers, mis en avant quand ca bouge.
 * Les ecarts sont reconstruits : la carte l'annonce et chaque valeur porte
 * l'infobulle correspondante, pour ne pas les confondre avec un chrono
 * officiel.
 */
import { useEffect, useRef, useState } from 'react';
import type { AthleteState } from '../../data/types';
import type { ReplayFrame } from '../../lib/replay';
import { gapText, rankLabel } from './replayView';

/** Variation d'ecart, en secondes, jugee assez forte pour etre signalee. */
const SURGE_SECONDS = 1.5;

/** Duree de mise en avant, en secondes de course. */
const SURGE_WINDOW = 1.2;

export function ReplayGapBoard({
  frame,
  time,
  selectedId,
  onSelect,
  facts = false,
}: {
  frame: ReplayFrame;
  time: number;
  selectedId: string | null;
  onSelect: (ibuId: string) => void;
  /** true en mode faits reels : certains athletes peuvent etre hors fenetre */
  facts?: boolean;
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
    // Retour en arriere (ou nouvelle course) : on oublie les ecarts precedents.
    if (time + 0.5 < lastTime.current) previous.current.clear();
    lastTime.current = time;

    const marks: Record<string, number> = {};
    let changed = false;

    for (const athlete of rows) {
      const value = athlete.behind ?? 0;
      const before = previous.current.get(athlete.ibuId);
      previous.current.set(athlete.ibuId, value);

      if (before !== undefined && Math.abs(value - before) >= SURGE_SECONDS) {
        marks[athlete.ibuId] = time;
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
          <p className="replay-card-hint">Trois premiers · écart estimé sur le leader</p>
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
            const surging = mark !== undefined && time - mark >= 0 && time - mark < SURGE_WINDOW;
            const selected = athlete.ibuId === selectedId;

            return (
              <li key={athlete.ibuId}>
                <button
                  type="button"
                  className={`replay-gap-row${leader ? ' is-leader' : ''}${
                    surging ? ' is-surge' : ''
                  }${selected ? ' is-selected' : ''}`}
                  aria-pressed={selected}
                  aria-label={`Suivre ${athlete.name}, ${rankLabel(athlete.rank)}, ${
                    leader ? 'leader' : `écart ${gapText(athlete.behind)} estimé`
                  }`}
                  onClick={() => onSelect(athlete.ibuId)}
                >
                  <span className={`replay-gap-row__rank${leader ? ' is-first' : ''}`}>
                    {athlete.rank !== null ? rankLabel(athlete.rank) : 'n/d'}
                  </span>
                  <span className="replay-gap-row__bib tnum">{athlete.bib ?? 'n/d'}</span>
                  <span className="replay-gap-row__name">{athlete.name}</span>
                  <span
                    className={`replay-gap-row__gap tnum${leader ? ' is-leader' : ''}`}
                    title={leader ? 'Leader à cet instant' : 'Écart reconstitué, pas officiel'}
                  >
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
          {facts
            ? 'Trois premiers incomplets : certains athlètes ne sont pas visibles à cet instant.'
            : 'Moins de trois athlètes en course à cet instant.'}
        </p>
      ) : null}
    </section>
  );
}
