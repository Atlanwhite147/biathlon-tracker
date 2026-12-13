/**
 * Mode « simulation TV » du direct : une seule vue claire par nation.
 *
 * - Session live disponible : course rejouee a vitesse intelligente
 *   (ski 30x, tirs 4x) a partir des horodatages officiels.
 * - Sinon : reconstitution d'apres les temps officiels, ou tirs publies.
 *
 * Aucune balle, aucun pointage et aucune position GPS ne sont inventes :
 * entre deux pointages on interpole lineairement et on l'ecrit a l'ecran.
 * Volontairement dense : une ligne par athlete, pas de panneaux redondants.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AthleteState } from '../../data/types';
import type { LiveShootings } from '../../lib/liveShootings';
import { passingPosition } from '../../lib/liveShootings';
import type { Replay } from '../../lib/replay';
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
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

/** Ce que la serie a change, depuis les DEUX pointages officiels du pas de tir.
 *  Jamais « temps perdu » : le tour de penalite et les departs decales s'y melent. */
function seriesImpact(live: LiveShootings, ibuId: string, stage: number): string | null {
  const events = (live.timeline.get(ibuId) ?? [])
    .filter((event) => event.kind === 'passing' && event.rank !== null && event.rank !== undefined && !!event.code);
  const lap = stage + 1;
  const entry = events.find((event) => event.code?.startsWith(`R${lap}`));
  const exit = entry ? events.find((event) => event.code?.startsWith(`E${lap}`) && event.at >= entry.at) : null;
  if (!entry || !exit || entry.rank == null || exit.rank == null) return null;
  const delta = exit.rank - entry.rank;
  const move = delta > 0 ? `perd ${delta} place${delta > 1 ? 's' : ''}`
    : delta < 0 ? `gagne ${-delta} place${-delta > 1 ? 's' : ''}` : 'rang inchangé';
  return `Rang ${entry.rank} à l'entrée → ${exit.rank} à la sortie · ${move} (écart mesuré entre deux pointages officiels)`;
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
function TvTargets({ name, bib, label, shots, at, impact }: {
  name: string; bib: number | null; label: string; shots: boolean[]; at: number | null;
  impact: string | null;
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
      <span className="tsim__discs" aria-label={`${label}, ${hits} cibles touchées`} role="img">
        {Array.from({ length: 5 }, (_, index) => {
          const recorded = index < shots.length;
          const state = !recorded ? 'idle' : shots[index] ? 'hit' : 'miss';
          return (
            <span key={index} className={`tsim__disc tsim__disc--${state}`} role="img" aria-label={
              !recorded ? `Balle ${index + 1} non publiée` : shots[index] ? `Balle ${index + 1} touchée` : `Balle ${index + 1} manquée`
            }>
              {state === 'miss' ? <span className="tsim__cross" aria-hidden="true" /> : null}
            </span>
          );
        })}
      </span>
      <p className="tv__targets-note">{shots.length}/5 balles publiées · {hits} cible{hits > 1 ? 's' : ''} touchée{hits > 1 ? 's' : ''}</p>
      {impact ? <p className="tv__impact">{impact}</p> : null}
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
  // `?tvt=<ms>` ou le curseur ramene au debut de la course.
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
        impact: seriesImpact(live, shooting.athlete.ibuId, stage),
      };
    }
    // Sans horodatage (resultats finaux), on montre le dernier tir du mieux
    // classe du groupe : c'est le plus recent et le plus pertinent.
    const staticRow = rows.find((row) => row.state.stages.length > 0);
    if (staticRow && staticRow.state.stages.every((entry) => entry.times.length === 0)) {
      const entry = staticRow.state.stages[staticRow.state.stages.length - 1];
      return { athlete: staticRow.athlete, stage: entry.stage, shots: entry.shots,
        at: null, label: stageLabel(entry.stage, pattern),
        impact: seriesImpact(live, staticRow.athlete.ibuId, entry.stage) };
    }
    let best: { athlete: AthleteState; stage: number; shots: boolean[]; at: number | null; label: string; impact: string | null } | null = null;
    for (const row of rows) {
      for (const entry of row.state.stages) {
        const at = entry.times[entry.times.length - 1] ?? 0;
        if (!best || at > (best.at ?? 0)) {
          best = { athlete: row.athlete, stage: entry.stage, shots: entry.shots,
            at: at || null, label: stageLabel(entry.stage, pattern),
            impact: seriesImpact(live, row.athlete.ibuId, entry.stage) };
        }
      }
    }
    return best;
  }, [rows, pattern, live]);

  const start = simulation?.start ?? 0;
  const duration = simulation?.duration ?? 0;
  const atEnd = duration > 0 && warped >= duration - 1;
  const paceTitle = `Tours de ski ×${SKI_FACTOR}, pas de tir ×${RANGE_FACTOR} · ${Math.round(duration / 1000)} s de simulation`;

  return (
    <section className="panel panel--tv" aria-labelledby="tv-title">
      <div className="panel__head tv__head">
        <h2 id="tv-title">Simulation TV</h2>
        <p className="tv__status">
          {liveNow ? <span className="tv__dot" aria-hidden="true" /> : null}
          <span className="tv__age tnum">{simulation ? raceClock(t, start) : 'résultats'}</span>
        </p>
      </div>

      {simulation ? (
        <div className="tv__controls" title={paceTitle}>
          <button type="button" className="tv__play" onClick={() => setPlaying((value) => !value)}
            aria-label={playing && !atEnd ? 'Mettre en pause' : 'Lancer la lecture'}>
            {playing && !atEnd ? 'Pause' : 'Lecture'}
          </button>
          <button type="button" className="tv__speed" title="Vitesse de simulation"
            onClick={() => setSpeed((value) => SPEEDS[(SPEEDS.indexOf(value) + 1) % SPEEDS.length])}>
            ×{speed}
          </button>
          <input className="tv__seek" type="range" min={0} max={Math.max(1, Math.round(duration))}
            value={Math.round(warped)} aria-label="Avancer dans la simulation"
            onChange={(event) => setWarped(Number(event.target.value))} />
          <button type="button" className="tv__jump" onClick={() => setWarped(duration)}>Direct</button>
        </div>
      ) : null}

      <div className="tv__bar">
        <label className="tv__nation-select">
          <span className="tv__bar-label">Suivre</span>
          <select value={nation} onChange={(event) => onNation(event.target.value)} aria-label="Nation suivie">
            {nations.map(([code, count]) => (
              <option key={code} value={code}>{code} · {count}</option>
            ))}
          </select>
        </label>
        <span className="tv__count tnum">{group.length} athlète{group.length > 1 ? 's' : ''}</span>
      </div>

      {spotlight ? (
        <TvTargets name={spotlight.athlete.familyName || spotlight.athlete.name}
          bib={spotlight.athlete.bib} label={spotlight.label}
          shots={spotlight.shots} at={spotlight.at} impact={spotlight.impact} />
      ) : null}

      <div className="tv__track-wrap" title={`Où sont les ${nation} · repères cyan : pas de tir`}>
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
                <span className="tv__details">
                  <span className="tv__pos">
                    <span className="tv__pos-head">
                      {state.label}{state.interpolated ? <span className="tv__est" title="Simulation : position interpolée entre deux pointages officiels" aria-label="position simulée">sim.</span> : null}
                    </span>
                    <span className="tv__pos-bar">
                      <span className={`tv__pos-dot${state.interpolated ? ' is-est' : ''}`}
                        style={{ left: `${state.overall * 100}%` }} />
                    </span>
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
                      </span>
                    ) : <span className="tv__no-shot">Aucun tir publié</span>}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="tv__note" title={paceTitle}>
        {liveSimulation
          ? `Ski ×${SKI_FACTOR} · tirs ×${RANGE_FACTOR} · positions interpolées entre pointages officiels, jamais inventées.`
          : reconstitution
            ? `Reconstitution · ski ×${SKI_FACTOR}, tirs ×${RANGE_FACTOR} · positions estimées entre les tirs, pas mesurées.`
            : 'Tirs et classement officiels publiés.'}
      </p>
    </section>
  );
}
