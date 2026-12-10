/**
 * Terrain : surface lisse echantillonnee a 128 x 128 depuis la grille de
 * relief 64 x 64 (interpolation bicubique de venue.groundHeight), colorisee
 * par altitude et par pente, plus une couronne de cretes lointaines.
 *
 * Le maillage et le ruban de piste utilisent la meme fonction de hauteur :
 * la piste ne flotte jamais, meme en devers.
 */

import { useMemo } from 'react';
import * as THREE from 'three';
import type { VenueGeometry, VenuePalette } from '../data/types';
import { fbm2D, hash2, smoothstep } from './noise';
import { groundHeight } from './venue';

/** Nombre de cellules du maillage visuel (la grille de donnees reste 64). */
const RESOLUTION = 128;
/** Rayon de la couronne de montagnes, en metres. */
const RIDGE_RADIUS = 800;

interface SceneData {
  terrain: THREE.BufferGeometry;
  ridge: THREE.BufferGeometry;
}

function buildTerrain(geometry: VenueGeometry, palette: VenuePalette): SceneData {
  const size = geometry.heightfield.size;
  const seed = geometry.profile.seed;
  const step = size / RESOLUTION;
  const half = size / 2;
  const cells = RESOLUTION * RESOLUTION;
  const positions = new Float32Array(cells * 18);
  const normals = new Float32Array(cells * 18);
  const colors = new Float32Array(cells * 18);

  // hauteurs lisses sur la grille fine
  const stride = RESOLUTION + 1;
  const grid = new Float32Array(stride * stride);
  for (let j = 0; j <= RESOLUTION; j++) {
    const z = -half + j * step;
    for (let i = 0; i <= RESOLUTION; i++) {
      grid[j * stride + i] = groundHeight(geometry, -half + i * step, z);
    }
  }

  const snow = new THREE.Color(palette.snow).lerp(new THREE.Color('#ffffff'), 0.35);
  const rock = new THREE.Color(palette.ground);
  const wood = new THREE.Color(palette.tree);
  const high = new THREE.Color('#f7fbff');
  const shade = new THREE.Color('#a8bcd4');
  const tint = new THREE.Color();

  let offset = 0;
  const emit = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
    i: number,
    j: number,
  ): void => {
    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const vx = cx - ax;
    const vy = cy - ay;
    const vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const length = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    nx /= length;
    ny /= length;
    nz /= length;

    const px = (ax + bx + cx) / 3;
    const py = (ay + by + cy) / 3;
    const pz = (az + bz + cz) / 3;
    const slope = 1 - Math.max(0, Math.min(1, ny));
    // neige sur les replats, roche des que ca redresse, sous-bois entre les deux
    const rocky = smoothstep(0.05, 0.3, slope);
    const patch = fbm2D(px * 0.0125, pz * 0.0118, seed + 77, 3);
    const grove = fbm2D(px * 0.0046 + 6.1, pz * 0.0046 - 3.7, seed + 191, 3);
    const forest = smoothstep(-0.05, 0.45, patch * 0.55 + grove * 0.6) * (1 - rocky) * 0.5;
    const altitude = smoothstep(20, 120, py);

    tint.copy(snow).lerp(rock, rocky * 0.94).lerp(wood, forest);
    // fonds de vallon plus froids, cretes plus lumineuses
    tint.lerp(shade, smoothstep(30, -55, py) * 0.45);
    tint.lerp(high, altitude * 0.45);
    tint.multiplyScalar(0.93 + hash2(Math.floor(i / 3), Math.floor(j / 3), seed) * 0.14);

    const verts: ReadonlyArray<readonly [number, number, number]> = [
      [ax, ay, az],
      [bx, by, bz],
      [cx, cy, cz],
    ];
    for (const vertex of verts) {
      positions[offset] = vertex[0];
      positions[offset + 1] = vertex[1];
      positions[offset + 2] = vertex[2];
      normals[offset] = nx;
      normals[offset + 1] = ny;
      normals[offset + 2] = nz;
      colors[offset] = tint.r;
      colors[offset + 1] = tint.g;
      colors[offset + 2] = tint.b;
      offset += 3;
    }
  };

  for (let j = 0; j < RESOLUTION; j++) {
    const z0 = -half + j * step;
    const z1 = z0 + step;
    for (let i = 0; i < RESOLUTION; i++) {
      const x0 = -half + i * step;
      const x1 = x0 + step;
      const h00 = grid[j * stride + i];
      const h10 = grid[j * stride + i + 1];
      const h01 = grid[(j + 1) * stride + i];
      const h11 = grid[(j + 1) * stride + i + 1];

      // triangle (00, 01, 11)
      emit(x0, h00, z0, x0, h01, z1, x1, h11, z1, i, j);
      // triangle (00, 11, 10)
      emit(x0, h00, z0, x1, h11, z1, x1, h10, z0, i + 37, j + 71);
    }
  }

  const terrain = new THREE.BufferGeometry();
  terrain.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  terrain.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  terrain.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrain.computeBoundingSphere();

  return { terrain, ridge: buildRidge(seed, palette) };
}

/** Couronne de cretes : une muraille de pics lointains, fondue dans la brume. */
function buildRidge(seed: number, palette: VenuePalette): THREE.BufferGeometry {
  const segments = 128;
  const positions: number[] = [];
  const colors: number[] = [];
  const haze = new THREE.Color(palette.skyBottom);
  const stone = new THREE.Color(palette.ground);
  const crest = new THREE.Color('#dbe7f4');
  const base = new THREE.Color();
  const top = new THREE.Color();

  const heightAt = (angle: number): number => {
    const nx = Math.cos(angle);
    const nz = Math.sin(angle);
    const broad = fbm2D(nx * 2.1 + 12.5, nz * 2.1 - 4.2, seed + 311, 4);
    const sharp = Math.abs(fbm2D(nx * 6.4, nz * 6.4, seed + 907, 2));
    return 55 + (broad * 0.5 + 0.5) * 165 + sharp * 55;
  };

  const baseY = -170;
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    const x0 = Math.cos(a0) * RIDGE_RADIUS;
    const z0 = Math.sin(a0) * RIDGE_RADIUS;
    const x1 = Math.cos(a1) * RIDGE_RADIUS;
    const z1 = Math.sin(a1) * RIDGE_RADIUS;
    const y0 = heightAt(a0);
    const y1 = heightAt(a1);

    base.copy(stone).lerp(haze, 0.72);
    top.copy(crest).lerp(haze, 0.3);

    const push = (x: number, y: number, z: number, color: THREE.Color): void => {
      positions.push(x, y, z);
      colors.push(color.r, color.g, color.b);
    };

    // deux triangles, faces tournees vers l'interieur du site
    push(x0, baseY, z0, base);
    push(x1, baseY, z1, base);
    push(x1, y1, z1, top);
    push(x0, baseY, z0, base);
    push(x1, y1, z1, top);
    push(x0, y0, z0, top);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

interface Props {
  geometry: VenueGeometry;
  palette: VenuePalette;
}

export default function VenueTerrain({ geometry, palette }: Props) {
  const data = useMemo(() => buildTerrain(geometry, palette), [geometry, palette]);

  return (
    <group>
      <mesh geometry={data.terrain} receiveShadow frustumCulled={false}>
        <meshStandardMaterial vertexColors flatShading roughness={0.95} metalness={0} />
      </mesh>
      <mesh geometry={data.ridge} frustumCulled={false} renderOrder={-1}>
        <meshBasicMaterial vertexColors side={THREE.DoubleSide} fog />
      </mesh>
    </group>
  );
}
