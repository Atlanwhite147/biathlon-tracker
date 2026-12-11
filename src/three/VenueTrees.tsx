/**
 * Vegetation : sapins instancies.
 *
 * Trois silhouettes distinctes (epicea elance a trois etages, sapin large a
 * deux etages, jeune resineux etroit), avec un chapeau de neige sur le haut de
 * chaque etage. Taille, teinte et inclinaison varient ; la densite et la
 * hauteur diminuent a l'approche de la limite des arbres.
 *
 * Distribution deterministe sur une grille bruitee : plus dense loin de la
 * piste et du stade, clairsemee vers l'horizon, absente sur les pentes trop
 * raides.
 */

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { VenueGeometry, VenuePalette } from '../data/types';
import { fbm2D, makeRng, smoothstep } from './noise';
import { DEG } from './venueKit';
import { distanceToTrack, groundHeight, RANGE_DEPTH, RANGE_HALF_WIDTH, treeLineFor } from './venue';

interface Tree {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** largeur de la couronne, en metres */
  radius: number;
  height: number;
  shade: number;
  /** 0, 1, 2 : trois silhouettes de sapin */
  variant: number;
  /** altitude relative a la limite des arbres, 0 = bas, 1 = limite */
  altitude: number;
  /** distance au centre du site, pour la perspective aerienne */
  distance: number;
}

const TREE_TARGET: Record<string, number> = {
  alpine: 1400,
  forest: 1900,
  nordic: 1600,
  plateau: 900,
};

interface Tier {
  /** base de l'etage, en fraction de la hauteur de l'arbre */
  y: number;
  /** hauteur de l'etage */
  h: number;
  /** rayon a la base, en fraction de la couronne */
  r: number;
}

interface Variant {
  tiers: Tier[];
  segments: number;
  /** teinte de base, melangee ensuite avec la palette du site */
  tint: string;
  /** largeur de couronne rapportee a la hauteur */
  crownRatio: number;
}

const VARIANTS: Variant[] = [
  // epicea elance, trois etages bien marques
  {
    tiers: [
      { y: 0, h: 0.54, r: 0.98 },
      { y: 0.31, h: 0.47, r: 0.7 },
      { y: 0.6, h: 0.4, r: 0.43 },
    ],
    segments: 8,
    tint: '#1d3529',
    crownRatio: 0.255,
  },
  // sapin large, deux etages epais
  {
    tiers: [
      { y: 0, h: 0.68, r: 1.0 },
      { y: 0.44, h: 0.56, r: 0.63 },
    ],
    segments: 9,
    tint: '#254236',
    crownRatio: 0.33,
  },
  // jeune resineux etroit, presque un fuseau
  {
    tiers: [
      { y: 0, h: 0.74, r: 0.66 },
      { y: 0.46, h: 0.54, r: 0.38 },
    ],
    segments: 7,
    tint: '#2f4f3d',
    crownRatio: 0.17,
  },
];

function coneAt(radius: number, height: number, baseY: number, segments: number): THREE.BufferGeometry {
  // cone ouvert : la base n'est jamais vue, autant economiser des triangles
  const geometry = new THREE.ConeGeometry(radius, height, segments, 1, true);
  geometry.translate(0, baseY + height * 0.5, 0);
  return geometry;
}

/** Couronne d'un variant : les etages verts deja soudes. */
function buildCanopy(variant: Variant): THREE.BufferGeometry {
  const parts = variant.tiers.map((tier) => coneAt(tier.r, tier.h, tier.y, variant.segments));
  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  if (!merged) throw new Error('fusion de couronne impossible');
  return merged;
}

/**
 * Neige : le haut de chaque etage, reproduit a l'identique et legerement
 * grossi pour couvrir le vert sans clignotement (z-fighting).
 */
function buildSnow(variant: Variant): THREE.BufferGeometry {
  const parts = variant.tiers.map((tier) => {
    // 0,52 de l'etage couvert : les sapins portes par la foret se lisent comme
    // des arbres enneiges et non comme une masse sombre, sans sommet supp.
    const cover = 0.52; // part haute de l'etage couverte
    const radius = tier.r * cover * 1.035;
    const height = tier.h * cover * 1.02;
    const baseY = tier.y + tier.h * (1 - cover);
    return coneAt(radius, height, baseY, variant.segments);
  });
  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  if (!merged) throw new Error('fusion de neige impossible');
  return merged;
}

function buildTrees(geometry: VenueGeometry): Tree[] {
  const profile = geometry.profile;
  const rng = makeRng((profile.seed ^ 0x7f4a7c15) >>> 0);
  // Densite proportionnelle a la surface : un site reel couvre 2 600 x 2 600 m,
  // soit 3,4 fois la surface du site procedural de reference (1 400 m).
  const worldScale = geometry.heightfield.size / 1400;
  const target = Math.min(4200, Math.round((TREE_TARGET[profile.terrain] ?? 1000) * worldScale * worldScale));
  const treeLine = treeLineFor(profile);
  const half = geometry.heightfield.size / 2 - 60;
  // grille d'implantation : 80x80 cellules sur un site reel, assez fine pour
  // tenir une foret dense sans multiplier les candidats inutiles
  const cells = Math.min(80, Math.round(52 * worldScale));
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

      // etagement : les arbres se rarefient et rapetissent pres de la limite
      const altitude = Math.max(0, Math.min(1, (y - (treeLine - 55)) / 55));
      if (rng.next() < altitude * 0.82) continue;
      const altitudeScale = 1 - altitude * 0.42;

      const variantIndex = rng.next();
      const variant = variantIndex < 0.46 ? 0 : variantIndex < 0.81 ? 1 : 2;
      const height = (6 + rng.next() * 9) * (profile.terrain === 'alpine' ? 1.15 : 1) * altitudeScale;
      const crown = height * VARIANTS[variant].crownRatio * (0.86 + rng.next() * 0.34);

      trees.push({
        x,
        y: y - 1.1,
        z,
        yaw: rng.next() * Math.PI * 2,
        radius: crown,
        height,
        shade: 0.76 + rng.next() * 0.46,
        variant,
        altitude,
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
  const groups = useMemo(() => {
    const buckets: Tree[][] = VARIANTS.map(() => []);
    for (const tree of trees) buckets[tree.variant].push(tree);
    return buckets;
  }, [trees]);

  const canopies = useMemo(
    () => VARIANTS.map((variant) => buildCanopy(variant)),
    [],
  );
  const snow = useMemo(() => VARIANTS.map((variant) => buildSnow(variant)), []);

  useEffect(
    () => () => {
      for (const geometryItem of canopies) geometryItem.dispose();
      for (const geometryItem of snow) geometryItem.dispose();
    },
    [canopies, snow],
  );

  const canopyRefs = useRef<Array<THREE.InstancedMesh | null>>([]);
  const snowRefs = useRef<Array<THREE.InstancedMesh | null>>([]);
  const trunks = useRef<THREE.InstancedMesh>(null);

  useLayoutEffect(() => {
    const trunkMesh = trunks.current;
    if (!trunkMesh) return;

    const trunkColor = new THREE.Color('#2e241b');
    const haze = new THREE.Color(palette.skyBottom);
    const capBase = new THREE.Color('#eff6ff');
    const highGreen = new THREE.Color('#8496a1');
    let trunkIndex = 0;

    for (let v = 0; v < VARIANTS.length; v += 1) {
      const list = groups[v];
      const canopyMesh = canopyRefs.current[v];
      const snowMesh = snowRefs.current[v];
      if (!canopyMesh || !snowMesh) continue;
      const variant = VARIANTS[v];
      // teinte de la silhouette : un vert de conifere froid, rabattu vers le
      // bleu ardoise du site. Pas de vert d'herbe : la foret doit rester une
      // masse sombre mais lisible sur la neige, et non un noir uniforme.
      const green = new THREE.Color(variant.tint)
        .lerp(new THREE.Color('#456a66'), 0.5)
        .lerp(new THREE.Color(palette.tree), 0.2)
        .multiplyScalar(1.2);

      for (let i = 0; i < list.length; i += 1) {
        const tree = list[i];
        const trunkHeight = 1.2 + tree.height * 0.07;
        quaternion.setFromAxisAngle(axis, tree.yaw);

        // tronc
        position.set(tree.x, tree.y + trunkHeight * 0.5, tree.z);
        scale.set(1.1, trunkHeight, 1.1);
        matrix.compose(position, quaternion, scale);
        trunkMesh.setMatrixAt(trunkIndex, matrix);
        trunkMesh.setColorAt(trunkIndex, trunkColor);
        trunkIndex += 1;

        // houppier a etages, pose sur le tronc
        const baseY = tree.y + trunkHeight - 0.45;
        position.set(tree.x, baseY, tree.z);
        scale.set(tree.radius, tree.height, tree.radius);
        matrix.compose(position, quaternion, scale);
        canopyMesh.setMatrixAt(i, matrix);
        color.copy(green).multiplyScalar(tree.shade);
        // variation de teinte d'un arbre a l'autre (certains plus bleus, plus jaunes)
        color.offsetHSL((tree.shade - 1) * 0.05, (tree.shade - 1) * 0.12, 0);
        // perspective aerienne : les sapins lointains se fondent dans la brume
        // sans pour autant disparaitre (0,42 garde le dessin des lisieres)
        color.lerp(haze, smoothstep(420, 900, tree.distance) * 0.42);
        // a l'approche de la limite, le vert tire vers le gris-bleu
        color.lerp(highGreen, tree.altitude * 0.3);
        canopyMesh.setColorAt(i, color);

        // neige sur le haut de chaque etage
        snowMesh.setMatrixAt(i, matrix);
        color.copy(capBase).multiplyScalar(0.93 + (tree.shade - 0.8) * 0.22);
        color.lerp(haze, smoothstep(420, 900, tree.distance) * 0.35);
        snowMesh.setColorAt(i, color);
      }

      canopyMesh.count = list.length;
      snowMesh.count = list.length;
      canopyMesh.instanceMatrix.needsUpdate = true;
      snowMesh.instanceMatrix.needsUpdate = true;
      if (canopyMesh.instanceColor) canopyMesh.instanceColor.needsUpdate = true;
      if (snowMesh.instanceColor) snowMesh.instanceColor.needsUpdate = true;
      canopyMesh.computeBoundingSphere();
      snowMesh.computeBoundingSphere();
    }

    trunkMesh.count = trunkIndex;
    trunkMesh.instanceMatrix.needsUpdate = true;
    if (trunkMesh.instanceColor) trunkMesh.instanceColor.needsUpdate = true;
    trunkMesh.computeBoundingSphere();
  }, [groups, palette.tree, palette.skyBottom]);

  return (
    <group visible={trees.length > 0}>
      <instancedMesh
        ref={trunks}
        args={[undefined, undefined, Math.max(1, trees.length)]}
        castShadow
        frustumCulled={false}
      >
        <cylinderGeometry args={[0.09, 0.17, 1, 5, 1]} />
        <meshStandardMaterial color="#ffffff" roughness={0.95} metalness={0} />
      </instancedMesh>
      {VARIANTS.map((variant, index) => {
        const count = groups[index].length;
        if (count === 0) return null;
        return (
          <group key={variant.tint}>
            <instancedMesh
              ref={(instance) => {
                canopyRefs.current[index] = instance;
              }}
              args={[canopies[index], undefined, count]}
              castShadow
              frustumCulled={false}
            >
              <meshStandardMaterial color="#ffffff" roughness={0.9} metalness={0} flatShading />
            </instancedMesh>
            <instancedMesh
              ref={(instance) => {
                snowRefs.current[index] = instance;
              }}
              args={[snow[index], undefined, count]}
              frustumCulled={false}
            >
              <meshStandardMaterial color="#ffffff" roughness={0.62} metalness={0} flatShading />
            </instancedMesh>
          </group>
        );
      })}
    </group>
  );
}
