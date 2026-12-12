/**
 * Mode « simulation TV » du direct.
 *
 * Deux regimes :
 * - Session live disponible : la course est rejouee a vitesse intelligente
 *   (tours de ski 30x, fenetres de tir 4x) a partir des horodatages officiels.
 *   Positions, phases, rangs et cibles sont derives de la chronologie reelle.
 * - Sinon (course terminee, session eteinte) : affichage fixe des tirs
 *   officiels publies par Results, avec le meme panneau de cibles.
 *
 * Aucune balle, aucun pointage et aucune position GPS ne sont inventes :
 * entre deux pointages on interpole lineairement et on l'ecrit a l'ecran.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AthleteState } from '../../data/types';
import type { LiveShootings } from '../../lib/liveShootings';
import type { Replay } from '../../lib/replay';
import { passingPosition } from '../../lib/liveShootings';
import { buildTvSimulation, athleteTvState, SKI_FACTOR, RANGE_FACTOR } from '../../lib/tvSimulation';
import type { TvAthleteState } from '../../lib/tvSimulation';
import { formatGap } from '../../lib/time';
import { stageLabel } from '../format';
import { ShotPips } from '../components/common';

interface Props {
  athletes: AthleteState[];
  live: LiveShootings;
  replay?: Replay | null;
  pattern: string;
  stages: number;
  nation: string;
  onNation: (nation: string) => void;
  onSelect: (ibuId: string) => void;
  liveNow: boolean;
  /** instant de depart de la simulation (lien partageable ?tvt=...) */
  initialWarped?: number;
}

const SPEEDS = [1, 2, 4];

function clock(at: number): string {
  return new Date(at).toLocaleTimeString('fr-FR', {
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
}

function raceClock(at: number, start: number): string {
  const seconds = Math.max(0, (at - start) / 1000);
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function phaseLabel(phase: TvAthleteState['phase'] | AthleteState['phase']): string {
  switch (phase) {
    case 'waiting': return 'Pas parti';
    case 'shooting': return 'Au tir';
    case 'finished': return 'Arrivé';
    default: return 'En course';
  }
}

/** Cinq cibles facon television, revelees par les vraies balles publiees. */
function TvTargets({ name, bib, label, shots, at }: {
  name: string; bib: number | null; label: string; shots: boolean[]; at: number | null;
}) {
  const hits = shots.filter(Boolean).length;
  return (
    <div className="tv__targets">
      <div className="tv__targets-head">
        <span className="tv__targets-title">Cibles · {label}</span>
        <span className="tv__targets-who">
          {bib !== null ? <span className="tv__bib tnum">{bib}</span> : null}
          {name}
          {at ? <span className="tv__targets-time tnum">{clock(at)}</span> : null}
        </span>
      </div>
      <div className="tsim__discs" aria-label={`${label}, ${hits} cibles touchées`}>
        {Array.from({ length: 5 }, (_, index) => {
          const recorded = index < shots.length;
          const state = !recorded ? 'idle' : shots[index] ? 'hit' : 'miss';
          return (
            <span key={index} className={`tsim__disc tsim__disc--${state}`} aria-label={
              !recorded ? `Balle ${index + 1} non publiée` : shots[index] ? `Balle ${index + 1} touchée` : `Balle ${index + 1} manquée`
            }>
              {state === 'miss' ? <span className="tsim__cross" aria-hidden="true" /> : null}
            </span>
          );
        })}
      </div>
      <p className="tv__targets-note">
        {shots.length}/5 balles publiées · {hits} cible{hits > 1 ? 's' : ''} touchée{hits > 1 ? 's' : ''}
      </p>
    </div>
  );
}

/** Horloge deformee : avance en temps reel, multipliee par la vitesse choisie. */
function useSimulationClock(duration: number, playing: boolean, speed: number, initial: number) {
  const [warped, setWarped] = useState(() => Math.max(0, Math.min(duration || 0, initial)));
  const last = useRef<number | null>(null);
  useEffect(() => {
    last.current = null;
    if (!playing || duration <= 0) return;
    const id = window.setInterval(() => {
      const now = Date.now();
      const delta = last.current === null ? 0 : Math.min(400, now - last.current);
      last.current = now;
      setWarped((value) => Math.min(duration, value + delta * speed));
    }, 80);
    return () => window.clearInterval(id);
  }, [playing, speed, duration]);
  return [warped, setWarped] as const;
}

/** Deformation du temps pour la reconstitution d'une course terminee. */
function replaySimulation(replay: Replay | null | undefined) {
  if (!replay || replay.duration <= 0) return null;
  const raw = replay.highlights
    .filter((h) => h.kind === 'shooting')
    .map((h) => ({ start: Math.max(0, (h.t - 2) * 1000), end: (h.t + 34) * 1000 }))
    .sort((a, b) => a.start - b.start);
  const windows: { start: number; end: number }[] = [];
  for (const window of raw) {
    const last = windows[windows.length - 1];
    if (last && window.start <= last.end) last.end = Math.max(last.end, window.end);
    else windows.push({ ...window });
  }
  return buildTvSimulation({
    firstAt: 0, lastAt: replay.duration * 1000, shootingWindows: windows,
  } as unknown as LiveShootings);
}

export function TvMode({ athletes, live, replay, pattern, stages, nation, onNation, onSelect, liveNow, initialWarped }: Props) {
  const laps = Math.max(1, stages + 1);
  const liveSimulation = useMemo(() => buildTvSimulation(live), [live]);
  const reconstitution = useMemo(() => (liveSimulation ? null : replaySimulation(replay)), [liveSimulation, replay]);
  const simulation = liveSimulation ?? reconstitution;
  // Par defaut on rejoint le direct apres un court rattrapage accelere (90 s
  // de course reelle) : on ne rejoue pas 30 min de ski deja passees.
  // `?tvt=<ms>` ou le bouton Depart permettent de repartir du debut.
  const startingWarped = initialWarped ?? (liveSimulation && liveNow
    ? liveSimulation.toWarped(Math.max(liveSimulation.start, liveSimulation.end - 90_000))
    : reconstitution && reconstitution.windows[0]
      ? Math.max(0, reconstitution.toWarped(reconstitution.windows[0].start) - 1500)
      : 0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [warped, setWarped] = useSimulationClock(simulation?.duration ?? 0, playing && !!simulation, speed, startingWarped);
  const t = simulation ? simulation.toReal(warped) : 0;
  const frame = reconstitution && replay ? replay.at(t / 1000, 'continuous') : null;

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

  const rows = useMemo(() => group.map((athlete) => {
    if (liveSimulation && live.timeline.has(athlete.ibuId)) {
      return { athlete, state: athleteTvState(live, athlete.ibuId, t, laps, pattern) };
    }
    // Reconstitution : le moteur de replay emet a chaque instant la position
    // et les series de tirs deja publiees, a partir des temps officiels.
    const recreated = frame?.athletes.find((entry) => entry.ibuId === athlete.ibuId);
    if (recreated) {
      const stage = recreated.shootingStage;
      const state: TvAthleteState = {
        ibuId: athlete.ibuId,
        phase: recreated.phase,
        overall: Math.max(0, Math.min(1, recreated.progress)),
        interpolated: true,
        label: stage !== null ? stageLabel(stage, pattern) : 'Position reconstituée',
        rank: recreated.rank,
        behind: recreated.behind !== null ? formatGap(recreated.behind) : null,
        stages: recreated.shooting.map((entry) => ({
          stage: entry.stage, shots: entry.shots, times: entry.recordedAt ?? [],
        })),
        currentStage: recreated.phase === 'shooting' ? stage : null,
        lastEvent: stage !== null ? stageLabel(stage, pattern) : 'Position reconstituée',
        lastAt: null,
      };
      return { athlete, state };
    }
    // Repli : donnees finales de Results, sans session live.
    const passing = live.passings.get(athlete.ibuId);
    const pos = passing ? passingPosition(passing.code) : null;
    const overall = pos
      ? (pos.lap === 0 ? 1 : Math.min(1, (pos.lap - 1 + pos.fraction) / laps))
      : athlete.progress;
    const state: TvAthleteState = {
      ibuId: athlete.ibuId,
      phase: athlete.phase,
      overall,
      interpolated: !pos,
      label: pos?.label ?? 'Position estimée d’après le chrono',
      rank: passing?.rank ?? athlete.rank,
      behind: passing?.behind ?? null,
      stages: athlete.shooting.map((entry) => ({
        stage: entry.stage, shots: entry.shots, times: entry.recordedAt ?? [],
      })),
      currentStage: null,
      lastEvent: pos?.label ?? 'Résultats officiels',
      lastAt: passing?.at ?? null,
    };
    return { athlete, state };
  }), [group, liveSimulation, live, t, laps, pattern, frame]);

  // Panneau de cibles : le tir en cours du groupe, sinon le plus recent.
  const spotlight = useMemo(() => {
    // Un athlete au pas de tir montre toujours cinq cibles : noires tant que
    // l'IBU n'a pas publie la serie, puis touches/manquees au fil des balles.
    const shooting = rows.find((row) => row.state.currentStage !== null);
    if (shooting) {
      const stage = shooting.state.currentStage ?? 0;
      const entry = shooting.state.stages.find((entry) => entry.stage === stage);
      return {
        athlete: shooting.athlete, stage,
        shots: entry?.shots ?? [],
        at: entry?.times[entry.times.length - 1] ?? null,
        label: stageLabel(stage, pattern),
      };
    }
    // Sans horodatage (resultats finaux), on montre le dernier tir du mieux
    // classe du groupe : c'est le plus recent et le plus pertinent.
    const staticRow = rows.find((row) => row.state.stages.length > 0);
    if (staticRow && staticRow.state.stages.every((entry) => entry.times.length === 0)) {
      const entry = staticRow.state.stages[staticRow.state.stages.length - 1];
      return { athlete: staticRow.athlete, stage: entry.stage, shots: entry.shots,
        at: null, label: stageLabel(entry.stage, pattern) };
    }
    let best: { athlete: AthleteState; stage: number; shots: boolean[]; at: number | null; label: string } | null = null;
    for (const row of rows) {
      for (const entry of row.state.stages) {
        const at = entry.times[entry.times.length - 1] ?? 0;
        if (!best || at > (best.at ?? 0)) {
          best = { athlete: row.athlete, stage: entry.stage, shots: entry.shots,
            at: at || null, label: stageLabel(entry.stage, pattern) };
        }
      }
    }
    return best;
  }, [rows, pattern]);

  const start = simulation?.start ?? 0;
  const duration = simulation?.duration ?? 0;
  const atEnd = duration > 0 && warped >= duration - 1;

  return (
    <section className="panel panel--tv" aria-labelledby="tv-title">
      <div className="panel__head">
        <div>
          <h2 id="tv-title">Simulation TV</h2>
          <p className="panel__hint">Position sur la boucle · tirs et pointages réels</p>
        </div>
        <p className="tv__status" aria-live="polite">
          {liveNow ? <span className="tv__dot" aria-hidden="true" /> : null}
          <span className="tv__age tnum">
            {simulation ? raceClock(t, start) : 'résultats publiés'}
          </span>
        </p>
      </div>

      {simulation ? (
        <div className="tv__controls">
          <button type="button" className="tv__play" onClick={() => setPlaying((value) => !value)}>
            {playing && !atEnd ? 'Pause' : 'Lecture'}
          </button>
          <div className="tv__speeds" role="group" aria-label="Vitesse de simulation">
            {SPEEDS.map((value) => (
              <button key={value} type="button" className={speed === value ? 'is-active' : ''}
                aria-pressed={speed === value} onClick={() => setSpeed(value)}>×{value}</button>
            ))}
          </div>
          <input className="tv__seek" type="range" min={0} max={Math.max(1, Math.round(duration))}
            value={Math.round(warped)}
            aria-label="Avancer dans la simulation"
            onChange={(event) => setWarped(Number(event.target.value))} />
          <button type="button" className="tv__jump" onClick={() => setWarped(0)}>Départ</button>
          <button type="button" className="tv__jump" onClick={() => setWarped(duration)}>Direct</button>
          <p className="tv__pace">
            Tours de ski ×{SKI_FACTOR} · pas de tir ×{RANGE_FACTOR} · {Math.round(duration / 1000)} s de simulation{reconstitution ? ' · reconstitution' : ''}
          </p>
        </div>
      ) : null}

      <div className="tv__nations" role="group" aria-label="Nation suivie">
        {nations.map(([code, count]) => (
          <button key={code} type="button"
            className={`tv__nation${code === nation ? ' is-active' : ''}`}
            aria-pressed={code === nation} onClick={() => onNation(code)}>
            {code}<span className="tv__nation-count tnum">{count}</span>
          </button>
        ))}
      </div>

      {spotlight ? (
        <TvTargets name={spotlight.athlete.familyName || spotlight.athlete.name}
          bib={spotlight.athlete.bib} label={spotlight.label}
          shots={spotlight.shots} at={spotlight.at} />
      ) : null}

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
          {rows.map(({ athlete, state }) => (
            <span key={athlete.ibuId}
              className={`tv__marker${state.interpolated ? ' is-est' : ''}${state.phase === 'shooting' ? ' is-shooting' : ''}`}
              style={{ left: `${state.overall * 100}%` }}
              title={`${athlete.bib ?? ''} ${athlete.name} · ${state.label}`}>
              {athlete.bib ?? '·'}
            </span>
          ))}
        </div>
        <div className="tv__track-foot"><span>Départ</span><span>Pas de tir</span><span>Arrivée</span></div>
      </div>

      {group.length === 0 ? (
        <p className="panel__empty">Aucun athlète de cette nation au départ.</p>
      ) : (
        <ul className="tv__list">
          {rows.map(({ athlete, state }) => (
            <li key={athlete.ibuId} className="tv__row">
              <button type="button" className="tv__hit" onClick={() => onSelect(athlete.ibuId)}>
                <span className="tv__bib tnum">{athlete.bib ?? '—'}</span>
                <span className="tv__who">
                  <span className="tv__name">{athlete.familyName || athlete.name}</span>
                  <span className={`tv__phase tv__phase--${state.phase}`}>{phaseLabel(state.phase)}</span>
                </span>
                <span className="tv__rank tnum">
                  {state.rank ?? 'nc'}
                  {state.behind ? <span className="tv__gap tnum">{state.behind}</span> : null}
                </span>
                <span className="tv__pos">
                  <span className="tv__pos-head">
                    {state.label}{state.interpolated ? <span className="tv__est">sim.</span> : null}
                  </span>
                  <span className="tv__pos-bar">
                    <span className={`tv__pos-dot${state.interpolated ? ' is-est' : ''}`}
                      style={{ left: `${state.overall * 100}%` }} />
                  </span>
                  <span className="tv__pos-time tnum">{state.lastAt ? clock(state.lastAt) : state.lastEvent}</span>
                </span>
                <span className="tv__shots">
                  {state.stages.length > 0 ? state.stages.map((entry) => (
                    <span className="tv__shot" key={entry.stage} title={stageLabel(entry.stage, pattern)}>
                      <span className="tv__shot-label tnum">T{entry.stage + 1}</span>
                      <ShotPips shots={entry.shots} size="sm" />
                    </span>
                  )) : state.currentStage !== null ? (
                    <span className="tv__shot" title={stageLabel(state.currentStage, pattern)}>
                      <span className="tv__shot-label tnum">T{state.currentStage + 1}</span>
                      <ShotPips shots={[]} size="sm" />
                      <span className="tv__no-shot">série en cours</span>
                    </span>
                  ) : <span className="tv__no-shot">Aucun tir publié</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="tv__note">
        {liveSimulation
          ? `Chronologie officielle rejouée : ski accéléré ×${SKI_FACTOR}, tirs ×${RANGE_FACTOR}. Positions interpolées entre les pointages, jamais inventées.`
          : reconstitution
            ? `Reconstitution d'après les temps et tirs officiels : ski accéléré ×${SKI_FACTOR}, tirs ×${RANGE_FACTOR}. Les positions entre les passages au tir sont estimées, pas mesurées.`
            : 'Tirs et classement officiels publiés. La simulation accélérée revient dès que la chronologie est disponible.'}
      </p>
    </section>
  );
}
