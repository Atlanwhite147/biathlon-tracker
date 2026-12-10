/**
 * Bruit procedural deterministe, sans dependance.
 *
 * Tout repose sur des operations entieres 32 bits (Math.imul / xor / shifts),
 * donc le resultat est bit pour bit identique d'un appel a l'autre et d'une
 * machine a l'autre, pour une meme graine. Aucun Math.random, aucune horloge.
 */

/** Melange entier 32 bits : renvoie un flottant dans [0, 1). */
export function hash2(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iy | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Hash d'une chaine vers [0, 1) : sert a deriver une identite stable (couloir, couleur). */
export function hashString(value: string, seed = 0): number {
  let h = 0x811c9dc5 ^ (seed | 0);
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Generateur pseudo-aleatoire a etat (mulberry32), deterministe pour une graine donnee. */
export interface Rng {
  /** flottant dans [0, 1) */
  next(): number;
  /** flottant dans [min, max) */
  range(min: number, max: number): number;
  /** entier dans [0, n) */
  int(n: number): number;
}

export function makeRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (min, max) => min + (max - min) * next(),
    int: (n) => Math.floor(next() * n),
  };
}

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Ramene une valeur dans [0, 1). */
export function wrap01(value: number): number {
  const v = value % 1;
  return v < 0 ? v + 1 : v;
}

/** Ecart signe le plus court entre deux positions cycliques, dans [-0.5, 0.5). */
export function wrapDelta(delta: number): number {
  let d = wrap01(delta);
  if (d >= 0.5) d -= 1;
  return d;
}

/** Interpolation lisse (Hermite) entre e0 et e1 ; fonctionne aussi si e0 > e1. */
export function smoothstep(e0: number, e1: number, x: number): number {
  const denom = e1 - e0;
  const t = denom === 0 ? (x < e0 ? 0 : 1) : clamp01((x - e0) / denom);
  return t * t * (3 - 2 * t);
}

/** Courbe d'adoucissement quintique, plus douce aux extremites. */
function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Bruit de valeur 2D dans [0, 1]. */
export function valueNoise2D(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = fade(x - xi);
  const v = fade(y - yi);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  const top = a + (b - a) * u;
  const bottom = c + (d - c) * u;
  return top + (bottom - top) * v;
}

/** Somme de bruits de valeur (fBm) centree sur 0, amplitude ~[-1, 1]. */
export function fbm2D(x: number, y: number, seed: number, octaves = 4, gain = 0.5, lacunarity = 2.03): number {
  let amplitude = 1;
  let frequency = 1;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += (valueNoise2D(x * frequency, y * frequency, seed + o * 1013) * 2 - 1) * amplitude;
    norm += amplitude;
    amplitude *= gain;
    frequency *= lacunarity;
  }
  return norm > 0 ? sum / norm : 0;
}
