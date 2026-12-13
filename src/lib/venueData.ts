/**
 * Chargement de la geometrie REELLE d'un site (relief, pistes, batiments),
 * produite par scripts/venues-build.mjs et servie depuis public/data/venues/.
 *
 * Le fichier n'est telecharge qu'une fois par site et par session : la scene
 * 3D et la mini-carte le partagent.
 */
import { useEffect, useState } from 'react';
import { raceLoopFromTracks } from '../three/venue';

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

/** La plus longue piste du site (trace le plus long, sans assemblage). Diagnostic, non utilisé par la scène. */
export function mainTrack(venue: RealVenue | null): RealTrack | null {
  if (!venue || venue.tracks.length === 0) return null;
  return [...venue.tracks].sort((a, b) => b.length - a.length)[0] ?? null;
}

/**
 * Boucle de course : assemblage des pistes reelles en un circuit ferme.
 *
 * Les pistes OSM sont des troncons ouverts. La reconstitution (choix du point
 * de depart, raccordement, fermeture) est partagee avec la scene 3D via
 * `raceLoopFromTracks` : la mini-carte et la vue 3D montrent donc exactement la
 * meme boucle. C'est une reconstitution, pas le trace officiel d'une course.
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
  const loop = raceLoopFromTracks(venue.tracks, venue.half);
  if (loop.length < 2) return [];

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
