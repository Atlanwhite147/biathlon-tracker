/**
 * Batiments reels du site (empreintes OpenStreetMap, hauteurs estimees).
 *
 * Les polygones sont extrudes une fois pour toutes et fusionnes en une seule
 * geometrie : une centaine de batiments ne doit pas couter une centaine
 * d'appels de rendu. Chaque batiment recoit une teinte de facade propre, un
 * soubassement plus sombre et, quand l'emprise s'y prete, un toit a deux pans
 * couvert de neige (l'extrusion seule donnait des boites grises).
 */
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { VenueGeometry } from '../data/types';
import { hash2 } from './noise';
import { DEG } from './venueKit';
import { distanceToTrack, groundHeight } from './venue';

export interface BuildingsPalette {
  wall: string;
  roof: string;
}

const SINK = 3.5;
const WALL_WHITE = new THREE.Color('#dfe3e6');
const SNOW_BLUE = new THREE.Color('#cfdcec');
/** Bleu d'ombre : les facades et pans a l'oppose du soleil restent froids. */
const COOL_SHADE = new THREE.Color('#93aec8');

/** Direction du soleil bas, la meme que celle des lumieres de VenueScene. */
function sunVector(bearing: number): THREE.Vector3 {
  const azimuth = bearing * DEG + 2.35;
  const elevation = 0.3;
  return new THREE.Vector3(
    Math.sin(azimuth) * Math.cos(elevation),
    Math.sin(elevation),
    -Math.cos(azimuth) * Math.cos(elevation),
  ).normalize();
}

/** Aire signee d'un polygone (plan XZ). */
function polygonArea(points: Array<[number, number]>): number {
  let area = 0;
  for (let i = 0; i < points.length; i += 1) {
    const [x0, z0] = points[i];
    const [x1, z1] = points[(i + 1) % points.length];
    area += x0 * z1 - x1 * z0;
  }
  return Math.abs(area) * 0.5;
}

/** Direction du plus long cote : sert d'axe de faitage. */
function principalAxis(points: Array<[number, number]>): number {
  let best = 0;
  let length = -1;
  for (let i = 0; i < points.length; i += 1) {
    const [x0, z0] = points[i];
    const [x1, z1] = points[(i + 1) % points.length];
    const dx = x1 - x0;
    const dz = z1 - z0;
    const norm = dx * dx + dz * dz;
    if (norm > length) {
      length = norm;
      best = Math.atan2(dz, dx);
    }
  }
  return best;
}

/**
 * Toit a deux pans, ridge dans l'axe local X. Construit en normales sortantes,
 * avec un debord de toiture.
 */
function gableRoof(width: number, depth: number, rise: number, overhang: number): THREE.BufferGeometry {
  const hw = width / 2 + overhang;
  const hd = depth / 2 + overhang;
  const A: [number, number, number] = [-hw, 0, -hd];
  const B: [number, number, number] = [hw, 0, -hd];
  const C: [number, number, number] = [hw, 0, hd];
  const D: [number, number, number] = [-hw, 0, hd];
  const R1: [number, number, number] = [-hw, rise, 0];
  const R2: [number, number, number] = [hw, rise, 0];

  const faces: Array<[typeof A, typeof A, typeof A]> = [
    // pan nord
    [A, R2, B],
    [A, R1, R2],
    // pan sud
    [D, R2, C],
    [D, R1, R2],
    // pignons
    [A, R1, D],
    [B, C, R2],
  ];
  const positions = new Float32Array(faces.length * 9);
  let offset = 0;
  for (const face of faces) {
    for (const vertex of face) {
      positions[offset] = vertex[0];
      positions[offset + 1] = vertex[1];
      positions[offset + 2] = vertex[2];
      offset += 3;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** Teinte de neige de toit, legerement modulee par batiment. */
function snowTone(base: THREE.Color, seedValue: number, jitter: number): THREE.Color {
  const color = base.clone().lerp(SNOW_BLUE, 0.18 + seedValue * 0.1);
  return color.multiplyScalar(jitter);
}

export default function VenueBuildings({
  geometry,
  palette,
}: {
  geometry: VenueGeometry;
  palette: BuildingsPalette;
}) {
  const merged = useMemo(() => {
    const real = geometry.real;
    if (!real || real.buildings.length === 0) return null;

    const pieces: THREE.BufferGeometry[] = [];
    const half = geometry.heightfield.size / 2;
    const seed = geometry.profile.seed;
    const wallBase = new THREE.Color(palette.wall);
    const roofBase = new THREE.Color(palette.roof).lerp(new THREE.Color('#ffffff'), 0.3);
    const color = new THREE.Color();
    const bearing = Number.isFinite(geometry.profile.rangeBearing) ? geometry.profile.rangeBearing : 0;
    const sun = sunVector(bearing);

    let index = 0;
    for (const building of real.buildings) {
      index += 1;
      const points = building.points;
      if (points.length < 3) continue;

      // centre et altitude de l'emprise
      let cx = 0;
      let cz = 0;
      let minY = Infinity;
      for (const [x, z] of points) {
        cx += x;
        cz += z;
        const y = groundHeight(geometry, x, z);
        if (y < minY) minY = y;
      }
      cx /= points.length;
      cz /= points.length;
      if (Math.abs(cx) > half || Math.abs(cz) > half) continue;
      // Un batiment traverse par la piste se voit comme une faute de rendu :
      // la piste entre dans le mur et ressort de l'autre cote. On l'ecarte.
      if (distanceToTrack(geometry, cx, cz) < 15) continue;
      if (!Number.isFinite(minY)) minY = 0;

      const shape = new THREE.Shape();
      points.forEach(([x, z], pointIndex) => {
        const lx = x - cx;
        const lz = z - cz;
        if (pointIndex === 0) shape.moveTo(lx, lz);
        else shape.lineTo(lx, lz);
      });
      shape.closePath();

      const height = Math.max(3, Math.min(22, building.height));
      // Fondation : le batiment descend de 3,5 m sous le point bas de son
      // emprise, et sa hauteur visible reste `height` AU-DESSUS du sol. Avant,
      // la hauteur totale valait `height` et le batiment etait enterre : il ne
      // restait qu'un aplat sombre a la surface de la neige.
      const extruded = new THREE.ExtrudeGeometry(shape, {
        depth: height + SINK,
        bevelEnabled: false,
        curveSegments: 1,
      });
      // Le plan du Shape est XY : on le couche sur le sol (XZ) puis on le pose.
      extruded.rotateX(-Math.PI / 2);
      extruded.translate(cx, minY - SINK, cz);

      // -- couleurs de facade -------------------------------------------------
      const jitter = hash2(index, 17, seed);
      const plasterMix = 0.18 + jitter * 0.5;
      const wall = wallBase.clone().lerp(WALL_WHITE, plasterMix).multiplyScalar(0.9 + jitter * 0.14);
      const roofTop = snowTone(roofBase, hash2(index, 29, seed), 0.97 + jitter * 0.06);
      const position = extruded.attributes.position;
      const normal = extruded.attributes.normal;
      const colors = new Float32Array(position.count * 3);
      for (let i = 0; i < position.count; i += 1) {
        const y = position.getY(i);
        const ny = normal.getY(i);
        if (ny > 0.55) {
          color.copy(roofTop);
        } else {
          // soubassement plus sombre, facade qui s'eclaircit vers le haut
          const relative = Math.max(0, Math.min(1, (y - (minY - SINK)) / (height + SINK)));
          const plinth = relative < 0.16 ? 0.74 : 1;
          color.copy(wall).multiplyScalar((0.84 + relative * 0.2) * plinth);
          // legere variation par orientation de facade
          const towardSun = ny > 0.55 ? 0 : 0.94 + 0.1 * Math.abs(normal.getX(i));
          color.multiplyScalar(towardSun);
          // ombre portee par le soleil bas : les faces opposees virent au bleu
          // froid, les faces exposees gardent un leger eclat chaud. Le volume
          // du batiment se lit sans ajouter de maille ni d'appel de rendu.
          const facing = normal.getX(i) * sun.x + normal.getY(i) * sun.y + normal.getZ(i) * sun.z;
          color.lerp(COOL_SHADE, Math.max(0, -facing) * 0.22);
          color.multiplyScalar(1 + Math.max(0, facing) * 0.06);
        }
        colors[i * 3] = color.r;
        colors[i * 3 + 1] = color.g;
        colors[i * 3 + 2] = color.b;
      }
      extruded.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      extruded.deleteAttribute('uv');
      pieces.push(extruded);

      // -- toit a deux pans ---------------------------------------------------
      const axis = principalAxis(points);
      const ux = Math.cos(axis);
      const uz = Math.sin(axis);
      let minA = Infinity;
      let maxA = -Infinity;
      let minB = Infinity;
      let maxB = -Infinity;
      for (const [x, z] of points) {
        const dx = x - cx;
        const dz = z - cz;
        const along = dx * ux + dz * uz;
        const across = -dx * uz + dz * ux;
        minA = Math.min(minA, along);
        maxA = Math.max(maxA, along);
        minB = Math.min(minB, across);
        maxB = Math.max(maxB, across);
      }
      const width = Math.max(0.1, maxA - minA);
      const depth = Math.max(0.1, maxB - minB);
      // toit seulement sur une emprise compacte : sur un plan en L, un faitage
      // rectangulaire deborderait dans le vide
      const compact = polygonArea(points) / (width * depth);
      if (compact > 0.5 && width > 3.5 && depth > 3.5) {
        const rise = Math.min(5.2, Math.max(0.9, depth * 0.24));
        const roof = gableRoof(width, depth, rise, 0.55);
        roof.rotateY(-axis);
        roof.translate(cx, minY + height - 0.25, cz);
        const roofColors = new Float32Array(roof.attributes.position.count * 3);
        const roofNormals = roof.attributes.normal;
        for (let i = 0; i < roofColors.length; i += 3) {
          const k = i / 3;
          // les deux pans ne recoivent pas le meme soleil : le pan expose reste
          // blanc, le pan a l'ombre tire vers le bleu de la neige froide
          const facing = roofNormals.getX(k) * sun.x + roofNormals.getY(k) * sun.y + roofNormals.getZ(k) * sun.z;
          color.copy(roofTop)
            .multiplyScalar(0.88 + Math.max(0, facing) * 0.18)
            .lerp(COOL_SHADE, Math.max(0, -facing) * 0.12);
          roofColors[i] = color.r;
          roofColors[i + 1] = color.g;
          roofColors[i + 2] = color.b;
        }
        roof.setAttribute('color', new THREE.BufferAttribute(roofColors, 3));
        pieces.push(roof);
      }
    }

    if (pieces.length === 0) return null;
    const geometryMerged = mergeGeometries(pieces, false);
    for (const piece of pieces) piece.dispose();
    if (!geometryMerged) return null;
    geometryMerged.computeBoundingSphere();
    return geometryMerged;
  }, [geometry, palette.wall, palette.roof]);

  useEffect(() => () => merged?.dispose(), [merged]);

  if (!merged) return null;

  return (
    <mesh geometry={merged} receiveShadow castShadow>
      <meshStandardMaterial
        vertexColors
        roughness={0.82}
        metalness={0.02}
        flatShading
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}
