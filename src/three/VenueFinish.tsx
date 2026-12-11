/**
 * Portique de depart et arrivee, pose sur le trace au droit du stade.
 *
 * C'est l'image que la television montre a chaque tour : deux mats, une
 * traverse et le nom du site. Sans lui, la boucle se lit comme un simple
 * ruban et le stade n'a pas de point de repere.
 *
 * Le portique s'oriente sur la tangente locale du trace, pas sur un cap fixe :
 * sur un site ou la boucle tourne, un portique perpendiculaire au nord serait
 * en travers de la piste.
 */

import { useMemo } from 'react';
import * as THREE from 'three';
import type { VenueGeometry, VenuePalette } from '../data/types';
import { groundHeight } from './venue';
import { labelTexture } from './venueKit';

/** Hauteur libre sous la traverse. */
const CLEARANCE = 7.2;
/** Ecartement des mats, d'un bord a l'autre de la piste. */
const SPAN = 13;
/** Demi-epaisseur des mats. */
const POST = 0.28;

interface Props {
  geometry: VenueGeometry;
  palette: VenuePalette;
}

export default function VenueFinish({ geometry, palette }: Props) {
  const frame = useMemo(() => {
    const track = geometry.track;
    if (!Array.isArray(track) || track.length < 4) return null;
    const stadium = geometry.stadium;
    const sx = Number.isFinite(stadium?.x) ? stadium.x : track[0][0];
    const sz = Number.isFinite(stadium?.z) ? stadium.z : track[0][2];

    // point du trace le plus proche du centre du stade
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < track.length; i++) {
      const dx = track[i][0] - sx;
      const dz = track[i][2] - sz;
      const d = dx * dx + dz * dz;
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }

    const point = track[best];
    const next = track[(best + 1) % track.length];
    const prev = track[(best - 1 + track.length) % track.length];
    const tx = next[0] - prev[0];
    const tz = next[2] - prev[2];
    const len = Math.hypot(tx, tz) || 1;
    // perpendiculaire a la piste : c'est l'axe des mats
    const heading = Math.atan2(tx / len, tz / len);

    // Le groupe est tourne de `heading` : un point a l'abscisse locale lx se
    // trouve en monde a (x + lx*cos, z - lx*sin). Les pieds se posent donc sur
    // cette transformee, pas sur un decalage perpendiculaire brut, sinon le
    // portique se retrouve a cote de la piste.
    const cos = Math.cos(heading);
    const sin = Math.sin(heading);
    const footY = (lx: number): number =>
      groundHeight(geometry, point[0] + lx * cos, point[2] - lx * sin);

    const baseY = footY(0);
    const leftY = footY(SPAN / 2);
    const rightY = footY(-SPAN / 2);
    const topY = Math.max(leftY, rightY, baseY) + CLEARANCE;

    return {
      x: point[0],
      z: point[2],
      heading,
      baseY,
      leftY,
      rightY,
      topY,
    };
  }, [geometry]);

  const banner = useMemo(
    () =>
      labelTexture({
        title: geometry.profile.name || 'Biathlon',
        subtitle: 'Départ · Arrivée',
        background: '#0c1622',
        foreground: '#f4f9ff',
        accent: palette.accent,
        width: 2048,
        height: 200,
      }),
    [geometry.profile.name, palette.accent],
  );

  if (!frame) return null;

  const { x, z, heading, baseY, leftY, rightY, topY } = frame;
  const half = SPAN / 2;
  const postHeight = (ground: number): number => Math.max(1, topY - ground + 0.4);

  return (
    <group position={[x, 0, z]} rotation={[0, heading, 0]}>
      {/* mats, chacun pose sur le sol a son aplomb */}
      {[1, -1].map((side) => {
        const ground = side > 0 ? leftY : rightY;
        return (
          <mesh key={`post-${side}`} position={[half * side, ground + postHeight(ground) / 2 - 0.2, 0]} castShadow>
            <boxGeometry args={[POST * 2, postHeight(ground), POST * 2]} />
            <meshStandardMaterial color="#dfe8f2" roughness={0.45} metalness={0.35} />
          </mesh>
        );
      })}

      {/* traverse */}
      <mesh position={[0, topY, 0]} castShadow>
        <boxGeometry args={[SPAN + 1.2, 0.5, 0.6]} />
        <meshStandardMaterial color={palette.accent} roughness={0.55} metalness={0.15} />
      </mesh>

      {/* bandeau du site, face a la piste dans les deux sens */}
      <mesh position={[0, topY - 1.5, 0]}>
        <boxGeometry args={[SPAN - 0.4, 2.4, 0.18]} />
        <meshStandardMaterial color="#0c1622" roughness={0.7} metalness={0.1} />
      </mesh>
      {[1, -1].map((side) => (
        <mesh key={`banner-${side}`} position={[0, topY - 1.5, Math.sign(side) * 0.12]} rotation={[0, side > 0 ? 0 : Math.PI, 0]}>
          <planeGeometry args={[SPAN - 0.8, 2.0]} />
          <meshStandardMaterial
            map={banner ?? undefined}
            color={banner ? '#ffffff' : palette.accent}
            roughness={0.6}
            side={THREE.FrontSide}
          />
        </mesh>
      ))}

      {/* ligne au sol, sous le portique */}
      <mesh position={[0, baseY + 0.06, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[SPAN - 1, 1.4]} />
        <meshStandardMaterial color="#f2f7ff" roughness={0.9} polygonOffset polygonOffsetFactor={-3} polygonOffsetUnits={-6} />
      </mesh>
    </group>
  );
}
