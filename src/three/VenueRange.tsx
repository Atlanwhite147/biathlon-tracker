/**
 * Pas de tir : ligne de tir, cinq couloirs, tapis, mur de balles et banniere
 * du site.
 *
 * Repere local du groupe (contrat de `shootingLines`) : la ligne de tir est a
 * z = 0, la rangee de cibles vers +Z (RANGE_DEPTH), les couloirs repartis en X.
 * La piste passe du cote des z negatifs. Chaque element vertical est donc place
 * par rapport a ce +Z : le mur de balles ferme le champ de tir derriere la
 * rangee de cibles, la structure couverte et son bandeau surplombent les
 * tireurs, cote piste.
 *
 * Les cibles ne sont pas modelisees en 3D. La simulation de tir facon
 * television se lit dans le panneau de cibles de l'interface : vingt-cinq
 * disques animes au fond du stand n'apportaient rien a la lecture et alourdissaient
 * la scene pour rien.
 */

import { useMemo } from 'react';
import * as THREE from 'three';
import type { VenueGeometry, VenuePalette } from '../data/types';
import { LANE_SPACING, RANGE_DEPTH, RANGE_HALF_WIDTH, SHOOTING_LANES, groundHeight } from './venue';
import { labelTexture } from './venueKit';

/** Epaisseur de la dalle du pas de tir au-dessus du terrain. */
const FLOOR_LIFT = 0.14;
/** Dalle derriere la ligne de tir, cote piste : zone d'arrivee des athletes. */
const FLOOR_BACK = 7;
/** Dalle derriere le mur de balles. */
const FLOOR_AHEAD = 7;
/** Surelevation des bandes peintes (ligne de tir, separations) sur la dalle. */
const PAINT_LIFT = 0.05;
/** Profondeur d'un tapis de tir, derriere la ligne. */
const MAT_DEPTH = 1.8;

/** Abscisse locale du centre de chaque couloir, dans l'ordre des couloirs. */
const LANE_X = Array.from(
  { length: SHOOTING_LANES },
  (_, lane) => (lane - (SHOOTING_LANES - 1) / 2) * LANE_SPACING,
);

/**
 * Repere du pas de tir : origine sur la ligne de tir, +Z vers les cibles.
 * `baseY` est l'altitude monde de l'origine, donc toutes les altitudes locales
 * s'expriment par rapport a elle.
 */
interface RangeFrame {
  geometry: VenueGeometry;
  x: number;
  z: number;
  facing: number;
  baseY: number;
}

/** Point du repere local vers le monde, meme convention que `rotation=[0, facing, 0]`. */
function toWorld(frame: RangeFrame, lx: number, lz: number): [number, number] {
  const cos = Math.cos(frame.facing);
  const sin = Math.sin(frame.facing);
  return [frame.x + lx * cos + lz * sin, frame.z - lx * sin + lz * cos];
}

/** Altitude du terrain en un point du repere local, relative a l'origine du groupe. */
function groundAt(frame: RangeFrame, lx: number, lz: number): number {
  const [wx, wz] = toWorld(frame, lx, lz);
  return groundHeight(frame.geometry, wx, wz) - frame.baseY;
}

/**
 * Bande de sol posee sur le terrain, en repere local : chaque sommet lit
 * `groundAt`, donc la surface suit la pente au lieu de la couper. Sur un site
 * de montagne, un plan de 60 m traverse le terrain a l'amont et flotte a
 * l'aval.
 */
function surfaceGeometry(
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  segX: number,
  segZ: number,
  heightAt: (lx: number, lz: number, edge: boolean) => number,
): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(x1 - x0, z1 - z0, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  geo.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
  const position = geo.attributes.position as THREE.BufferAttribute;
  const cols = segX + 1;
  const rows = segZ + 1;
  for (let i = 0; i < position.count; i += 1) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const edge = col === 0 || row === 0 || col === cols - 1 || row === rows - 1;
    position.setY(i, heightAt(position.getX(i), position.getZ(i), edge));
  }
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

interface Props {
  geometry: VenueGeometry;
  palette: VenuePalette;
}

export default function VenueRange({ geometry, palette }: Props) {
  const line = geometry.shootingLines[0] ?? { stage: 0, x: 0, z: 0, facing: 0 };

  // Le pas de tir doit etre pose a la hauteur du terrain a cet endroit : a
  // y = 0 sur un site de montagne, la plateforme traversait la pente.
  const rangeY = groundHeight(geometry, line.x, line.z);
  const frame = useMemo<RangeFrame>(
    () => ({ geometry, x: line.x, z: line.z, facing: line.facing, baseY: rangeY }),
    [geometry, line.x, line.z, line.facing, rangeY],
  );

  const banner = useMemo(
    () =>
      labelTexture({
        title: geometry.profile.name || 'Biathlon',
        subtitle: `Pas de tir · ${SHOOTING_LANES} couloirs`,
        background: '#0b1622',
        foreground: '#f6faff',
        accent: palette.accent,
        // bandeau large et bas : il est tendu sous le toit, pas sur un mur
        width: 2048,
        height: 160,
      }),
    [geometry.profile.name, palette.accent],
  );

  // Dalle du pas de tir. Le pourtour est pose EXACTEMENT sur le terrain : la
  // dalle se fond dans la neige au lieu de former une marche tout autour. Seul
  // l'interieur est legerement sureleve pour rester au-dessus des facettes.
  const floorGeometry = useMemo(
    () =>
      surfaceGeometry(
        -RANGE_HALF_WIDTH,
        RANGE_HALF_WIDTH,
        -FLOOR_BACK,
        RANGE_DEPTH + FLOOR_AHEAD,
        30,
        18,
        (lx, lz, edge) => groundAt(frame, lx, lz) + (edge ? 0.02 : FLOOR_LIFT),
      ),
    [frame],
  );

  // Ligne de tir : une bande posee sur la dalle, donc parallele au cote piste
  // que ce soit la rotation du groupe qui l'oriente.
  const lineGeometry = useMemo(
    () =>
      surfaceGeometry(
        -(RANGE_HALF_WIDTH - 1),
        RANGE_HALF_WIDTH - 1,
        0,
        0.7,
        32,
        1,
        (lx, lz) => groundAt(frame, lx, lz) + FLOOR_LIFT + PAINT_LIFT,
      ),
    [frame],
  );

  // Tapis de tir : legerement inclines sur la pente, sinon un cote du tapis
  // s'enfonce dans la dalle et l'autre flotte.
  const mats = useMemo(() => {
    const z0 = -MAT_DEPTH;
    const z1 = 0;
    return LANE_X.map((x) => {
      const y0 = groundAt(frame, x, z0) + FLOOR_LIFT;
      const y1 = groundAt(frame, x, z1) + FLOOR_LIFT;
      return { x, y: (y0 + y1) / 2 + 0.02, z: (z0 + z1) / 2, pitch: -Math.atan2(y1 - y0, z1 - z0) };
    });
  }, [frame]);

  // Separations de couloir : des bandes longitudinales qui suivent le sol.
  const separators = useMemo(
    () =>
      Array.from({ length: SHOOTING_LANES + 1 }, (_, i) => {
        const x = (i - SHOOTING_LANES / 2) * LANE_SPACING;
        return {
          x,
          geometry: surfaceGeometry(x - 0.06, x + 0.06, 1, RANGE_DEPTH - 1, 1, 24, (lx, lz) =>
            groundAt(frame, lx, lz) + FLOOR_LIFT + PAINT_LIFT,
          ),
        };
      }),
    [frame],
  );

  // Mur de balles : cote cibles. Son pied descend sous le point le plus bas de
  // son emprise et son sommet passe au-dessus du plus haut, sinon la pente
  // laisse un jour sous le mur ou l'engloutit.
  const wall = useMemo(() => {
    const z = RANGE_DEPTH + 3.4;
    let low = Infinity;
    let high = -Infinity;
    for (const lx of [-(RANGE_HALF_WIDTH - 0.5), 0, RANGE_HALF_WIDTH - 0.5]) {
      for (const lz of [z - 1.8, z + 1.8]) {
        const h = groundAt(frame, lx, lz);
        if (h < low) low = h;
        if (h > high) high = h;
      }
    }
    const bottom = low - 1.2;
    const top = high + 3.8;
    return { z, bottom, top, height: top - bottom, center: (top + bottom) / 2 };
  }, [frame]);

  // Structure couverte du pas de tir : elle surplombe les tireurs, donc du
  // cote piste (-Z), entre la piste et la ligne de tir. Les mats sont aux
  // extremites de la ligne, hors des couloirs, et le bandeau du site est tendu
  // sur la fascine avant : il fait face a la piste, pas aux cibles.
  const canopy = useMemo(() => {
    const mastZ = -1.2;
    const mastX = [-15.8, 15.8];
    const feet = mastX.map((lx) => groundAt(frame, lx, mastZ) + FLOOR_LIFT);
    // Le toit est horizontal : les deux mats montent jusqu'a lui, celui du
    // cote le plus bas est donc plus long.
    const top = Math.max(...feet) + 7.2;
    const masts = mastX.map((lx, index) => ({ lx, lz: mastZ, base: feet[index] - 0.6, top }));
    // Toit peu profond : il couvre les tireurs sans masquer la rangee de
    // cibles depuis la camera du stade, qui passe bien au-dessus de son bord
    // avant.
    const front = 0.2;
    const back = -3.4;
    return { masts, top, front, depth: front - back, center: (front + back) / 2 };
  }, [frame]);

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
      <mesh geometry={lineGeometry} receiveShadow>
        <meshStandardMaterial color="#20303f" roughness={0.75} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-4} />
      </mesh>

      {/* tapis de tir */}
      {mats.map((mat) => (
        <mesh key={`mat-${mat.x}`} position={[mat.x, mat.y, mat.z]} rotation={[mat.pitch, 0, 0]} receiveShadow>
          <boxGeometry args={[LANE_SPACING - 0.5, 0.06, MAT_DEPTH]} />
          <meshStandardMaterial color="#16222e" roughness={0.85} />
        </mesh>
      ))}

      {/* separations de couloir */}
      {separators.map((separator) => (
        <mesh key={`sep-${separator.x}`} geometry={separator.geometry} receiveShadow>
          <meshStandardMaterial color="#2b3d4f" roughness={0.8} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-4} />
        </mesh>
      ))}

      {/* mur de balles */}
      <mesh position={[0, wall.center, wall.z]} castShadow receiveShadow>
        <boxGeometry args={[RANGE_HALF_WIDTH * 2 - 1, wall.height, 3.6]} />
        <meshStandardMaterial color="#3f3a34" roughness={0.98} metalness={0} />
      </mesh>
      <mesh position={[0, wall.top - 0.1, wall.z]}>
        <boxGeometry args={[RANGE_HALF_WIDTH * 2 - 0.6, 0.45, 3.8]} />
        <meshStandardMaterial color={palette.snow} roughness={0.9} />
      </mesh>

      {/* structure couverte du pas de tir : toit et mats cote piste */}
      <mesh position={[0, canopy.top, canopy.center]} castShadow receiveShadow>
        <boxGeometry args={[33.4, 0.22, canopy.depth]} />
        <meshStandardMaterial color="#233240" roughness={0.82} metalness={0.1} />
      </mesh>
      {canopy.masts.map((mast) => (
        <mesh key={`mast-${mast.lx}`} position={[mast.lx, (mast.top + mast.base) / 2, mast.lz]} castShadow>
          <cylinderGeometry args={[0.15, 0.19, mast.top - mast.base, 8, 1]} />
          <meshStandardMaterial color="#c9d6e4" roughness={0.5} metalness={0.3} />
        </mesh>
      ))}

      {/* bandeau du site, tendu sur la fascine avant du toit, face a la piste */}
      <mesh position={[0, canopy.top - 1.2, canopy.front]} castShadow>
        <boxGeometry args={[26, 2.4, 0.16]} />
        <meshStandardMaterial color="#0b1622" roughness={0.7} metalness={0.1} />
      </mesh>
      <mesh position={[0, canopy.top - 1.2, canopy.front - 0.1]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[25.6, 2.0]} />
        <meshStandardMaterial
          map={banner ?? undefined}
          color={banner ? '#ffffff' : palette.accent}
          roughness={0.65}
          side={THREE.FrontSide}
        />
      </mesh>
    </group>
  );
}
