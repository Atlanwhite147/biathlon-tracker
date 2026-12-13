/**
 * Construction procedurale d'un site de biathlon.
 *
 * Le site tient dans une emprise d'environ 1200 x 800 m : boucle de piste
 * fermee d'environ profile.lapLength, stade (pas de tir + tribunes) au centre,
 * relief vallonne genere par fBm et creuse par un massif dont l'amplitude suit
 * profile.climb.
 *
 * Repère du monde : 1 unite = 1 metre, X = est, Z = sud (donc -Z = nord),
 * Y = altitude relative au parvis du stade (le stade est a Y = 0).
 *
 * Determinisme : seules des operations arithmetiques IEEE et le bruit de
 * valeur de ./noise sont utilises. Meme profile.seed => meme relief, meme trace.
 */

import type { VenueGeometry, VenuePalette, VenueProfile } from '../data/types';
import { clamp, fbm2D, lerp, makeRng, smoothstep } from './noise';

const DEG = Math.PI / 180;

/** Nombre de points du trace (contrat : ~400). */
export const TRACK_SAMPLES = 400;
/** Resolution de la grille de relief (contrat : 64 x 64). */
export const HEIGHTFIELD_SAMPLES = 64;
/** Etendue du terrain, en metres. */
export const WORLD_SIZE = 1400;
/** Largeur de la piste damassee, en metres. Constante du contrat de scène. */
export const TRACK_WIDTH = 7.2;
/** Surélévation du ruban de piste au-dessus du terrain, en metres. */
export const TRACK_LIFT = 0.45;
/** Nombre de pas de tir (etages) : un par entree de shootingLines. */
export const SHOOTING_STAGES = 4;
/** Nombre de couloirs du pas de tir. */
export const SHOOTING_LANES = 5;
/** Ecart entre deux couloirs, en metres. */
export const LANE_SPACING = 5.2;
/** Distance ligne de tir -> cibles, en metres. */
export const RANGE_DEPTH = 45;
/** Demi-largeur du pas de tir, en metres. */
export const RANGE_HALF_WIDTH = 17;

/** Ecart perpendiculaire entre l'axe de la piste et la ligne de tir, en metres. */
const RANGE_SIDE_OFFSET = 30;
/** Distance minimale entre l'axe de la piste et l'emprise d'un gradin, en metres. */
const STAND_EDGE_CLEARANCE = 16;
/** Marge entre l'axe de tir et le bord avant des gradins, en metres : elle degage les tapis. */
const STAND_RANGE_GAP = 4;
/** Espace entre deux gradins, le long de la ligne de tir, en metres. */
const STAND_GAP = 3;
/** Largeur minimale d'un gradin, en metres. */
const STAND_MIN_WIDTH = 10;
/** Longueur de ligne couverte par l'ensemble des gradins, espaces exclus, en metres. */
const STAND_BAND = 72;
/** Rayon de recherche autour du stade OSM, en metres. */
const RANGE_SEARCH_BAND = 140;
/** Tolerance de rectitude de l'ancre : 0,06 rad, soit environ 3,5 degres. */
const RANGE_STRAIGHT_TOLERANCE = 0.06;

const DEFAULT_PALETTE: VenuePalette = {
  snow: '#eef3f9',
  ground: '#5d6570',
  tree: '#1d3529',
  skyTop: '#1c3f66',
  skyBottom: '#cfe0ee',
  accent: '#e2403c',
};

const TERRAIN_AMPLITUDE: Record<string, number> = {
  alpine: 68,
  forest: 34,
  nordic: 20,
  plateau: 10,
};

const TERRAIN_TREE_LINE: Record<string, number> = {
  alpine: 135,
  forest: 100,
  nordic: 900,
  plateau: 80,
};

interface Vec2 {
  x: number;
  z: number;
}

/**
 * Points de controle de la boucle, en repere "stade" :
 * +Z = direction de tir, l'arrivee est devant les tribunes (z = -70),
 * la ligne de tir est a z = 0, les cibles a z = +42.
 *
 * Topologie : deux lobes (est et ouest) greffes sur le stade, donc aucun
 * croisement de trace. Le tour part vers l'est, remonte le lobe est, entre
 * dans le pas de tir par l'est (parcours vers l'ouest, environ 45 % du tour),
 * puis boucle le lobe ouest/sud et revient sur la ligne droite d'arrivee.
 */
const BASE_TRACK: ReadonlyArray<readonly [number, number]> = [
  [0, -70], // 0 : ligne d'arrivee, devant la tribune principale
  [60, -70], // 1 : sortie est de la ligne droite
  [115, -58],
  [170, -30],
  [205, 20],
  [210, 80],
  [190, 130],
  [155, 162],
  [120, 172],
  [98, 150],
  [100, 118],
  [118, 88],
  [130, 55],
  [120, 25],
  [98, 6],
  [80, 0],
  [62, 0], // 16 : entree du pas de tir (parcours vers l'ouest)
  [0, 0], // 17 : ligne de tir
  [-62, 0], // 18 : sortie du pas de tir
  [-115, -10],
  [-170, -35],
  [-230, -75],
  [-265, -125],
  [-270, -180],
  [-245, -225],
  [-200, -255],
  [-140, -272],
  [-80, -275],
  [-35, -258],
  [-18, -225],
  [-30, -195],
  [-60, -170],
  [-100, -152],
  [-145, -140],
  [-185, -125],
  [-200, -100],
  [-200, -85],
  [-190, -73],
  [-170, -68],
  [-140, -69],
  [-100, -70], // 40 : raccord de l'approche d'arrivee
];

/** Points jamais deplaces : ils portent la ligne droite d'arrivee et le pas de tir. */
const PINNED_POINTS: ReadonlyArray<number> = [0, 1, 16, 17, 18, 40];

/** Index du point de controle au centre du pas de tir (cible des 45 % du tour). */
const RANGE_INDEX = 17;

/* ------------------------------------------------------------------ */
/* Utilitaires                                                         */
/* ------------------------------------------------------------------ */

function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function rotateToWorld(p: Vec2, theta: number): Vec2 {
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return { x: p.x * c + p.z * s, z: -p.x * s + p.z * c };
}

function pointSegDistanceSq(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const abx = bx - ax;
  const abz = bz - az;
  const len2 = abx * abx + abz * abz;
  let t = len2 > 1e-9 ? ((px - ax) * abx + (pz - az) * abz) / len2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = px - (ax + abx * t);
  const dz = pz - (az + abz * t);
  return dx * dx + dz * dz;
}

/* ------------------------------------------------------------------ */
/* Courbe : Catmull-Rom centripete fermee, puis re-echantillonnage      */
/* ------------------------------------------------------------------ */

const EPS = 1e-6;

function catmullPoint(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, t: number): Vec2 {
  const d01 = Math.max(EPS, Math.sqrt((p1.x - p0.x) ** 2 + (p1.z - p0.z) ** 2));
  const d12 = Math.max(EPS, Math.sqrt((p2.x - p1.x) ** 2 + (p2.z - p1.z) ** 2));
  const d23 = Math.max(EPS, Math.sqrt((p3.x - p2.x) ** 2 + (p3.z - p2.z) ** 2));
  // noeuds temporels "centripetes" (alpha = 0.5) : pas de boucle ni de rebroussement
  const t0 = 0;
  const t1 = t0 + Math.sqrt(d01);
  const t2 = t1 + Math.sqrt(d12);
  const t3 = t2 + Math.sqrt(d23);
  const tt = t1 + (t2 - t1) * t;
  const a1x = p0.x + (p1.x - p0.x) * ((tt - t0) / (t1 - t0));
  const a1z = p0.z + (p1.z - p0.z) * ((tt - t0) / (t1 - t0));
  const a2x = p1.x + (p2.x - p1.x) * ((tt - t1) / (t2 - t1));
  const a2z = p1.z + (p2.z - p1.z) * ((tt - t1) / (t2 - t1));
  const a3x = p2.x + (p3.x - p2.x) * ((tt - t2) / (t3 - t2));
  const a3z = p2.z + (p3.z - p2.z) * ((tt - t2) / (t3 - t2));
  const b1x = a1x + (a2x - a1x) * ((tt - t0) / (t2 - t0));
  const b1z = a1z + (a2z - a1z) * ((tt - t0) / (t2 - t0));
  const b2x = a2x + (a3x - a2x) * ((tt - t1) / (t3 - t1));
  const b2z = a2z + (a3z - a2z) * ((tt - t1) / (t3 - t1));
  return {
    x: b1x + (b2x - b1x) * ((tt - t1) / (t2 - t1)),
    z: b1z + (b2z - b1z) * ((tt - t1) / (t2 - t1)),
  };
}

/** Polyligne dense (perSegment points par segment) le long de la spline fermee. */
function densePolyline(points: Vec2[], perSegment: number): Vec2[] {
  const n = points.length;
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    for (let s = 0; s < perSegment; s++) out.push(catmullPoint(p0, p1, p2, p3, s / perSegment));
  }
  return out;
}

function polylineLength(poly: Vec2[]): number {
  let total = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    total += Math.sqrt((b.x - a.x) ** 2 + (b.z - a.z) ** 2);
  }
  return total;
}

/** Re-echantillonne la boucle a pas d'arc constant : t et longueur sont proportionnels. */
function resampleClosed(poly: Vec2[], count: number): Vec2[] {
  const n = poly.length;
  const cumulative = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    cumulative[i + 1] = cumulative[i] + Math.sqrt((b.x - a.x) ** 2 + (b.z - a.z) ** 2);
  }
  const total = cumulative[n];
  const out: Vec2[] = [];
  let seg = 0;
  for (let k = 0; k < count; k++) {
    const target = (total * k) / count;
    while (seg < n - 1 && cumulative[seg + 1] < target) seg++;
    const a = poly[seg];
    const b = poly[(seg + 1) % n];
    const segLen = cumulative[seg + 1] - cumulative[seg];
    const t = segLen > 1e-9 ? (target - cumulative[seg]) / segLen : 0;
    out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Trace                                                               */
/* ------------------------------------------------------------------ */

function controlPoints(seed: number): Vec2[] {
  const rng = makeRng(seed ^ 0x2545f491);
  // etirement global leger, propre a chaque graine
  const stretchX = 0.93 + rng.next() * 0.16;
  const stretchZ = 0.93 + rng.next() * 0.16;
  const jitter = 6 + rng.next() * 10;

  return BASE_TRACK.map(([x, z], index) => {
    if (PINNED_POINTS.includes(index)) return { x, z };
    const radius = Math.sqrt(x * x + z * z);
    // les abords du stade restent stables, la peripherie bouge
    const weight = smoothstep(40, 130, radius);
    return {
      x: x * (1 + (stretchX - 1) * weight) + (rng.next() * 2 - 1) * jitter * weight,
      z: z * (1 + (stretchZ - 1) * weight) + (rng.next() * 2 - 1) * jitter * weight,
    };
  });
}

/** Longueur de chaque segment de la spline, indexee par point de depart. */
function splineSegmentLengths(points: Vec2[]): number[] {
  const perSegment = 12;
  const dense = densePolyline(points, perSegment);
  const lengths = new Array<number>(points.length).fill(0);
  for (let i = 0; i < dense.length; i++) {
    const a = dense[i];
    const b = dense[(i + 1) % dense.length];
    lengths[Math.floor(i / perSegment)] += Math.sqrt((b.x - a.x) ** 2 + (b.z - a.z) ** 2);
  }
  return lengths;
}

/**
 * Ajuste le lobe est pour que le milieu du pas de tir tombe a ~45 % du tour,
 * quel que soit le profil. Purement geometrique, donc deterministe.
 */
function balanceLap(points: Vec2[], target = 0.465): Vec2[] {
  let working = points.map((p) => ({ x: p.x, z: p.z }));
  const firstMobile = 2; // juste apres la ligne droite d'arrivee
  const lastMobile = RANGE_INDEX - 2; // juste avant l'entree du pas de tir
  for (let pass = 0; pass < 3; pass++) {
    const segments = splineSegmentLengths(working);
    let total = 0;
    for (const length of segments) total += length;
    let prefix = 0;
    for (let i = 0; i <= RANGE_INDEX; i++) prefix += i === RANGE_INDEX ? segments[i] * 0.5 : segments[i];
    let lobe = 0;
    for (let i = 1; i < RANGE_INDEX; i++) lobe += segments[i];
    if (total <= 1 || lobe <= 1) break;
    const factor = clamp(1 + (target * total - prefix) / lobe, 0.8, 1.25);
    if (Math.abs(factor - 1) < 0.015) break;
    working = working.map((p, index) =>
      index >= firstMobile && index <= lastMobile ? { x: p.x * factor, z: p.z * factor } : p,
    );
  }
  return working;
}

/** Etire la boucle (hors abords du stade) pour viser profile.lapLength. */
function fitLapLength(points: Vec2[], targetLength: number): Vec2[] {
  const target = clamp(targetLength, 800, 6000);
  let working = points.map((p) => ({ x: p.x, z: p.z }));
  for (let pass = 0; pass < 3; pass++) {
    const length = polylineLength(densePolyline(working, 12));
    const factor = clamp(target / Math.max(1, length), 0.72, 1.38);
    if (Math.abs(factor - 1) < 0.02) break;
    working = working.map((p, index) => {
      if (PINNED_POINTS.includes(index)) return p;
      const radius = Math.sqrt(p.x * p.x + p.z * p.z);
      const weight = smoothstep(50, 150, radius);
      const k = 1 + (factor - 1) * weight;
      return { x: p.x * k, z: p.z * k };
    });
  }
  return working;
}

/* ------------------------------------------------------------------ */
/* Relief                                                              */
/* ------------------------------------------------------------------ */

type TerrainFn = (x: number, z: number) => number;

/**
 * Relief de base : vallees fBm + un massif dont l'amplitude suit profile.climb.
 * Le parvis du stade est aplati a 0 (rayon 55 m plein, fondu jusqu'a 210 m).
 */
function makeTerrain(profile: VenueProfile, seed: number): TerrainFn {
  const amplitude = TERRAIN_AMPLITUDE[profile.terrain] ?? 34;
  const rng = makeRng(seed ^ 0x51ed270b);
  const massifAngle = rng.next() * Math.PI * 2;
  const massifDistance = 330 + rng.next() * 160;
  const massifRadius = 240 + rng.next() * 130;
  const massifHeight = clamp(profile.climb * 0.9, 10, 190);
  const massifX = Math.cos(massifAngle) * massifDistance;
  const massifZ = Math.sin(massifAngle) * massifDistance;
  const secondAngle = massifAngle + Math.PI * (0.55 + rng.next() * 0.7);
  const secondDistance = 420 + rng.next() * 180;
  const secondX = Math.cos(secondAngle) * secondDistance;
  const secondZ = Math.sin(secondAngle) * secondDistance;

  return (x, z) => {
    let h = fbm2D(x * 0.0021, z * 0.0021, seed, 4) * amplitude;
    h += fbm2D(x * 0.0088 + 31.7, z * 0.0088 - 12.3, seed + 733, 3) * amplitude * 0.16;

    const d1x = x - massifX;
    const d1z = z - massifZ;
    h += massifHeight * smoothstep(massifRadius, massifRadius * 0.12, Math.sqrt(d1x * d1x + d1z * d1z));

    const d2x = x - secondX;
    const d2z = z - secondZ;
    h += massifHeight * 0.45 * smoothstep(massifRadius * 1.4, massifRadius * 0.2, Math.sqrt(d2x * d2x + d2z * d2z));

    // parvis du stade parfaitement plat (rayon 90 m, fondu jusqu'a 240 m)
    const radius = Math.sqrt(x * x + z * z);
    return h * smoothstep(90, 240, radius);
  };
}

/** Altitude du trace : relief lisse le long de la boucle, denivele calibre sur profile.climb. */
function courseHeights(points: Vec2[], terrain: TerrainFn, profile: VenueProfile): number[] {
  const n = points.length;
  const raw = new Array<number>(n);
  for (let i = 0; i < n; i++) raw[i] = terrain(points[i].x, points[i].z);

  // lissage circulaire : une piste ne suit pas les micro-bosses du terrain
  const window = 10;
  const smooth = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let weightSum = 0;
    for (let k = -window; k <= window; k++) {
      const weight = 1 - Math.abs(k) / (window + 1);
      sum += raw[(i + k + n) % n] * weight;
      weightSum += weight;
    }
    smooth[i] = sum / weightSum;
  }

  let min = Infinity;
  let max = -Infinity;
  for (const value of smooth) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const measured = max - min;
  const target = clamp(profile.climb, 4, 260);
  // correction moderee : le massif est deja dimensionne par climb
  const factor = measured > 1 ? clamp(target / measured, 0.75, 1.35) : 1;

  return smooth.map((value) => clamp(value * factor, -14, 285));
}

interface NearestTrack {
  distance: number;
  height: number;
}

function nearestTrack(points: Vec2[], heights: number[], x: number, z: number): NearestTrack {
  let bestSq = Infinity;
  let bestHeight = 0;
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const len2 = abx * abx + abz * abz;
    let t = len2 > 1e-9 ? ((x - a.x) * abx + (z - a.z) * abz) / len2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = a.x + abx * t;
    const pz = a.z + abz * t;
    const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (d2 < bestSq) {
      bestSq = d2;
      bestHeight = heights[i] + (heights[(i + 1) % n] - heights[i]) * t;
    }
  }
  return { distance: Math.sqrt(bestSq), height: bestHeight };
}

/** Grille de relief 64 x 64, indexee j * samples + i (i -> X, j -> Z). */
function buildHeightfield(
  terrain: TerrainFn,
  points: Vec2[],
  heights: number[],
): { size: number; samples: number; heights: number[] } {
  const samples = HEIGHTFIELD_SAMPLES;
  const step = WORLD_SIZE / (samples - 1);
  const half = WORLD_SIZE / 2;
  const field = new Array<number>(samples * samples);

  for (let j = 0; j < samples; j++) {
    const z = -half + j * step;
    for (let i = 0; i < samples; i++) {
      const x = -half + i * step;
      let h = terrain(x, z);
      const near = nearestTrack(points, heights, x, z);
      if (near.distance < 38) {
        // la piste est encastree dans le terrain sur ~7 m, puis on refere en 38 m
        h = lerp(h, near.height, 1 - smoothstep(7, 38, near.distance));
      }
      field[j * samples + i] = h;
    }
  }

  return { size: WORLD_SIZE, samples, heights: field };
}

const WEIGHTS = new Float64Array(4);

/** Poids de Catmull-Rom pour un parametre dans [0, 1]. */
function crWeights(t: number): Float64Array {
  const t2 = t * t;
  const t3 = t2 * t;
  WEIGHTS[0] = -0.5 * t3 + t2 - 0.5 * t;
  WEIGHTS[1] = 1.5 * t3 - 2.5 * t2 + 1;
  WEIGHTS[2] = -1.5 * t3 + 2 * t2 + 0.5 * t;
  WEIGHTS[3] = 0.5 * t3 - 0.5 * t2;
  return WEIGHTS;
}

/**
 * Hauteur du sol : interpolation bicubique (Catmull-Rom) de la grille 64 x 64.
 * La grille reste au contrat (64 echantillons) mais la surface lue est lisse :
 * le maillage de terrain de la scene echantillonne exactement cette fonction,
 * donc le ruban de piste reste colle au sol tout en evitant l'effet "papier
 * froisse" des grands triangles.
 */
function sampleField(field: { samples: number; size: number; heights: number[] }, x: number, z: number): number {
  const n = field.samples;
  const step = field.size / (n - 1);
  const half = field.size / 2;
  const gx = clamp((x + half) / step, 0, n - 1.000001);
  const gz = clamp((z + half) / step, 0, n - 1.000001);
  const i = Math.floor(gx);
  const j = Math.floor(gz);
  const wx = crWeights(gx - i);
  const w0 = wx[0];
  const w1 = wx[1];
  const w2 = wx[2];
  const w3 = wx[3];
  const wz = crWeights(gz - j);
  const h = field.heights;
  let sum = 0;
  for (let b = 0; b < 4; b++) {
    const jj = clamp(j - 1 + b, 0, n - 1);
    const row = jj * n;
    const i0 = clamp(i - 1, 0, n - 1);
    const i1 = clamp(i, 0, n - 1);
    const i2 = clamp(i + 1, 0, n - 1);
    const i3 = clamp(i + 2, 0, n - 1);
    sum += wz[b] * (h[row + i0] * w0 + h[row + i1] * w1 + h[row + i2] * w2 + h[row + i3] * w3);
  }
  return sum;
}

interface HeightField {
  size: number;
  samples: number;
  heights: number[];
}

/** Grille du maillage visuel, deduite de la grille de donnees. */
function meshGrid(field: HeightField): { size: number; res: number; step: number } {
  const res = Math.round(field.samples * TERRAIN_EXTENT);
  const size = field.size * TERRAIN_EXTENT;
  return { size, res, step: size / res };
}

/**
 * Hauteur de la surface REELLEMENT affichee.
 *
 * Le terrain est un maillage de triangles construit sur une grille plus fine
 * que la grille de donnees, chaque maille etant coupee par la diagonale
 * (i,j)-(i+1,j+1) (voir VenueTerrain). Cette fonction rejoue exactement cette
 * triangulation : entre deux sommets du maillage, la surface est lineaire, et
 * non l'interpolation bicubique de la grille.
 *
 * Tout ce qui est pose sur le sol (piste, batiments, arbres, tribunes,
 * panneaux) passe par ici : rien ne flotte et rien ne s'enfonce.
 */
function surfaceAt(field: HeightField, x: number, z: number): number {
  const { size, res, step } = meshGrid(field);
  const half = size / 2;
  const gx = clamp((x + half) / step, 0, res);
  const gz = clamp((z + half) / step, 0, res);
  const i = Math.min(res - 1, Math.floor(gx));
  const j = Math.min(res - 1, Math.floor(gz));
  const fx = gx - i;
  const fz = gz - j;
  const x0 = -half + i * step;
  const z0 = -half + j * step;
  const x1 = x0 + step;
  const z1 = z0 + step;
  const h00 = sampleField(field, x0, z0);
  const h10 = sampleField(field, x1, z0);
  const h01 = sampleField(field, x0, z1);
  const h11 = sampleField(field, x1, z1);
  // memes triangles que VenueTerrain : (00,01,11) pour fx <= fz, (00,11,10) sinon
  return fx <= fz
    ? h00 + (h11 - h01) * fx + (h01 - h00) * fz
    : h00 + (h10 - h00) * fx + (h11 - h10) * fz;
}

/** Hauteur du terrain en un point du monde (utilisee par la scene pour poser les objets). */
export function groundHeight(geometry: VenueGeometry, x: number, z: number): number {
  return surfaceAt(geometry.heightfield, x, z);
}

/** Le terrain est dessine plus large que les donnees de relief. */
export const TERRAIN_EXTENT = 1.75;

/** Maillage du terrain : meme decoupage que VenueTerrain, pour rester cale. */
export function terrainGrid(geometry: VenueGeometry): { size: number; res: number; step: number } {
  return meshGrid(geometry.heightfield);
}

/**
 * Hauteur de la surface affichee, identique a `groundHeight`.
 *
 * Conservee pour les appelants historiques (ruban de piste) : la surcote
 * "maximum des quatre coins de la maille" qui vivait ici soulevait le ruban de
 * plusieurs metres au-dessus du maillage dans les pentes (jusqu'a 13 m au
 * Grand-Bornand), ce qui faisait flotter la piste. La hauteur exacte du
 * triangle rend la surcote inutile.
 */
export function terrainSurfaceHeight(geometry: VenueGeometry, x: number, z: number): number {
  return surfaceAt(geometry.heightfield, x, z);
}

/** Distance au trace (en metres), pour ecarter arbres et decors de la piste. */
export function distanceToTrack(geometry: VenueGeometry, x: number, z: number): number {
  const track = geometry.track;
  let best = Infinity;
  for (let i = 0; i < track.length; i++) {
    const a = track[i];
    const b = track[(i + 1) % track.length];
    const d2 = pointSegDistanceSq(x, z, a[0], a[2], b[0], b[2]);
    if (d2 < best) best = d2;
  }
  return Math.sqrt(best);
}

/* ------------------------------------------------------------------ */
/* Profil normalise                                                    */
/* ------------------------------------------------------------------ */

/** Complete un profil partiel ou inconnu : la scene ne doit jamais planter. */
function normalizeProfile(profile: VenueProfile): VenueProfile {
  const source = (profile ?? {}) as Partial<VenueProfile>;
  const palette: VenuePalette = { ...DEFAULT_PALETTE, ...(source.palette ?? {}) };
  const terrain = source.terrain;
  return {
    id: typeof source.id === 'string' && source.id ? source.id : 'procedural',
    name: typeof source.name === 'string' && source.name ? source.name : 'Site de biathlon',
    country: typeof source.country === 'string' ? source.country : '',
    nat: typeof source.nat === 'string' ? source.nat : '',
    lat: num(source.lat, 0),
    lon: num(source.lon, 0),
    altitude: num(source.altitude, 1200),
    palette,
    seed: Math.trunc(num(source.seed, 1)),
    lapLength: clamp(num(source.lapLength, 2400), 800, 6000),
    climb: clamp(num(source.climb, 40), 0, 400),
    rangeBearing: num(source.rangeBearing, 0),
    stands: clamp(Math.round(num(source.stands, 2)), 0, 6),
    terrain:
      terrain === 'alpine' || terrain === 'forest' || terrain === 'nordic' || terrain === 'plateau'
        ? terrain
        : 'alpine',
    crowd: clamp(num(source.crowd, 0.6), 0, 1),
  };
}

/* ------------------------------------------------------------------ */
/* API publique                                                        */
/* ------------------------------------------------------------------ */

/**
 * Construit la geometrie complete d'un site.
 *
 * Note technique : la piste est plaquee au sol. Plutot que de deplacer le
 * trace, on encastre le terrain sous la piste (corridor aplati vers l'altitude
 * lisse du trace), puis on relit la hauteur du trace directement sur la grille
 * finale. Le ruban 3D echantillonne la meme triangulation : il ne flotte pas.
 */
export function buildVenue(profile: VenueProfile, real?: RealVenueLike | null): VenueGeometry {
  if (real) {
    const built = buildRealVenue(profile, real);
    if (built) return built;
  }
  return buildProceduralVenue(profile);
}

/* ------------------------------------------------------------------ */
/* Placement du pas de tir et des gradins                              */
/* ------------------------------------------------------------------ */

/**
 * Regle geometrique unique, partagee par les sites reels et les sites
 * proceduraux.
 *
 * Poser le pas de tir au cap du profil ne peut pas tomber juste : sur un trace
 * reel, la piste ne passe pas la ou ce cap l'imagine, et sur un trace
 * procedural la boucle n'est meme pas centree sur l'origine. Tout part donc du
 * trace :
 *
 *  - l'ancre est un point de piste : le plus proche du stade OSM quand il
 *    existe et qu'il est proche du trace, sinon le passage le plus rectiligne
 *    de la boucle (courbure minimale sur une fenetre qui couvre la rangee de
 *    gradins), pour que le stand soit credible ;
 *  - la ligne de tir est PARALLELE a la tangente locale : le tireur a la piste
 *    sur ses cotes, pas devant lui ;
 *  - elle est decalee perpendiculairement de RANGE_SIDE_OFFSET metres (assez
 *    pour loger les gradins entre la piste et la ligne, sans les coller au
 *    trace), du cote ou le terrain est le plus plat et ou l'emprise reste
 *    degagee ;
 *  - dans le repere local du pas de tir, +Z est la direction de tir : il pointe
 *    a l'OPPOSE de la piste, donc les cibles tournent le dos au trace ;
 *  - les gradins se rangent entre la piste et la ligne de tir, alignes sur
 *    elle (meme rotation), espaces regulierement, et leur bord avant reste a
 *    STAND_EDGE_CLEARANCE metres de l'axe de piste.
 */

/** Cadre local du pas de tir, en coordonnees monde. */
interface RangeSeat {
  /** Point du trace sur lequel le stand est cale. */
  anchor: Vec2;
  /** Tangente locale de la piste (unitaire). */
  tangent: Vec2;
  /** Normale unitaire dirigee a l'ecart de la piste : c'est +Z local. */
  normal: Vec2;
}

export interface RangeLayout {
  shootingLines: VenueGeometry['shootingLines'];
  stadium: VenueGeometry['stadium'];
  grandstands: VenueGeometry['grandstands'];
}

export interface RangePlacementOptions {
  /** Centre du stade OSM, en metres locaux, ou null s'il n'est pas connu. */
  reference?: { x: number; z: number } | null;
  /** Hauteur du terrain, pour comparer l'aplatissement des deux rives. */
  heightAt: (x: number, z: number) => number;
  /** Nombre de gradins demandes. */
  stands: number;
  /** Cap du profil : repli quand le trace ne permet rien de mieux. */
  rangeBearing: number;
  /** Nombre d'etages de tir (une entree de shootingLines par etage). */
  stages?: number;
}

function unitVector(dx: number, dz: number): Vec2 {
  const length = Math.hypot(dx, dz);
  return length > 1e-6 ? { x: dx / length, z: dz / length } : { x: 1, z: 0 };
}

/** Virage cumule sur +/- window points : nul sur une ligne droite. */
function turnAt(points: Vec2[], index: number, window: number): number {
  const n = points.length;
  const back = points[(index - window + n * 2) % n];
  const here = points[index % n];
  const ahead = points[(index + window) % n];
  const a = unitVector(here.x - back.x, here.z - back.z);
  const b = unitVector(ahead.x - here.x, ahead.z - here.z);
  return Math.acos(clamp(a.x * b.x + a.z * b.z, -1, 1));
}

/** Tangente lissee en un point du trace (difference centree sur +/- window). */
function tangentAt(points: Vec2[], index: number, window: number): Vec2 {
  const n = points.length;
  const back = points[(index - window + n * 2) % n];
  const ahead = points[(index + window) % n];
  return unitVector(ahead.x - back.x, ahead.z - back.z);
}

interface CorridorStats {
  /** Denivele total sur l'emprise du pas de tir, en metres : plus bas, plus plat. */
  flatness: number;
  /** Ecart moyen a la hauteur de la piste, en metres : evite de s'enterrer. */
  drop: number;
  /** Distance minimale entre la dalle du pas de tir et l'axe de piste, en metres. */
  pad: number;
  /** Distance minimale entre le mur de cibles et l'axe de piste, en metres. */
  target: number;
  /** Distance minimale entre la bande des gradins et l'axe de piste, en metres. */
  stands: number;
  /** Denivele sous la rangee de gradins, en metres : un gradin ne flotte pas. */
  standDrop: number;
}

/** Abscisses d'echantillonnage en travers de la ligne de tir, en demi-largeurs. */
const CORRIDOR_ACROSS: ReadonlyArray<number> = [-1, -0.5, 0, 0.5, 1];
/** Ordonnees d'echantillonnage le long de l'axe de tir, en metres. */
const CORRIDOR_ALONG: ReadonlyArray<number> = [-6, 6, 18, 30, 42, 52];

/**
 * Aplatissement et degagement d'une des deux rives du trace, a l'ancre donnee.
 * Le balayage couvre la dalle du pas de tir puis, plus large, la bande des
 * gradins : c'est la seule facon de voir qu'une autre boucle de piste passe
 * derriere le mur de cibles ou le long des tribunes.
 */
function corridorStats(
  points: Vec2[],
  heights: number[],
  anchor: Vec2,
  tangent: Vec2,
  normal: Vec2,
  heightAt: (x: number, z: number) => number,
  standHalfSpan: number,
): CorridorStats {
  const base = heightAt(anchor.x, anchor.z);
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let count = 0;
  let pad = Infinity;
  let target = Infinity;
  let stands = Infinity;
  for (const across of CORRIDOR_ACROSS) {
    const ox = anchor.x + tangent.x * across * RANGE_HALF_WIDTH;
    const oz = anchor.z + tangent.z * across * RANGE_HALF_WIDTH;
    for (const along of CORRIDOR_ALONG) {
      const px = ox + normal.x * along;
      const pz = oz + normal.z * along;
      const height = heightAt(px, pz);
      if (height < min) min = height;
      if (height > max) max = height;
      sum += Math.abs(height - base);
      count += 1;
      const near = nearestTrack(points, heights, px, pz).distance;
      if (near < pad) pad = near;
      if (along >= RANGE_DEPTH - 10 && near < target) target = near;
    }
  }

  // Bande des gradins : elle s'etend bien au dela de la dalle. On retient
  // surtout la pente en travers (sous la profondeur d'un gradin), pas la pente
  // le long de la piste, qui suit naturellement le trace.
  const standAlong = [STAND_EDGE_CLEARANCE, STAND_EDGE_CLEARANCE + 5, RANGE_SIDE_OFFSET];
  let standDrop = 0;
  for (const across of CORRIDOR_ACROSS) {
    const ox = anchor.x + tangent.x * across * standHalfSpan;
    const oz = anchor.z + tangent.z * across * standHalfSpan;
    let acrossMin = Infinity;
    let acrossMax = -Infinity;
    for (const along of standAlong) {
      const px = ox + normal.x * along;
      const pz = oz + normal.z * along;
      const height = heightAt(px, pz);
      if (height < acrossMin) acrossMin = height;
      if (height > acrossMax) acrossMax = height;
      const near = nearestTrack(points, heights, px, pz).distance;
      if (near < stands) stands = near;
    }
    if (acrossMax - acrossMin > standDrop) standDrop = acrossMax - acrossMin;
  }

  return {
    flatness: max - min,
    drop: sum / Math.max(1, count),
    pad,
    target,
    stands,
    standDrop,
  };
}

/**
 * Choisit l'ancre et la rive du pas de tir. Les candidats sont les points du
 * trace les plus rectilignes autour de la reference (stade OSM ou centre du
 * trace) ; entre eux, on garde la rive la plus plate dont l'emprise (dalle,
 * mur de cibles, bande des gradins) ne mord pas sur la piste.
 */
function chooseRangeSeat(
  points: Vec2[],
  heights: number[],
  reference: Vec2 | null,
  heightAt: (x: number, z: number) => number,
  standHalfSpan: number,
): RangeSeat {
  const n = points.length;
  // Deux fenetres : la rectitude se juge sur l'emprise complete du stand (sinon
  // on croit droite une piste qui se referme juste au dela), mais l'axe de tir
  // se prend sur une tangente courte, pour rester parallele au trace A CET
  // ENDROIT la et pas a sa tendance moyenne.
  const spacing = Math.max(1, polylineLength(points) / n);
  const turnWindow = clamp(Math.round(standHalfSpan / spacing), 4, 22);
  const axisWindow = clamp(Math.round(20 / spacing), 2, 6);

  // Reference : le stade OSM s'il est proche du trace, sinon le centre du trace.
  let refDistance = Infinity;
  if (reference) {
    for (let i = 0; i < n; i++) {
      const distance = Math.hypot(points[i].x - reference.x, points[i].z - reference.z);
      if (distance < refDistance) refDistance = distance;
    }
  }
  const useStadium = reference !== null && refDistance <= 420;
  const origin = useStadium && reference ? reference : centroid(points);

  const candidates: Array<{ index: number; turn: number; distance: number }> = [];
  for (let i = 0; i < n; i++) {
    const distance = Math.hypot(points[i].x - origin.x, points[i].z - origin.z);
    if (useStadium && distance > refDistance + RANGE_SEARCH_BAND) continue;
    candidates.push({ index: i, turn: turnAt(points, i, turnWindow), distance });
  }
  candidates.sort((a, b) => a.turn - b.turn || a.distance - b.distance);

  // On ne discute l'aplatissement qu'entre passages a peu pres droits.
  const straightest = candidates[0].turn;
  const shortlist = candidates.filter((candidate) => candidate.turn <= straightest + RANGE_STRAIGHT_TOLERANCE).slice(0, 60);

  const seats: Array<RangeSeat & { score: number; pad: number }> = [];
  for (const candidate of shortlist) {
    const anchor = points[candidate.index];
    const tangent = tangentAt(points, candidate.index, axisWindow);
    for (const normal of [
      { x: tangent.z, z: -tangent.x },
      { x: -tangent.z, z: tangent.x },
    ]) {
      const stats = corridorStats(points, heights, anchor, tangent, normal, heightAt, standHalfSpan);
      const score =
        stats.flatness +
        stats.drop * 0.5 +
        Math.max(0, 18 - stats.pad) * 8 +
        Math.max(0, 24 - stats.target) * 3 +
        Math.max(0, STAND_EDGE_CLEARANCE + 1 - stats.stands) * 6 +
        Math.max(0, stats.standDrop - 1.5) * 2;
      seats.push({ anchor, tangent, normal, score, pad: stats.pad });
    }
  }
  // Une dalle qui touche la piste est disqualifiee ; a egalite, la plus plate.
  seats.sort((a, b) => {
    const blocked = (a.pad >= 10 ? 0 : 1) - (b.pad >= 10 ? 0 : 1);
    return blocked !== 0 ? blocked : a.score - b.score;
  });
  const seat = seats[0];
  return { anchor: seat.anchor, tangent: seat.tangent, normal: seat.normal };
}

/**
 * Distance minimale entre l'emprise d'un gradin et l'axe de la piste.
 * L'emprise est echantillonnee sur sa surface : un gradin long peut se
 * rapprocher du trace par son extremite sans que son centre bouge.
 */
function standClearance(points: Vec2[], heights: number[], stand: VenueGeometry['grandstands'][number]): number {
  const cos = Math.cos(stand.rotation);
  const sin = Math.sin(stand.rotation);
  let clearance = Infinity;
  for (let i = 0; i <= 8; i += 1) {
    const localX = (i / 8 - 0.5) * stand.width;
    for (let j = 0; j <= 2; j += 1) {
      const localZ = (j / 2 - 0.5) * stand.depth;
      const x = stand.x + localX * cos + localZ * sin;
      const z = stand.z - localX * sin + localZ * cos;
      const near = nearestTrack(points, heights, x, z).distance;
      if (near < clearance) clearance = near;
    }
  }
  return clearance;
}

/** Cap de profil equivalent a une orientation de pas de tir donnee (degres). */
function bearingFromFacing(facing: number): number {
  const turn = Math.PI - facing;
  return ((turn / DEG) % 360 + 360) % 360;
}

/** Place le pas de tir et les gradins par rapport au trace. */
export function placeRangeAndStands(track: VenueGeometry['track'], opts: RangePlacementOptions): RangeLayout {
  const stages = Math.max(1, Math.round(opts.stages ?? SHOOTING_STAGES));
  const profileFacing = Math.PI - opts.rangeBearing * DEG;
  const requested = Number.isFinite(opts.stands) ? Math.round(opts.stands) : 0;
  const standCount = clamp(requested, 0, 6);

  const points: Vec2[] = [];
  for (const point of track) {
    const [x, , z] = point;
    if (Number.isFinite(x) && Number.isFinite(z)) points.push({ x, z });
  }

  // Trace inutilisable : on retombe sur l'ancien comportement, sans jamais lever.
  if (points.length < 8) {
    return {
      shootingLines: Array.from({ length: stages }, (_, stage) => ({ stage, x: 0, z: 0, facing: profileFacing })),
      stadium: { x: 0, z: 0, rangeBearing: opts.rangeBearing },
      grandstands: [],
    };
  }

  // Gradins : entre la piste et la ligne de tir. Le bord avant (cote piste)
  // est a STAND_EDGE_CLEARANCE de l'axe de piste ; le bord oppose reste a
  // STAND_RANGE_GAP de la ligne de tir, pour degager les tapis. La profondeur
  // utile est donc l'ecart entre ces deux distances.
  const depth = clamp(RANGE_SIDE_OFFSET - STAND_EDGE_CLEARANCE - STAND_RANGE_GAP, 8, 14);
  const centerFromTrack = STAND_EDGE_CLEARANCE + depth / 2;
  const localZ = centerFromTrack - RANGE_SIDE_OFFSET;
  const width = clamp(STAND_BAND / Math.max(1, standCount) - STAND_GAP, STAND_MIN_WIDTH, 52);
  const spacing = width + STAND_GAP;
  const standHalfSpan = standCount > 0 ? ((standCount - 1) / 2) * spacing + width / 2 : 0;

  // Les hauteurs ne servent pas au placement du stand, seulement aux distances.
  const heights = new Array<number>(points.length).fill(0);
  const seat = chooseRangeSeat(points, heights, opts.reference ?? null, opts.heightAt, standHalfSpan);
  const facing = Math.atan2(seat.normal.x, seat.normal.z);
  const lineX = seat.anchor.x + seat.normal.x * RANGE_SIDE_OFFSET;
  const lineZ = seat.anchor.z + seat.normal.z * RANGE_SIDE_OFFSET;

  const shootingLines = Array.from({ length: stages }, (_, stage) => ({
    stage,
    x: lineX,
    z: lineZ,
    facing,
  }));

  const grandstands: VenueGeometry['grandstands'] = [];
  for (let index = 0; index < standCount; index++) {
    const localX = (index - (standCount - 1) / 2) * spacing;
    const world = rotateToWorld({ x: localX, z: localZ }, facing);
    grandstands.push({
      x: lineX + world.x,
      z: lineZ + world.z,
      width,
      depth,
      height: 9 + (index % 2) * 2.5,
      rotation: facing,
    });
  }

  // Filet de securite : sur une piste qui se referme, l'extremite d'un gradin
  // peut se rapprocher du trace. On retaille alors la largeur (jamais la
  // position, donc l'alignement et l'espacement restent valables).
  for (const stand of grandstands) {
    for (let guard = 0; guard < 16; guard += 1) {
      if (stand.width <= STAND_MIN_WIDTH || standClearance(points, heights, stand) >= STAND_EDGE_CLEARANCE - 0.25) break;
      stand.width -= 1;
    }
  }

  return {
    shootingLines,
    stadium: {
      x: lineX,
      z: lineZ,
      rangeBearing: Number.isFinite(facing) ? bearingFromFacing(facing) : opts.rangeBearing,
    },
    grandstands,
  };
}

function buildProceduralVenue(profile: VenueProfile): VenueGeometry {
  const site = normalizeProfile(profile);
  const seed = site.seed >>> 0;
  const bearing = site.rangeBearing;
  const theta = Math.PI - bearing * DEG;

  // 1. trace
  const controls = fitLapLength(balanceLap(controlPoints(seed)), site.lapLength);
  const localSamples = resampleClosed(densePolyline(controls, 32), TRACK_SAMPLES);
  const worldSamples: Vec2[] = localSamples.map((p) => rotateToWorld(p, theta));

  // 2. relief et altitude du trace
  const terrain = makeTerrain(site, seed);
  const heights = courseHeights(worldSamples, terrain, site);

  // 3. grille de relief, piste encastree
  const heightfield = buildHeightfield(terrain, worldSamples, heights);

  // 4. trace final : hauteur relue sur la surface du maillage (donc parfaitement colle)
  const track: Array<[number, number, number]> = worldSamples.map((p) => [
    p.x,
    surfaceAt(heightfield, p.x, p.z),
    p.z,
  ]);

  // 5. pas de tir et tribunes : ancres sur le trace, orientation prise sur la
  // tangente locale. La ligne de tir du trace procedural passe par l'origine.
  const layout = placeRangeAndStands(track, {
    reference: { x: 0, z: 0 },
    heightAt: (x, z) => surfaceAt(heightfield, x, z),
    stands: site.stands,
    rangeBearing: bearing,
  });

  return {
    profile: site,
    track,
    stadium: layout.stadium,
    shootingLines: layout.shootingLines,
    grandstands: layout.grandstands,
    heightfield,
  };
}

/** Point du trace a la fraction t (0 = depart/arrivee, 1 = tour complet). Contrat public de la scène. */
export function trackPointAt(geometry: VenueGeometry, t: number): [number, number, number] {
  const track = geometry.track;
  const n = track.length;
  if (n === 0) return [0, 0, 0];
  const raw = Number.isFinite(t) ? t % 1 : 0;
  const wrapped = raw < 0 ? raw + 1 : raw;
  const scaled = wrapped * n;
  const index = Math.floor(scaled);
  const frac = scaled - index;
  const a = track[index % n];
  const b = track[(index + 1) % n];
  return [a[0] + (b[0] - a[0]) * frac, a[1] + (b[1] - a[1]) * frac, a[2] + (b[2] - a[2]) * frac];
}

const lengthCache = new WeakMap<VenueGeometry['track'], number>();

/** Longueur du tour, en metres. */
export function trackLength(geometry: VenueGeometry): number {
  const cached = lengthCache.get(geometry.track);
  if (cached !== undefined) return cached;
  const track = geometry.track;
  let total = 0;
  for (let i = 0; i < track.length; i++) {
    const a = track[i];
    const b = track[(i + 1) % track.length];
    total += Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 + (b[2] - a[2]) ** 2);
  }
  lengthCache.set(geometry.track, total);
  return total;
}

/** Limite des arbres, en metres au-dessus du parvis (utile a la vegetation). */
export function treeLineFor(profile: VenueProfile): number {
  return TERRAIN_TREE_LINE[profile.terrain] ?? 900;
}

/* ------------------------------------------------------------------ */
/* Site reel : relief et pistes issus du terrain et d'OpenStreetMap    */
/* ------------------------------------------------------------------ */

/** Forme attendue de la geometrie reelle (voir src/lib/venueData.ts). */
export interface RealVenueLike {
  half: number;
  grid: number;
  /** trace officiel (relation OSM du stade), quand il existe */
  route?: Array<[number, number]> | null;
  routeSource?: string | null;
  tracks: Array<{ points: Array<[number, number]>; kind: string }>;
  buildings: Array<{ points: Array<[number, number]>; height: number }>;
  stadium: { x: number; z: number; area?: number } | null;
  elevation: { min: number; max: number; heights: ArrayLike<number> };
}

/** Moyenne 3x3 : adoucit les marches du modele numerique de terrain. */
function smoothGrid(values: number[], samples: number): number[] {
  const out = new Array<number>(values.length);
  for (let j = 0; j < samples; j++) {
    for (let i = 0; i < samples; i++) {
      let sum = 0;
      let count = 0;
      for (let dj = -1; dj <= 1; dj++) {
        const jj = j + dj;
        if (jj < 0 || jj >= samples) continue;
        for (let di = -1; di <= 1; di++) {
          const ii = i + di;
          if (ii < 0 || ii >= samples) continue;
          sum += values[jj * samples + ii];
          count += 1;
        }
      }
      out[j * samples + i] = sum / count;
    }
  }
  return out;
}

/** Lissage circulaire d'une serie (hauteurs du trace le long de la boucle). */
function smoothLoop(values: number[], radius: number): number[] {
  const n = values.length;
  if (n === 0) return values;
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let count = 0;
    for (let k = -radius; k <= radius; k++) {
      sum += values[(i + k + n * 4) % n];
      count += 1;
    }
    out[i] = sum / count;
  }
  return out;
}

/** Rayon de raccord entre deux troncons OSM distincts, en metres. */
const LOOP_JOIN_RADIUS = 260;
/** Longueur maximale d'une boucle reconstituee, en metres. */
const LOOP_MAX_LENGTH = 4800;
/** Nombre maximum de points de depart essayes pour reconstituer la boucle. */
const LOOP_STARTS = 64;
/** Ecart minimal, en fraction du trace, entre les deux points de fermeture. */
const LOOP_CLOSE_SEPARATION = 0.25;
/** Longueur visee d'un tour, en metres : sert a departager deux boucles. */
const LOOP_TARGET = 3000;
/** En dessous, la boucle n'a plus l'air d'un tour de course. */
const LOOP_MIN_LENGTH = 1200;

interface LoopSegment {
  points: Array<[number, number]>;
  length: number;
}

/** Longueur d'une polyligne ouverte. */
function openLength(points: Array<[number, number]>): number {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  return total;
}

/**
 * Chaine greedily : part d'un troncon et raccorde chaque fois l'extremite la
 * plus proche, sans jamais depasser LOOP_MAX_LENGTH.
 */
function chainFrom(segments: LoopSegment[], startIndex: number, reversed = false): Array<[number, number]> {
  const pool = segments.slice();
  const first = pool.splice(startIndex, 1)[0];
  if (!first) return [];
  let points = (reversed ? first.points.slice().reverse() : first.points.slice());
  let total = first.length;
  for (let guard = 0; guard < 40; guard += 1) {
    const end = points[points.length - 1];
    let bestIndex = -1;
    let bestReversed = false;
    let bestDistance = LOOP_JOIN_RADIUS;
    for (let i = 0; i < pool.length; i += 1) {
      const candidate = pool[i].points;
      const head = candidate[0];
      const tail = candidate[candidate.length - 1];
      const dHead = Math.hypot(head[0] - end[0], head[1] - end[1]);
      const dTail = Math.hypot(tail[0] - end[0], tail[1] - end[1]);
      if (dHead < bestDistance) {
        bestDistance = dHead;
        bestIndex = i;
        bestReversed = false;
      }
      if (dTail < bestDistance) {
        bestDistance = dTail;
        bestIndex = i;
        bestReversed = true;
      }
    }
    if (bestIndex === -1) break;
    const next = pool[bestIndex];
    if (total + next.length > LOOP_MAX_LENGTH) break;
    pool.splice(bestIndex, 1);
    const oriented = bestReversed ? next.points.slice().reverse() : next.points;
    points = points.concat(oriented.slice(1));
    total += next.length;
  }
  return points;
}

/**
 * Coupe une chaine au couple de points le plus proche (en excluant le voisinage
 * immediat) : la boucle se ferme alors par le raccord le plus court possible.
 *
 * Sans cela, la fermeture implicite du trace reliait la fin au debut par une
 * droite de plusieurs kilometres en travers du site (jusqu'a 3 km a Goms), qui
 * n'existe sur aucune piste.
 *
 * La coupe ne peut pas raboter la boucle a quelques dizaines de metres : deux
 * passages paralleles sont souvent proches, et couper la dessus ne laisserait
 * qu'un aller-retour. On impose donc `LOOP_MIN_LENGTH` de piste conservee,
 * quitte a garder un raccord plus long quand les releves ne se referment pas.
 */
function closeChain(points: Array<[number, number]>, minLength = LOOP_MIN_LENGTH): { points: Array<[number, number]>; length: number; chord: number } {
  const n = points.length;
  const separation = Math.max(8, Math.round(n * LOOP_CLOSE_SEPARATION));
  const prefix = new Float64Array(n);
  for (let i = 1; i < n; i += 1) {
    prefix[i] = prefix[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  let bestI = -1;
  let bestJ = -1;
  let bestSq = Infinity;
  for (let i = 0; i < n; i += 1) {
    const a = points[i];
    for (let j = i + separation; j < n; j += 1) {
      if (prefix[j] - prefix[i] < minLength) continue;
      const b = points[j];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const d2 = dx * dx + dz * dz;
      if (d2 < bestSq) {
        bestSq = d2;
        bestI = i;
        bestJ = j;
      }
    }
  }
  // Aucune coupe assez longue : la chaine entiere, fermee par son raccord.
  if (bestI < 0 || bestJ < 0) {
    const chord = Math.hypot(points[n - 1][0] - points[0][0], points[n - 1][1] - points[0][1]);
    return { points: points.slice(), length: prefix[n - 1] ?? 0, chord };
  }
  const cut = points.slice(bestI, bestJ + 1);
  return { points: cut, length: prefix[bestJ] - prefix[bestI], chord: Math.sqrt(bestSq) };
}

/**
 * Assemble les pistes reelles en une boucle de course.
 *
 * Les troncons OSM sont des polylignes ouvertes et rien ne publie l'ordre du
 * circuit. On essaie plusieurs points de depart, on enchaine les troncons par
 * leurs extremites les plus proches, puis on garde la chaine qui se referme le
 * mieux (raccord court, longueur de tour credible, points dans l'emprise).
 * Le resultat est une reconstitution : chaque metre suit une piste relevee,
 * seuls les raccords entre troncons sont synthetiques.
 *
 * Meme logique cote 3D et cote mini-carte : cette fonction est partagee.
 */
export function raceLoopFromTracks(tracks: ReadonlyArray<{ points: Array<[number, number]> }>, half: number): Array<[number, number]> {
  // Les releves OSM couvrent un secteur bien plus large que la grille de relief
  // (jusqu'a 4 km du centre pour 1,6 km de demi-emprise). Les anciens points
  // hors cadre etaient ecrases sur le bord par un clamp : des dizaines de
  // points se retrouvaient au meme endroit et la boucle suivait le pourtour de
  // la carte au lieu d'une piste. On decoupe donc chaque troncon en runs
  // entierement situes dans l'emprise, sans inventer de sommet.
  const low = 40;
  const high = Math.max(low + 1, 2 * half - low);
  const inBounds = (point: [number, number]): boolean =>
    point[0] >= low && point[0] <= high && point[1] >= low && point[1] <= high;

  const segments: LoopSegment[] = [];
  for (const track of tracks) {
    const points = (track.points ?? []).filter(
      (point) => Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1]),
    ) as Array<[number, number]>;
    let run: Array<[number, number]> = [];
    const pushRun = (): void => {
      if (run.length >= 2) segments.push({ points: run, length: openLength(run) });
      run = [];
    };
    for (const point of points) {
      if (!inBounds(point)) {
        pushRun();
        continue;
      }
      run.push(point);
    }
    pushRun();
  }
  if (segments.length === 0) return [];
  segments.sort((a, b) => b.length - a.length);

  // Points de depart : tous les troncons, les plus longs d'abord, dans les
  // deux sens. Avec 8 departs seulement, les sites ou un seul troncon est
  // "plausible" (Goms, Idre, Oberhof) ne pouvaient pas trouver une chaine qui
  // se referme : la boucle retenue finissait par une droite de 900 a 1000 m
  // en travers du site, qui n'existe sur aucune piste.
  const starts = segments.map((_, index) => index).slice(0, LOOP_STARTS);

  const limit = Math.max(1, half - 40);
  let best: { points: Array<[number, number]>; score: number } | null = null;
  for (const start of starts) {
    for (const reversed of [false, true]) {
      const chain = chainFrom(segments, start, reversed);
      if (chain.length < 8) continue;
      // Plusieurs seuils de coupe : quand les releves ne se referment pas,
      // garder 1200 m de piste impose parfois un raccord de plusieurs centaines
      // de metres (341 m a Oberhof). Une coupe plus courte mais entierement
      // relevee est preferee par le score, qui penalise la corde deux fois.
      for (const minLength of [LOOP_MIN_LENGTH, 700, 400]) {
        const closed = closeChain(chain, minLength);
        if (closed.points.length < 8) continue;
        let outside = 0;
        for (const [x, z] of closed.points) {
          if (Math.abs(x - half) > limit || Math.abs(z - half) > limit) outside += 1;
        }
        // Le raccord de fermeture est le seul metre synthetique du circuit : on
        // le penalise deux fois (longueur absolue et part du tour) pour qu'une
        // boucle plus courte mais entierement relevee l'emporte toujours.
        const score =
          closed.chord * 2 +
          (closed.chord / Math.max(1, closed.length)) * 400 +
          Math.abs(closed.length - LOOP_TARGET) * 0.12 +
          outside * 4;
        if (!best || score < best.score) best = { points: closed.points, score };
      }
    }
  }
  if (!best) return [];
  return best.points;
}

/** Construit la geometrie d'un site a partir du relief et des pistes reels. */
function buildRealVenue(profile: VenueProfile, real: RealVenueLike): VenueGeometry | null {
  const site = normalizeProfile(profile);
  const samples = Math.max(16, Math.round(real.grid));
  const size = real.half * 2;
  if (!Number.isFinite(size) || size <= 0) return null;

  const raw: number[] = new Array(samples * samples);
  for (let i = 0; i < raw.length; i++) {
    const value = Number(real.elevation.heights[i]);
    raw[i] = Number.isFinite(value) ? value : 0;
  }
  const field = smoothGrid(raw, samples);

  // Cuvette du stade. Dans la realite le pas de tir et les tribunes sont
  // construits sur un replat ; sans cela, sur un relief de montagne, les
  // tribunes sortent de la pente comme des caisses en porte-a-faux. On
  // aplatit un disque autour du stade, avec un raccord progressif.
  if (real.stadium) {
    const scx = real.stadium.x - real.half;
    const scz = real.stadium.z - real.half;
    const area = Math.max(400, real.stadium.area ?? 400);
    const flat = Math.max(85, Math.sqrt(area) * 1.35);
    const blend = flat * 0.85;
    const gi = Math.round(((scx + real.half) / size) * (samples - 1));
    const gj = Math.round(((scz + real.half) / size) * (samples - 1));
    const target = field[Math.min(samples - 1, Math.max(0, gj)) * samples + Math.min(samples - 1, Math.max(0, gi))];
    for (let j = 0; j < samples; j++) {
      for (let i = 0; i < samples; i++) {
        const wx = (i / (samples - 1)) * size - real.half;
        const wz = (j / (samples - 1)) * size - real.half;
        const d = Math.hypot(wx - scx, wz - scz);
        if (d >= flat + blend) continue;
        const t = d <= flat ? 0 : (d - flat) / blend;
        const weight = 1 - t * t * (3 - 2 * t);
        field[j * samples + i] = field[j * samples + i] * (1 - weight) + target * weight;
      }
    }
  }

  // Dalles des batiments. VenueBuildings pose chaque batiment sur le point BAS
  // de son emprise (avec une fondation de 3,5 m) : sur un versant, le point
  // haut de l'emprise peut depasser le toit et le batiment disparait sous la
  // neige. Au Grand-Bornand 22 des 60 batiments etaient ainsi enterres, a Oslo
  // 17, avec jusqu'a 64 m de denivele sous une seule emprise. On aplatit donc
  // un disque autour de chaque emprise, comme pour la cuvette du stade, en
  // prenant l'altitude du centre pour cible. Aucune geometrie nouvelle : seuls
  // les sommets de la grille de relief sont lisses.
  const worldToGrid = (w: number): number => ((w + real.half) / size) * (samples - 1);
  const baseField = field.slice();
  const pads: Array<{ cx: number; cz: number; flat: number; blend: number; target: number }> = [];
  for (const building of real.buildings) {
    const points = building.points ?? [];
    if (points.length < 3) continue;
    let cx = 0;
    let cz = 0;
    let radius = 0;
    for (const [x, z] of points) {
      cx += x - real.half;
      cz += z - real.half;
    }
    cx /= points.length;
    cz /= points.length;
    for (const [x, z] of points) radius = Math.max(radius, Math.hypot(x - real.half - cx, z - real.half - cz));
    if (!Number.isFinite(cx) || !Number.isFinite(cz)) continue;
    const flat = clamp(radius + 25, 55, 130);
    const blend = flat * 0.75;
    const gi = clamp(Math.round(worldToGrid(cx)), 0, samples - 1);
    const gj = clamp(Math.round(worldToGrid(cz)), 0, samples - 1);
    // Cible = point bas de l'emprise : la dalle ne remonte jamais au-dessus
    // d'un angle du batiment, donc le toit reste au-dessus du sol.
    let target = baseField[gj * samples + gi];
    for (const [x, z] of points) {
      const ci = clamp(Math.round(worldToGrid(x - real.half)), 0, samples - 1);
      const cj = clamp(Math.round(worldToGrid(z - real.half)), 0, samples - 1);
      target = Math.min(target, baseField[cj * samples + ci]);
    }
    pads.push({ cx, cz, flat, blend, target });
  }
  // Un ilot de batiments voisins partage une meme terrasse : sans cela, deux
  // dalles aux cibles differentes se disputent les sommets de la grille et
  // recreent un denivele sous l'une des emprises.
  const group = pads.map((_, index) => index);
  const find = (index: number): number => {
    let root = index;
    while (group[root] !== root) root = group[root];
    return root;
  };
  for (let a = 0; a < pads.length; a++) {
    for (let b = a + 1; b < pads.length; b++) {
      const d = Math.hypot(pads[a].cx - pads[b].cx, pads[a].cz - pads[b].cz);
      if (d > (pads[a].flat + pads[b].flat) * 0.9) continue;
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) group[rb] = ra;
    }
  }
  const sums = new Map<number, { sum: number; count: number }>();
  for (let i = 0; i < pads.length; i++) {
    const root = find(i);
    const entry = sums.get(root) ?? { sum: 0, count: 0 };
    entry.sum += pads[i].target;
    entry.count += 1;
    sums.set(root, entry);
  }
  for (let i = 0; i < pads.length; i++) {
    const entry = sums.get(find(i));
    if (entry) pads[i].target = entry.sum / entry.count;
  }
  // Une seule passe sur la grille : les dalles voisines ne s'ecrasent pas
  // l'une l'autre (sinon la derniere posee deformait le replat de la
  // precedente et recreait des batiments enterres). Chaque sommet prend la
  // cible de la dalle dont il est le plus proche, avec un fondu commun.
  for (let j = 0; j < samples; j++) {
    const wz = (j / (samples - 1)) * size - real.half;
    for (let i = 0; i < samples; i++) {
      const wx = (i / (samples - 1)) * size - real.half;
      let bestWeight = 0;
      let bestTarget = 0;
      for (const pad of pads) {
        const d = Math.hypot(wx - pad.cx, wz - pad.cz);
        if (d >= pad.flat + pad.blend) continue;
        const t = d <= pad.flat ? 0 : (d - pad.flat) / pad.blend;
        const weight = 1 - t * t * (3 - 2 * t);
        if (weight > bestWeight) {
          bestWeight = weight;
          bestTarget = pad.target;
        }
      }
      if (bestWeight > 0) {
        field[j * samples + i] = baseField[j * samples + i] * (1 - bestWeight) + bestTarget * bestWeight;
      }
    }
  }

  // 1. boucle de course a partir des pistes OSM (coordonnees locales -> monde)
  // Une relation OSM du stade (trace officiel) passe avant la reconstitution.
  const official = (real.route ?? []).filter(
    (point) => Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1]),
  );
  const loop =
    official.length >= 8 ? official.map(([x, z]) => [x, z] as [number, number]) : raceLoopFromTracks(real.tracks, real.half);
  if (loop.length < 8) return null;
  // Les pistes OSM peuvent depasser l'emprise du relief (2 x half). Un point
  // hors grille serait echantillonne sur le bord et la piste sortirait du
  // terrain : on ramene ces points a l'interieur, avec une marge.
  const limit = real.half - 40;
  const local: Vec2[] = loop.map(([x, z]) => ({
    x: clamp(x - real.half, -limit, limit),
    z: clamp(z - real.half, -limit, limit),
  }));
  const resampled = resampleClosed(local, TRACK_SAMPLES);

  // 2. hauteurs du trace, lissees pour eviter les dents de scie du relief
  const grid = { size, samples, heights: field };
  const sampled = resampled.map((p) => sampleField(grid, p.x, p.z));
  const heights = smoothLoop(sampled, 9);

  // 3. le terrain est encastre sous la piste (corridor), comme en procedural
  const flat = field.slice();
  for (let j = 0; j < samples; j++) {
    const z = -size / 2 + (j * size) / (samples - 1);
    for (let i = 0; i < samples; i++) {
      const x = -size / 2 + (i * size) / (samples - 1);
      const near = nearestTrack(resampled, heights, x, z);
      if (near.distance < 34) {
        const blend = 1 - smoothstep(6, 34, near.distance);
        flat[j * samples + i] = lerp(flat[j * samples + i], near.height, blend);
      }
    }
  }

  // 4. pas de tir et tribunes : ancres sur le trace, orientation prise sur la
  // tangente locale (voir placeRangeAndStands). Le recadrage vertical qui suit
  // est une constante : il ne change ni l'aplatissement des deux rives ni les
  // distances mesurees ici.
  const beforeShift = { size, samples, heights: flat };
  const provisional: Array<[number, number, number]> = resampled.map((p) => [
    p.x,
    surfaceAt(beforeShift, p.x, p.z),
    p.z,
  ]);
  const layout = placeRangeAndStands(provisional, {
    reference: real.stadium ? { x: real.stadium.x - real.half, z: real.stadium.z - real.half } : null,
    heightAt: (x, z) => surfaceAt(beforeShift, x, z),
    stands: Math.max(2, site.stands),
    rangeBearing: site.rangeBearing,
  });

  // 5. origine verticale : le parvis du stand est a Y = 0
  const base = surfaceAt(beforeShift, layout.stadium.x, layout.stadium.z);
  for (let i = 0; i < flat.length; i++) flat[i] -= base;

  const heightfield = { size, samples, heights: flat };
  const track: Array<[number, number, number]> = resampled.map((p) => [
    p.x,
    surfaceAt(heightfield, p.x, p.z),
    p.z,
  ]);

  return {
    profile: site,
    track,
    stadium: layout.stadium,
    shootingLines: layout.shootingLines,
    grandstands: layout.grandstands,
    heightfield,
    real: {
      buildings: real.buildings.map((building) => ({
        points: building.points.map(([x, z]) => [x - real.half, z - real.half] as [number, number]),
        height: building.height,
      })),
      tracks: real.tracks.map((item) => ({
        kind: item.kind,
        points: item.points.map(([x, z]) => [x - real.half, z - real.half] as [number, number]),
      })),
      elevationMin: real.elevation.min - base,
      elevationMax: real.elevation.max - base,
    },
  };
}

/** Centre du trace (moyenne des points). */
function centroid(points: Vec2[]): Vec2 {
  let x = 0;
  let z = 0;
  for (const point of points) {
    x += point.x;
    z += point.z;
  }
  return { x: x / points.length, z: z / points.length };
}
