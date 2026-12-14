/** Panneau 3D : cadrage, plein ecran, HUD de suivi et etiquette broadcast. */
import { Suspense, lazy, useState } from 'react';
import type { AthleteState, VenueProfile } from '../../data/types';
import VenueScene from '../../three/VenueSceneLazy';
// La mini-carte importe le generateur de geometrie (et donc three.js) :
// on la charge paresseusement pour ne pas alourdir le bundle du calendrier.
const VenueMinimap = lazy(() => import('../../three/VenueMinimap'));
import { useBodyLock, useEscape } from '../hooks';
import { LiveDot } from '../components/common';
import { gapLabel, phaseLabel } from './athletes';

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

/* ------------------------------------------------------------------ */
/* Donnees du HUD : uniquement des valeurs publiees ou calculees       */
/* depuis des valeurs publiees                                        */
/* ------------------------------------------------------------------ */

interface HudFact {
  label: string;
  value: string;
  title?: string;
}

/** Ecart au leader : le libelle officiel quand le rang est publie. */
function leaderGap(athlete: AthleteState): string {
  if (athlete.rank === 1) return 'leader';
  if (athlete.behind === null || !Number.isFinite(athlete.behind)) return 'non publié';
  return gapLabel(athlete.behind) || 'non publié';
}

/** Ecart au poursuivant : calcul possible seulement si les deux ecarts
 *  officiels (celui du suivi et celui du suivant au classement) existent. */
function chaserGap(athlete: AthleteState, athletes: AthleteState[]): string | null {
  const rank = athlete.rank;
  const behind = athlete.behind;
  if (rank === null || behind === null || !Number.isFinite(behind)) return null;
  const nextRank = rank + 1;
  const chaser = athletes.find(
    (item) =>
      item.ibuId !== athlete.ibuId &&
      item.rank === nextRank &&
      item.behind !== null &&
      Number.isFinite(item.behind),
  );
  if (!chaser || chaser.behind === null) return null;
  const delta = chaser.behind - behind;
  if (!Number.isFinite(delta) || delta <= 0) return null;
  return gapLabel(delta) || null;
}

/** Tirs publies, cible par cible : aucune serie n'est reconstituee. */
function shootingText(athlete: AthleteState): string {
  const published = athlete.shooting.filter((item) => item.shots.length > 0);
  if (published.length === 0) return 'non publié';
  const balls = published.reduce((total, item) => total + item.shots.length, 0);
  const misses = published.reduce(
    (total, item) => total + item.shots.filter((hit) => !hit).length,
    0,
  );
  return `${balls - misses}/${balls} cibles`;
}

/** Sanction affichee : minutes chronometrees ou tours de penalite. */
function penaltyText(athlete: AthleteState, penaltySeconds: number): string {
  // Tant qu'aucune serie de tirs n'est publiee, on ne peut pas affirmer qu'il
  // n'y a eu aucune cible manquee : ce serait inventer un resultat.
  const published = athlete.shooting.some((item) => item.shots.length > 0);
  if (!published) return 'non publié';
  if (athlete.misses <= 0) return 'Aucune cible manquée';
  const word = `${athlete.misses} manquée${athlete.misses > 1 ? 's' : ''}`;
  if (penaltySeconds > 0) {
    const seconds = athlete.misses * penaltySeconds;
    const amount = seconds >= 60 && seconds % 60 === 0 ? `${seconds / 60} min` : `${seconds} s`;
    return `${word} · +${amount}`;
  }
  return `${word} · ${athlete.misses} tour${athlete.misses > 1 ? 's' : ''} de pénalité`;
}

function hudFacts(
  athlete: AthleteState,
  athletes: AthleteState[],
  penaltySeconds: number,
): HudFact[] {
  const chaser = chaserGap(athlete, athletes);
  const facts: HudFact[] = [
    { label: 'Rang', value: athlete.rank !== null ? `${athlete.rank}` : 'non publié' },
    { label: 'Écart au leader', value: leaderGap(athlete) },
  ];
  // L'ecart au poursuivant n'est montre que si la donnee existe.
  if (chaser !== null) {
    facts.push({
      label: 'Écart au poursuivant',
      value: chaser,
      title: "Calculé depuis les écarts officiels publiés",
    });
  }
  facts.push(
    { label: 'Tirs', value: shootingText(athlete), title: 'Cibles publiées, balle par balle' },
    { label: 'Pénalité', value: penaltyText(athlete, penaltySeconds) },
    {
      label: 'État',
      value: phaseLabel(athlete) + (athlete.phase === 'shooting' ? ' (est.)' : ''),
      title: athlete.phase === 'shooting' ? "Position estimée d'après le chrono" : undefined,
    },
  );
  return facts;
}

/** Surimpression sur la scene : etiquette broadcast et donnees du suivi. */
function FollowHud({
  athlete,
  athletes,
  penaltySeconds,
}: {
  athlete: AthleteState;
  athletes: AthleteState[];
  penaltySeconds: number;
}) {
  const gap = leaderGap(athlete);
  const facts = hudFacts(athlete, athletes, penaltySeconds);

  return (
    <div className="hud" aria-label={`Données de ${athlete.name} en surimpression`}>
      <div className="hud__broadcast" role="group" aria-label="Étiquette broadcast">
        <span className="hud__badge">SUIVI</span>
        <span className="hud__name">{athlete.name}</span>
        <span className="hud__ids">
          <span className="hud__bib tnum">
            {athlete.bib !== null ? `Dossard ${athlete.bib}` : 'Dossard non publié'}
          </span>
          <span className="hud__nat">{athlete.nat ? athlete.nat : 'Nation non publiée'}</span>
          <span className="hud__gap tnum">{gap === 'leader' ? 'Leader' : `Écart ${gap}`}</span>
        </span>
      </div>

      <dl className="hud__facts" aria-label="Données publiées de l'athlète suivi">
        {facts.map((fact) => (
          <div className="hud__fact" key={fact.label} title={fact.title}>
            <dt>{fact.label}</dt>
            <dd className="tnum">{fact.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Panneau                                                            */
/* ------------------------------------------------------------------ */

export function ScenePanel({
  venue,
  venueName,
  athletes,
  focus,
  onFocus,
  selected,
  hovered,
  onSelectAthlete,
  onClearFollow,
  penaltySeconds = 0,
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
  onClearFollow: () => void;
  penaltySeconds?: number;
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
      : 'Touchez une ligne du classement pour suivre un athlète';

  return (
    <section
      className={`scene${full ? ' scene--full' : ''}${selected ? ' scene--following' : ''}`}
      aria-label={`Vue 3D, ${venueName}, cadrage ${focusLabel.toLowerCase()}`}
    >
      <div className="scene__bar">
        <div
          className={`segmented${selected ? ' segmented--following' : ''}`}
          role="group"
          aria-label="Cadrage de la caméra"
        >
          {FOCUS_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              className="segmented__button"
              aria-pressed={!selected && focus === option.value}
              onClick={() => onFocus(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>

        <div className="scene__tools">
          {selected ? <span className="scene__camera-mode">Caméra suiveuse</span> : null}
          {selected ? (
            <>
              <button
                type="button"
                className="button button--ghost button--small scene__quit"
                aria-label="Quitter le suivi et revenir à la vue d'ensemble"
                onClick={onClearFollow}
              >
                Quitter le suivi
              </button>
            </>
          ) : null}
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
                followAthleteId={selected?.ibuId ?? null}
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
        {selected ? (
          <FollowHud
            athlete={selected}
            athletes={athletes}
            penaltySeconds={penaltySeconds}
          />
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
