/**
 * Batiments reels du site (empreintes OpenStreetMap, hauteurs estimees).
 *
 * Les polygones sont extrudes une fois pour toutes et fusionnes en une seule
 * geometrie : une centaine de batiments ne doit pas couter une centaine
 * d'appels de rendu.
 */
import { useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { VenueGeometry } from '../data/types';
import { groundHeight } from './venue';

export interface BuildingsPalette {
  wall: string;
  roof: string;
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

    for (const building of real.buildings) {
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
      if (!Number.isFinite(minY)) minY = 0;

      const shape = new THREE.Shape();
      points.forEach(([x, z], index) => {
        const lx = x - cx;
        const lz = z - cz;
        if (index === 0) shape.moveTo(lx, lz);
        else shape.lineTo(lx, lz);
      });
      shape.closePath();

      const height = Math.max(3, Math.min(22, building.height));
      const extruded = new THREE.ExtrudeGeometry(shape, {
        depth: height,
        bevelEnabled: false,
        curveSegments: 1,
      });
      // Le plan du Shape est XY : on le couche sur le sol (XZ) puis on le pose.
      extruded.rotateX(-Math.PI / 2);
      // Enfonce d'un metre : un batiment pose pile sur le terrain scintille
      // avec lui sur les pentes.
      extruded.translate(cx, minY - 3.0, cz);
      pieces.push(extruded);
    }

    if (pieces.length === 0) return null;
    const geometryMerged = mergeGeometries(pieces, false);
    for (const piece of pieces) piece.dispose();
    if (geometryMerged) {
      geometryMerged.computeVertexNormals();
      geometryMerged.computeBoundingSphere();
    }
    return geometryMerged;
  }, [geometry]);

  if (!merged) return null;

  return (
    <mesh geometry={merged} receiveShadow castShadow>
      <meshStandardMaterial
        color={palette.wall}
        roughness={0.85}
        metalness={0.02}
        flatShading
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}
