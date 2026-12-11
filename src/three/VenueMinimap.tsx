/**
 * Mini-carte 2D du site : overlay HTML/SVG, sans three.js.
 *
 * Deux sources de geometrie, dans cet ordre :
 *  1. la donnee geographique REELLE du site (src/lib/venueData) : reseau de
 *     pistes de fond, stade, batiments — un trace propre a chaque site ;
 *  2. a defaut (site sans fichier), la geometrie procedurale de buildVenue,
 *     pour ne jamais laisser un trou dans l'ecran course.
 *
 * La mini-carte dessine toutes les pistes en trait fin, la plus longue (le
 * trace de course) en trait epais clair avec liseré sombre, puis un point par
 * athlete positionne sur la piste principale par son `progress`.
 *
 * Aucun recalcul lourd : la geometrie projetee est memoisee (venue.id), seules
 * les positions des points sont recalculees a chaque rendu.
 */

import { useEffect, useMemo, useState } from 'react';
import type { AthleteState, VenueGeometry, VenueProfile } from '../data/types';
import { raceLoop, useVenueData } from '../lib/venueData';
import type { RealVenue } from '../lib/venueData';
import {
  RANGE_DEPTH,
  RANGE_HALF_WIDTH,
  buildVenue,
} from './venue';
import { nationColor } from './venueKit';
import '../styles-track.css';

export interface VenueMinimapProps {
  venue: VenueProfile;
  athletes: AthleteState[];
  selectedAthleteId?: string | null;
  onSelectAthlete?: (id: string) => void;
  /** hauteur du dessin, en pixels (largeur deduite du format du site) */
  height?: number;
}

/* ------------------------------------------------------------------ */
/* Constantes de mise en page                                          */
/* ------------------------------------------------------------------ */

const DEFAULT_HEIGHT = 168;
/** Marge interne du dessin, en pixels. */
const PAD = 11;
const MIN_WIDTH = 260;
const MAX_WIDTH = 420;
/** Rayon d'un point d'athlete, en unites SVG (≈ pixels a la taille nominale). */
const DOT_RADIUS = 3;
const SELECTED_RADIUS = 5.4;
/** Delai avant de basculer sur le trace procedural quand aucun fichier n'existe. */
const FALLBACK_DELAY = 450;

const clamp = (value: number, min: number, max: number): number =>
  value < min ? min : value > max ? max : value;

/* ------------------------------------------------------------------ */
/* Modele brut (coordonnees monde, avant projection)                   */
/* ------------------------------------------------------------------ */

type Polyline = Array<[number, number]>;

interface RawMap {
  /** toutes les pistes, en metres locaux (x = est, z = sud) */
  minor: Polyline[];
  /** trace de course (piste principale) */
  course: Polyline;
  /** emprises des batiments */
  buildings: Polyline[];
  /** stade / pas de tir */
  stadium: { x: number; z: number; size: number } | null;
  /** longueur annoncee du trace, en metres */
  lap: number;
  real: boolean;
}

interface Bounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function rawFromReal(real: RealVenue): RawMap | null {
  // Meme boucle que la scene 3D : assemblage des pistes du site, et non la
  // plus longue piste seule, sinon la mini-carte ne correspond pas au trace.
  const course = raceLoop(real);
  if (course.length < 2) return null;
  const minor = real.tracks
    .filter((track) => track.points.length >= 2)
    .map((track) => track.points);
  let lap = 0;
  for (let i = 1; i < course.length; i += 1) {
    lap += Math.hypot(course[i][0] - course[i - 1][0], course[i][1] - course[i - 1][1]);
  }
  return {
    minor,
    course,
    buildings: real.buildings.filter((building) => building.points.length >= 3).map((b) => b.points),
    stadium: real.stadium
      ? { x: real.stadium.x, z: real.stadium.z, size: Math.sqrt(Math.max(400, real.stadium.area)) }
      : null,
    lap,
    real: true,
  };
}

function rawFromGeometry(geometry: VenueGeometry): RawMap {
  const course: Polyline = geometry.track.map((p) => [p[0], p[2]] as [number, number]);
  // pas de tir : rectangle pose sur la ligne de tir, vers les cibles
  const line = geometry.shootingLines[0] ?? { stage: 0, x: 0, z: 0, facing: 0 };
  return {
    minor: [],
    course,
    buildings: geometry.grandstands.map((stand) => {
      // memes coins que VenueStands : largeur en X local, profondeur en Z local
      const c = Math.cos(stand.rotation);
      const s = Math.sin(stand.rotation);
      const corners: Polyline = [];
      for (const [lx, lz] of [
        [-stand.width / 2, -stand.depth / 2],
        [stand.width / 2, -stand.depth / 2],
        [stand.width / 2, stand.depth / 2],
        [-stand.width / 2, stand.depth / 2],
      ]) {
        corners.push([stand.x + lx * c + lz * s, stand.z - lx * s + lz * c]);
      }
      return corners;
    }),
    stadium: {
      // centre du bloc pas de tir (ligne de tir -> cibles)
      x: line.x + Math.sin(line.facing) * (RANGE_DEPTH / 2),
      z: line.z + Math.cos(line.facing) * (RANGE_DEPTH / 2),
      size: RANGE_HALF_WIDTH * 2,
    },
    lap: 0,
    real: false,
  };
}

/* ------------------------------------------------------------------ */
/* Projection                                                          */
/* ------------------------------------------------------------------ */

interface CourseLine {
  points: Polyline;
  /** abscisse cumulee de chaque point */
  cumulative: number[];
  total: number;
  closed: boolean;
}

interface MiniMapModel {
  width: number;
  height: number;
  minorPaths: string[];
  coursePath: string;
  buildingPaths: string[];
  stadiumBox: { x: number; y: number; size: number } | null;
  finish: { x1: number; y1: number; x2: number; y2: number; lx: number; ly: number } | null;
  arrow: string | null;
  course: CourseLine;
  project: (x: number, z: number) => [number, number];
}

/**
 * Emprise utile : le TRACE DE COURSE, pas tout le reseau du site. Un site
 * couvre 2,6 km de pistes de fond ; cadrer tout le reseau rendrait la boucle
 * de course minuscule. Le reseau reste dessine, simplement rogne aux bords.
 */
function boundsOf(raw: RawMap): Bounds {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const add = (x: number, z: number): void => {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  };
  for (const point of raw.course) add(point[0], point[1]);
  if (!Number.isFinite(minX)) {
    for (const line of raw.minor) for (const point of line) add(point[0], point[1]);
  }
  if (!Number.isFinite(minX)) {
    return { minX: -100, maxX: 100, minZ: -100, maxZ: 100 };
  }

  // marge : 7 % de l'emprise, au moins 30 m (les fanions et le stade respirent)
  const pad = Math.max(30, Math.max(maxX - minX, maxZ - minZ) * 0.07);
  minX -= pad;
  maxX += pad;
  minZ -= pad;
  maxZ += pad;

  // le stade n'est cadre que s'il borde deja la boucle
  if (raw.stadium) {
    const half = raw.stadium.size / 2;
    const nearX = raw.stadium.x > minX - (maxX - minX) * 0.25 && raw.stadium.x < maxX + (maxX - minX) * 0.25;
    const nearZ = raw.stadium.z > minZ - (maxZ - minZ) * 0.25 && raw.stadium.z < maxZ + (maxZ - minZ) * 0.25;
    if (nearX && nearZ) {
      add(raw.stadium.x - half, raw.stadium.z - half);
      add(raw.stadium.x + half, raw.stadium.z + half);
    }
  }
  return { minX, maxX, minZ, maxZ };
}

function courseLineOf(points: Polyline): CourseLine {
  const cumulative = [0];
  for (let i = 1; i < points.length; i++) {
    const dx = points[i][0] - points[i - 1][0];
    const dz = points[i][1] - points[i - 1][1];
    cumulative.push(cumulative[i - 1] + Math.sqrt(dx * dx + dz * dz));
  }
  const total = cumulative[cumulative.length - 1] || 1;
  const first = points[0];
  const last = points[points.length - 1];
  const closed = points.length > 3 && Math.hypot(first[0] - last[0], first[1] - last[1]) < Math.max(30, total * 0.02);
  return { points, cumulative, total, closed };
}

function buildModel(raw: RawMap, width: number, height: number): MiniMapModel {
  const bounds = boundsOf(raw);
  const spanX = Math.max(40, bounds.maxX - bounds.minX);
  const spanZ = Math.max(40, bounds.maxZ - bounds.minZ);
  const scale = Math.min((width - PAD * 2) / spanX, (height - PAD * 2) / spanZ);
  const ox = (width - spanX * scale) / 2 - bounds.minX * scale;
  const oz = (height - spanZ * scale) / 2 - bounds.minZ * scale;

  const project = (x: number, z: number): [number, number] => [x * scale + ox, z * scale + oz];

  const pathOf = (points: Polyline, close: boolean): string => {
    let svg = '';
    for (let i = 0; i < points.length; i++) {
      const [x, y] = project(points[i][0], points[i][1]);
      svg += `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
      if (i < points.length - 1) svg += ' ';
    }
    return close ? `${svg} Z` : svg;
  };

  const course = courseLineOf(raw.course);
  const coursePath = pathOf(raw.course, course.closed);

  // depart / arrivee : barre perpendiculaire au premier segment
  const a = raw.course[0];
  const b = raw.course[Math.min(1, raw.course.length - 1)];
  let dx = b[0] - a[0];
  let dz = b[1] - a[1];
  const len = Math.hypot(dx, dz) || 1;
  dx /= len;
  dz /= len;
  const [fx, fy] = project(a[0], a[1]);
  const bar = 5.5;
  // etiquette posee perpendiculairement au trace, puis ramenee dans le cadre
  const labelOffset = 13;
  const labelX = clamp(fx - dz * labelOffset, 16, width - 16);
  const labelY = clamp(fy + dx * labelOffset, 9, height - 4);
  const finish = {
    x1: fx - dz * bar,
    y1: fy + dx * bar,
    x2: fx + dz * bar,
    y2: fy - dx * bar,
    lx: labelX,
    ly: labelY,
  };

  // fleche de sens de course, a ~6 % du tour
  const arrowAt = pointOnCourse(course, 0.06, project);
  const [ax, ay] = arrowAt.point;
  const [bx, by] = pointOnCourse(course, 0.075, project).point;
  let adx = bx - ax;
  let ady = by - ay;
  const alen = Math.hypot(adx, ady) || 1;
  adx /= alen;
  ady /= alen;
  const nx = -ady;
  const ny = adx;
  const arrow =
    `M${(ax + adx * 5.5).toFixed(1)} ${(ay + ady * 5.5).toFixed(1)}` +
    ` L${(ax - adx * 2.6 + nx * 3.4).toFixed(1)} ${(ay - ady * 2.6 + ny * 3.4).toFixed(1)}` +
    ` L${(ax - adx * 2.6 - nx * 3.4).toFixed(1)} ${(ay - ady * 2.6 - ny * 3.4).toFixed(1)} Z`;

  return {
    width,
    height,
    minorPaths: raw.minor.map((points) => pathOf(points, false)),
    coursePath,
    buildingPaths: raw.buildings.map((points) => pathOf(points, true)),
    stadiumBox: raw.stadium
      ? {
          x: project(raw.stadium.x, raw.stadium.z)[0],
          y: project(raw.stadium.x, raw.stadium.z)[1],
          size: Math.max(4, raw.stadium.size * scale),
        }
      : null,
    finish,
    arrow,
    course,
    project,
  };
}

/**
 * Fraction physique sur la boucle : loopT quand le moteur de replay le
 * fournit, sinon progress. Renvoie null si aucune donnee fiable n'existe.
 */
function loopFraction(athlete: AthleteState): number | null {
  const loop = athlete.loopT;
  const value = Number.isFinite(loop ?? NaN) ? (loop as number) : athlete.progress;
  if (!Number.isFinite(value)) return null;
  return clamp(value, 0, 1);
}

/**
 * Trace de la portion de boucle restante, de la fraction `t` jusqu'a la
 * ligne d'arrivee (fin du trace de course). Tous les points viennent du
 * modele projete : aucune position n'est inventee.
 */
function remainingCoursePath(
  course: CourseLine,
  t: number,
  project: (x: number, z: number) => [number, number],
): string | null {
  const { points, cumulative, total } = course;
  if (points.length < 2 || !Number.isFinite(t) || total <= 0) return null;
  const target = clamp(t, 0, 1) * total;
  let i = 0;
  while (i < points.length - 2 && cumulative[i + 1] < target) i += 1;
  const seg = cumulative[i + 1] - cumulative[i] || 1;
  const local = clamp((target - cumulative[i]) / seg, 0, 1);
  const p = points[i];
  const q = points[Math.min(i + 1, points.length - 1)];
  const [sx, sy] = project(p[0] + (q[0] - p[0]) * local, p[1] + (q[1] - p[1]) * local);
  let path = `M${sx.toFixed(1)} ${sy.toFixed(1)}`;
  for (let j = i + 1; j < points.length; j += 1) {
    const [x, y] = project(points[j][0], points[j][1]);
    path += ` L${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  return path;
}

/** Position (et orientation) sur un trace, a la fraction `t` de sa longueur. */
function pointOnCourse(
  course: CourseLine,
  t: number,
  project: (x: number, z: number) => [number, number],
): { point: [number, number]; angle: number } {
  const safe = Number.isFinite(t) ? (t < 0 ? 0 : t > 1 ? 1 : t) : 0;
  const target = safe * course.total;
  const { points, cumulative } = course;
  let i = 0;
  while (i < points.length - 2 && cumulative[i + 1] < target) i++;
  const segLength = cumulative[i + 1] - cumulative[i] || 1;
  const local = clamp((target - cumulative[i]) / segLength, 0, 1);
  const p = points[i];
  const q = points[Math.min(i + 1, points.length - 1)];
  const x = p[0] + (q[0] - p[0]) * local;
  const z = p[1] + (q[1] - p[1]) * local;
  const angle = Math.atan2(q[1] - p[1], q[0] - p[0]);
  return { point: project(x, z), angle };
}

/* ------------------------------------------------------------------ */
/* Geometrie procedurale de secours (memoisee par site)                */
/* ------------------------------------------------------------------ */

const geometryCache = new Map<string, VenueGeometry>();

function proceduralFor(venue: VenueProfile): VenueGeometry {
  const key = [
    venue.id,
    venue.seed,
    venue.lapLength,
    venue.climb,
    venue.rangeBearing,
    venue.stands,
    venue.terrain,
  ].join('|');
  const cached = geometryCache.get(key);
  if (cached) return cached;
  const built = buildVenue(venue);
  geometryCache.set(key, built);
  if (geometryCache.size > 6) {
    const oldest = geometryCache.keys().next().value;
    if (oldest !== undefined && oldest !== key) geometryCache.delete(oldest);
  }
  return built;
}

/* ------------------------------------------------------------------ */
/* Composant                                                           */
/* ------------------------------------------------------------------ */

export function VenueMinimap({
  venue,
  athletes,
  selectedAthleteId,
  onSelectAthlete,
  height = DEFAULT_HEIGHT,
}: VenueMinimapProps) {
  const id = venue && typeof venue.id === 'string' ? venue.id : null;
  const real = useVenueData(id);

  // Un site sans fichier ne doit pas afficher un trace synthetique par erreur :
  // on attend un court instant avant de basculer sur la geometrie procedurale.
  // Deux sites (Munich, Brasov) ont un fichier mais AUCUNE piste OSM : le
  // fichier est la, rawFromReal renvoie null, et l'ancien test sur `real`
  // suffisait a bloquer le repli sur un « Chargement de la carte… » infini.
  const realRaw = useMemo<RawMap | null>(() => (real ? rawFromReal(real) : null), [real]);
  const [fallbackReady, setFallbackReady] = useState(false);
  useEffect(() => {
    if (realRaw || !venue) {
      setFallbackReady(false);
      return undefined;
    }
    const timer = window.setTimeout(() => setFallbackReady(true), FALLBACK_DELAY);
    return () => window.clearTimeout(timer);
  }, [realRaw, venue, id]);

  const raw = useMemo<RawMap | null>(() => {
    if (realRaw) return realRaw;
    if (!fallbackReady || !venue) return null;
    return rawFromGeometry(proceduralFor(venue));
  }, [realRaw, fallbackReady, venue]);

  const aspect = useMemo(() => {
    if (!raw) return 1.2;
    const bounds = boundsOf(raw);
    return clamp((bounds.maxX - bounds.minX) / Math.max(1, bounds.maxZ - bounds.minZ), 0.62, 2.4);
  }, [raw]);

  const drawWidth = Math.round(clamp(height * aspect + PAD * 2, MIN_WIDTH, MAX_WIDTH));
  const drawHeight = Math.max(96, Math.round(height));

  const model = useMemo(
    () => (raw ? buildModel(raw, drawWidth, drawHeight) : null),
    [raw, drawWidth, drawHeight],
  );

  const list = Array.isArray(athletes) ? athletes : [];
  const selectedId = typeof selectedAthleteId === 'string' && selectedAthleteId.length > 0 ? selectedAthleteId : null;
  const lap = raw ? (raw.lap > 0 ? raw.lap : model?.course.total ?? 0) : 0;

  // seules les positions dependent de la course : pas de recalcul de geometrie.
  // loopT decrit la position physique sur la boucle (comme la scene 3D) ; a
  // defaut on retombe sur progress, comme avant.
  const dots = useMemo(() => {
    if (!model) return [];
    return list
      .map((athlete) => {
        const { point } = pointOnCourse(model.course, loopFraction(athlete) ?? 0, model.project);
        return { athlete, x: point[0], y: point[1], selected: athlete.ibuId === selectedId };
      })
      .sort((a, b) => Number(a.selected) - Number(b.selected));
  }, [model, list, selectedId]);

  // portion de boucle restante jusqu'a la ligne d'arrivee : uniquement si le
  // suivi existe dans les donnees ET si sa position est connue.
  const remaining = useMemo(() => {
    if (!model || !selectedId) return null;
    const athlete = list.find((item) => item.ibuId === selectedId);
    if (!athlete || athlete.phase === 'waiting' || athlete.phase === 'finished') return null;
    const t = loopFraction(athlete);
    if (t === null || t >= 0.995) return null;
    return remainingCoursePath(model.course, t, model.project);
  }, [model, list, selectedId]);

  if (!model) {
    return (
      <div className="minimap minimap--loading" style={{ width: MIN_WIDTH }}>
        <div className="minimap__head">
          <span className="minimap__title">Tracé</span>
        </div>
        <div className="minimap__placeholder">Chargement de la carte…</div>
      </div>
    );
  }

  return (
    <div
      className="minimap"
      style={{ width: model.width }}
      role="group"
      aria-label={`Mini-carte du tracé — ${venue?.name ?? 'site'}`}
    >
      <div className="minimap__head">
        <span className="minimap__title">Tracé</span>
        <span className="minimap__meta">{Math.round(lap).toLocaleString('fr-FR')} m</span>
      </div>

      <svg
        className="minimap__svg"
        viewBox={`0 0 ${model.width} ${model.height}`}
        width={model.width}
        height={model.height}
        role="img"
        aria-label="Réseau de pistes et position des athlètes"
      >
        {model.minorPaths.map((path, index) => (
          <path key={`n${index}`} className="minimap__network" d={path} />
        ))}

        {model.buildingPaths.map((path, index) => (
          <path key={`b${index}`} className="minimap__building" d={path} />
        ))}

        {model.stadiumBox ? (
          <rect
            className="minimap__stadium"
            x={model.stadiumBox.x - model.stadiumBox.size / 2}
            y={model.stadiumBox.y - model.stadiumBox.size / 2}
            width={model.stadiumBox.size}
            height={model.stadiumBox.size}
            rx={2}
          />
        ) : null}

        <path className="minimap__course-edge" d={model.coursePath} />
        <path className="minimap__course" d={model.coursePath} />

        {/* reste de la boucle du suivi : couleur distincte, calculee depuis
            loopT ou progress, aucun point invente */}
        {remaining ? (
          <path
            className="minimap__remaining"
            d={remaining}
            fill="none"
            stroke="#ffb04a"
            strokeWidth={4.6}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeOpacity={0.95}
            style={{ pointerEvents: 'none', filter: 'drop-shadow(0 0 2px rgba(255,176,74,0.6))' }}
          />
        ) : null}

        {model.arrow ? <path className="minimap__arrow" d={model.arrow} /> : null}

        {model.finish ? (
          <g className="minimap__finish">
            <line x1={model.finish.x1} y1={model.finish.y1} x2={model.finish.x2} y2={model.finish.y2} />
            <text className="minimap__finish-label" x={model.finish.lx} y={model.finish.ly}>
              Départ/Arrivée
            </text>
          </g>
        ) : null}

        {dots.map(({ athlete, x, y, selected }) => (
          <g key={athlete.ibuId}>
            {selected ? (
              <>
                {/* disque de couleur et contour clair : le point suivi ressort */}
                <circle
                  cx={x}
                  cy={y}
                  r={13}
                  fill={nationColor(athlete.nat)}
                  fillOpacity={0.22}
                  stroke="none"
                  style={{ pointerEvents: 'none' }}
                />
                <circle
                  cx={x}
                  cy={y}
                  r={12.5}
                  fill="none"
                  stroke="#ffffff"
                  strokeWidth={1}
                  strokeOpacity={0.5}
                  style={{ pointerEvents: 'none' }}
                />
                <circle className="minimap__halo" cx={x} cy={y} r={10} />
              </>
            ) : null}
            <circle
              className={`minimap__athlete${selected ? ' minimap__athlete--selected' : ''}${
                athlete.phase === 'waiting' ? ' minimap__athlete--waiting' : ''
              }`}
              cx={x}
              cy={y}
              r={selected ? SELECTED_RADIUS : DOT_RADIUS}
              fill={nationColor(athlete.nat)}
              fillOpacity={selected ? 1 : selectedId ? 0.72 : 1}
              onClick={() => onSelectAthlete?.(athlete.ibuId)}
            >
              <title>{`${athlete.name}${athlete.bib !== null ? ` — dossard ${athlete.bib}` : ''}`}</title>
            </circle>
          </g>
        ))}
      </svg>
    </div>
  );
}

export default VenueMinimap;
