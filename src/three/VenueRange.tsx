/**
 * Pas de tir : ligne de tir, cinq couloirs, cibles qui basculent au blanc
 * quand elles sont touchees (rouge sur un tir manque), mur de balles et
 * banniere du site.
 *
 * Les cibles sont un seul InstancedMesh : les couleurs et l'echelle de chaque
 * cible sont pilotees par les tirs deja enregistres dans AthleteState.
 */

import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { AthleteState, VenueGeometry, VenuePalette } from '../data/types';
import { LANE_SPACING, RANGE_DEPTH, SHOOTING_LANES, groundHeight } from './venue';
import { laneForAthlete } from './venueMotion';
import { labelTexture } from './venueKit';

const TARGETS_PER_LANE = 5;
const TARGET_SPACING = 1.15;
const TARGET_Y = 1.08;

type TargetState = 0 | 1 | 2; // 0 = noir, 1 = touche, 2 = manque

const TARGET_COUNT = SHOOTING_LANES * TARGETS_PER_LANE;

/** Etat des cibles deduit des tirs deja enregistres, couloir par couloir. */
function computeTargets(athletes: AthleteState[]): TargetState[] {
  const stages = new Array<number>(SHOOTING_LANES).fill(-1);
  const shotsPerLane: boolean[][] = Array.from({ length: SHOOTING_LANES }, () => []);
  if (!Array.isArray(athletes)) return new Array<TargetState>(TARGET_COUNT).fill(0);

  for (const athlete of athletes) {
    if (!athlete || !Array.isArray(athlete.shooting) || athlete.shooting.length === 0) continue;
    const lane = laneForAthlete(athlete.ibuId);
    let entry = athlete.shooting[athlete.shooting.length - 1];
    if (athlete.phase === 'shooting' && athlete.shootingStage !== null) {
      const current = athlete.shooting.find((s) => s.stage === athlete.shootingStage);
      if (current) entry = current;
    }
    if (!entry || !Array.isArray(entry.shots)) continue;
    if (entry.stage >= stages[lane]) {
      stages[lane] = entry.stage;
      shotsPerLane[lane] = entry.shots;
    }
  }

  const result = new Array<TargetState>(TARGET_COUNT).fill(0);
  for (let lane = 0; lane < SHOOTING_LANES; lane++) {
    const shots = shotsPerLane[lane];
    for (let k = 0; k < TARGETS_PER_LANE; k++) {
      const hit = shots[k];
      result[lane * TARGETS_PER_LANE + k] = hit === undefined ? 0 : hit ? 1 : 2;
    }
  }
  return result;
}

const black = new THREE.Color('#101418');
const white = new THREE.Color('#f3f8ff');
const red = new THREE.Color('#d93a2b');
const scratchColor = new THREE.Color();
const scratchMatrix = new THREE.Matrix4();
const scratchQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
const scratchPos = new THREE.Vector3();
const scratchScale = new THREE.Vector3();
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const flipQuat = new THREE.Quaternion();
/** Demi-largeur du pas de tir, pour le sol et les barrieres. */
const RANGE_HALF = 17;
interface Props {
  geometry: VenueGeometry;
  palette: VenuePalette;
  athletes: AthleteState[];
}

export default function VenueRange({ geometry, palette, athletes }: Props) {
  const line = geometry.shootingLines[0] ?? { stage: 0, x: 0, z: 0, facing: 0 };
  const states = useMemo(() => computeTargets(athletes), [athletes]);
  const discs = useRef<THREE.InstancedMesh>(null);
  const frames = useRef<THREE.InstancedMesh>(null);

  const previous = useRef<TargetState[]>(new Array<TargetState>(TARGET_COUNT).fill(0));
  const flash = useRef<Float32Array>(new Float32Array(TARGET_COUNT));
  const flip = useRef<Float32Array>(new Float32Array(TARGET_COUNT).fill(1));
  const basePositions = useMemo(() => {
    const list: Array<[number, number, number]> = [];
    for (let lane = 0; lane < SHOOTING_LANES; lane++) {
      const laneX = (lane - (SHOOTING_LANES - 1) / 2) * LANE_SPACING;
      for (let k = 0; k < TARGETS_PER_LANE; k++) {
        list.push([laneX + (k - (TARGETS_PER_LANE - 1) / 2) * TARGET_SPACING, TARGET_Y, RANGE_DEPTH - 1.1]);
      }
    }
    return list;
  }, []);

  const banner = useMemo(
    () =>
      labelTexture({
        title: geometry.profile.name || 'Biathlon',
        subtitle: `Pas de tir · ${SHOOTING_LANES} couloirs`,
        background: '#0b1622',
        foreground: '#f6faff',
        accent: palette.accent,
        width: 1024,
        height: 160,
      }),
    [geometry.profile.name, palette.accent],
  );

  useLayoutEffect(() => {
    const discMesh = discs.current;
    const frameMesh = frames.current;
    if (!discMesh || !frameMesh) return;
    for (let i = 0; i < TARGET_COUNT; i++) {
      const [x, y, z] = basePositions[i];
      scratchPos.set(x, y, z);
      scratchScale.set(1, 1, 1);
      scratchMatrix.compose(scratchPos, scratchQuat, scratchScale);
      discMesh.setMatrixAt(i, scratchMatrix);
      discMesh.setColorAt(i, black);
      scratchPos.set(x, y, z - 0.22);
      scratchScale.set(1, 1, 1);
      scratchMatrix.compose(scratchPos, scratchQuat, scratchScale);
      frameMesh.setMatrixAt(i, scratchMatrix);
    }
    discMesh.instanceMatrix.needsUpdate = true;
    if (discMesh.instanceColor) discMesh.instanceColor.needsUpdate = true;
    frameMesh.instanceMatrix.needsUpdate = true;
    discMesh.computeBoundingSphere();
    frameMesh.computeBoundingSphere();
    flip.current.fill(1);
    flash.current.fill(0);
  }, [basePositions]);

  useFrame((_, delta) => {
    const discMesh = discs.current;
    if (!discMesh) return;
    const step = Math.min(delta, 0.1);
    const prev = previous.current;
    const flashes = flash.current;
    const flips = flip.current;

    for (let i = 0; i < TARGET_COUNT; i++) {
      const state = states[i];
      if (state !== prev[i]) {
        prev[i] = state;
        if (state !== 0) {
          flashes[i] = 1;
          flips[i] = 0;
        }
      }
      if (flashes[i] > 0) flashes[i] = Math.max(0, flashes[i] - step * 1.9);
      if (flips[i] < 1) flips[i] = Math.min(1, flips[i] + step * 3.4);

      const source = state === 1 ? white : state === 2 ? red : black;
      const boost = 1 + flashes[i] * 0.9;
      scratchColor.setRGB(source.r * boost, source.g * boost, source.b * boost);
      discMesh.setColorAt(i, scratchColor);

      // basculement de la cible (rotation autour de son axe horizontal)
      const [x, y, z] = basePositions[i];
      const angle = flips[i] * Math.PI;
      flipQuat.setFromAxisAngle(AXIS_X, angle);
      scratchQuat.multiply(flipQuat);
      scratchPos.set(x, y, z);
      scratchScale.setScalar(1 + flashes[i] * 0.24);
      scratchMatrix.compose(scratchPos, scratchQuat, scratchScale);
      discMesh.setMatrixAt(i, scratchMatrix);
      scratchQuat.setFromAxisAngle(AXIS_Y, Math.PI);
    }
    discMesh.instanceMatrix.needsUpdate = true;
    if (discMesh.instanceColor) discMesh.instanceColor.needsUpdate = true;
  });

  const laneCenters = Array.from({ length: SHOOTING_LANES }, (_, lane) =>
    (lane - (SHOOTING_LANES - 1) / 2) * LANE_SPACING,
  );

  // Le pas de tir doit etre pose a la hauteur du terrain a cet endroit : a
  // y = 0 sur un site de montagne, la plateforme traversait la pente.
  const rangeY = groundHeight(geometry, line.x, line.z);

  // Le sol du stand n'est pas un plan : sur une pente, un plan de 60 m coupe
  // le terrain a l'amont et flotte a l'aval. On echantillonne le terrain sur
  // une grille, comme le ruban de piste.
  const floorGeometry = useMemo(() => {
    const width = RANGE_HALF * 2;
    const depth = RANGE_DEPTH + 14;
    const geo = new THREE.PlaneGeometry(width, depth, 30, 18);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, RANGE_DEPTH / 2);
    const position = geo.attributes.position as THREE.BufferAttribute;
    const cos = Math.cos(line.facing);
    const sin = Math.sin(line.facing);
    const cols = 30 + 1;
    const rows = 18 + 1;
    for (let i = 0; i < position.count; i += 1) {
      const lx = position.getX(i);
      const lz = position.getZ(i);
      const wx = line.x + lx * cos + lz * sin;
      const wz = line.z - lx * sin + lz * cos;
      // Le pourtour est pose EXACTEMENT sur le terrain : la dalle se fond dans
      // la neige au lieu de former une marche tout autour. Seul l'interieur
      // est legerement sureleve pour rester au-dessus des facettes.
      const col = i % cols;
      const row = Math.floor(i / cols);
      const border = col === 0 || row === 0 || col === cols - 1 || row === rows - 1;
      position.setY(i, groundHeight(geometry, wx, wz) - rangeY + (border ? 0.02 : 0.14));
    }
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  }, [geometry, line.x, line.z, line.facing, rangeY]);

  return (
    <group position={[line.x, rangeY, line.z]} rotation={[0, line.facing, 0]}>
      {/* sol damassee du pas de tir */}
      <mesh geometry={floorGeometry} receiveShadow>
        <meshStandardMaterial
          color={palette.snow}
          roughness={0.88}
          metalness={0}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-2}
        />
      </mesh>

      {/* ligne de tir */}
      <mesh position={[0, 0.36, 0.35]} receiveShadow>
        <boxGeometry args={[RANGE_HALF * 2 - 2, 0.08, 0.7]} />
        <meshStandardMaterial color="#20303f" roughness={0.75} />
      </mesh>

      {/* tapis de tir */}
      {laneCenters.map((x) => (
        <mesh key={`mat-${x}`} position={[x, 0.32, -1.05]} receiveShadow>
          <boxGeometry args={[LANE_SPACING - 0.5, 0.06, 2.1]} />
          <meshStandardMaterial color="#16222e" roughness={0.85} />
        </mesh>
      ))}

      {/* separations de couloir */}
      {Array.from({ length: SHOOTING_LANES + 1 }, (_, i) => {
        const x = (i - SHOOTING_LANES / 2) * LANE_SPACING;
        return (
          <mesh key={`sep-${i}`} position={[x, 0.3, RANGE_DEPTH / 2]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[0.12, RANGE_DEPTH - 2]} />
            <meshStandardMaterial color="#2b3d4f" roughness={0.8} />
          </mesh>
        );
      })}

      {/* cibles */}
      <instancedMesh ref={discs} args={[undefined, undefined, TARGET_COUNT]} frustumCulled={false} castShadow>
        <circleGeometry args={[0.44, 16]} />
        <meshStandardMaterial color="#ffffff" roughness={0.55} metalness={0.05} side={THREE.DoubleSide} />
      </instancedMesh>
      <instancedMesh ref={frames} args={[undefined, undefined, TARGET_COUNT]} frustumCulled={false}>
        <boxGeometry args={[1.05, 1.25, 0.16]} />
        <meshStandardMaterial color="#2a3744" roughness={0.7} metalness={0.25} />
      </instancedMesh>

      {/* mur de balles */}
      <mesh position={[0, 2.1, RANGE_DEPTH + 3.4]} castShadow receiveShadow>
        <boxGeometry args={[RANGE_HALF * 2 - 1, 4.4, 3.6]} />
        <meshStandardMaterial color="#3f3a34" roughness={0.98} metalness={0} />
      </mesh>
      <mesh position={[0, 4.35, RANGE_DEPTH + 3.4]}>
        <boxGeometry args={[RANGE_HALF * 2 - 0.6, 0.45, 3.8]} />
        <meshStandardMaterial color={palette.snow} roughness={0.9} />
      </mesh>

      {/* banniere du site */}
      <mesh position={[0, 7.6, RANGE_DEPTH + 5]} castShadow>
        <boxGeometry args={[28, 3.9, 0.3]} />
        <meshStandardMaterial color="#0b1622" roughness={0.7} metalness={0.1} />
      </mesh>
      <mesh position={[0, 7.6, RANGE_DEPTH + 4.82]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[27.4, 3.4]} />
        <meshStandardMaterial
          map={banner ?? undefined}
          color={banner ? '#ffffff' : palette.accent}
          roughness={0.65}
          side={THREE.FrontSide}
        />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={`post-${side}`} position={[side * 12.4, 3.8, RANGE_DEPTH + 5]} castShadow>
          <cylinderGeometry args={[0.14, 0.18, 7.6, 8, 1]} />
          <meshStandardMaterial color="#c9d6e4" roughness={0.5} metalness={0.3} />
        </mesh>
      ))}
    </group>
  );
}
