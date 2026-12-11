/** Panneau 3D : cadrage, plein ecran et nom de l'athlete survole. */
import { Suspense, lazy, useState } from 'react';
import type { AthleteState, VenueProfile } from '../../data/types';
import VenueScene from '../../three/VenueSceneLazy';
// La mini-carte importe le generateur de geometrie (et donc three.js) :
// on la charge paresseusement pour ne pas alourdir le bundle du calendrier.
const VenueMinimap = lazy(() => import('../../three/VenueMinimap'));
import { useBodyLock, useEscape } from '../hooks';
import { LiveDot } from '../components/common';

export type SceneFocus = 'overview' | 'range' | 'track';

const FOCUS_OPTIONS: Array<{ value: SceneFocus; label: string }> = [
  { value: 'overview', label: "Vue d'ensemble" },
  { value: 'range', label: 'Pas de tir' },
  { value: 'track', label: 'Piste' },
];

function athleteCaption(athlete: AthleteState): string {
  const parts: string[] = [];
  if (athlete.bib !== null) parts.push(`dossard ${athlete.bib}`);
  if (athlete.rank !== null) parts.push(`${athlete.rank}${athlete.rank === 1 ? 'er' : 'e'}`);
  return parts.join(' · ');
}

export function ScenePanel({
  venue,
  venueName,
  athletes,
  focus,
  onFocus,
  selected,
  hovered,
  onSelectAthlete,
  live,
}: {
  venue: VenueProfile | null;
  venueName: string;
  athletes: AthleteState[];
  focus: SceneFocus;
  onFocus: (focus: SceneFocus) => void;
  selected: AthleteState | null;
  hovered: AthleteState | null;
  onSelectAthlete: (ibuId: string) => void;
  live: boolean;
}) {
  const [full, setFull] = useState(false);
  useBodyLock(full);
  useEscape(full, () => setFull(false));

  const focusLabel = FOCUS_OPTIONS.find((option) => option.value === focus)?.label ?? "Vue d'ensemble";
  const onTrack = athletes.filter(
    (athlete) => athlete.phase === 'course' || athlete.phase === 'shooting',
  ).length;
  const atRange = athletes.filter((athlete) => athlete.phase === 'shooting').length;
  const finished = athletes.filter((athlete) => athlete.phase === 'finished').length;
  const waiting = athletes.filter((athlete) => athlete.phase === 'waiting').length;

  const caption = hovered
    ? `${hovered.name}${athleteCaption(hovered) ? ` · ${athleteCaption(hovered)}` : ''}`
    : selected
      ? `Sélection : ${selected.name}`
      : 'Survolez ou touchez une ligne du classement';

  return (
    <section
      className={`scene${full ? ' scene--full' : ''}`}
      aria-label={`Vue 3D, ${venueName}, cadrage ${focusLabel.toLowerCase()}`}
    >
      <div className="scene__bar">
        <div className="segmented" role="group" aria-label="Cadrage de la caméra">
          {FOCUS_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              className="segmented__button"
              aria-pressed={focus === option.value}
              onClick={() => onFocus(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>

        <div className="scene__tools">
          {live ? (
            <span className="scene__live">
              <LiveDot />
              Direct
            </span>
          ) : null}
          <button
            type="button"
            className="button button--ghost button--small"
            aria-pressed={full}
            onClick={() => setFull((value) => !value)}
          >
            {full ? 'Réduire' : 'Plein écran'}
          </button>
        </div>
      </div>

      <div className="scene__canvas">
        {venue ? (
          <div className="scene__view">
            <Suspense fallback={<p className="scene__fallback">Préparation de la scène 3D…</p>}>
              <VenueScene
                venue={venue}
                athletes={athletes}
                focus={focus}
                onSelectAthlete={onSelectAthlete}
              />
            </Suspense>
          </div>
        ) : (
          <div className="scene__fallback">
            <p>Vue 3D indisponible pour ce site.</p>
            <p className="scene__fallback-note">
              Le tracé du site n'a pas pu être chargé ; le chronométrage reste disponible.
            </p>
          </div>
        )}
        {venue ? (
          <div className="scene__minimap">
            <Suspense fallback={null}>
              <VenueMinimap
                venue={venue}
                athletes={athletes}
                selectedAthleteId={selected?.ibuId ?? null}
                onSelectAthlete={onSelectAthlete}
                height={132}
              />
            </Suspense>
          </div>
        ) : null}
      </div>

      <div className="scene__foot">
        <p className="scene__caption" aria-live="polite">
          {caption}
        </p>
        <p className="scene__hint scene__stats" title="Positions estimées d'après le chrono">
          <span className="scene__stat">
            <strong className="tnum">{onTrack}</strong> en piste
          </span>
          <span className="scene__stat">
            <strong className="tnum">{atRange}</strong> au tir
          </span>
          <span className="scene__stat">
            <strong className="tnum">{finished}</strong> arrivés
          </span>
          {waiting > 0 ? (
            <span className="scene__stat">
              <strong className="tnum">{waiting}</strong> au départ
            </span>
          ) : null}
        </p>
      </div>
    </section>
  );
}
