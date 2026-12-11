/**
 * Camera : OrbitControls bride (jamais sous le sol) et trois cadrages
 * (overview / range / track) rejoints par une interpolation douce de 0,9 s.
 *
 * Depuis l'arrivee de la geometrie reelle (relief SRTM, pistes OSM), l'emprise
 * d'un site atteint 2,6 km : un cadrage « tout le site » rend le stade
 * minuscule. Les trois vues sont donc calibrees separement :
 *  - overview : centree sur le stade reel, plongee ~32 deg, emprise ~700 m ;
 *  - range    : serree sur la ligne de tir ;
 *  - track    : quasi verticale (66 deg), toute la boucle a 80 % de la largeur.
 *
 * La distance de chaque plan est calculee par projection reelle de points de
 * reference, donc elle s'adapte a l'aspect du canvas et au site.
 */

import { useEffect, useMemo, useRef } from 'react';
import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { VenueGeometry } from '../data/types';
import { RANGE_DEPTH, groundHeight } from './venue';

/** 'targets' : gros plan televise sur la rangee de cibles du pas de tir. */
export type Focus = 'overview' | 'range' | 'track' | 'targets';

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
): CameraPreset {
  const fov = (fovDeg * Math.PI) / 180;
  const camera = new THREE.PerspectiveCamera(fovDeg, Math.max(0.2, aspect), 1, 12000);
  camera.updateProjectionMatrix();

  const box = new THREE.Box3();
  for (const p of points) box.expandByPoint(scratch.set(p[0], p[1], p[2]));
  const size = box.isEmpty() ? new THREE.Vector3(400, 0, 400) : box.getSize(new THREE.Vector3());
  const radius = Math.max(40, Math.hypot(size.x, size.z) * 0.5);

  let distance = radius / Math.max(0.15, fill * Math.tan(fov / 2) * Math.max(0.5, aspect));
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
    distance *= factor;
  }

  return { position: position.clone(), target: target.clone() };
}

/** Points d'un disque au sol : reference de cadrage pour la vue d'ensemble. */
function discPoints(center: THREE.Vector3, radius: number): Triple[] {
  const points: Triple[] = [[center.x, center.y, center.z]];
  for (let i = 0; i < 16; i++) {
    const angle = (i / 16) * Math.PI * 2;
    points.push([
      center.x + Math.cos(angle) * radius,
      center.y,
      center.z + Math.sin(angle) * radius,
    ]);
  }
  return points;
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
  const size = box.getSize(new THREE.Vector3());
  const radius = Math.max(180, Math.max(size.x, size.z) * 0.5);
  const line = geometry.shootingLines[0] ?? { stage: 0, x: 0, z: 0, facing: 0 };
  const facing = Number.isFinite(line.facing) ? line.facing : 0;
  const forward = new THREE.Vector3(Math.sin(facing), 0, Math.cos(facing));
  const right = new THREE.Vector3(Math.cos(facing), 0, -Math.sin(facing));

  // Le stade est le point de reference de la vue d'ensemble (pas le centre
  // geometrique de la boucle, qui peut etre vide sur un site reel etale).
  const stadium = geometry.stadium ?? { x: center.x, z: center.z, rangeBearing: 0 };
  const stadiumCenter = new THREE.Vector3(
    Number.isFinite(stadium.x) ? stadium.x : center.x,
    0,
    Number.isFinite(stadium.z) ? stadium.z : center.z,
  );

  // ~700 m de large : stade, tribunes, pas de tir et premiers virages lisibles
  const overviewRadius = Math.min(360, Math.max(220, radius * 0.28));
  const overviewView = forward.clone().multiplyScalar(-1).addScaledVector(right, -0.55).normalize();
  const overview: CameraPreset = framePoints(
    discPoints(stadiumCenter, overviewRadius),
    stadiumCenter,
    stadiumCenter.clone().add(new THREE.Vector3(0, 8, 0)),
    overviewView,
    OVERVIEW_PLUNGE,
    aspect,
    fovDeg,
    0.95,
    0.9,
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
  // Le sol du site n'est pas a y = 0 : sur un terrain de montagne la dalle du
  // pas de tir peut se trouver a 60 m. Les hauteurs de camera se lisent donc
  // par rapport a l'altitude reelle du stand, sinon la camera passe sous terre.
  // Chaque point lit l'altitude du terrain a SON aplomb : sur une pente, une
  // rangee de cibles a altitude constante se retrouve enterree d'un cote.
  const rowX = line.x + forward.x * (RANGE_DEPTH - 1.1);
  const rowZ = line.z + forward.z * (RANGE_DEPTH - 1.1);
  const targetRow = new THREE.Vector3(rowX, groundHeight(geometry, rowX, rowZ) + 1.1, rowZ);
  const camX = targetRow.x - forward.x * 13 + right.x * 5.5;
  const camZ = targetRow.z - forward.z * 13 + right.z * 5.5;
  const targetsPos = new THREE.Vector3(camX, groundHeight(geometry, camX, camZ) + 3.1, camZ);
  const targetsTarget = targetRow.clone();

  return {
    overview,
    range: { position: rangePos, target: rangeTarget },
    track,
    targets: { position: targetsPos, target: targetsTarget },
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

  const seek = useRef<{ pos: THREE.Vector3; tgt: THREE.Vector3 } | null>(null);

  const anim = useRef({
    active: false,
    elapsed: 0,
    fromPos: new THREE.Vector3(),
    fromTarget: new THREE.Vector3(),
    toPos: new THREE.Vector3(),
    toTarget: new THREE.Vector3(),
  });

  // Le changement de cadrage ne doit dependre QUE du cadrage demande. Quand
  // l'effet dependait aussi de `presets`, chaque rendu relancait la transition
  // depuis la position courante : la camera n'arrivait jamais a destination et
  // revenait en arriere, tiree par les controleurs d'orbite.
  const presetsRef = useRef(presets);
  presetsRef.current = presets;
  const lastFocus = useRef<Focus | null>(null);

  useEffect(() => {
    if (lastFocus.current === focus) return;
    lastFocus.current = focus;
    const preset = presetsRef.current[focus];
    const state = anim.current;
    // depart = position courante : la transition part toujours d'ou on est
    state.fromPos.copy(camera.position);
    state.fromTarget.copy(controls ? controls.target : preset.target);
    const override = cameraOverride();
    if (override) {
      const { az, el, dist } = override;
      const horizontal = dist * Math.cos(el);
      state.toPos.set(
        preset.target.x + horizontal * Math.sin(az),
        preset.target.y + dist * Math.sin(el),
        preset.target.z + horizontal * Math.cos(az),
      );
    } else {
      state.toPos.copy(preset.position);
    }
    state.toTarget.copy(preset.target);
    state.elapsed = 0;
    state.active = false;
    // La visee est posee ici puis suivie image par image dans `useFrame` : une
    // transition pilotee par un effet React repartait a chaque rendu et la
    // camera n'atteignait jamais son cadrage. Une cible stable, visee par
    // amortissement, converge toujours.
    // Coupe franche, comme un changement de camera a la television. Une
    // transition lissee dependait du nombre d'images affichees : sur une scene
    // lourde a quelques images par seconde, la camera mettait plusieurs
    // secondes a arriver, voire n'arrivait jamais avant le rendu suivant.
    camera.position.copy(state.toPos);
    if (controls) {
      controls.target.copy(state.toTarget);
      controls.update();
    }
    camera.lookAt(state.toTarget);
    seek.current = null;
  }, [focus, camera, controls]);

  useFrame(() => {
    if (!controls) return;


    // camera libre : on la garde au-dessus du sol
    camera.position.y = Math.max(camera.position.y, 4);
  });

  return (
    <OrbitControls
      makeDefault
      enableDamping
      dampingFactor={0.08}
      enablePan
      screenSpacePanning={false}
      minDistance={8}
      maxDistance={4200}
      maxPolarAngle={Math.PI / 2 - 0.045}
      minPolarAngle={0.12}
      onStart={() => {
        anim.current.active = false;
      }}
    />
  );
}
