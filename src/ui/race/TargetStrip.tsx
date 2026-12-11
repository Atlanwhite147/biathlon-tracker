/**
 * Simulation des cibles, facon retransmission televisee.
 *
 * Cinq disques noirs par pas de tir. Chaque balle touchee les fait basculer au
 * blanc, une balle manquee laisse le disque noir avec un marqueur rouge, comme
 * le panneau de tir que montrent les chaines pendant la course.
 *
 * Les resultats (touche ou manque) sont les vraies donnees IBU. Seul le
 * rythme de la sequence est reconstitue : les tirs sont etales sur le passage
 * au pas de tir, faute d'horodatage balle par balle dans l'API. C'est ecrit
 * sous le panneau pour ne pas faire passer une animation pour une mesure.
 */

import { useEffect, useRef } from 'react';
import type { AthleteState, AthleteShooting } from '../../data/types';
import './styles-targets.css';

/** Secondes entre deux balles dans la sequence reconstituee. */
const SHOT_INTERVAL = 0.85;
/** Delai avant la premiere balle, le temps d'entrer dans le couloir. */
const FIRST_DELAY = 0.4;

interface Props {
  athlete: AthleteState | null;
  /** temps courant du replay, en secondes */
  t: number;
  /** true quand le replay est en pause : on montre alors la sequence complete */
  paused?: boolean;
}

function stageLabel(stage: AthleteShooting): string {
  return stage.prone ? 'Tir couché' : 'Tir debout';
}

export default function TargetStrip({ athlete, t, paused = false }: Props) {
  const reveal = useRef<{ key: string; start: number }>({ key: '', start: 0 });

  const stages = athlete?.shooting ?? [];
  const active =
    athlete && athlete.shootingStage !== null && athlete.phase === 'shooting'
      ? stages.find((entry) => entry.stage === athlete.shootingStage) ?? null
      : null;
  const shown = active ?? stages[stages.length - 1] ?? null;
  const shots = shown?.shots ?? [];
  const key = athlete ? `${athlete.ibuId}:${shown?.stage ?? -1}:${shots.length}` : '';

  useEffect(() => {
    if (key !== reveal.current.key) {
      reveal.current = { key, start: active ? t : 0 };
    }
  }, [key, active, t]);

  if (!athlete || !shown) {
    return (
      <section className="tsim tsim--empty" aria-live="polite">
        <p className="tsim__empty">Aucun tir enregistré pour cet athlète.</p>
      </section>
    );
  }

  const elapsed = Math.max(0, t - reveal.current.start);
  const revealed = active && !paused
    ? Math.min(shots.length, Math.max(0, Math.floor((elapsed - FIRST_DELAY) / SHOT_INTERVAL) + 1))
    : shots.length;
  const hits = shots.filter(Boolean).length;
  const misses = shots.length - hits;
  const live = Boolean(active);

  return (
    <section className={`tsim${live ? ' tsim--live' : ''}`} aria-live="polite">
      <header className="tsim__head">
        <span className="tsim__name">
          {athlete.bib !== null ? <span className="tsim__bib">{athlete.bib}</span> : null}
          {athlete.familyName || athlete.name}
        </span>
        <span className="tsim__stage">{stageLabel(shown)}</span>
        <span className="tsim__score">
          <strong>{hits}</strong>/{shots.length}
          {misses > 0 ? <span className="tsim__miss"> · {misses} manqué{misses > 1 ? 's' : ''}</span> : null}
        </span>
      </header>
      <div className="tsim__discs">
        {shots.map((hit, index) => {
          const done = index < revealed;
          const state = !done ? 'idle' : hit ? 'hit' : 'miss';
          return (
            <span
              key={`${index}-${state}`}
              className={`tsim__disc tsim__disc--${state}`}
              aria-label={`Balle ${index + 1} : ${!done ? 'en attente' : hit ? 'touchée' : 'manquée'}`}
            >
              {done && !hit ? <span className="tsim__cross" aria-hidden="true" /> : null}
            </span>
          );
        })}
      </div>
      <p className="tsim__note">
        {live
          ? "Séquence du tir en cours, rythme reconstitué."
          : "Dernier passage au pas de tir."}
      </p>
    </section>
  );
}
