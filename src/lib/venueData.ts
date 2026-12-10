/**
 * Chargement de la geometrie REELLE d'un site (relief, pistes, batiments),
 * produite par scripts/venues-build.mjs et servie depuis public/data/venues/.
 *
 * Le fichier n'est telecharge qu'une fois par site et par session : la scene
 * 3D et la mini-carte le partagent.
 */
import { useEffect, useState } from 'react';

export interface RealTrack {
  name: string;
  kind: 'nordic' | 'biathlon' | string;
  /** longueur en metres */
  length: number;
  /** polyligne en metres locaux (x = est, z = sud) */
  points: Array<[number, number]>;
}

export interface RealBuilding {
  points: Array<[number, number]>;
  height: number;
  name: string;
}

export interface RealVenue {
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** demi-largeur de l'emprise, en metres */
  half: number;
  grid: number;
  /** trace officiel du stade (relation OSM), en coordonnees locales 0..2*half */
  route?: Array<[number, number]> | null;
  routeSource?: string | null;
  bounds: { south: number; north: number; west: number; east: number };
  elevation: { min: number; max: number; heights: Int16Array };
  stadium: { x: number; z: number; area: number } | null;
  tracks: RealTrack[];
  buildings: RealBuilding[];
  source: string;
}

interface RawVenue {
  id: string;
  name: string;
  lat: number;
  lon: number;
  half: number;
  grid: number;
  bounds: RealVenue['bounds'];
  elevation: { min: number; max: number; data: string };
  stadium: RealVenue['stadium'];
  route?: Array<[number, number]> | null;
  routeSource?: string | null;
  tracks: RealTrack[];
  buildings: RealBuilding[];
  source: string;
}

const cache = new Map<string, RealVenue | null>();
const pending = new Map<string, Promise<RealVenue | null>>();

function decodeHeights(base64: string): Int16Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Int16Array(bytes.buffer);
}

export function venueDataUrl(id: string): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalized = base.endsWith('/') ? base : `${base}/`;
  return `${normalized}data/venues/${encodeURIComponent(id)}.json`;
}

/** Charge (et memorise) la geometrie reelle d'un site, ou null si absente. */
export function loadVenueData(id: string): Promise<RealVenue | null> {
  const known = cache.get(id);
  if (known !== undefined) return Promise.resolve(known);
  const running = pending.get(id);
  if (running) return running;

  const request = (async (): Promise<RealVenue | null> => {
    try {
      const response = await fetch(venueDataUrl(id), { cache: 'force-cache' });
      if (!response.ok) return null;
      const raw = (await response.json()) as RawVenue;
      if (!raw || typeof raw !== 'object' || !raw.elevation?.data) return null;
      const heights = decodeHeights(raw.elevation.data);
      const venue: RealVenue = {
        id: raw.id,
        name: raw.name,
        lat: raw.lat,
        lon: raw.lon,
        half: raw.half,
        grid: raw.grid,
        bounds: raw.bounds,
        elevation: { min: raw.elevation.min, max: raw.elevation.max, heights },
        stadium: raw.stadium ?? null,
        route: Array.isArray(raw.route) ? raw.route : null,
        routeSource: typeof raw.routeSource === 'string' ? raw.routeSource : null,
        tracks: Array.isArray(raw.tracks) ? raw.tracks : [],
        buildings: Array.isArray(raw.buildings) ? raw.buildings : [],
        source: raw.source ?? '',
      };
      cache.set(id, venue);
      return venue;
    } catch {
      cache.set(id, null);
      return null;
    } finally {
      pending.delete(id);
    }
  })();

  pending.set(id, request);
  return request;
}

/** Hook : geometrie reelle d'un site, null tant qu'elle n'est pas chargee. */
export function useVenueData(id: string | null | undefined): RealVenue | null {
  const [data, setData] = useState<RealVenue | null>(id ? cache.get(id) ?? null : null);

  useEffect(() => {
    if (!id) {
      setData(null);
      return;
    }
    const known = cache.get(id);
    if (known !== undefined) {
      setData(known);
      return;
    }
    let alive = true;
    void loadVenueData(id).then((venue) => {
      if (alive) setData(venue);
    });
    return () => {
      alive = false;
    };
  }, [id]);

  return data;
}

/** La plus longue piste du site (trace le plus long, sans assemblage). */
export function mainTrack(venue: RealVenue | null): RealTrack | null {
  if (!venue || venue.tracks.length === 0) return null;
  return [...venue.tracks].sort((a, b) => b.length - a.length)[0] ?? null;
}

/**
 * Boucle de course : assemblage des pistes reelles en un circuit ferme.
 *
 * Les pistes OSM sont des troncons ouverts. On part du plus long, puis on
 * raccorde greedily le troncon dont une extremite est la plus proche de
 * l'extremite courante (en le retournant si besoin), jusqu'a revenir pres du
 * point de depart. C'est une reconstitution : l'ordre exact du circuit d'une
 * course n'est pas publie, mais la trace suit de vraies pistes du site.
 */
export function raceLoop(venue: RealVenue | null): Array<[number, number]> {
  if (!venue) return [];
  // le trace officiel du stade, quand OSM le donne, n'est pas retouche
  const official = (venue.route ?? []).filter(
    (point) => Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1]),
  );
  if (official.length >= 8) {
    return official.map(([x, z]) => [x - venue.half, z - venue.half] as [number, number]);
  }
  if (venue.tracks.length === 0) return [];
  const segments = venue.tracks
    .filter((track) => track.points.length >= 2)
    .map((track) => ({ points: track.points.slice(), length: track.length }))
    .sort((a, b) => b.length - a.length);
  if (segments.length === 0) return [];

  // Point de depart : la plus longue piste de longueur plausible (1,5 a 4,2 km).
  const startIndex = (() => {
    let best = -1;
    let bestLength = 0;
    for (let i = 0; i < segments.length; i += 1) {
      const length = segments[i].length;
      if (length < 1500 || length > 4200) continue;
      if (length > bestLength) {
        bestLength = length;
        best = i;
      }
    }
    return best === -1 ? 0 : best;
  })();
  const first = segments.splice(startIndex, 1)[0];
  if (!first) return [];
  let loop = first.points.slice();
  const used = new Set<number>([0]);
  const startPoint = loop[0];
  let guard = 0;
  let total = first.length;

  while (guard < 24) {
    guard += 1;
    const end = loop[loop.length - 1];
    const closeDistance = Math.hypot(end[0] - startPoint[0], end[1] - startPoint[1]);
    // Fermeture seulement si la boucle atteint une longueur de course plausible.
    if (closeDistance < 260 && total >= 1800) break;
    // Un tour de Coupe du monde fait 2 a 4 km : au-dela, on s'arrete.
    if (total > 4800) break;

    let bestIndex = -1;
    let bestReversed = false;
    let bestDistance = 260;
    for (let i = 0; i < segments.length; i += 1) {
      if (used.has(i)) continue;
      const points = segments[i].points;
      const head = points[0];
      const tail = points[points.length - 1];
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

    // Pas de troncon qui ferait depasser 4,8 km.
    if (total + segments[bestIndex].length > 4800) break;
    used.add(bestIndex);
    const next = bestReversed ? segments[bestIndex].points.slice().reverse() : segments[bestIndex].points;
    loop = loop.concat(next.slice(1));
    total += segments[bestIndex].length;
  }

  // Les pistes peuvent depasser l'emprise du relief : on ramene les points
  // extremes a l'interieur pour que la 3D et la mini-carte montrent la meme
  // boucle, entierement posee sur le terrain. Ici les coordonnees vont de 0 a
  // 2 x half (origine au coin sud-ouest), pas de -half a +half.
  const margin = 40;
  const max = Math.max(margin + 1, 2 * venue.half - margin);
  return loop.map(([x, z]) => [
    Math.min(max, Math.max(margin, x)),
    Math.min(max, Math.max(margin, z)),
  ] as [number, number]);
}
