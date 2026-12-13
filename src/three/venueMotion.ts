/**
 * Modele de mouvement des athletes et petites conversions de repere.
 *
 * Le principe : les donnees arrivent par poll (~10 s). On ne teleporte jamais.
 * Chaque athlete avance le long du trace a la vitesse observee entre deux
 * mises a jour, corrigee en douceur vers la position cible (~1,5 s).
 */

import * as THREE from 'three';
import type { AthleteState, VenueGeometry } from '../data/types';
import { clamp, clamp01, hashString, smoothstep, wrap01, wrapDelta } from './noise';
import { LANE_SPACING, SHOOTING_LANES, groundHeight } from './venue';

/** Vitesse angulaire maximale acceptee, en tour par seconde (~10 m/s sur 2,5 km). */
const MAX_DRIFT = 0.004;
/** Duree minimale supposee entre deux mises a jour, pour estimer la vitesse. */
const MIN_UPDATE = 1.5;

type Triple = [number, number, number];

export interface AthleteMotion {
  /** position courante sur le trace, dans [0, 1) */
  t: number;
  /** derniere position cible recue */
  target: number;
  /** vitesse courante en tour par seconde */
  drift: number;
  /** temps ecoule depuis le dernier changement de cible */
  sinceTarget: number;
  /** 0 = sur la piste, 1 = au couloir de tir */
  shoot: number;
  started: boolean;
}

export function createMotion(progress: number): AthleteMotion {
  const t = wrap01(Number.isFinite(progress) ? progress : 0);
  return { t, target: t, drift: 0, sinceTarget: 0, shoot: 0, started: false };
}

/** Couloir stable d'un athlete : meme dossard, meme couloir d'une session a l'autre. */
export function laneForAthlete(ibuId: string): number {
  return Math.floor(hashString(ibuId || 'anonyme', 31) * SHOOTING_LANES) % SHOOTING_LANES;
}

/** Position d'un athlete sur la ligne de tir, dans le couloir donne. */
export function shootingSpot(geometry: VenueGeometry, stage: number, lane: number, out: THREE.Vector3): void {
  const lines = geometry.shootingLines;
  const index = lines.length === 0 ? 0 : clamp(Math.round(stage), 0, lines.length - 1);
  const line = lines[index] ?? { stage: 0, x: 0, z: 0, facing: 0 };
  const lateral = (clamp(lane, 0, SHOOTING_LANES - 1) - (SHOOTING_LANES - 1) / 2) * LANE_SPACING;
  const rightX = Math.cos(line.facing);
  const rightZ = -Math.sin(line.facing);
  const x = line.x + rightX * lateral;
  const z = line.z + rightZ * lateral;
  out.set(x, groundHeight(geometry, x, z), z);
}

/** Echantillon du trace, ecrit dans `out` (aucune allocation). */
function pointAt(geometry: VenueGeometry, t: number, out: Triple): Triple {
  const track = geometry.track;
  const n = track.length;
  if (n === 0) {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    return out;
  }
  const safe = Number.isFinite(t) ? t : 0;
  const scaled = wrap01(safe) * n;
  const index = Math.floor(scaled);
  const frac = scaled - index;
  const a = track[index % n];
  const b = track[(index + 1) % n];
  out[0] = a[0] + (b[0] - a[0]) * frac;
  out[1] = a[1] + (b[1] - a[1]) * frac;
  out[2] = a[2] + (b[2] - a[2]) * frac;
  return out;
}

/** Interpole deux angles en passant par le chemin le plus court. */
export function blendAngle(from: number, to: number, amount: number): number {
  const delta = wrapDelta((to - from) / (Math.PI * 2)) * Math.PI * 2;
  return from + delta * amount;
}

const posePoint: Triple = [0, 0, 0];
const yawPointA: Triple = [0, 0, 0];
const yawPointB: Triple = [0, 0, 0];
const poseScratch = new THREE.Vector3();

/** Direction de la piste au point t (yaw pour un modele oriente vers +Z). */
function trackYaw(geometry: VenueGeometry, t: number): number {
  pointAt(geometry, t, yawPointA);
  pointAt(geometry, t + 0.0015, yawPointB);
  const dx = yawPointB[0] - yawPointA[0];
  const dz = yawPointB[2] - yawPointA[2];
  if (dx * dx + dz * dz < 1e-9) return 0;
  return Math.atan2(dx, dz);
}

/**
 * Avance le modele d'un athlete d'un pas de temps.
 * A appeler a chaque frame ; ne fait aucune allocation.
 */
export function stepMotion(motion: AthleteMotion, athlete: AthleteState, dt: number): void {
  const step = clamp(dt, 0, 0.12);

  if (athlete.phase === 'waiting') {
    motion.shoot += (0 - motion.shoot) * (1 - Math.exp(-step * 6));
    return;
  }

  // Le moteur de replay fournit `loopT` : la position sur la boucle physique,
  // qui repasse a 0 au stade a chaque tour. Sans lui, un `progress` abstrait
  // de 1/3 placerait l'athlete au tiers de la boucle au moment ou il entre au
  // pas de tir, puis athletePose le projetterait au stand en une fraction de
  // seconde : c'est la teleportation observee pendant le replay.
  const physical = Number.isFinite(athlete.loopT ?? NaN) ? (athlete.loopT as number) : null;
  const rawProgress = physical !== null
    ? clamp01(physical)
    : Number.isFinite(athlete.progress) ? clamp01(athlete.progress) : motion.t;
  const target = athlete.phase === 'finished' ? 0.9995 : wrap01(rawProgress);

  if (!motion.started) {
    // nouvel athlete : il apparait a sa position reelle, sans saut
    motion.t = target;
    motion.target = target;
    motion.drift = 0;
    motion.sinceTarget = 0;
    motion.started = true;
  } else if (target !== motion.target) {
    const delta = wrapDelta(target - motion.target);
    const elapsed = Math.max(MIN_UPDATE, motion.sinceTarget);
    motion.drift = clamp(delta / elapsed, -MAX_DRIFT, MAX_DRIFT);
    motion.target = target;
    motion.sinceTarget = 0;
  }

  motion.sinceTarget += step;
  const error = wrapDelta(motion.target - motion.t);
  // vitesse constante + rappel doux : la cible est rejointe en ~1,5 s
  motion.t = wrap01(motion.t + motion.drift * step + error * (1 - Math.exp(-step * 3)));

  const wantShoot = athlete.phase === 'shooting' && athlete.shootingStage !== null ? 1 : 0;
  motion.shoot += (wantShoot - motion.shoot) * (1 - Math.exp(-step * 5));
}

/**
 * Position et orientation monde d'un athlete.
 * Remplit `out` et renvoie le yaw (rotation autour de Y, modele oriente +Z).
 */
export function athletePose(
  geometry: VenueGeometry,
  athlete: AthleteState,
  motion: AthleteMotion,
  lane: number,
  slot: number,
  out: THREE.Vector3,
): number {
  pointAt(geometry, motion.t, posePoint);
  out.set(posePoint[0], posePoint[1] + 0.02, posePoint[2]);
  let yaw = trackYaw(geometry, motion.t);

  if (athlete.phase === 'finished') {
    // zone d'arrivee : les athletes termines se rangent derriere la ligne
    pointAt(geometry, 0, yawPointA);
    pointAt(geometry, 0.002, yawPointB);
    let fx = yawPointB[0] - yawPointA[0];
    let fz = yawPointB[2] - yawPointA[2];
    const len = Math.sqrt(fx * fx + fz * fz) || 1;
    fx /= len;
    fz /= len;
    const rx = fz;
    const rz = -fx;
    const col = slot % 8;
    const row = Math.floor(slot / 8);
    out.set(
      yawPointA[0] - fx * (9 + row * 2.6) + rx * (col - 3.5) * 2.6,
      yawPointA[1] + 0.02,
      yawPointA[2] - fz * (9 + row * 2.6) + rz * (col - 3.5) * 2.6,
    );
    return Math.atan2(fx, fz) + Math.PI;
  }

  if (motion.shoot > 0.002 && athlete.shootingStage !== null) {
    // La base doit rester le stade : avec loopT, motion.t y vaut deja ~0 au
    // moment du tir, donc le lerp ne parcourt que la distance entre la piste
    // et le tapis, quelques metres.
    shootingSpot(geometry, athlete.shootingStage, lane, poseScratch);
    const mix = smoothstep(0, 1, motion.shoot);
    out.lerp(poseScratch, mix);
    const lines = geometry.shootingLines;
    const facing = lines.length > 0 ? lines[0].facing : 0;
    yaw = blendAngle(yaw, facing, smoothstep(0.15, 0.85, motion.shoot));
  }

  return yaw;
}

/** Echantillon du trace dans un Vector3 fourni (utilise par la camera). Contrat public de mouvement. */
export function trackSample(geometry: VenueGeometry, t: number, out: THREE.Vector3): THREE.Vector3 {
  pointAt(geometry, t, posePoint);
  return out.set(posePoint[0], posePoint[1], posePoint[2]);
}
