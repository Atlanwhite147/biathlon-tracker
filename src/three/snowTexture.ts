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

/** Renvoie l'ecart a la neige lisse, utile pour ponderer le relief. Helper public de texture neige. */
export function snowPatchiness(x: number, z: number, seed: number): number {
  return smoothstep(-0.4, 0.4, fbm2D(x * 0.02, z * 0.02, seed + 5, 3));
}

/* ------------------------------------------------------------------ */
/* Orthophoto : passage a la neige, sans perdre le dessin               */
/* ------------------------------------------------------------------ */

/**
 * Rampe de couleur de la neige, indexee par la luminance normalisee du site.
 *
 * Les forets restent d'un bleu-vert tres sombre, les pres et clairieres
 * virent au blanc, les chemins ressortent en clair : c'est exactement le
 * contraste de la photo qui dessine le site, mais dans une palette froide.
 * Aucune teinte verte n'est reintroduite.
 */
const SNOW_STOPS: ReadonlyArray<readonly [number, number, number, number]> = [
  [0.0, 0x24, 0x2f, 0x39], // foret dense, en ombre portee
  [0.2, 0x3a, 0x49, 0x56], // lisiere, sous-bois
  [0.45, 0x6d, 0x81, 0x94], // neige tassee, ombres de relief
  [0.7, 0xa8, 0xba, 0xca], // pres enneiges
  [0.9, 0xd6, 0xe2, 0xee], // neige au soleil
  [1.0, 0xf4, 0xf8, 0xfd], // neige plein soleil
];

/** Rampe echantillonnee en 256 entrees exploitables par pixel. */
const STOP_LUT = (() => {
  const red = new Float32Array(256);
  const green = new Float32Array(256);
  const blue = new Float32Array(256);
  for (let i = 0; i < 256; i += 1) {
    const t = i / 255;
    let k = 0;
    while (k < SNOW_STOPS.length - 2 && t > SNOW_STOPS[k + 1][0]) k += 1;
    const a = SNOW_STOPS[k];
    const b = SNOW_STOPS[k + 1];
    const span = Math.max(1e-5, b[0] - a[0]);
    const f = Math.min(1, Math.max(0, (t - a[0]) / span));
    red[i] = (a[1] + (b[1] - a[1]) * f) / 255;
    green[i] = (a[2] + (b[2] - a[2]) * f) / 255;
    blue[i] = (a[3] + (b[3] - a[3]) * f) / 255;
  }
  return { red, green, blue };
})();

/** Texture derivee par site et par reglage : la source reste intacte. */
const lifted = new WeakMap<THREE.Texture, Map<string, THREE.CanvasTexture>>();
/** Marque les copies deja traitees : poser deux fois le voile recreerait l'aplat blanc. */
const alreadyLifted = new WeakSet<THREE.Texture>();

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/** Flou boite separable, en place : sert de reference basse frequence. */
function boxBlur(source: Float32Array, size: number, radius: number): Float32Array {
  const temp = new Float32Array(source.length);
  const out = new Float32Array(source.length);
  const width = radius * 2 + 1;
  for (let y = 0; y < size; y += 1) {
    const row = y * size;
    let acc = 0;
    for (let x = -radius; x <= radius; x += 1) acc += source[row + Math.min(size - 1, Math.max(0, x))];
    for (let x = 0; x < size; x += 1) {
      temp[row + x] = acc / width;
      acc -= source[row + Math.min(size - 1, Math.max(0, x - radius))];
      acc += source[row + Math.min(size - 1, Math.max(0, x + radius + 1))];
    }
  }
  for (let x = 0; x < size; x += 1) {
    let acc = 0;
    for (let y = -radius; y <= radius; y += 1) acc += temp[Math.min(size - 1, Math.max(0, y)) * size + x];
    for (let y = 0; y < size; y += 1) {
      out[y * size + x] = acc / width;
      acc -= temp[Math.min(size - 1, Math.max(0, y - radius)) * size + x];
      acc += temp[Math.min(size - 1, Math.max(0, y + radius + 1)) * size + x];
    }
  }
  return out;
}

/** Luminance d'un percentile (histogramme 4096 classes). */
function percentile(hist: Uint32Array, total: number, fraction: number): number {
  const target = total * fraction;
  let acc = 0;
  for (let i = 0; i < hist.length; i += 1) {
    acc += hist[i];
    if (acc >= target) return i / (hist.length - 1);
  }
  return 1;
}

/**
 * L'orthophoto d'hiver de `lib/ortho` est un gris tres clair : le dessin du
 * site (bois, pres, chemins) y perd son contraste, et le rendu final lit comme
 * une plaque blanche. On en derive une texture de terrain :
 *
 *   1. normalisation robuste de la luminance (percentiles 8 et 92) : un site
 *      sombre (Oberhof) et un site deja clair (Anterselva) retrouvent le meme
 *      etalement, donc la meme lisibilite ;
 *   2. accentuation du detail local (difference a un flou boite) : les
 *      lisiere de foret et les chemins se detachent, le grain JPEG non ;
 *   3. colorisation dans une rampe de neige froide : aucun vert, les bois
 *      restent bleu ardoise, la neige au soleil reste blanche.
 *
 * `strength` est le voile de neige final (0 = photo graduee recoloree, 1 = tout
 * blanc). Il eclaircit surtout les ombres et laisse les hautes lumieres
 * intactes, pour ne pas recreer l'aplat blanc d'avant. La photo a deja recu
 * son eclaircissement d'hiver dans `lib/ortho` : ici on ne remonte que les
 * tons sombres, une seule fois, jamais la neige deja blanche. La texture
 * source n'est jamais modifiee : elle est partagee par le cache de `lib/ortho`.
 */
export function snowLiftTexture(source: THREE.Texture, snowColor: string, strength = 0.22): THREE.Texture {
  if (typeof document === 'undefined') return source;
  // Garde-fou : une copie deja traitee ne doit pas repasser dans la chaine.
  // Sans lui, un second appel superposerait deux voiles et deux expositions.
  if (alreadyLifted.has(source)) return source;
  const key = `${snowColor}|${strength.toFixed(3)}`;
  let perSource = lifted.get(source);
  if (!perSource) {
    perSource = new Map<string, THREE.CanvasTexture>();
    lifted.set(source, perSource);
  }
  const known = perSource.get(key);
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
  // Leger flou : efface le grain JPEG de la photo satellite sans manger les
  // lisieres (l'accentuation de detail vient apres).
  ctx.filter = 'blur(0.4px)';
  ctx.drawImage(image, 0, 0, size, size);
  ctx.filter = 'none';

  const frame = ctx.getImageData(0, 0, size, size);
  const data = frame.data;
  const total = size * size;
  const lum = new Float32Array(total);
  const hist = new Uint32Array(4096);
  for (let i = 0, p = 0; i < total; i += 1, p += 4) {
    const value = (data[p] * 0.2126 + data[p + 1] * 0.7152 + data[p + 2] * 0.0722) / 255;
    lum[i] = value;
    hist[Math.min(4095, Math.round(value * 4095))] += 1;
  }

  // Exposition ramenee sur une mediane commune : la mediane decrit le site
  // (part de foret, part de pres) sans se laisser tirer par les toits ou les
  // routes saturees. Le gain est borne : on corrige l'ecart d'exposition entre
  // sites, on ne reecrit pas leur caractere.
  const median = Math.max(0.05, percentile(hist, total, 0.5));
  const gain = Math.min(1.6, Math.max(0.7, 0.4 / median));

  // Reference basse frequence : l'ecart porte le detail (lisieres, chemins).
  const blur = boxBlur(lum, size, 2);
  const tint = new THREE.Color(snowColor);
  const snowR = tint.r;
  const snowG = tint.g;
  const snowB = tint.b;
  // Teinte d'origine gardee a dose homoeopathique : les chemins de terre et
  // les toits restent distincts de la neige, sans revenir au vert.
  const sourceMix = 0.12;

  for (let i = 0, p = 0; i < total; i += 1, p += 4) {
    const value = lum[i];
    const normalized = value * gain;
    // detail accentue, borne pour ne pas creer de halos
    const detail = Math.max(-0.16, Math.min(0.16, (value - blur[i]) * 1.7));
    const t = clamp01(normalized + detail);
    const index = Math.min(255, Math.max(0, Math.round(t * 255)));
    let r = STOP_LUT.red[index];
    let g = STOP_LUT.green[index];
    let b = STOP_LUT.blue[index];
    r = r * (1 - sourceMix) + (data[p] / 255) * sourceMix;
    g = g * (1 - sourceMix) + (data[p + 1] / 255) * sourceMix;
    b = b * (1 - sourceMix) + (data[p + 2] / 255) * sourceMix;
    // Voile de neige : il porte sur les tons sombres, pas sur la neige deja
    // blanche. Un melange uniforme recreerait la plaque blanche d'avant.
    const veil = strength * (1 - t * 0.6);
    data[p] = Math.round((r + (snowR - r) * veil) * 255);
    data[p + 1] = Math.round((g + (snowG - g) * veil) * 255);
    data[p + 2] = Math.round((b + (snowB - b) * veil) * 255);
    data[p + 3] = 255;
  }
  ctx.putImageData(frame, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = source.flipY;
  texture.wrapS = source.wrapS;
  texture.wrapT = source.wrapT;
  texture.anisotropy = source.anisotropy;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  alreadyLifted.add(texture);
  perSource.set(key, texture);
  return texture;
}