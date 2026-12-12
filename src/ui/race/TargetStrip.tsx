/**
 * Panneau de cibles 2D, facon panneau de tir televise.
 *
 * Cinq disques noirs par pas de tir. Chaque balle touchee les fait basculer au
 * blanc, une balle manquee laisse le disque noir avec un marqueur rouge.
 *
 * En direct (`variant="live"`), on n'anime rien : l'IBU publie les balles d'un
 * pas de tir d'un seul coup, sans horodatage balle par balle. Le panneau ne
 * montre donc que des cibles reellement enregistrees. La position au pas de
 * tir, elle, est deduite du chrono par la normalisation : c'est une
 * estimation, et elle est presentee comme telle.
 *
 * En replay (`variant="replay"`, le defaut pour ne pas casser ReplayPanel),
 * le rythme est reconstitue et annonce comme tel.
 */

import { useEffect, useRef } from 'react';
import type { AthleteState, AthleteShooting } from '../../data/types';
import './styles-targets.css';

/** Secondes entre deux balles dans la sequence reconstituee (replay). */
const SHOT_INTERVAL = 0.85;
/** Delai avant la premiere balle, le temps d'entrer dans le couloir (replay). */
const FIRST_DELAY = 0.4;

interface Props {
  athlete: AthleteState | null;
  /** temps courant du replay, en secondes */
  t: number;
  /** true quand le replay est en pause : on montre alors la sequence complete */
  paused?: boolean;
  /** 'live' : aucune animation, seules les cibles publiees sont montrees */
  variant?: 'live' | 'replay';
  /** secondes de penalite par cible manquee (0 = tour de penalite) */
  penaltySeconds?: number;
  /** true quand l'IBU sert encore la liste de depart (course en cours) */
  startList?: boolean;
  /** alternance couche/debout de la course, ex "PS" */
  pattern?: string;
}

function positionLabel(stage: AthleteShooting): string {
  return stage.prone ? 'Tir couché' : 'Tir debout';
}

function positionLetter(stage: AthleteShooting): string {
  return stage.prone ? 'C' : 'D';
}

function missesOf(stage: AthleteShooting | null | undefined): number {
  if (!stage) return 0;
  return stage.shots.filter((hit) => !hit).length;
}

/** Sanction lisible d'un nombre de cibles manquees sur un pas de tir. */
function penaltyText(misses: number, penaltySeconds: number): string {
  if (misses <= 0) return '';
  if (penaltySeconds > 0) {
    const seconds = misses * penaltySeconds;
    if (seconds >= 60 && seconds % 60 === 0) return `+${seconds / 60} min`;
    return `+${seconds} s`;
  }
  return `${misses} tour${misses > 1 ? 's' : ''} de pénalité`;
}

export default function TargetStrip({
  athlete,
  t,
  paused = false,
  variant = 'replay',
  penaltySeconds = 0,
  startList = false,
  pattern = 'PS',
}: Props) {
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

  /** Cinq cibles noires : panneau tele en attente, aucun resultat invente. */
  const idleDiscs = (
    <div className="tsim__discs" aria-label="Cinq cibles en attente de publication">
      {Array.from({ length: 5 }, (_, index) => (
        <span
          key={index}
          className="tsim__disc tsim__disc--idle"
          aria-label={`Balle ${index + 1} : non publiée`}
        />
      ))}
    </div>
  );

  if (!athlete) {
    return (
      <section className="tsim tsim--empty tsim--waiting" aria-live="polite">
        <header className="tsim__head">
          <span className="tsim__stage">Pas de tir</span>
        </header>
        {idleDiscs}
        <p className="tsim__empty">Sélectionnez un athlète pour suivre ses cibles.</p>
      </section>
    );
  }

  if (!shown) {
    const waiting = athlete.phase === 'waiting';
    const stageIndex = athlete.shootingStage ?? 0;
    const letter = (pattern[stageIndex] ?? (stageIndex % 2 === 0 ? 'P' : 'S')).toUpperCase();
    const position = letter === 'S' ? 'Tir debout' : 'Tir couché';
    return (
      <section className="tsim tsim--empty tsim--waiting" aria-live="polite">
        <header className="tsim__head">
          <span className="tsim__name">
            {athlete.bib !== null ? <span className="tsim__bib">{athlete.bib}</span> : null}
            {athlete.familyName || athlete.name}
            {athlete.nat ? <span className="tsim__nat">{athlete.nat}</span> : null}
          </span>
          <span className="tsim__stage">
            Tir {stageIndex + 1} · {position}
          </span>
        </header>
        {idleDiscs}
        <p className="tsim__empty">
          {waiting
            ? "Cet athlète n'est pas encore parti : aucun tir publié."
            : startList && variant === 'live'
              ? "Course en cours : l'IBU ne publie les cibles qu'avec le classement provisoire. Le pointage est actualisé toutes les 10 s."
              : "Aucun tir publié pour cet athlète. Les cibles apparaîtront au premier passage au pas de tir."}
        </p>
        <p className="tsim__note">
          Les cinq cibles restent noires tant que l'IBU n'a publié aucun résultat de tir.
        </p>
      </section>
    );
  }

  const liveVariant = variant === 'live';
  const elapsed = Math.max(0, t - reveal.current.start);
  // Horodatages reels de la session live : duree de la serie et heure de la
  // derniere balle. Aucune cadence n'est invente quand ils manquent (replay).
  const times = shown?.recordedAt ?? [];
  const first = times.find((value) => value > 0) ?? null;
  const last = [...times].reverse().find((value) => value > 0) ?? null;
  const duration = first && last && last > first ? (last - first) / 1000 : null;
  const lastClock = last !== null
    ? new Date(last).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : null;
  const cadence = liveVariant && duration !== null && times.length > 1 && lastClock
    ? `${times.length} balles en ${duration.toFixed(1).replace('.', ',')} s · dernière à ${lastClock}`
    : null;
  const revealed = liveVariant
    ? shots.length
    : active && !paused
      ? Math.min(shots.length, Math.max(0, Math.floor((elapsed - FIRST_DELAY) / SHOT_INTERVAL) + 1))
      : shots.length;
  const hits = shots.filter(Boolean).length;
  const misses = shots.length - hits;
  const displayCount = Math.max(5, shots.length);
  const pending = displayCount - shots.length;
  const live = Boolean(active);
  const status = liveVariant
    ? cadence
      ? cadence
      : live
        ? "Cibles publiées par l'IBU. Position au pas de tir estimée d'après le chrono."
        : shots.length < 5
          ? `Série en cours : ${shots.length} balle${shots.length > 1 ? 's' : ''} publiée${shots.length > 1 ? 's' : ''} sur 5.`
          : 'Dernier pas de tir publié.'
    : live
      ? 'Séquence du tir en cours, rythme reconstitué.'
      : 'Dernier passage au pas de tir (reconstitution).';

  return (
    <section className={`tsim${live ? ' tsim--live' : ''}`} aria-live="polite">
      <header className="tsim__head">
        <span className="tsim__name">
          {athlete.bib !== null ? <span className="tsim__bib">{athlete.bib}</span> : null}
          {athlete.familyName || athlete.name}
          {athlete.nat ? <span className="tsim__nat">{athlete.nat}</span> : null}
        </span>
        <span className="tsim__stage">
          Tir {shown.stage + 1} · {positionLabel(shown)}
        </span>
        <span className="tsim__score">
          <strong>{hits}</strong>/{shots.length}
          {misses > 0 ? (
            <span className="tsim__miss">
              {' '}
              · {misses} manquée{misses > 1 ? 's' : ''}
            </span>
          ) : null}
        </span>
      </header>

      <div className="tsim__discs">
        {Array.from({ length: displayCount }, (_, index) => {
          const recorded = index < shots.length;
          const done = index < revealed;
          const hit = shots[index] === true;
          const state = !recorded || !done ? 'idle' : hit ? 'hit' : 'miss';
          return (
            <span
              key={`${index}-${state}`}
              className={`tsim__disc tsim__disc--${state}`}
              aria-label={`Balle ${index + 1} : ${
                !recorded ? 'non publiée' : !done ? 'en attente' : hit ? 'touchée' : 'manquée'
              }`}
            >
              {state === 'miss' ? <span className="tsim__cross" aria-hidden="true" /> : null}
            </span>
          );
        })}
      </div>

      <div className="tsim__facts">
        <span className="tsim__stage-pos">{positionLetter(shown)}</span>
        <span className="tsim__fact">{positionLabel(shown)}</span>
        {penaltyText(misses, penaltySeconds) ? (
          <span className="tsim__sanction">{penaltyText(misses, penaltySeconds)}</span>
        ) : (
          <span className="tsim__fact tsim__fact--ok">Sans faute à ce pas de tir</span>
        )}
        {pending > 0 ? (
          <span className="tsim__fact tsim__fact--wait">
            {pending} cible{pending > 1 ? 's' : ''} non publiée{pending > 1 ? 's' : ''}
          </span>
        ) : null}
      </div>

      {stages.length > 1 ? (
        <ul className="tsim__recap" aria-label="Récapitulatif des pas de tir">
          {stages.map((stage) => {
            const stageMisses = missesOf(stage);
            return (
              <li
                key={stage.stage}
                className={`tsim__recap-item${stageMisses > 0 ? ' is-miss' : ''}${
                  stage.stage === shown.stage ? ' is-current' : ''
                }`}
              >
                <span className="tsim__recap-pos">{positionLetter(stage)}</span>
                <span className="tsim__recap-stage">Tir {stage.stage + 1}</span>
                <span className="tsim__recap-value tnum">
                  {stage.shots.length - stageMisses}/{stage.shots.length}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}

      <p className="tsim__note">{status}</p>
    </section>
  );
}
