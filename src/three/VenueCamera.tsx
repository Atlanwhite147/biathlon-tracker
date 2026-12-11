/**
 * Camera : OrbitControls bride (jamais sous le sol) et trois cadrages
 * (overview / range / track) rejoints par une interpolation douce de 0,9 s.
 *
 * Depuis l'arrivee de la geometrie reelle (relief SRTM, pistes OSM), l'emprise
 * d'un site atteint 2,6 km : un cadrage « tout le site » rend le stade
 * minuscule. Les trois vues sont donc calibrees separement :
 *  - overview : centree sur le stade reel, plongee ~32 deg, cadrage du contenu
 *    proche (piste, batiments), distance bornee pour rester hors brume ;
 *  - range    : serree sur la ligne de tir ;
 *  - track    : quasi verticale (66 deg), toute la boucle a 80 % de la largeur.
 *
 * La distance de chaque plan est calculee par projection reelle de points de
 * reference, donc elle s'adapte a l'aspect du canvas et au site. Les plans
 * sont enfin degages du relief : si un versant coupe la ligne de visee, la
 * camera est relevee juste au-dessus.
 *
 * Un suivi d'athlete prend la main quand `followAthleteId` designe un athlete
 * present : la camera rejoint alors sa position monde reelle par un
 * amortissement exponentiel, avec un cadrage qui suit la phase (course =
 * plan large, tir = plan serre sur la ligne de tir). Les phases terminees ou
 * en attente, comme la disparition du suivi, rendent la main aux cadrages
 * fixes par la meme interpolation douce : aucun saut, et le reglage `?cam=`
 * ni OrbitControls ne sont contournes.
 */

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { AthleteState, VenueGeometry } from '../data/types';
import { groundHeight } from './venue';
import { athletePose, createMotion, laneForAthlete, stepMotion } from './venueMotion';
import type { AthleteMotion } from './venueMotion';

export type Focus = 'overview' | 'range' | 'track';

export interface CameraPreset {
  position: THREE.Vector3;
  target: THREE.Vector3;
}

export type CameraPresets = Record<Focus, CameraPreset>;

interface ControlsLike {
  target: THREE.Vector3;
  update: () => void;
}

/** Plongee de la vue « Piste », en radians (66 degres). */
const TRACK_PLUNGE = (66 * Math.PI) / 180;
/** Plongee de la vue d'ensemble, en radians (32 degres). */
const OVERVIEW_PLUNGE = (32 * Math.PI) / 180;
/** Part de l'image occupee par le trace en vue « Piste ». */
const TRACK_FILL = 0.8;
/** Part maximale de la hauteur occupee en vue « Piste ». */
const TRACK_MAX_VERTICAL = 0.86;
/** FOV de repli : le Canvas impose 46 degres (VenueScene). */
const DEFAULT_FOV = 46;
/**
 * Distance maximale de l'orbite, en metres.
 *
 * Un tour de 4,8 km cadre en portrait (aspect 0,5) demande plus de 4 200 m :
 * l'ancienne limite repoussait la camera et la boucle sortait du cadre. La
 * limite ne sert plus qu'a empecher de perdre le site de vue.
 */
const MAX_DISTANCE = 9000;
/** Garde entre la camera et le sol, en metres. */
const FLOOR_MARGIN = 8;
/** Distance maximale de la vue d'ensemble : au-dela, la brume mange le site. */
const OVERVIEW_MAX_DISTANCE = 700;
/** Part de l'image visee par le contenu de la vue d'ensemble. */
const OVERVIEW_FILL = 0.9;
const OVERVIEW_MAX_VERTICAL = 0.9;
/** Points de piste pris en compte dans le cadrage de la vue d'ensemble. */
const OVERVIEW_TRACK_POINTS = 220;
/** Batiments pris en compte jusqu'a cette distance du stade, en metres. */
const OVERVIEW_BUILDING_RADIUS = 700;
/** Poids des batiments dans le centre de cadrage (face aux points de piste). */
const OVERVIEW_BUILDING_WEIGHT = 2;
/** Le centre ne s'eloigne du stade que de cette part du contenu. */
const OVERVIEW_CENTER_BIAS = 0.55;
/** Ecarts angulaires testes autour du cap de la vue d'ensemble, en radians. */
const OVERVIEW_AZIMUTHS: ReadonlyArray<number> = [0, -0.4, 0.4, -0.8, 0.8, -1.2, 1.2];

/** Distance horizontale derriere l'athlete, plan de suivi large (course). */
const FOLLOW_COURSE_DISTANCE = 46;
/** Hauteur du plan de suivi large, en metres (plongee moderee). */
const FOLLOW_COURSE_HEIGHT = 20;
/** Anticipation de la visee sur le cap de l'athlete, en metres (course). */
const FOLLOW_COURSE_LEAD = 6;
/** Distance horizontale du plan serre sur le pas de tir, en metres. */
const FOLLOW_SHOOT_DISTANCE = 32;
/** Hauteur du plan serre, en metres. */
const FOLLOW_SHOOT_HEIGHT = 12;
/** Anticipation de la visee vers la ligne de tir, en metres. */
const FOLLOW_SHOOT_LEAD = 10;
/** Hauteur de visee sur l'athlete, en metres. */
const FOLLOW_EYE = 1.6;
/** Constante de l'amortissement exponentiel du suivi, en 1/s. */
const FOLLOW_DAMPING = 2.2;
/** Ecart en dessous duquel le retour au cadrage fixe est considere fini. */
const RETURN_EPSILON = 0.6;

type Triple = readonly [number, number, number];

const scratch = new THREE.Vector3();

/**
 * Distance de camera pour qu'un nuage de points remplisse `fill` de la largeur
 * (et au plus `maxVertical` de la hauteur). Iteration : la projection depend de
 * la distance, mais converge en trois ou quatre passes.
 */
function framePoints(
  points: ReadonlyArray<Triple>,
  center: THREE.Vector3,
  target: THREE.Vector3,
  viewDir: THREE.Vector3,
  plunge: number,
  aspect: number,
  fovDeg: number,
  fill: number,
  maxVertical: number,
  maxDistance = Infinity,
): CameraPreset {
  const fov = (fovDeg * Math.PI) / 180;
  const camera = new THREE.PerspectiveCamera(fovDeg, Math.max(0.2, aspect), 1, 12000);
  camera.updateProjectionMatrix();

  const box = new THREE.Box3();
  for (const p of points) box.expandByPoint(scratch.set(p[0], p[1], p[2]));
  const size = box.isEmpty() ? new THREE.Vector3(400, 0, 400) : box.getSize(new THREE.Vector3());
  const radius = Math.max(40, Math.hypot(size.x, size.z) * 0.5);

  let distance = Math.min(maxDistance, radius / Math.max(0.15, fill * Math.tan(fov / 2) * Math.max(0.5, aspect)));
  const position = center.clone();

  for (let pass = 0; pass < 6; pass++) {
    const horizontal = distance * Math.cos(plunge);
    const height = distance * Math.sin(plunge);
    position.copy(center).addScaledVector(viewDir, horizontal);
    position.y = center.y + height;

    camera.position.copy(position);
    camera.lookAt(target);
    camera.updateMatrixWorld();

    let maxX = 0;
    let maxY = 0;
    for (const p of points) {
      scratch.set(p[0], p[1], p[2]).project(camera);
      const ax = Math.abs(scratch.x);
      const ay = Math.abs(scratch.y);
      if (ax > maxX) maxX = ax;
      if (ay > maxY) maxY = ay;
    }

    // en NDC, 1 = bord de l'image : maxX est la fraction de largeur occupee
    const factor = Math.max(maxX / fill, maxY / maxVertical, 0.2);
    if (!Number.isFinite(factor) || Math.abs(factor - 1) < 0.004) break;
    distance = Math.min(maxDistance, distance * factor);
  }

  return { position: position.clone(), target: target.clone() };
}

/** Part des points qui tombent dans le cadre (projection perspective reelle). */
function visibleFraction(preset: CameraPreset, points: ReadonlyArray<Triple>, aspect: number, fovDeg: number): number {
  if (points.length === 0) return 0;
  const camera = new THREE.PerspectiveCamera(fovDeg, Math.max(0.2, aspect), 1, 12000);
  camera.position.copy(preset.position);
  camera.lookAt(preset.target);
  camera.updateMatrixWorld();
  let inside = 0;
  for (const p of points) {
    scratch.set(p[0], p[1], p[2]).project(camera);
    if (scratch.z > 0 && scratch.z < 1 && Math.abs(scratch.x) <= 1 && Math.abs(scratch.y) <= 1) inside += 1;
  }
  return inside / points.length;
}

/**
 * Depassement maximal du terrain sur la ligne de visee camera -> cible.
 * Positif : un versant masque le stade. Le sol lu est celui du maillage
 * affiche, pas une altitude absolue.
 */
function lineOfSightExcess(geometry: VenueGeometry, preset: CameraPreset): number {
  const a = preset.position;
  const b = preset.target;
  let worst = -Infinity;
  for (let k = 1; k <= 60; k += 1) {
    const s = k / 61;
    const x = a.x + (b.x - a.x) * s;
    const z = a.z + (b.z - a.z) * s;
    const y = a.y + (b.y - a.y) * s;
    worst = Math.max(worst, groundHeight(geometry, x, z) - y);
  }
  return Number.isFinite(worst) ? worst : 0;
}

/** Releve le plan si un versant coupe la ligne de visee, sans changer le cap. */
function clearLineOfSight(geometry: VenueGeometry, preset: CameraPreset): CameraPreset {
  const excess = lineOfSightExcess(geometry, preset);
  if (excess <= 0) return preset;
  // Camera et cible montent ensemble : toute la droite de visee se decale, y
  // compris pres de la cible ou relever la camera seule ne sert a rien.
  const lift = excess + FLOOR_MARGIN;
  return {
    position: preset.position.clone().setY(preset.position.y + lift),
    target: preset.target.clone().setY(preset.target.y + lift),
  };
}

/** Points de piste et centres de batiments visibles, en coordonnees monde. */
function overviewContent(geometry: VenueGeometry): { track: Triple[]; buildings: Triple[] } {
  const half = geometry.heightfield.size / 2;
  const track: Triple[] = [];
  for (const p of geometry.track) {
    if (p.every((value) => Number.isFinite(value))) track.push([p[0], p[1], p[2]]);
  }
  const buildings: Triple[] = [];
  for (const building of geometry.real?.buildings ?? []) {
    if (building.points.length < 3) continue;
    let x = 0;
    let z = 0;
    for (const [px, pz] of building.points) {
      x += px;
      z += pz;
    }
    x /= building.points.length;
    z /= building.points.length;
    if (Math.abs(x) > half || Math.abs(z) > half) continue;
    const height = Math.max(3, Math.min(22, building.height));
    buildings.push([x, groundHeight(geometry, x, z) + height / 2, z]);
  }
  return { track, buildings };
}

/**
 * Vue d'ensemble : on cadre le CONTENU proche du stade (piste, batiments)
 * plutot qu'un disque de rayon fixe. Un disque de 360 m autour du stade
 * laissait 70 % de la boucle et la plupart des batiments hors champ sur les
 * sites etales (Le Grand-Bornand, Hochfilzen, Idre). La distance reste bornee
 * pour ne pas retomber dans la brume des sites lointains, et le cap est choisi
 * parmi quelques azimuts pour degager la ligne de visee du relief.
 */
function contentOverview(
  geometry: VenueGeometry,
  stadium: THREE.Vector3,
  forward: THREE.Vector3,
  right: THREE.Vector3,
  track: ReadonlyArray<Triple>,
  buildings: ReadonlyArray<Triple>,
  aspect: number,
  fovDeg: number,
): CameraPreset {
  const s = geometry.stadium;
  const near = track
    .map((p) => ({ p, d: Math.hypot(p[0] - s.x, p[2] - s.z) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, OVERVIEW_TRACK_POINTS)
    .map((item) => item.p);
  const nearBuildings = buildings.filter((p) => Math.hypot(p[0] - s.x, p[2] - s.z) < OVERVIEW_BUILDING_RADIUS).slice(0, 40);
  const weighted: Triple[] = [[s.x, stadium.y, s.z], ...near];
  for (let k = 0; k < OVERVIEW_BUILDING_WEIGHT; k += 1) weighted.push(...nearBuildings);
  if (weighted.length < 8) weighted.push([s.x, stadium.y, s.z]);

  let cx = 0;
  let cz = 0;
  for (const p of weighted) {
    cx += p[0];
    cz += p[2];
  }
  cx /= weighted.length;
  cz /= weighted.length;
  const centerX = s.x + (cx - s.x) * OVERVIEW_CENTER_BIAS;
  const centerZ = s.z + (cz - s.z) * OVERVIEW_CENTER_BIAS;
  const center = new THREE.Vector3(centerX, groundHeight(geometry, centerX, centerZ), centerZ);
  const target = center.clone().add(new THREE.Vector3(0, 8, 0));
  const base = forward.clone().multiplyScalar(-1).addScaledVector(right, -0.55).normalize();

  let best: { preset: CameraPreset; score: number } | null = null;
  for (const angle of OVERVIEW_AZIMUTHS) {
    const c = Math.cos(angle);
    const sin = Math.sin(angle);
    const view = new THREE.Vector3(base.x * c + base.z * sin, 0, -base.x * sin + base.z * c);
    const preset = framePoints(
      weighted, center, target, view, OVERVIEW_PLUNGE, aspect, fovDeg,
      OVERVIEW_FILL, OVERVIEW_MAX_VERTICAL, OVERVIEW_MAX_DISTANCE,
    );
    const excess = lineOfSightExcess(geometry, preset);
    const distance = preset.position.distanceTo(preset.target);
    const score =
      excess * 3 -
      visibleFraction(preset, track, aspect, fovDeg) * 160 -
      visibleFraction(preset, buildings, aspect, fovDeg) * 80 +
      distance * 0.02;
    if (!best || score < best.score) best = { preset, score };
  }
  return best ? best.preset : framePoints(
    weighted, center, target, base, OVERVIEW_PLUNGE, aspect, fovDeg,
    OVERVIEW_FILL, OVERVIEW_MAX_VERTICAL, OVERVIEW_MAX_DISTANCE,
  );
}

/** Cadrages calcules a partir de l'emprise du trace : valables pour tout site. */
export function computePresets(geometry: VenueGeometry, aspect = 1.5, fovDeg = DEFAULT_FOV): CameraPresets {
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  for (const p of geometry.track) {
    if (p.every((value) => Number.isFinite(value))) box.expandByPoint(point.set(p[0], p[1], p[2]));
  }
  if (box.isEmpty()) box.set(new THREE.Vector3(-200, 0, -200), new THREE.Vector3(200, 0, 200));

  const center = box.getCenter(new THREE.Vector3());
  const line = geometry.shootingLines[0] ?? { stage: 0, x: 0, z: 0, facing: 0 };
  const facing = Number.isFinite(line.facing) ? line.facing : 0;
  const forward = new THREE.Vector3(Math.sin(facing), 0, Math.cos(facing));
  const right = new THREE.Vector3(Math.cos(facing), 0, -Math.sin(facing));

  // Le stade est le point de reference de la vue d'ensemble (pas le centre
  // geometrique de la boucle, qui peut etre vide sur un site reel etale).
  const stadium = geometry.stadium ?? { x: center.x, z: center.z, rangeBearing: 0 };
  const stadiumX = Number.isFinite(stadium.x) ? stadium.x : center.x;
  const stadiumZ = Number.isFinite(stadium.z) ? stadium.z : center.z;
  // Altitude reelle du parvis : le site est cale sur Y = 0 au stade, mais un
  // terrain procedural ou une dalle decalee ne le garantit pas. On lit le sol.
  const groundY = groundHeight(geometry, stadiumX, stadiumZ);
  const stadiumY = Number.isFinite(groundY) ? groundY : 0;
  const stadiumCenter = new THREE.Vector3(stadiumX, stadiumY, stadiumZ);

  // Vue d'ensemble : le contenu proche du stade sert de reference de cadrage.
  const content = overviewContent(geometry);
  const overview: CameraPreset = contentOverview(
    geometry, stadiumCenter, forward, right, content.track, content.buildings, aspect, fovDeg,
  );

  // Pas de tir : les tribunes occupent desormais la bande entre la piste et la
  // ligne de tir, donc un cadrage droit derriere la ligne les prenait en plein
  // premier plan et masquait les tapis. On decale la camera sur le cote et on
  // la rapproche de la ligne pour voir les couloirs en enfilade.
  const rangePos = new THREE.Vector3(line.x, 0, line.z)
    .addScaledVector(forward, -16)
    .addScaledVector(right, 52)
    .add(new THREE.Vector3(0, 30, 0));
  const rangeTarget = new THREE.Vector3(line.x, 0, line.z)
    .addScaledVector(forward, 12)
    .add(new THREE.Vector3(0, 2, 0));

  // Piste : quasi verticale, toute la boucle dans le cadre
  const track = framePoints(
    geometry.track,
    center,
    center.clone().add(new THREE.Vector3(0, 6, 0)),
    forward,
    TRACK_PLUNGE,
    aspect,
    fovDeg,
    TRACK_FILL,
    TRACK_MAX_VERTICAL,
  );

  // Cibles : le cadrage des chaines pendant les tirs, derriere l'epaule du
  // tireur, la rangee de cinq cibles plein cadre.
  return {
    overview: clearLineOfSight(geometry, overview),
    range: clearLineOfSight(geometry, { position: rangePos, target: rangeTarget }),
    track: clearLineOfSight(geometry, track),
  };
}

interface Props {
  geometry: VenueGeometry;
  focus: Focus;
  /** Athletes de la scene : le suivi a besoin de leur etat reel. */
  athletes?: AthleteState[];
  /** Dossard suivi, ou null pour rendre la main aux cadrages fixes. */
  followAthleteId?: string | null;
}

/** Athlete suivi, avec le couloir et le rang qui servent a athletePose. */
interface FollowConfig {
  athlete: AthleteState;
  lane: number;
  slot: number;
}

/** Etat de la transition entre suivi amorti et cadrages fixes. */
type FollowPhase = 'idle' | 'following' | 'returning';

interface FollowState {
  phase: FollowPhase;
  destination: CameraPreset | null;
  /** Cadrage et presets ayant servi a calculer la destination de retour. */
  sourceFocus: Focus | null;
  sourcePresets: CameraPresets | null;
}

/**
 * Reglage de camera par l'URL, pour les captures de controle :
 * `?cam=azimut,elevation,distance` en degres et metres, autour de la cible du
 * plan courant. Exemple : `?cam=210,22,900`.
 */
function cameraOverride(): { az: number; el: number; dist: number } | null {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('cam');
  if (!raw) return null;
  const parts = raw.split(',').map((value) => Number.parseFloat(value.trim()));
  if (parts.length !== 3 || parts.some((value) => !Number.isFinite(value))) return null;
  const [az, el, dist] = parts;
  return { az: (az * Math.PI) / 180, el: (el * Math.PI) / 180, dist: Math.max(35, dist) };
}

/**
 * Destination reelle d'un cadrage fixe : le plan calcule, eventuellement
 * remplace par le reglage `?cam=`. Sert autant a la pose initiale qu'au
 * retour amorti apres un suivi, pour ne jamais contourner le parametre.
 */
function presetDestination(preset: CameraPreset): CameraPreset {
  const target = preset.target.clone();
  const position = preset.position.clone();
  const override = cameraOverride();
  if (override) {
    const { az, el, dist } = override;
    const horizontal = dist * Math.cos(el);
    position.set(
      target.x + horizontal * Math.sin(az),
      target.y + dist * Math.sin(el),
      target.z + horizontal * Math.cos(az),
    );
  }
  return { position, target };
}

const followPosition = new THREE.Vector3();
const followDesiredPreset: CameraPreset = {
  position: new THREE.Vector3(),
  target: new THREE.Vector3(),
};

/**
 * Consigne de suivi : la camera se tient derriere l'athlete, au-dessus, et
 * vise legerement devant lui. Le cap vient de athletePose (direction de la
 * piste, ramenee vers la direction de tir pendant un tir) : le plan serre
 * tombe donc naturellement sur le stand et la ligne de tir, en sur-epaule.
 *
 * La position monde est celle de athletePose, alimentee par un motion propre
 * que stepMotion fait vivre avec `loopT` : un seul tour physique, jamais le
 * `progress` abstrait de la course entiere.
 */
function followDesired(
  geometry: VenueGeometry,
  config: FollowConfig,
  motion: AthleteMotion,
  out: CameraPreset,
): void {
  const { athlete, lane, slot } = config;
  const yaw = athletePose(geometry, athlete, motion, lane, slot, followPosition);
  const dx = Math.sin(yaw);
  const dz = Math.cos(yaw);
  const shooting = athlete.phase === 'shooting';
  const distance = shooting ? FOLLOW_SHOOT_DISTANCE : FOLLOW_COURSE_DISTANCE;
  const height = shooting ? FOLLOW_SHOOT_HEIGHT : FOLLOW_COURSE_HEIGHT;
  const lead = shooting ? FOLLOW_SHOOT_LEAD : FOLLOW_COURSE_LEAD;

  out.position.set(
    followPosition.x - dx * distance,
    followPosition.y + height,
    followPosition.z - dz * distance,
  );
  out.target.set(
    followPosition.x + dx * lead,
    followPosition.y + FOLLOW_EYE,
    followPosition.z + dz * lead,
  );
  // La consigne elle-meme reste hors du sol : l'amortissement ne doit pas
  // tirer la camera vers un point enterre sur un versant.
  const floor = groundHeight(geometry, out.position.x, out.position.z) + FLOOR_MARGIN;
  if (out.position.y < floor) out.position.y = floor;
}

export default function VenueCamera({ geometry, focus, athletes, followAthleteId }: Props) {
  const controls = useThree((state) => state.controls) as unknown as ControlsLike | null;
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);

  const aspect = size.height > 0 ? size.width / size.height : 1.5;
  const fov = (camera as THREE.PerspectiveCamera).fov || DEFAULT_FOV;
  const presets = useMemo(() => computePresets(geometry, aspect, fov), [geometry, aspect, fov]);

  const list = Array.isArray(athletes) ? athletes : [];
  // Athlete suivi : il doit exister dans la liste ; son couloir et son rang
  // sont ceux que VenueAthletes utilise pour athletePose.
  const followConfig = useMemo<FollowConfig | null>(() => {
    if (!followAthleteId) return null;
    const slot = list.findIndex((athlete) => athlete.ibuId === followAthleteId);
    if (slot < 0) return null;
    return { athlete: list[slot], lane: laneForAthlete(followAthleteId), slot };
  }, [followAthleteId, list]);

  const focusRef = useRef(focus);
  focusRef.current = focus;

  // 'idle' : OrbitControls a la main. 'following' : suivi amorti.
  // 'returning' : retour amorti vers un cadrage fixe avant de rendre la main.
  const followState = useRef<FollowState>({ phase: 'idle', destination: null, sourceFocus: null, sourcePresets: null });
  // Motion propre au suivi : memes donnees et meme pas de temps que celui de
  // VenueAthletes, donc la consigne suit la position monde reellement affichee.
  const followMotion = useRef<{ ibuId: string; motion: AthleteMotion } | null>(null);
  // Interaction utilisateur sur l'orbite (onStart). Le suivi n'est pas coupe :
  // il reprend a la frame suivante, c'est le comportement attendu. Le drapeau
  // ne fait que laisser une image a OrbitControls, sans gain ni boucle.
  const interacted = useRef(false);

  // Le changement de cadrage ne doit dependre QUE du cadrage demande. Quand
  // l'effet dependait aussi de `presets`, chaque rendu relancait la transition
  // depuis la position courante : la camera n'arrivait jamais a destination et
  // revenait en arriere, tiree par les controleurs d'orbite.
  const presetsRef = useRef(presets);
  presetsRef.current = presets;

  // Dernier cadrage REELLEMENT pose, et sur quels controleurs. Le declencheur
  // n'est pas seulement `focus` : au premier rendu les controleurs d'orbite ne
  // sont pas encore montes (controls === null) et la geometrie peut etre encore
  // procedurale, remplacee ensuite par le site reel. Il faut reposer le cadrage
  // dans ces deux cas, sinon la camera reste celle du premier passage.
  const applied = useRef<{ focus: Focus; geometry: VenueGeometry; controls: ControlsLike | null } | null>(null);

  useEffect(() => {
    const previous = applied.current;
    if (previous && previous.focus === focus && previous.geometry === geometry && previous.controls === controls) return;
    applied.current = { focus, geometry, controls };

    // Pendant un suivi ou un retour amorti, la camera appartient a la frame :
    // la teleporter ici annulerait la transition douce. Le retour est deja
    // amorti dans useFrame, avec la meme destination (et le meme ?cam=).
    if (followState.current.phase !== 'idle') return;

    const dest = presetDestination(presetsRef.current[focus]);
    camera.position.copy(dest.position);
    // La visee doit etre posee AUSSI sur les controleurs : OrbitControls recale
    // l'orientation de la camera sur sa propre cible a chaque image. Tant que
    // cette cible restait a l'origine (valeur par defaut, jamais remplie
    // puisque l'effet sortait avant de l'ecrire), la camera gardait sa position
    // mais visait le point (0,0,0). Les sites dont le stade est loin de
    // l'origine (Grand-Bornand 1,3 km, Arber 1,6 km) affichaient donc un pan de
    // terrain vide au lieu du stade.
    if (controls) {
      controls.target.copy(dest.target);
      controls.update();
    }
    camera.lookAt(dest.target);
  }, [focus, geometry, camera, controls]);

  useFrame((_, delta) => {
    // Une interaction sur l'orbite est laissee a OrbitControls pour cette
    // image : le suivi reprend des la frame suivante (comportement attendu),
    // sans coup de fouet, boucle ni oscillation.
    const handoff = interacted.current;
    interacted.current = false;

    // Jamais sous le terrain : le sol est celui du maillage affiche, lu a
    // l'aplomb de la camera. La garde precedente comparait a une altitude
    // absolue (y >= 4) et laissait la camera entrer dans les versants.
    const floor = groundHeight(geometry, camera.position.x, camera.position.z) + FLOOR_MARGIN;
    if (camera.position.y < floor) camera.position.y = floor;
    if (handoff) return;

    const step = Math.min(0.12, Math.max(0, delta));
    const state = followState.current;
    const config = followConfig;
    const phase = config?.athlete.phase;
    // Seules la course et le tir donnent lieu a un suivi. 'finished' et
    // 'waiting' renvoient au cadrage fixe overview, comme la fin du suivi.
    const active = config !== null && (phase === 'course' || phase === 'shooting');
    // Une seule constante d'amortissement exponentiel pour le suivi ET les
    // bascules de phase : systeme du premier ordre stable, donc ni saut ni
    // oscillation, meme quand la consigne change d'un coup.
    const k = 1 - Math.exp(-step * FOLLOW_DAMPING);
    let lookTarget: THREE.Vector3 | null = null;

    if (active && config) {
      const athlete = config.athlete;
      if (!followMotion.current || followMotion.current.ibuId !== athlete.ibuId) {
        // Initialisation sur la boucle physique (loopT), jamais sur le
        // progress abstrait de la course entiere.
        const initial = athlete.loopT ?? athlete.progress;
        followMotion.current = { ibuId: athlete.ibuId, motion: createMotion(initial) };
      }
      stepMotion(followMotion.current.motion, athlete, step);
      followDesired(geometry, config, followMotion.current.motion, followDesiredPreset);
      camera.position.lerp(followDesiredPreset.position, k);
      if (controls) controls.target.lerp(followDesiredPreset.target, k);
      lookTarget = controls ? controls.target : followDesiredPreset.target;
      state.phase = 'following';
      state.destination = null;
      state.sourceFocus = null;
      state.sourcePresets = null;
    } else {
      // Retour propre aux cadrages fixes : overview pour les phases terminees
      // ou en attente, sinon le plan courant. La destination honore ?cam=.
      const returnFocus = phase === 'finished' || phase === 'waiting' ? 'overview' : focusRef.current;
      if (state.phase !== 'idle') {
        // La destination est recalculee si le cadrage ou les presets changent
        // pendant le retour (bouton de plan, arrivee des donnees reelles) :
        // seule la consigne bouge, la camera reste sur sa trajectoire amortie.
        if (
          !state.destination ||
          state.sourceFocus !== returnFocus ||
          state.sourcePresets !== presetsRef.current
        ) {
          state.destination = presetDestination(presetsRef.current[returnFocus]);
          state.sourceFocus = returnFocus;
          state.sourcePresets = presetsRef.current;
        }
        state.phase = 'returning';
        const dest = state.destination;
        camera.position.lerp(dest.position, k);
        if (controls) controls.target.lerp(dest.target, k);
        lookTarget = controls ? controls.target : dest.target;
        // Transition achevee : on pose exactement la destination (pour ne pas
        // laisser un residu d'amortissement) puis on rend la main a
        // OrbitControls, qui conserve ses limites et le reglage ?cam=.
        const close = camera.position.distanceToSquared(dest.position) < RETURN_EPSILON * RETURN_EPSILON;
        const aimed = !controls || controls.target.distanceToSquared(dest.target) < RETURN_EPSILON * RETURN_EPSILON;
        if (close && aimed) {
          camera.position.copy(dest.position);
          if (controls) controls.target.copy(dest.target);
          state.phase = 'idle';
          state.destination = null;
          state.sourceFocus = null;
          state.sourcePresets = null;
          // La visee finale est posee sur la cible exacte, pas sur le residu
          // d'amortissement de la frame precedente.
          lookTarget = controls ? controls.target : dest.target;
        }
      }
    }

    // OrbitControls recale la visee a la frame suivante ; on la pose aussi ici
    // pour que l'image rendue des cette frame soit correcte.
    if (lookTarget) camera.lookAt(lookTarget);
  });

  // Le suivi reste actif apres une interaction : il reprend a la frame
  // suivante (attendu). Le drapeau ne declenche ni desactivation ni boucle.
  const onControlsStart = useCallback(() => {
    interacted.current = true;
  }, []);

  return (
    <OrbitControls
      makeDefault
      enableDamping
      dampingFactor={0.08}
      enablePan
      screenSpacePanning={false}
      minDistance={8}
      maxDistance={MAX_DISTANCE}
      maxPolarAngle={Math.PI / 2 - 0.045}
      minPolarAngle={0.12}
      onStart={onControlsStart}
    />
  );
}
