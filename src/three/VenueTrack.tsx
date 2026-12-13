/**
 * Piste : ruban de neige damassee de 7 m, sureleve de 0,15 m au-dessus du
 * terrain, liseré sombre continu sur les deux bords et ligne centrale
 * pointillee bleu glace.
 *
 * Objectif de lecture : le trace doit etre evident de loin (vue d'ensemble)
 * comme de pres. Trois signaux se cumulent :
 *  - une surface plus claire que la neige du terrain, texturee "damassee" ;
 *  - deux liserés sombres de 0,25 m qui dessinent le contour de la piste ;
 *  - une ligne centrale pointillee (3 m de tiret tous les 6 m) dont la
 *    matiere n'est pas soumise au brouillard : elle reste vive a distance.
 *
 * Les deux bords du ruban sont poses sur la hauteur du terrain (lue avec la
 * meme fonction que le maillage), ce qui evite tout flottement en devers.
 */

import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { VenueGeometry, VenuePalette } from '../data/types';
import { hash2, makeRng } from './noise';
import { TRACK_LIFT, terrainSurfaceHeight, trackLength } from './venue';
import { labelTexture } from './venueKit';

/** Demi-largeur du ruban : 7 m au total, largeur d'une piste de biathlon. */
const HALF_WIDTH = 3.5;
/** Largeur du liseré sombre de bord, en metres. */
const EDGE_WIDTH = 0.25;
/** Demi-largeur de la ligne centrale pointillee, en metres. */
const CENTER_HALF = 0.85;
/** Longueur d'un tiret et periode du pointille, en metres. */
const DASH_LENGTH = 3;
const DASH_PERIOD = 6;
/** Periode de la texture de damage (une repetition tous les 5 m). */
const GROOM_PERIOD = 5;
/** Couleur de la ligne centrale : bleu glace sature, lisible sur la neige. */
const CENTER_COLOR = '#0e9ad4';

interface Strip {
  offset: number;
  halfWidth: number;
  lift: number;
  color: THREE.Color;
  variation: number;
}

/* ------------------------------------------------------------------ */
/* Texture de damage                                                   */
/* ------------------------------------------------------------------ */

let grooming: THREE.CanvasTexture | null = null;

/**
 * Texture de neige damassee : stries longitudinales fines (sens de la
 * glisse) et grain leger. Blanche a 92-100 %, elle teinte la surface sans
 * jamais assombrir le trace.
 */
function groomingTexture(): THREE.CanvasTexture | null {
  if (grooming) return grooming;
  if (typeof document === 'undefined') return null;

  const width = 64;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const image = ctx.createImageData(width, height);
  let seed = 0x9e3779b9;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // stries longitudinales : la luminosite ne depend que de la largeur
      const groove = 0.5 + 0.5 * Math.sin((x / width) * Math.PI * 2 * 13);
      const grain = rand() * 0.035;
      const value = 0.9 + groove * 0.06 + grain;
      const offset = (y * width + x) * 4;
      image.data[offset] = Math.min(255, Math.round(255 * value));
      image.data[offset + 1] = Math.min(255, Math.round(255 * value));
      image.data[offset + 2] = Math.min(255, Math.round(255 * (value + 0.01)));
      image.data[offset + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  grooming = texture;
  return texture;
}

/* ------------------------------------------------------------------ */
/* Ruban                                                               */
/* ------------------------------------------------------------------ */

/** Distances cumulees le long de la boucle (longueur n + 1, dernier = total). */
function cumulativeDistances(track: VenueGeometry['track']): Float64Array {
  const n = track.length;
  const dist = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const a = track[i];
    const b = track[(i + 1) % n];
    dist[i + 1] = dist[i] + Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 + (b[2] - a[2]) ** 2);
  }
  return dist;
}

/**
 * Bandes du ruban. La surface est isolee des details (liserés, traces de
 * fartage) : elle seule recoit une emissivite douce, qui la garde plus claire
 * que la neige du terrain meme a contre-jour. Les liserés restent sombres.
 */
function ribbonStrips(palette: VenuePalette): { halo: Strip[]; surface: Strip[]; details: Strip[] } {
  const snow = new THREE.Color(palette.snow);
  // surface nettement plus claire que la neige du terrain
  const surface = snow.clone().lerp(new THREE.Color('#ffffff'), 0.9);
  // liseré presque noir : il reste lisible sur la neige comme sur la roche
  const edge = new THREE.Color('#0c1722');
  // traces de fartage : bleu-gris doux, elles ne concurrencent pas la ligne
  const groove = snow.clone().lerp(new THREE.Color('#9fbdd8'), 0.55).multiplyScalar(0.95);
  const edgeOffset = HALF_WIDTH - EDGE_WIDTH / 2;
  // Halo : une bande large et translucide sous le ruban. De loin, un ruban de
  // 7 m n'est plus que deux pixels ; le halo rend le trace lisible en vue
  // d'ensemble sans grossir la piste elle-meme.
  const halo = [
    { offset: 0, halfWidth: HALF_WIDTH + 6.5, lift: TRACK_LIFT - 0.02, color: surface, variation: 0.0 },
  ];

  return {
    halo,
    surface: [{ offset: 0, halfWidth: HALF_WIDTH, lift: TRACK_LIFT, color: surface, variation: 0.022 }],
    details: [
      { offset: 0, halfWidth: 0.55, lift: TRACK_LIFT + 0.04, color: snow.clone().lerp(new THREE.Color('#0e9ad4'), 0.85), variation: 0.01 },
      { offset: -edgeOffset, halfWidth: EDGE_WIDTH / 2, lift: TRACK_LIFT + 0.06, color: edge, variation: 0.0 },
      { offset: edgeOffset, halfWidth: EDGE_WIDTH / 2, lift: TRACK_LIFT + 0.06, color: edge, variation: 0.0 },
      { offset: -1.15, halfWidth: 0.3, lift: TRACK_LIFT + 0.12, color: groove, variation: 0.03 },
      { offset: 1.15, halfWidth: 0.3, lift: TRACK_LIFT + 0.12, color: groove, variation: 0.03 },
    ],
  };
}

function buildRibbonGeometry(geometry: VenueGeometry, strips: Strip[]): THREE.BufferGeometry {
  const track = geometry.track;
  const n = track.length;
  const dist = cumulativeDistances(track);
  const seed = geometry.profile.seed;

  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const seed2 = seed >>> 0;
  const tint = new THREE.Color();

  for (let s = 0; s < strips.length; s++) {
    const strip = strips[s];
    for (let i = 0; i < n; i++) {
      const current = track[i];
      const next = track[(i + 1) % n];
      const prev = track[(i - 1 + n) % n];

      // tangente lissee (voisins) : pas de cassure sur les appuis
      let tx = next[0] - prev[0];
      let tz = next[2] - prev[2];
      const len = Math.sqrt(tx * tx + tz * tz) || 1;
      tx /= len;
      tz /= len;
      const px = tz;
      const pz = -tx;

      const shade = 1 - strip.variation * 0.5 + hash2(i, s, seed2) * strip.variation;
      tint.copy(strip.color).multiplyScalar(shade);

      const lx = current[0] + px * (strip.offset + strip.halfWidth);
      const lz = current[2] + pz * (strip.offset + strip.halfWidth);
      const rx = current[0] + px * (strip.offset - strip.halfWidth);
      const rz = current[2] + pz * (strip.offset - strip.halfWidth);
      const ly = Math.max(terrainSurfaceHeight(geometry, lx, lz), current[1]) + strip.lift;
      const ry = Math.max(terrainSurfaceHeight(geometry, rx, rz), current[1]) + strip.lift;

      // section suivante : sa normale propre, sinon le ruban se tord
      const nextPoint = track[(i + 1) % n];
      const nextTx = nextPoint[0] - current[0];
      const nextTz = nextPoint[2] - current[2];
      const nextLen = Math.sqrt(nextTx * nextTx + nextTz * nextTz) || 1;
      const npx = nextTz / nextLen;
      const npz = -nextTx / nextLen;
      const nlx = nextPoint[0] + npx * (strip.offset + strip.halfWidth);
      const nlz = nextPoint[2] + npz * (strip.offset + strip.halfWidth);
      const nrx = nextPoint[0] + npx * (strip.offset - strip.halfWidth);
      const nrz = nextPoint[2] + npz * (strip.offset - strip.halfWidth);
      const nly = Math.max(terrainSurfaceHeight(geometry, nlx, nlz), nextPoint[1]) + strip.lift;
      const nry = Math.max(terrainSurfaceHeight(geometry, nrx, nrz), nextPoint[1]) + strip.lift;

      const v0 = dist[i] / GROOM_PERIOD;
      const v1 = (dist[i + 1] || dist[i] + 1) / GROOM_PERIOD;

      const push = (
        x: number,
        y: number,
        z: number,
        u: number,
        v: number,
      ): void => {
        positions.push(x, y, z);
        colors.push(tint.r, tint.g, tint.b);
        uvs.push(u, v);
      };

      // u = 0 a gauche, u = 1 a droite (texture de damage transversale)
      push(lx, ly, lz, 0, v0);
      push(rx, ry, rz, 1, v0);
      push(nrx, nry, nrz, 1, v1);
      push(lx, ly, lz, 0, v0);
      push(nrx, nry, nrz, 1, v1);
      push(nlx, nly, nlz, 0, v1);
    }
  }

  const ribbon = new THREE.BufferGeometry();
  ribbon.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  ribbon.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  ribbon.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  ribbon.computeVertexNormals();
  ribbon.computeBoundingSphere();
  return ribbon;
}

/* ------------------------------------------------------------------ */
/* Ligne centrale pointillee                                           */
/* ------------------------------------------------------------------ */

interface TrackSample {
  x: number;
  y: number;
  z: number;
  px: number;
  pz: number;
}

/** Echantillon a une abscisse curviligne donnee, pose sur la surface du ruban. */
function sampleAtDistance(
  geometry: VenueGeometry,
  dist: Float64Array,
  distance: number,
): TrackSample {
  const track = geometry.track;
  const n = track.length;
  const total = dist[n];
  let target = distance % total;
  if (target < 0) target += total;

  let i = 0;
  while (i < n - 1 && dist[i + 1] < target) i++;
  const segLen = dist[i + 1] - dist[i] || 1;
  const t = (target - dist[i]) / segLen;
  const a = track[i];
  const b = track[(i + 1) % n];

  const x = a[0] + (b[0] - a[0]) * t;
  const y = a[1] + (b[1] - a[1]) * t;
  const z = a[2] + (b[2] - a[2]) * t;

  let tx = b[0] - a[0];
  let tz = b[2] - a[2];
  const len = Math.sqrt(tx * tx + tz * tz) || 1;
  tx /= len;
  tz /= len;
  const px = tz;
  const pz = -tx;

  // hauteur du ruban au centre : moyenne des deux bords (comme le quad)
  const ly = Math.max(terrainSurfaceHeight(geometry, x + px * HALF_WIDTH, z + pz * HALF_WIDTH), y) + TRACK_LIFT;
  const ry = Math.max(terrainSurfaceHeight(geometry, x - px * HALF_WIDTH, z - pz * HALF_WIDTH), y) + TRACK_LIFT;

  return { x, y: (ly + ry) / 2 + 0.035, z, px, pz };
}

function buildCenterline(geometry: VenueGeometry): THREE.BufferGeometry {
  const dist = cumulativeDistances(geometry.track);
  const total = dist[geometry.track.length];
  const dashCount = Math.max(1, Math.floor(total / DASH_PERIOD));
  const positions: number[] = [];
  const segments = 2;

  for (let dash = 0; dash < dashCount; dash++) {
    const start = dash * DASH_PERIOD;
    const end = start + DASH_LENGTH;
    let previous: TrackSample | null = null;
    for (let k = 0; k <= segments; k++) {
      const sample = sampleAtDistance(geometry, dist, start + ((end - start) * k) / segments);
      if (previous) {
        const ax = previous.x + previous.px * CENTER_HALF;
        const az = previous.z + previous.pz * CENTER_HALF;
        const bx = previous.x - previous.px * CENTER_HALF;
        const bz = previous.z - previous.pz * CENTER_HALF;
        const cx = sample.x - sample.px * CENTER_HALF;
        const cz = sample.z - sample.pz * CENTER_HALF;
        const dx = sample.x + sample.px * CENTER_HALF;
        const dz = sample.z + sample.pz * CENTER_HALF;
        positions.push(ax, previous.y, az, bx, previous.y, bz, cx, sample.y, cz);
        positions.push(ax, previous.y, az, cx, sample.y, cz, dx, sample.y, dz);
      }
      previous = sample;
    }
  }

  const centerline = new THREE.BufferGeometry();
  centerline.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  centerline.computeVertexNormals();
  centerline.computeBoundingSphere();
  return centerline;
}

/* ------------------------------------------------------------------ */
/* Fanions                                                             */
/* ------------------------------------------------------------------ */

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
      const x = current[0] + px * side * (HALF_WIDTH + 1.15);
      const z = current[2] + pz * side * (HALF_WIDTH + 1.15);
      const y = terrainSurfaceHeight(geometry, x, z) + TRACK_LIFT;
      const roll = rng.next();
      const color = roll < 0.42 ? accent : roll < 0.82 ? white : dark;
      entries.push({ x, y, z, yaw, color });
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

/* ------------------------------------------------------------------ */
/* Composant                                                           */
/* ------------------------------------------------------------------ */

const scratchFlagColor = new THREE.Color();

interface Props {
  geometry: VenueGeometry;
  palette: VenuePalette;
}

export default function VenueTrack({ geometry, palette }: Props) {
  const strips = useMemo(() => ribbonStrips(palette), [palette]);
  const halo = useMemo(() => buildRibbonGeometry(geometry, strips.halo), [geometry, strips.halo]);
  const surface = useMemo(() => buildRibbonGeometry(geometry, strips.surface), [geometry, strips.surface]);
  const details = useMemo(() => buildRibbonGeometry(geometry, strips.details), [geometry, strips.details]);
  const centerline = useMemo(() => buildCenterline(geometry), [geometry]);
  const flags = useMemo(() => buildFlags(geometry, palette), [geometry, palette]);
  const damage = useMemo(() => groomingTexture(), []);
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
      {/* ruban : surface damassee, nettement plus claire que la neige */}
      {/* halo translucide : rend le trace lisible a 700 m */}
      <mesh geometry={halo} renderOrder={1}>
        <meshBasicMaterial
          color="#e8f2ff"
          transparent
          opacity={0.42}
          depthWrite={false}
          side={THREE.DoubleSide}
          polygonOffset
          polygonOffsetFactor={-3}
          polygonOffsetUnits={-6}
        />
      </mesh>
      <mesh geometry={surface} receiveShadow renderOrder={2}>
        <meshStandardMaterial
          vertexColors
          map={damage ?? undefined}
          roughness={0.86}
          metalness={0}
          envMapIntensity={0.2}
          emissive="#cfe4f5"
          emissiveIntensity={0.42}
          polygonOffset
          polygonOffsetFactor={-4}
          polygonOffsetUnits={-8}
        />
      </mesh>

      {/* liserés sombres de bord et traces de fartage */}
      <mesh geometry={details} receiveShadow renderOrder={3}>
        <meshStandardMaterial
          vertexColors
          roughness={0.9}
          metalness={0}
          polygonOffset
          polygonOffsetFactor={-6}
          polygonOffsetUnits={-12}
        />
      </mesh>

      {/* ligne centrale : matiere non soumise au brouillard, elle reste vive */}
      <mesh geometry={centerline} renderOrder={4}>
        <meshBasicMaterial
          color={CENTER_COLOR}
          toneMapped={false}
          fog={false}
          side={THREE.DoubleSide}
          polygonOffset
          polygonOffsetFactor={-8}
          polygonOffsetUnits={-16}
        />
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
        <mesh position={[0, TRACK_LIFT + 0.04, 0]} receiveShadow>
          <boxGeometry args={[HALF_WIDTH * 2 + 1.6, 0.05, 0.8]} />
          <meshStandardMaterial color="#16202c" roughness={0.85} />
        </mesh>
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * (HALF_WIDTH + 2.6), 3.2, 0]} castShadow>
            <cylinderGeometry args={[0.16, 0.2, 6.4, 8, 1]} />
            <meshStandardMaterial color="#c8d3e0" roughness={0.5} metalness={0.35} />
          </mesh>
        ))}
        <mesh position={[0, 6.3, 0]} castShadow>
          <boxGeometry args={[HALF_WIDTH * 2 + 5.6, 1.9, 0.28]} />
          <meshStandardMaterial color="#0d1b2a" roughness={0.65} metalness={0.1} />
        </mesh>
        {[-1, 1].map((side) => (
          <mesh key={side} position={[0, 6.3, side * 0.16]} rotation={[0, side > 0 ? Math.PI : 0, 0]}>
            <planeGeometry args={[HALF_WIDTH * 2 + 5.2, 1.6]} />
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
