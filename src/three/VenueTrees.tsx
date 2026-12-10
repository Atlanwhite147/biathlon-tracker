/**
 * Vegetation : sapins instancies (tronc + houppier + calotte de neige).
 *
 * Distribution deterministe sur une grille bruitee : plus dense loin de la
 * piste et du stade, clairsemee vers l'horizon, absente au-dessus de la limite
 * des arbres et sur les pentes trop raides.
 */

import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { VenueGeometry, VenuePalette } from '../data/types';
import { fbm2D, makeRng, smoothstep } from './noise';
import { DEG } from './venueKit';
import { distanceToTrack, groundHeight, RANGE_DEPTH, RANGE_HALF_WIDTH, treeLineFor } from './venue';

interface Tree {
  x: number;
  y: number;
  z: number;
  yaw: number;
  radius: number;
  height: number;
  shade: number;
  /** 0, 1, 2 : trois verts de sapin */
  variant: number;
  /** distance au centre du site, pour la perspective aerienne */
  distance: number;
}

const TREE_TARGET: Record<string, number> = {
  alpine: 1050,
  forest: 1400,
  nordic: 1200,
  plateau: 700,
};

function buildTrees(geometry: VenueGeometry): Tree[] {
  const profile = geometry.profile;
  const rng = makeRng((profile.seed ^ 0x7f4a7c15) >>> 0);
  // Densite proportionnelle a la surface : un site reel couvre 2 600 x 2 600 m,
  // soit 3,4 fois la surface du site procedural de reference (1 400 m).
  const worldScale = geometry.heightfield.size / 1400;
  const target = Math.min(4200, Math.round((TREE_TARGET[profile.terrain] ?? 1000) * worldScale * worldScale));
  const treeLine = treeLineFor(profile);
  const half = geometry.heightfield.size / 2 - 60;
  const cells = Math.min(64, Math.round(46 * worldScale));
  const cellSize = (half * 2) / cells;
  const theta = Math.PI - profile.rangeBearing * DEG;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const trees: Tree[] = [];

  for (let cj = 0; cj < cells && trees.length < target; cj++) {
    for (let ci = 0; ci < cells && trees.length < target; ci++) {
      const x = -half + (ci + 0.05 + rng.next() * 0.9) * cellSize;
      const z = -half + (cj + 0.05 + rng.next() * 0.9) * cellSize;

      // repere "stade" : on degage completement l'aire de competition
      const lx = x * cos - z * sin;
      const lz = x * sin + z * cos;
      if (Math.abs(lx) < 150 && lz > -125 && lz < 70) continue;

      // Le pas de tir est desormais pose sur la piste, avec son propre cap :
      // le degagement ci-dessus ne le couvre plus. On ecarte les arbres de
      // l'emprise reelle du stand, gradins et batiments compris.
      const line = geometry.shootingLines[0];
      if (line) {
        const lc = Math.cos(line.facing);
        const ls = Math.sin(line.facing);
        const dx = x - line.x;
        const dz = z - line.z;
        const rx = dx * lc - dz * ls;
        const rz = dx * ls + dz * lc;
        if (Math.abs(rx) < RANGE_HALF_WIDTH + 16 && rz > -26 && rz < RANGE_DEPTH + 24) continue;
      }
      let inStand = false;
      for (const stand of geometry.grandstands) {
        const sc = Math.cos(stand.rotation);
        const ss = Math.sin(stand.rotation);
        const sdx = x - stand.x;
        const sdz = z - stand.z;
        const sx = sdx * sc - sdz * ss;
        const sz = sdx * ss + sdz * sc;
        if (Math.abs(sx) < stand.width / 2 + 9 && Math.abs(sz) < stand.depth / 2 + 9) {
          inStand = true;
          break;
        }
      }
      if (inStand) continue;

      const radius = Math.sqrt(x * x + z * z);
      // clairsemage progressif vers l'horizon
      const keep = 1 - smoothstep(430 * worldScale, 700 * worldScale, radius) * 0.72;
      if (rng.next() > keep) continue;

      // taches de foret : quelques clairieres naturelles
      const patch = fbm2D(x * 0.004, z * 0.004, profile.seed + 55, 3);
      if (patch < -0.35 && rng.next() > 0.35) continue;

      const y = groundHeight(geometry, x, z);
      if (y > treeLine) continue;
      if (distanceToTrack(geometry, x, z) < 17) continue;

      const eps = 7;
      const dx = groundHeight(geometry, x + eps, z) - groundHeight(geometry, x - eps, z);
      const dz = groundHeight(geometry, x, z + eps) - groundHeight(geometry, x, z - eps);
      const slope = Math.sqrt(dx * dx + dz * dz) / (2 * eps);
      if (slope > 0.95) continue;

      const scale = 0.85 + rng.next() * 0.55;
      trees.push({
        x,
        y: y - 1.1,
        z,
        yaw: rng.next() * Math.PI * 2,
        radius: scale,
        height: (6 + rng.next() * 9) * (profile.terrain === 'alpine' ? 1.15 : 1),
        shade: 0.78 + rng.next() * 0.44,
        variant: rng.int(3),
        distance: radius,
      });
    }
  }
  return trees;
}

interface Props {
  geometry: VenueGeometry;
  palette: VenuePalette;
}

const matrix = new THREE.Matrix4();
const quaternion = new THREE.Quaternion();
const position = new THREE.Vector3();
const scale = new THREE.Vector3();
const axis = new THREE.Vector3(0, 1, 0);
const color = new THREE.Color();

export default function VenueTrees({ geometry, palette }: Props) {
  const trees = useMemo(() => buildTrees(geometry), [geometry]);
  const trunks = useRef<THREE.InstancedMesh>(null);
  const canopies = useRef<THREE.InstancedMesh>(null);
  const caps = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const count = trees.length;
    const trunkMesh = trunks.current;
    const canopyMesh = canopies.current;
    const capMesh = caps.current;
    if (!trunkMesh || !canopyMesh || !capMesh || count === 0) return;

    const trunkColor = new THREE.Color('#3a2d22');
    const baseGreen = new THREE.Color(palette.tree).multiplyScalar(1.3);
    const greens = [
      baseGreen.clone(),
      baseGreen.clone().offsetHSL(-0.02, 0.08, 0.05),
      baseGreen.clone().offsetHSL(0.03, -0.05, -0.03),
    ];
    const haze = new THREE.Color(palette.skyBottom);
    const capColor = new THREE.Color('#f2f8ff');

    for (let i = 0; i < count; i++) {
      const tree = trees[i];
      const trunkHeight = 1.1 + tree.height * 0.06;
      // couronne proportionnee a la hauteur : un sapin n'est pas un baton
      const crown = tree.height * (0.2 + tree.radius * 0.045);
      quaternion.setFromAxisAngle(axis, tree.yaw);

      // tronc
      position.set(tree.x, tree.y + trunkHeight * 0.5, tree.z);
      scale.set(1, trunkHeight, 1);
      matrix.compose(position, quaternion, scale);
      trunkMesh.setMatrixAt(i, matrix);
      trunkMesh.setColorAt(i, trunkColor);

      // houppier : cone pose sur le tronc
      position.set(tree.x, tree.y + trunkHeight + tree.height * 0.5, tree.z);
      scale.set(crown, tree.height, crown);
      matrix.compose(position, quaternion, scale);
      canopyMesh.setMatrixAt(i, matrix);
      color.copy(greens[tree.variant]).multiplyScalar(tree.shade);
      // perspective aerienne : les sapins lointains se fondent dans la brume
      color.lerp(haze, smoothstep(420, 820, tree.distance) * 0.55);
      canopyMesh.setColorAt(i, color);

      // calotte de neige sur le tiers superieur
      position.set(tree.x, tree.y + trunkHeight + tree.height * 0.78, tree.z);
      scale.set(crown * 0.64, tree.height * 0.46, crown * 0.64);
      matrix.compose(position, quaternion, scale);
      capMesh.setMatrixAt(i, matrix);
      color.copy(capColor).multiplyScalar(0.9 + (tree.shade - 0.78) * 0.35);
      capMesh.setColorAt(i, color);
    }

    trunkMesh.instanceMatrix.needsUpdate = true;
    canopyMesh.instanceMatrix.needsUpdate = true;
    capMesh.instanceMatrix.needsUpdate = true;
    if (trunkMesh.instanceColor) trunkMesh.instanceColor.needsUpdate = true;
    if (canopyMesh.instanceColor) canopyMesh.instanceColor.needsUpdate = true;
    if (capMesh.instanceColor) capMesh.instanceColor.needsUpdate = true;
    trunkMesh.computeBoundingSphere();
    canopyMesh.computeBoundingSphere();
    capMesh.computeBoundingSphere();
  }, [trees, palette.tree]);

  const count = Math.max(1, trees.length);
  const visible = trees.length > 0;

  return (
    <group visible={visible}>
      <instancedMesh ref={trunks} args={[undefined, undefined, count]} castShadow frustumCulled={false}>
        <cylinderGeometry args={[0.13, 0.19, 1, 5, 1]} />
        <meshStandardMaterial color="#ffffff" roughness={0.95} metalness={0} />
      </instancedMesh>
      <instancedMesh ref={canopies} args={[undefined, undefined, count]} castShadow frustumCulled={false}>
        <coneGeometry args={[1, 1, 7, 1]} />
        <meshStandardMaterial color="#ffffff" roughness={0.88} metalness={0} flatShading />
      </instancedMesh>
      <instancedMesh ref={caps} args={[undefined, undefined, count]} frustumCulled={false}>
        <coneGeometry args={[1, 1, 7, 1]} />
        <meshStandardMaterial color="#ffffff" roughness={0.7} metalness={0} flatShading />
      </instancedMesh>
    </group>
  );
}
