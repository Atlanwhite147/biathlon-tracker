/**
 * Tribunes : gradins simples (marches instanciees) et foule en points
 * instancies qui vibrent legerement. La densite suit profile.crowd.
 *
 * Contrat des gradins (`grandstands`) : le groupe est pose a [x, terrain, z]
 * avec rotation=[0, rotation, 0]. Dans ce repere local, la rangee la plus basse
 * est du cote +Z et la structure monte vers -Z : le public regarde donc vers
 * +Z, c'est a dire vers le pas de tir.
 */

import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { VenueGeometry, VenuePalette } from '../data/types';
import { makeRng } from './noise';
import { groundHeight } from './venue';

interface Step {
  x: number;
  y: number;
  z: number;
  yaw: number;
  width: number;
  height: number;
  depth: number;
}

interface Spectator {
  x: number;
  y: number;
  z: number;
  yaw: number;
  color: THREE.Color;
  phase: number;
}

interface Banner {
  x: number;
  y: number;
  z: number;
  yaw: number;
  width: number;
  height: number;
}

interface StandData {
  steps: Step[];
  crowd: Spectator[];
  banners: Banner[];
}

const FAN_COLORS = ['#e2403c', '#f2c800', '#1b3f8f', '#f5f8fc', '#d7e2ee', '#2f9e5b', '#f08a24', '#8e44ad', '#16222e'];

function buildStands(geometry: VenueGeometry, palette: VenuePalette): StandData {
  const stands = geometry.grandstands;
  const rng = makeRng((geometry.profile.seed ^ 0x2b7e1516) >>> 0);
  const crowdFactor = Math.max(0, Math.min(1, geometry.profile.crowd));
  const steps: Step[] = [];
  const crowd: Spectator[] = [];
  const banners: Banner[] = [];
  const fanColors = FAN_COLORS.map((value) => new THREE.Color(value));
  if (palette.accent) fanColors.push(new THREE.Color(palette.accent));

  for (const stand of stands) {
    const yaw = stand.rotation;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const rows = Math.max(4, Math.min(9, Math.round(stand.height / 1.15)));
    const riser = stand.height / rows;
    const tread = stand.depth / rows;

    const local = (lx: number, lz: number): [number, number] => [
      stand.x + lx * cos + lz * sin,
      stand.z - lx * sin + lz * cos,
    ];

    // Le terrain n'est pas un plan : on releve le sol sous toute l'emprise. La
    // structure se cale sur le point le plus haut, donc la neige ne traverse
    // aucune marche, et le soubassement descend sous le point le plus bas,
    // donc il ne reste aucun jour meme en devers.
    const halfWidth = stand.width / 2;
    const halfDepth = stand.depth / 2;
    let deck = -Infinity;
    let deepest = Infinity;
    for (const fx of [-1, -0.5, 0, 0.5, 1]) {
      for (const fz of [-1, 0, 1]) {
        const [px, pz] = local(fx * halfWidth, fz * halfDepth);
        const height = groundHeight(geometry, px, pz);
        if (height > deck) deck = height;
        if (height < deepest) deepest = height;
      }
    }

    // socle enterre : evite tout jour avec un terrain legerement bossele
    {
      const [px, pz] = local(0, 0);
      const bottom = Math.min(deepest - 2, deck - 4.7);
      steps.push({
        x: px,
        y: (deck + 0.3 + bottom) / 2,
        z: pz,
        yaw,
        width: stand.width + 1.2,
        height: deck + 0.3 - bottom,
        depth: stand.depth + 1.2,
      });
    }

    for (let row = 0; row < rows; row++) {
      const lz = stand.depth / 2 - tread * (row + 0.5);
      const [px, pz] = local(0, lz);
      steps.push({
        x: px,
        y: deck + riser * (row + 0.5),
        z: pz,
        yaw,
        width: stand.width,
        height: riser,
        depth: tread,
      });
    }

    // mur arriere
    {
      const [px, pz] = local(0, -stand.depth / 2 - 0.3);
      const top = deck + stand.height + 1.2;
      const bottom = Math.min(deepest - 0.8, deck - 0.4);
      steps.push({
        x: px,
        y: (top + bottom) / 2,
        z: pz,
        yaw,
        width: stand.width,
        height: top - bottom,
        depth: 0.7,
      });
    }

    // joues laterales
    for (const side of [-1, 1]) {
      const [px, pz] = local(side * (stand.width / 2 - 0.35), 0);
      const top = deck + stand.height * 0.95 + 0.45;
      const bottom = Math.min(deepest - 0.8, deck - 0.45);
      steps.push({
        x: px,
        y: (top + bottom) / 2,
        z: pz,
        yaw,
        width: 0.7,
        height: top - bottom,
        depth: stand.depth,
      });
    }

    // bannieres aux couleurs du site sur le mur arriere
    for (const side of [-1, 1]) {
      const [px, pz] = local(side * stand.width * 0.22, -stand.depth / 2 + 0.05);
      banners.push({
        x: px,
        y: deck + stand.height * 0.72,
        z: pz,
        yaw,
        width: stand.width * 0.3,
        height: 1.5,
      });
    }

    // foule assise sur les gradins
    const seats = Math.round(stand.width * rows * 0.78 * (0.35 + crowdFactor * 0.85));
    for (let i = 0; i < seats; i++) {
      const row = Math.floor(rng.next() * rows);
      const lx = (rng.next() - 0.5) * (stand.width - 1.6);
      const lz = stand.depth / 2 - tread * (row + 0.5) + (rng.next() - 0.5) * tread * 0.4;
      const [px, pz] = local(lx, lz);
      crowd.push({
        x: px,
        y: deck + riser * (row + 1) + 0.3,
        z: pz,
        yaw,
        color: fanColors[Math.floor(rng.next() * fanColors.length)],
        phase: rng.next() * Math.PI * 2,
      });
    }
  }

  return { steps, crowd, banners };
}

interface Props {
  geometry: VenueGeometry;
  palette: VenuePalette;
}

const stepMatrix = new THREE.Matrix4();
const stepQuat = new THREE.Quaternion();
const stepPos = new THREE.Vector3();
const stepScale = new THREE.Vector3();
const Y_AXIS = new THREE.Vector3(0, 1, 0);

export default function VenueStands({ geometry, palette }: Props) {
  const data = useMemo(
    () => buildStands(geometry, palette),
    // la palette ne sert qu'a ajouter une couleur de foule
    [geometry, palette],
  );
  const stepRef = useRef<THREE.InstancedMesh>(null);
  const crowdRef = useRef<THREE.InstancedMesh>(null);
  const bannerRef = useRef<THREE.InstancedMesh>(null);
  const bases = useMemo(() => {
    const count = data.crowd.length;
    const array = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const person = data.crowd[i];
      array[i * 4] = person.x;
      array[i * 4 + 1] = person.y;
      array[i * 4 + 2] = person.z;
      array[i * 4 + 3] = person.phase;
    }
    return array;
  }, [data]);

  useLayoutEffect(() => {
    const steps = stepRef.current;
    const crowd = crowdRef.current;
    if (steps) {
      for (let i = 0; i < data.steps.length; i++) {
        const step = data.steps[i];
        stepQuat.setFromAxisAngle(Y_AXIS, step.yaw);
        stepPos.set(step.x, step.y, step.z);
        stepScale.set(step.width, step.height, step.depth);
        stepMatrix.compose(stepPos, stepQuat, stepScale);
        steps.setMatrixAt(i, stepMatrix);
      }
      steps.instanceMatrix.needsUpdate = true;
      steps.count = data.steps.length;
      steps.computeBoundingSphere();
    }
    if (crowd) {
      const matrix = new THREE.Matrix4();
      for (let i = 0; i < data.crowd.length; i++) {
        const person = data.crowd[i];
        stepQuat.setFromAxisAngle(Y_AXIS, person.yaw);
        stepPos.set(person.x, person.y, person.z);
        stepScale.set(1, 1, 1);
        matrix.compose(stepPos, stepQuat, stepScale);
        crowd.setMatrixAt(i, matrix);
        crowd.setColorAt(i, person.color);
      }
      crowd.instanceMatrix.needsUpdate = true;
      if (crowd.instanceColor) crowd.instanceColor.needsUpdate = true;
      crowd.count = data.crowd.length;
      crowd.computeBoundingSphere();
    }
    const banners = bannerRef.current;
    if (banners) {
      for (let i = 0; i < data.banners.length; i++) {
        const banner = data.banners[i];
        stepQuat.setFromAxisAngle(Y_AXIS, banner.yaw);
        stepPos.set(banner.x, banner.y, banner.z);
        stepScale.set(banner.width, banner.height, 1);
        stepMatrix.compose(stepPos, stepQuat, stepScale);
        banners.setMatrixAt(i, stepMatrix);
      }
      banners.instanceMatrix.needsUpdate = true;
      banners.count = data.banners.length;
      banners.computeBoundingSphere();
    }
  }, [data]);

  useFrame((state) => {
    const crowd = crowdRef.current;
    if (!crowd || data.crowd.length === 0) return;
    const array = crowd.instanceMatrix.array as Float32Array;
    const time = state.clock.elapsedTime;
    for (let i = 0; i < data.crowd.length; i++) {
      array[i * 16 + 13] = bases[i * 4 + 1] + Math.sin(time * 2.1 + bases[i * 4 + 3]) * 0.055;
    }
    crowd.instanceMatrix.needsUpdate = true;
  });

  const stepCount = Math.max(1, data.steps.length);
  const crowdCount = Math.max(1, data.crowd.length);
  const bannerCount = Math.max(1, data.banners.length);

  return (
    <group visible={data.steps.length > 0}>
      <instancedMesh ref={stepRef} args={[undefined, undefined, stepCount]} receiveShadow castShadow frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#c6d1dc" roughness={0.9} metalness={0.02} />
      </instancedMesh>
      <instancedMesh ref={crowdRef} args={[undefined, undefined, crowdCount]} frustumCulled={false}>
        <boxGeometry args={[0.44, 0.74, 0.34]} />
        <meshStandardMaterial color="#ffffff" roughness={0.8} metalness={0} />
      </instancedMesh>
      <instancedMesh
        ref={bannerRef}
        args={[undefined, undefined, bannerCount]}
        visible={data.banners.length > 0}
        frustumCulled={false}
      >
        <boxGeometry args={[1, 1, 0.14]} />
        <meshStandardMaterial color={palette.accent} roughness={0.7} metalness={0.05} />
      </instancedMesh>
    </group>
  );
}
