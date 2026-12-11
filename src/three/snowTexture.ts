/**
 * Textures de neige generees sur canvas : carte de normales (micro-relief,
 * congeres et grains) et carte de rugosite (surface mate ponctuee de cristaux
 * luisants). Aucun fichier externe, aucune requete : tout est calcule une fois
 * puis mis en cache.
 *
 * Le bruit est periodique : la tuile se referme exactement sur elle-meme, donc
 * la repetition ne montre aucune couture (le miroir, lui, dessinait une trame).
 */

import * as THREE from 'three';
import { fbm2D, hash2, smoothstep } from './noise';

const SIZE = 256;

interface SnowMaps {
  normal: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
}

let cache: SnowMaps | null | undefined;

function fadeCurve(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Bruit de valeur periodique : le raccord de la tuile est exact. */
function periodicValue(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = fadeCurve(x - xi);
  const v = fadeCurve(y - yi);
  const wrap = (k: number): number => ((k % period) + period) % period;
  const a = hash2(wrap(xi), wrap(yi), seed);
  const b = hash2(wrap(xi + 1), wrap(yi), seed);
  const c = hash2(wrap(xi), wrap(yi + 1), seed);
  const d = hash2(wrap(xi + 1), wrap(yi + 1), seed);
  const top = a + (b - a) * u;
  const bottom = c + (d - c) * u;
  return top + (bottom - top) * v;
}

/**
 * fBm periodique. Les octaves doublent la frequence (entier) : la tuile se
 * referme donc exactement sur elle-meme, sans couture a la repetition.
 */
function periodicFbm(x: number, y: number, period: number, seed: number, octaves: number): number {
  let amplitude = 1;
  let frequency = 1;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < octaves; o += 1) {
    sum += (periodicValue(x * frequency, y * frequency, period * frequency, seed + o * 1013) * 2 - 1) * amplitude;
    norm += amplitude;
    amplitude *= 0.5;
    frequency *= 2;
  }
  return norm > 0 ? sum / norm : 0;
}

/** Periodes de base : nombre de cellules de bruit sur le cote de la tuile. */
const PERIOD = 6;

function buildHeight(size: number, seed: number): Float32Array {
  const heights = new Float32Array(size * size);
  const scale = PERIOD / size;
  for (let j = 0; j < size; j += 1) {
    for (let i = 0; i < size; i += 1) {
      const u = i * scale;
      const v = j * scale;
      // congeres douces et rides moyennes. Pas de grain tres fin : a 20 m de
      // la camera il tombe sous le pixel et se lit comme de la neige statique.
      const broad = periodicFbm(u, v, PERIOD, seed + 17, 3);
      const middle = periodicFbm(u * 4, v * 4, PERIOD * 4, seed + 61, 3);
      heights[j * size + i] = broad * 0.52 + middle * 0.48;
    }
  }
  return heights;
}

function makeNormalTexture(heights: Float32Array, size: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2d indisponible');
  const image = ctx.createImageData(size, size);
  const at = (x: number, y: number): number =>
    heights[(((y % size) + size) % size) * size + (((x % size) + size) % size)];
  const strength = 2.7;
  for (let j = 0; j < size; j += 1) {
    for (let i = 0; i < size; i += 1) {
      const dx = (at(i + 1, j) - at(i - 1, j)) * strength;
      const dy = (at(i, j + 1) - at(i, j - 1)) * strength;
      // normale d'une hauteur vue de dessus : (-dh/dx, -dh/dy, 1)
      let nx = -dx;
      let ny = -dy;
      let nz = 1;
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;
      const index = (j * size + i) * 4;
      image.data[index] = Math.round((nx * 0.5 + 0.5) * 255);
      image.data[index + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      image.data[index + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      image.data[index + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.NoColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 8;
  return texture;
}

function makeRoughnessTexture(size: number, seed: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2d indisponible');
  const image = ctx.createImageData(size, size);
  const scale = PERIOD / size;
  const half = size / 2;
  for (let j = 0; j < size; j += 1) {
    for (let i = 0; i < size; i += 1) {
      // variation basse frequence : des plaques de neige plus luisante, pas du grain
      const grain = periodicFbm(i * scale * 2, j * scale * 2, PERIOD * 2, seed + 907, 2) * 0.5 + 0.5;
      // neige mate, legerement plus luisante dans les creux
      const r = 0.82 + grain * 0.12;
      // cristaux epars : petites taches lisses qui accrochent le soleil rasant
      const crystal = hash2(Math.floor(i / 3) % half, Math.floor(j / 3) % half, seed + 401);
      const sparkle = crystal > 0.9975 ? 0.3 : crystal > 0.992 ? 0.5 : 1;
      const value = Math.round(Math.max(0, Math.min(1, r * sparkle)) * 255);
      const index = (j * size + i) * 4;
      image.data[index] = value;
      image.data[index + 1] = value;
      image.data[index + 2] = value;
      image.data[index + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.NoColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.anisotropy = 8;
  return texture;
}

/** Textures de neige partagees (creation paresseuse, null hors navigateur). */
export function snowTextures(): SnowMaps | null {
  if (cache !== undefined) return cache;
  if (typeof document === 'undefined') {
    cache = null;
    return null;
  }
  const seed = 3371;
  const heights = buildHeight(SIZE, seed);
  cache = {
    normal: makeNormalTexture(heights, SIZE),
    roughness: makeRoughnessTexture(SIZE, seed),
  };
  return cache;
}

/**
 * Copie calibree sur l'emprise du terrain : les textures partagees ne sont
 * jamais modifiees (leur `repeat` est global), on clone l'enveloppe.
 */
export function snowMapsFor(extent: number): SnowMaps | null {
  const base = snowTextures();
  if (!base) return null;
  // une tuile de 22 m : le grain reste lisible au sol, la repetition ne se
  // lit pas depuis l'orbite de la vue d'ensemble
  const repeat = Math.max(20, Math.round(extent / 22));
  const normal = base.normal.clone();
  const roughness = base.roughness.clone();
  normal.needsUpdate = true;
  roughness.needsUpdate = true;
  normal.wrapS = THREE.RepeatWrapping;
  normal.wrapT = THREE.RepeatWrapping;
  roughness.wrapS = THREE.RepeatWrapping;
  roughness.wrapT = THREE.RepeatWrapping;
  normal.repeat.set(repeat, repeat);
  roughness.repeat.set(repeat, repeat);
  return { normal, roughness };
}

/** Renvoie l'ecart a la neige lisse, utile pour ponderer le relief. */
export function snowPatchiness(x: number, z: number, seed: number): number {
  return smoothstep(-0.4, 0.4, fbm2D(x * 0.02, z * 0.02, seed + 5, 3));
}

/* ------------------------------------------------------------------ */
/* Orthophoto : remontee vers la neige                                 */
/* ------------------------------------------------------------------ */

const lifted = new WeakMap<THREE.Texture, THREE.CanvasTexture>();

/**
 * L'orthophoto d'hiver de `lib/ortho` reste sombre sur les forets : vue de
 * dessus, le site lit comme une plaque grise. On en derive une copie
 * eclarciee et fondue vers la neige de la palette, sans perdre le trace des
 * pistes et des bois. La texture source n'est jamais modifiee (elle est
 * partagee par le cache).
 */
export function snowLiftTexture(source: THREE.Texture, snowColor: string, strength = 0.42): THREE.Texture {
  if (typeof document === 'undefined') return source;
  const known = lifted.get(source);
  if (known) return known;
  const image = source.image as CanvasImageSource | null | undefined;
  if (!image) return source;
  const width = (image as { width?: number }).width;
  const height = (image as { height?: number }).height;
  if (!width || !height) return source;
  const size = Math.min(1024, width);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return source;
  // eclarcit et desature encore : les pres et clairieres virent au blanc
  // un leger flou efface le grain de la photo satellite (4 m par pixel)
  ctx.filter = 'blur(0.7px) brightness(1.1) saturate(0.72)';
  ctx.drawImage(image, 0, 0, size, size);
  ctx.filter = 'none';
  const tint = new THREE.Color(snowColor);
  const r = Math.round(tint.r * 255);
  const g = Math.round(tint.g * 255);
  const b = Math.round(tint.b * 255);
  ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${strength})`;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = source.flipY;
  texture.wrapS = source.wrapS;
  texture.wrapT = source.wrapT;
  texture.anisotropy = source.anisotropy;
  lifted.set(source, texture);
  return texture;
}