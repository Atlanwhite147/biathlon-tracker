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
 */

import { useEffect, useMemo, useRef } from 'react';
import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { VenueGeometry } from '../data/types';
import { groundHeight } from './venue';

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

export default function VenueCamera({ geometry, focus }: Props) {
  const controls = useThree((state) => state.controls) as unknown as ControlsLike | null;
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);

  const aspect = size.height > 0 ? size.width / size.height : 1.5;
  const fov = (camera as THREE.PerspectiveCamera).fov || DEFAULT_FOV;
  const presets = useMemo(() => computePresets(geometry, aspect, fov), [geometry, aspect, fov]);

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

    const preset = presetsRef.current[focus];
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
    camera.position.copy(position);
    // La visee doit etre posee AUSSI sur les controleurs : OrbitControls recale
    // l'orientation de la camera sur sa propre cible a chaque image. Tant que
    // cette cible restait a l'origine (valeur par defaut, jamais remplie
    // puisque l'effet sortait avant de l'ecrire), la camera gardait sa position
    // mais visait le point (0,0,0). Les sites dont le stade est loin de
    // l'origine (Grand-Bornand 1,3 km, Arber 1,6 km) affichaient donc un pan de
    // terrain vide au lieu du stade.
    if (controls) {
      controls.target.copy(target);
      controls.update();
    }
    camera.lookAt(target);
  }, [focus, geometry, camera, controls]);

  useFrame(() => {
    // Jamais sous le terrain : le sol est celui du maillage affiche, lu a
    // l'aplomb de la camera. La garde precedente comparait a une altitude
    // absolue (y >= 4) et laissait la camera entrer dans les versants.
    const floor = groundHeight(geometry, camera.position.x, camera.position.z) + FLOOR_MARGIN;
    if (camera.position.y < floor) camera.position.y = floor;
  });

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
    />
  );
}
