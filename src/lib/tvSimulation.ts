/**
 * Simulation TV acceleree, pilotee uniquement par les horodatages officiels.
 *
 * Les tours de ski sont compresses fortement (30x), les fenetres de tir
 * beaucoup moins (4x) : on voit les cinq cibles tomber sans attendre les
 * longues boucles. La deformation du temps est une integrale par morceaux,
 * reversible dans les deux sens pour permettre le curseur de lecture.
 * Aucune position GPS : entre deux pointages on interpole lineairement, et
 * l'interface le dit.
 */
import type { LiveShootings, LiveRaceEvent, ShootingWindow } from './liveShootings';
import { passingPosition } from './liveShootings';

export const SKI_FACTOR = 30;
export const RANGE_FACTOR = 4;

interface WarpPoint { real: number; warped: number }

export interface TvSimulation {
  start: number;
  end: number;
  /** duree de la simulation en ms de temps deforme */
  duration: number;
  windows: ShootingWindow[];
  toReal(warped: number): number;
  toWarped(real: number): number;
}

export function buildTvSimulation(live: LiveShootings): TvSimulation | null {
  const start = live.firstAt;
  const end = live.lastAt;
  if (start === null || end === null || end - start < 10_000) return null;

  const windows = live.shootingWindows
    .filter((w) => w.end > start && w.start < end)
    .map((w) => ({ start: Math.max(start, w.start), end: Math.min(end, w.end) }))
    .sort((a, b) => a.start - b.start);

  const points: WarpPoint[] = [{ real: start, warped: 0 }];
  let warped = 0;
  let cursor = start;
  const add = (real: number, factor: number) => {
    if (real <= cursor) return;
    warped += (real - cursor) / factor;
    points.push({ real, warped });
    cursor = real;
  };
  for (const window of windows) {
    add(window.start, SKI_FACTOR);
    add(window.end, RANGE_FACTOR);
  }
  add(end, SKI_FACTOR);

  const interp = (value: number, from: 'warped' | 'real'): number => {
    const key = from;
    const other = from === 'warped' ? 'real' : 'warped';
    const last = points[points.length - 1];
    const v = value;
    // `warped` compte des millisecondes depuis 0, `real` des timestamps
    // absolus : les bornes ne sont pas comparables, d'ou les deux cas.
    if (from === 'warped') {
      if (v <= 0) return points[0].real;
      if (v >= warped) return last.real;
    } else {
      if (v <= points[0].real) return 0;
      if (v >= last.real) return warped;
    }
    for (let i = 0; i < points.length - 1; i += 1) {
      const a = points[i];
      const b = points[i + 1];
      if (v <= b[key]) {
        const span = b[key] - a[key];
        const ratio = span > 0 ? (v - a[key]) / span : 0;
        return a[other] + ratio * (b[other] - a[other]);
      }
    }
    return points[points.length - 1][other];
  };

  return {
    start,
    end,
    duration: warped,
    windows,
    toReal: (w) => interp(w, 'warped'),
    toWarped: (r) => interp(r, 'real'),
  };
}

export interface TvShotState {
  stage: number;
  shots: boolean[];
  times: number[];
}

export interface TvAthleteState {
  ibuId: string;
  phase: 'waiting' | 'course' | 'shooting' | 'finished';
  /** position sur le parcours entier, 0..1 */
  overall: number;
  /** vrai quand la position est interpolee entre deux pointages */
  interpolated: boolean;
  label: string;
  rank: number | null;
  behind: string | null;
  stages: TvShotState[];
  /** pas de tir en cours de revelation */
  currentStage: number | null;
  lastEvent: string;
  lastAt: number | null;
}

function overallOf(code: string, laps: number): number {
  const pos = passingPosition(code);
  if (!pos) return 0;
  return pos.lap === 0 ? 1 : Math.min(1, (pos.lap - 1 + pos.fraction) / laps);
}

/** Etat d'un athlete a l'instant reel t, derive de sa chronologie. */
export function athleteTvState(
  live: LiveShootings,
  ibuId: string,
  t: number,
  laps: number,
  pattern: string,
): TvAthleteState {
  const events = (live.timeline.get(ibuId) ?? []) as LiveRaceEvent[];
  const past: LiveRaceEvent[] = [];
  let next: LiveRaceEvent | null = null;
  for (const event of events) {
    if (event.at <= t) past.push(event);
    else { next = event; break; }
  }
  const passings = past.filter((e) => e.kind === 'passing');
  const shots = past.filter((e) => e.kind === 'shot');
  const lastPassing = passings[passings.length - 1] ?? null;
  const nextPassing = next?.kind === 'passing' ? next : null;
  const first = events[0] ?? null;

  let overall = lastPassing?.code ? overallOf(lastPassing.code, laps) : 0;
  let interpolated = false;
  if (lastPassing && nextPassing?.code && nextPassing.at > lastPassing.at) {
    const target = overallOf(nextPassing.code, laps);
    if (target >= overall) {
      const ratio = Math.max(0, Math.min(1, (t - lastPassing.at) / (nextPassing.at - lastPassing.at)));
      overall += (target - overall) * ratio;
      interpolated = ratio > 0 && ratio < 1;
    }
  }

  const stageMap = new Map<number, TvShotState>();
  for (const event of shots) {
    if (event.stage === undefined) continue;
    const state = stageMap.get(event.stage) ?? { stage: event.stage, shots: [], times: [] };
    state.shots.push(event.hit === true);
    state.times.push(event.at);
    stageMap.set(event.stage, state);
  }
  const stages = [...stageMap.values()].sort((a, b) => a.stage - b.stage);
  const lastShot = shots[shots.length - 1] ?? null;
  const inWindow = live.shootingWindows.some((w) => t >= w.start && t <= w.end);
  const currentStage = inWindow && lastShot?.stage !== undefined
    ? lastShot.stage
    : inWindow && next?.kind === 'shot' && next.stage !== undefined ? next.stage : null;

  let phase: TvAthleteState['phase'] = 'waiting';
  if (first && t >= first.at) {
    phase = 'course';
    if (currentStage !== null) phase = 'shooting';
    if (lastPassing?.code?.startsWith('FIN')) phase = 'finished';
  }

  const pos = lastPassing?.code ? passingPosition(lastPassing.code) : null;
  const stageLetter = currentStage !== null ? (pattern[currentStage] ?? 'P') : '';
  const stageWord = stageLetter.toUpperCase() === 'S' ? 'debout' : 'couché';
  const lastEvent = lastShot && currentStage !== null
    ? `Balle ${lastShot.shotNr ?? '?'} · tir ${currentStage + 1} ${stageWord}`
    : pos?.label ?? (first ? 'En piste' : 'En attente du départ');

  return {
    ibuId,
    phase,
    overall,
    interpolated,
    label: pos?.label ?? (first ? 'En piste' : 'En attente du départ'),
    rank: lastPassing?.rank ?? null,
    behind: lastPassing?.behind ?? null,
    stages,
    currentStage,
    lastEvent,
    lastAt: past[past.length - 1]?.at ?? null,
  };
}
