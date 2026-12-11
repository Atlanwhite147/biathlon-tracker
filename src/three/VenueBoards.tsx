/**
 * Habillage du stade : panneaux publicitaires le long de la piste, autour du
 * portique.
 *
 * Un site de biathlon, a la television, c'est d'abord une piste bordee de
 * panneaux. Sans eux, la boucle se lit comme un simple ruban gris. Les
 * panneaux sont poses sur l'altitude du sol a leur aplomb, inclines pour faire
 * face a la piste, et seulement dans la zone du stade : au loin, ils
 * surchargeraient la vue.
 */

import { useMemo } from 'react';
import type { VenueGeometry, VenuePalette } from '../data/types';
import { groundHeight } from './venue';

/** Rayon autour du stade ou les panneaux sont poses. */
const ZONE = 260;
/** Espacement le long du trace. */
const STEP = 26;
/** Distance laterale a l'axe de la piste. */
const OFFSET = 9.5;

interface Props {
  geometry: VenueGeometry;
  palette: VenuePalette;
}

interface Board {
  x: number;
  y: number;
  z: number;
  rotation: number;
  width: number;
}

export default function VenueBoards({ geometry, palette }: Props) {
  const boards = useMemo<Board[]>(() => {
    const track = geometry.track;
    if (!Array.isArray(track) || track.length < 6) return [];
    const stadium = geometry.stadium;
    const sx = Number.isFinite(stadium?.x) ? stadium.x : track[0][0];
    const sz = Number.isFinite(stadium?.z) ? stadium.z : track[0][2];

    const list: Board[] = [];
    let travelled = 0;
    let side = 1;
    for (let i = 1; i < track.length; i++) {
      const a = track[i - 1];
      const b = track[i];
      const dx = b[0] - a[0];
      const dz = b[2] - a[2];
      const seg = Math.hypot(dx, dz);
      travelled += seg;
      if (travelled < STEP) continue;
      travelled = 0;

      const mx = (a[0] + b[0]) / 2;
      const mz = (a[2] + b[2]) / 2;
      const distance = Math.hypot(mx - sx, mz - sz);
      if (distance > ZONE) continue;

      const len = seg || 1;
      const nx = -dz / len;
      const nz = dx / len;
      const px = mx + nx * OFFSET * side;
      const pz = mz + nz * OFFSET * side;
      // le panneau regarde la piste : sa normale pointe vers l'interieur
      const rotation = Math.atan2(-nx * side, -nz * side);
      list.push({
        x: px,
        y: groundHeight(geometry, px, pz),
        z: pz,
        rotation,
        width: 5.2 + ((i * 7) % 5) * 0.35,
      });
      side = -side;
    }
    return list;
  }, [geometry]);

  if (boards.length === 0) return null;

  return (
    <group>
      {boards.map((board, index) => (
        <group key={`board-${index}`} position={[board.x, board.y, board.z]} rotation={[0, board.rotation, 0]}>
          <mesh position={[0, 1.05, 0]} castShadow>
            <boxGeometry args={[board.width, 1.1, 0.12]} />
            <meshStandardMaterial
              color={index % 3 === 0 ? palette.accent : index % 3 === 1 ? '#e8eef7' : '#123047'}
              roughness={0.7}
              metalness={0.05}
            />
          </mesh>
          {/* pieds, pour que le panneau ne flotte pas sur la pente */}
          {[-1, 1].map((side) => (
            <mesh key={`leg-${side}`} position={[side * (board.width / 2 - 0.35), 0.3, 0]} castShadow>
              <boxGeometry args={[0.12, 0.7, 0.12]} />
              <meshStandardMaterial color="#2c3a48" roughness={0.8} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}
