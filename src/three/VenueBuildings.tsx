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
import { distanceToTrack, groundHeight } from './venue';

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
      // Un batiment traverse par la piste se voit comme une faute de rendu :
      // la piste entre dans le mur et ressort de l'autre cote. On l'ecarte.
      if (distanceToTrack(geometry, cx, cz) < 15) continue;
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
      // Fondation : le batiment descend de 3,5 m sous le point bas de son
      // emprise, et sa hauteur visible reste `height` AU-DESSUS du sol. Avant,
      // la hauteur totale valait `height` et le batiment etait enterre : il ne
      // restait qu'un aplat sombre a la surface de la neige.
      const SINK = 3.5;
      const extruded = new THREE.ExtrudeGeometry(shape, {
        depth: height + SINK,
        bevelEnabled: false,
        curveSegments: 1,
      });
      // Le plan du Shape est XY : on le couche sur le sol (XZ) puis on le pose.
      extruded.rotateX(-Math.PI / 2);
      extruded.translate(cx, minY - SINK, cz);
      pieces.push(extruded);
    }

    if (pieces.length === 0) return null;
    const geometryMerged = mergeGeometries(pieces, false);
    for (const piece of pieces) piece.dispose();
    if (geometryMerged) {
      geometryMerged.computeVertexNormals();
      geometryMerged.computeBoundingSphere();
      // Toits clairs, murs sombres. Sans cela tout le batiment prend la
      // couleur des murs et, vu de dessus, il se lit comme une plaque noire
      // posee sur la neige.
      const position = geometryMerged.attributes.position;
      const normal = geometryMerged.attributes.normal;
      const colors = new Float32Array(position.count * 3);
      const wall = new THREE.Color(palette.wall).lerp(new THREE.Color('#ffffff'), 0.22);
      const roof = new THREE.Color(palette.roof).lerp(new THREE.Color('#8fa2b6'), 0.42);
      for (let i = 0; i < position.count; i += 1) {
        const tone = normal.getY(i) > 0.55 ? roof : wall;
        colors[i * 3] = tone.r;
        colors[i * 3 + 1] = tone.g;
        colors[i * 3 + 2] = tone.b;
      }
      geometryMerged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    return geometryMerged;
  }, [geometry, palette.wall, palette.roof]);

  if (!merged) return null;

  return (
    <mesh geometry={merged} receiveShadow castShadow>
      <meshStandardMaterial
        vertexColors
        roughness={0.85}
        metalness={0.02}
        flatShading
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}
