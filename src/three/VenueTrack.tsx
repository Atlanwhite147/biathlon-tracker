/**
 * Piste : ruban de neige damassee sureleve de 0,15 m, deux traces de fartage
 * plus sombres, fanions tous les 10 m et portique d'arrivee.
 *
 * Les deux bords du ruban sont poses sur la hauteur du terrain (lue avec la
 * meme triangulation que le maillage), ce qui evite tout flottement en devers.
 */

import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { VenueGeometry, VenuePalette } from '../data/types';
import { hash2, makeRng } from './noise';
import { TRACK_LIFT, TRACK_WIDTH, groundHeight, trackLength } from './venue';
import { labelTexture } from './venueKit';

interface Strip {
  offset: number;
  halfWidth: number;
  lift: number;
  color: THREE.Color;
  variation: number;
}

function buildRibbonGeometry(geometry: VenueGeometry, palette: VenuePalette): THREE.BufferGeometry {
  const track = geometry.track;
  const n = track.length;
  const baseColor = new THREE.Color(palette.snow).multiplyScalar(1.05).lerp(new THREE.Color('#ffffff'), 0.5);
  const groomed = new THREE.Color(palette.snow).multiplyScalar(0.88);
  const fresh = new THREE.Color('#ffffff');

  const strips: Strip[] = [
    // ourlets de neige fraiche le long des bords
    { offset: -TRACK_WIDTH / 2 - 0.4, halfWidth: 0.6, lift: TRACK_LIFT - 0.03, color: fresh, variation: 0.03 },
    { offset: TRACK_WIDTH / 2 + 0.4, halfWidth: 0.6, lift: TRACK_LIFT - 0.03, color: fresh, variation: 0.03 },
    { offset: 0, halfWidth: TRACK_WIDTH / 2, lift: TRACK_LIFT, color: baseColor, variation: 0.045 },
    // deux traces de fartage
    { offset: -1.05, halfWidth: 0.32, lift: TRACK_LIFT + 0.015, color: groomed, variation: 0.035 },
    { offset: 1.05, halfWidth: 0.32, lift: TRACK_LIFT + 0.015, color: groomed, variation: 0.035 },
  ];

  const positions: number[] = [];
  const colors: number[] = [];
  const seed = geometry.profile.seed;
  const tint = new THREE.Color();

  for (let s = 0; s < strips.length; s++) {
    const strip = strips[s];
    for (let i = 0; i < n; i++) {
      const current = track[i];
      const next = track[(i + 1) % n];
      const prev = track[(i - 1 + n) % n];
      let tx = next[0] - prev[0];
      let tz = next[2] - prev[2];
      const len = Math.sqrt(tx * tx + tz * tz) || 1;
      tx /= len;
      tz /= len;
      const px = tz;
      const pz = -tx;

      const shade = 1 - strip.variation * 0.5 + hash2(i, s, seed) * strip.variation;
      tint.copy(strip.color).multiplyScalar(shade);

      const lx = current[0] + px * (strip.offset + strip.halfWidth);
      const lz = current[2] + pz * (strip.offset + strip.halfWidth);
      const rx = current[0] + px * (strip.offset - strip.halfWidth);
      const rz = current[2] + pz * (strip.offset - strip.halfWidth);
      const ly = Math.max(groundHeight(geometry, lx, lz), current[1]) + strip.lift;
      const ry = Math.max(groundHeight(geometry, rx, rz), current[1]) + strip.lift;

      // deux sommets par section, mis bout a bout en quads
      const left: [number, number, number] = [lx, ly, lz];
      const right: [number, number, number] = [rx, ry, rz];
      const nextIndex = (i + 1) % n;
      const nextPoint = track[nextIndex];
      const nextTx = nextPoint[0] - current[0];
      const nextTz = nextPoint[2] - current[2];
      const nextLen = Math.sqrt(nextTx * nextTx + nextTz * nextTz) || 1;
      const npx = nextTz / nextLen;
      const npz = -nextTx / nextLen;
      const nlx = nextPoint[0] + npx * (strip.offset + strip.halfWidth);
      const nlz = nextPoint[2] + npz * (strip.offset + strip.halfWidth);
      const nrx = nextPoint[0] + npx * (strip.offset - strip.halfWidth);
      const nrz = nextPoint[2] + npz * (strip.offset - strip.halfWidth);
      const nly = Math.max(groundHeight(geometry, nlx, nlz), nextPoint[1]) + strip.lift;
      const nry = Math.max(groundHeight(geometry, nrx, nrz), nextPoint[1]) + strip.lift;

      const quad: ReadonlyArray<readonly [number, number, number]> = [
        left,
        right,
        [nrx, nry, nrz],
        left,
        [nrx, nry, nrz],
        [nlx, nly, nlz],
      ];
      for (const vertex of quad) {
        positions.push(vertex[0], vertex[1], vertex[2]);
        colors.push(tint.r, tint.g, tint.b);
      }
    }
  }

  const geometryRibbon = new THREE.BufferGeometry();
  geometryRibbon.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometryRibbon.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometryRibbon.computeVertexNormals();
  geometryRibbon.computeBoundingSphere();
  return geometryRibbon;
}

interface FlagData {
  count: number;
  poles: Float32Array;
  pennants: Float32Array;
  colors: Float32Array;
}

function buildFlags(geometry: VenueGeometry, palette: VenuePalette): FlagData {
  const track = geometry.track;
  const n = track.length;
  const length = trackLength(geometry);
  const spacing = length / n;
  const stride = Math.max(1, Math.round(10 / Math.max(0.1, spacing)));
  const rng = makeRng((geometry.profile.seed ^ 0x51a3) >>> 0);
  const accent = new THREE.Color(palette.accent);
  const white = new THREE.Color('#f7fbff');
  const dark = new THREE.Color(palette.skyTop).multiplyScalar(0.8);

  const entries: Array<{ x: number; y: number; z: number; yaw: number; color: THREE.Color }> = [];
  let index = 0;
  for (let i = 0; i < n; i += stride) {
    const current = track[i];
    const next = track[(i + 1) % n];
    const prev = track[(i - 1 + n) % n];
    let tx = next[0] - prev[0];
    let tz = next[2] - prev[2];
    const len = Math.sqrt(tx * tx + tz * tz) || 1;
    tx /= len;
    tz /= len;
    const px = tz;
    const pz = -tx;
    const yaw = Math.atan2(tx, tz);

    for (const side of [-1, 1]) {
      const x = current[0] + px * side * (TRACK_WIDTH / 2 + 1.15);
      const z = current[2] + pz * side * (TRACK_WIDTH / 2 + 1.15);
      const y = groundHeight(geometry, x, z) + TRACK_LIFT;
      const roll = rng.next();
      const color = roll < 0.42 ? accent : roll < 0.82 ? white : dark;
      entries.push({ x, y, z, yaw, color });
      index++;
    }
  }

  const count = entries.length;
  const poles = new Float32Array(count * 16);
  const pennants = new Float32Array(count * 16);
  const colors = new Float32Array(count * 3);
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const axis = new THREE.Vector3(0, 1, 0);
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3(1, 1, 1);

  for (let i = 0; i < count; i++) {
    const entry = entries[i];
    quaternion.setFromAxisAngle(axis, entry.yaw);
    position.set(entry.x, entry.y + 0.75, entry.z);
    matrix.compose(position, quaternion, scale);
    matrix.toArray(poles, i * 16);

    position.set(entry.x, entry.y + 1.28, entry.z);
    matrix.compose(position, quaternion, scale);
    matrix.toArray(pennants, i * 16);

    colors[i * 3] = entry.color.r;
    colors[i * 3 + 1] = entry.color.g;
    colors[i * 3 + 2] = entry.color.b;
  }

  return { count, poles, pennants, colors };
}

const scratchFlagColor = new THREE.Color();

interface Props {
  geometry: VenueGeometry;
  palette: VenuePalette;
}

export default function VenueTrack({ geometry, palette }: Props) {
  const ribbon = useMemo(() => buildRibbonGeometry(geometry, palette), [geometry, palette]);
  const flags = useMemo(() => buildFlags(geometry, palette), [geometry, palette]);
  const poleMesh = useRef<THREE.InstancedMesh>(null);
  const pennantMesh = useRef<THREE.InstancedMesh>(null);

  const finish = useMemo(() => {
    const track = geometry.track;
    const a = track[0];
    const b = track[1 % track.length];
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    const len = Math.sqrt(dx * dx + dz * dz) || 1;
    return { x: a[0], y: a[1], z: a[2], fx: dx / len, fz: dz / len, yaw: Math.atan2(dx, dz) };
  }, [geometry]);

  const banner = useMemo(
    () =>
      labelTexture({
        title: 'Arrivee',
        subtitle: geometry.profile.name,
        background: '#0d1b2a',
        foreground: '#f4f8ff',
        accent: palette.accent,
        width: 1024,
        height: 192,
      }),
    [geometry.profile.name, palette.accent],
  );

  const flagCount = Math.max(1, flags.count);

  useLayoutEffect(() => {
    const poles = poleMesh.current;
    const pennants = pennantMesh.current;
    if (!poles || !pennants || flags.count === 0) return;
    (poles.instanceMatrix.array as Float32Array).set(flags.poles);
    (pennants.instanceMatrix.array as Float32Array).set(flags.pennants);
    poles.instanceMatrix.needsUpdate = true;
    pennants.instanceMatrix.needsUpdate = true;
    const poleColor = new THREE.Color('#dfe8f3');
    for (let i = 0; i < flags.count; i++) {
      poles.setColorAt(i, poleColor);
      pennants.setColorAt(i, scratchFlagColor.setRGB(flags.colors[i * 3], flags.colors[i * 3 + 1], flags.colors[i * 3 + 2]));
    }
    if (poles.instanceColor) poles.instanceColor.needsUpdate = true;
    if (pennants.instanceColor) pennants.instanceColor.needsUpdate = true;
    poles.computeBoundingSphere();
    pennants.computeBoundingSphere();
  }, [flags]);

  return (
    <group>
      <mesh geometry={ribbon} receiveShadow>
        <meshStandardMaterial vertexColors roughness={0.9} metalness={0} />
      </mesh>

      {/* fanions */}
      <instancedMesh ref={poleMesh} visible={flags.count > 0} args={[undefined, undefined, flagCount]} frustumCulled={false}>
        <cylinderGeometry args={[0.045, 0.045, 1.5, 5, 1]} />
        <meshStandardMaterial color="#e8eef6" roughness={0.7} metalness={0.15} />
      </instancedMesh>
      <instancedMesh ref={pennantMesh} visible={flags.count > 0} args={[undefined, undefined, flagCount]} frustumCulled={false}>
        <boxGeometry args={[0.62, 0.34, 0.05]} />
        <meshStandardMaterial color="#ffffff" roughness={0.75} metalness={0} />
      </instancedMesh>

      {/* ligne et portique d'arrivee */}
      <group position={[finish.x, finish.y, finish.z]} rotation={[0, finish.yaw, 0]}>
        <mesh position={[0, TRACK_LIFT + 0.03, 0]} receiveShadow>
          <boxGeometry args={[TRACK_WIDTH + 1.6, 0.05, 0.8]} />
          <meshStandardMaterial color="#16202c" roughness={0.85} />
        </mesh>
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * (TRACK_WIDTH / 2 + 2.6), 3.2, 0]} castShadow>
            <cylinderGeometry args={[0.16, 0.2, 6.4, 8, 1]} />
            <meshStandardMaterial color="#c8d3e0" roughness={0.5} metalness={0.35} />
          </mesh>
        ))}
        <mesh position={[0, 6.3, 0]} castShadow>
          <boxGeometry args={[TRACK_WIDTH + 5.6, 1.9, 0.28]} />
          <meshStandardMaterial color="#0d1b2a" roughness={0.65} metalness={0.1} />
        </mesh>
        {[-1, 1].map((side) => (
          <mesh key={side} position={[0, 6.3, side * 0.16]} rotation={[0, side > 0 ? Math.PI : 0, 0]}>
            <planeGeometry args={[TRACK_WIDTH + 5.2, 1.6]} />
            <meshStandardMaterial
              map={banner ?? undefined}
              color={banner ? '#ffffff' : palette.accent}
              roughness={0.7}
              side={THREE.FrontSide}
            />
          </mesh>
        ))}
      </group>
    </group>
  );
}
