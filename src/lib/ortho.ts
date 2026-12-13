/**
 * Orthophoto des sites, posee sur le terrain.
 *
 * Deux sources, une seule requete d'image par site :
 *   - France : BD ORTHO de l'IGN via Geoplateforme, Licence Ouverte 2.0.
 *   - ailleurs : World Imagery d'Esri (CORS ouvert), credit obligatoire.
 *
 * L'image est demandee sur l'emprise exacte du terrain (et non sur celle des
 * donnees de relief) pour que le relief etendu en peripherie soit couvert
 * lui aussi, puis passee dans un filtre d'hiver : les prises de vue sont
 * estivales, on les desature et on les remonte vers le blanc pour retrouver
 * une scene enneigee sans rien inventer.
 *
 * Orientation : les deux services renvoient une image nord en haut (premiere
 * ligne = nord). Le terrain a des UV ou v = 0 au nord ; il faut donc que v = 0
 * echantillonne la premiere ligne de l'image, ce qui impose flipY = false
 * (three inverse les lignes au televersement quand flipY vaut true, sa valeur
 * par defaut : l'image se retrouverait alors nord en bas, donc retournee).
 *
 * Les textures sont mises en cache par site : revenir sur un site deja vu ne
 * declenche aucune requete. Le cache est proprietaire des textures, il les
 * libere quand une image plus ancienne est evincee.
 */

import * as THREE from 'three';
import { setOrthoCredit } from './orthoCredit';

export interface OrthoResult {
  texture: THREE.Texture;
  credit: string;
  url: string;
}

/**
 * Taille demandee. L'emprise fait 5 600 m, soit 3,6 m par pixel : assez pour
 * lire pistes, stades et bois, et 2,5 fois moins de pixels qu'en 2048 (temps
 * de generation cote serveur et memoire GPU divises d'autant).
 */
// 1 024 px sur 5,6 km : 5,5 m par pixel, largement suffisant pour teinter un
// relief low-poly, et trois fois plus rapide a produire cote serveur que 1 536
// (3,6 s contre 10,3 s mesures sur Esri).
const ORTHO_SIZE = 1024;

/** Au-dela, on renonce : la scene reste sur la neige procedurale. */
const ORTHO_TIMEOUT = 20000;

/**
 * Nombre d'images conservees. Une texture 1536 x 1536 pese environ 9 Mo en
 * VRAM, plus ses mipmaps : trois images couvrent les allers-retours entre
 * sites sans faire grimper la memoire.
 */
const CACHE_MAX = 3;

const FRANCE_VENUES = new Set(['le-grand-bornand', 'premanon', 'les-rousses', 'bessans']);

/** Metres de Mercator pour un metre reel a cette latitude. */
function mercatorScale(lat: number): number {
  return 1 / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
}

function mercatorX(lon: number): number {
  return (lon * 20037508.34) / 180;
}

function mercatorY(lat: number): number {
  const clamped = Math.max(-85, Math.min(85, lat));
  return (Math.log(Math.tan(((90 + clamped) * Math.PI) / 360)) * 20037508.34) / Math.PI;
}

/** Emprise Mercator couvrant `extent` metres reels, centree sur le site. */
export function orthoBounds(
  lat: number,
  lon: number,
  extent: number,
): { bbox: [number, number, number, number]; scale: number } {
  const scale = mercatorScale(lat);
  const half = (extent / 2) * scale;
  const cx = mercatorX(lon);
  const cy = mercatorY(lat);
  return { bbox: [cx - half, cy - half, cx + half, cy + half], scale };
}

/** URL de l'image d'orthophoto pour un site. */
export function orthoUrl(
  venue: { id: string; lat: number; lon: number },
  extent: number,
): { url: string; credit: string } {
  const { bbox } = orthoBounds(venue.lat, venue.lon, extent);
  // minx, miny, maxx, maxy : ordre attendu par le WMS 1.3.0 en EPSG:3857
  // comme par l'export ArcGIS.
  const box = bbox.map((value) => Math.round(value)).join(',');
  if (FRANCE_VENUES.has(venue.id)) {
    const url =
      'https://data.geopf.fr/wms-r/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap' +
      '&LAYERS=HR.ORTHOIMAGERY.ORTHOPHOTOS&CRS=EPSG:3857&STYLES=' +
      `&BBOX=${box}&WIDTH=${ORTHO_SIZE}&HEIGHT=${ORTHO_SIZE}&FORMAT=image/jpeg`;
    return { url, credit: 'IGN BD ORTHO (Licence Ouverte 2.0)' };
  }
  const url =
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export' +
    `?bbox=${box}&bboxSR=3857&imageSR=3857&size=${ORTHO_SIZE},${ORTHO_SIZE}&format=jpg&f=image`;
  return { url, credit: 'Esri, Maxar, Earthstar Geographics' };
}

/**
 * Filtre d'hiver : desaturation puis remontee vers le blanc.
 * Renvoie null si le canvas 2D n'est pas disponible : mieux vaut la neige
 * procedurale qu'un terrain blanc.
 */
function winterGrade(source: CanvasImageSource): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas');
  canvas.width = ORTHO_SIZE;
  canvas.height = ORTHO_SIZE;
  const context = canvas.getContext('2d');
  if (!context) return null;

  // Les prises de vue publiques sont estivales : prairies vertes, forets
  // sombres. Sur un site de biathlon on veut de la neige. On passe donc la
  // photo en niveaux de gris tres clairs : les pres deviennent blancs, les
  // forets restent gris fonce, les routes et les pistes restent lisibles.
  // C'est la luminance reelle du site qui donne le dessin, pas une neige
  // inventee.
  const filtered = typeof context.filter === 'string';
  if (filtered) {
    context.filter = 'grayscale(0.9) brightness(1.16) contrast(0.98)';
  }
  context.drawImage(source, 0, 0, ORTHO_SIZE, ORTHO_SIZE);
  if (filtered) {
    context.filter = 'none';
  } else {
    // repli sans filtre CSS : desaturation complete puis voile clair
    context.globalCompositeOperation = 'saturation';
    context.fillStyle = 'rgba(128, 128, 128, 1)';
    context.fillRect(0, 0, ORTHO_SIZE, ORTHO_SIZE);
    context.globalCompositeOperation = 'source-over';
    context.fillStyle = 'rgba(255, 255, 255, 0.42)';
    context.fillRect(0, 0, ORTHO_SIZE, ORTHO_SIZE);
  }
  // une pointe de bleu pour l'ambiance froide
  context.globalCompositeOperation = 'source-over';
  context.fillStyle = 'rgba(219, 232, 248, 0.16)';
  context.fillRect(0, 0, ORTHO_SIZE, ORTHO_SIZE);
  return canvas;
}

/** Image decodee, avec sa liberation (bitmap GPU ou URL d'objet). */
interface Decoded {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
}

/** Decode le blob en image affichable, avec repli sur <img> si besoin. */
async function decodeImage(blob: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        release: () => bitmap.close(),
      };
    } catch {
      // formats exotiques ou navigateur capricieux : on tente la balise Image
    }
  }
  const objectUrl = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = objectUrl;
    await image.decode();
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      release: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

/** Marqueur de diagnostic, lisible dans la console : window.__ortho. */
interface OrthoDiag {
  status: 'loading' | 'ok' | 'cache' | 'http' | 'entete' | 'echec';
  url: string;
  size?: number;
  width?: number;
  height?: number;
  bytes?: number;
  ms?: number;
  cache?: number;
  code?: number;
  type?: string;
  detail?: string;
}

interface CacheEntry {
  promise: Promise<OrthoResult | null>;
  result: OrthoResult | null;
}

const cache = new Map<string, CacheEntry>();
/** Cle de la derniere image demandee : jamais evincee par le nettoyage. */
let currentKey = '';

function diag(entry: OrthoDiag): void {
  (window as unknown as { __ortho?: OrthoDiag }).__ortho = entry;
}

/** Libere les images les plus anciennes au-dela du plafond. */
function trimCache(keep: string): void {
  while (cache.size > CACHE_MAX) {
    let victim = '';
    for (const key of cache.keys()) {
      if (key !== keep) {
        victim = key;
        break;
      }
    }
    if (!victim) return;
    const entry = cache.get(victim);
    cache.delete(victim);
    // une texture encore en cours de chargement est liberee a son arrivee
    entry?.promise
      .then((result) => result?.texture.dispose())
      .catch(() => {
        // rien a liberer
      });
  }
}

/** Telecharge, filtre et emballe l'image. Ne rejette jamais. */
async function fetchOrtho(
  venue: { id: string; lat: number; lon: number },
  extent: number,
  key: string,
): Promise<OrthoResult | null> {
  const { url, credit } = orthoUrl(venue, extent);
  // L'image preparee a l'avance (scripts/ortho-build.mjs) est servie par le
  // site lui-meme : chargement immediat, aucune requete tierce. La source
  // distante reste le repli pour un site sans fichier local.
  const base = typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL ? import.meta.env.BASE_URL : '/';
  const local = `${base}data/ortho/${venue.id}.jpg`;
  const candidates = [local, url];
  const started = performance.now();
  diag({ status: 'loading', url: local, size: ORTHO_SIZE });
  // aucune image posee pendant ce chargement : le credit de la vue
  // precedente ne doit pas rester affiche
  if (key === currentKey) setOrthoCredit(null);

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), ORTHO_TIMEOUT);
  let decoded: Decoded | null = null;
  try {
    // fetch + createImageBitmap : pas de dependance a l'evenement load d'une
    // balise Image, qui ne se declenchait pas de facon fiable ici.
    let response: Response | null = null;
    let source = '';
    for (const candidate of candidates) {
      const attempt = await fetch(candidate, { mode: 'cors', credentials: 'omit', signal: controller.signal });
      const type = attempt.headers.get('content-type') ?? '';
      if (attempt.ok && type.startsWith('image/')) {
        response = attempt;
        source = candidate;
        break;
      }
    }
    if (!response) {
      if (key === currentKey) diag({ status: 'http', code: 0, url: local, ms: performance.now() - started });
      return null;
    }
    const url = source;
    const blob = await response.blob();
    decoded = await decodeImage(blob);
    if (decoded.width < 2 || decoded.height < 2) return null;
    const canvas = winterGrade(decoded.source);
    if (!canvas) return null;

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    // nord en haut dans l'image, v = 0 au nord dans le terrain : on ne laisse
    // pas three retourner les lignes au televersement (cf. en-tete du fichier)
    texture.flipY = false;
    texture.anisotropy = 4;
    texture.needsUpdate = true;

    if (key === currentKey) {
      diag({
        status: 'ok',
        width: decoded.width,
        height: decoded.height,
        bytes: blob.size,
        ms: Math.round(performance.now() - started),
        url,
        cache: cache.size,
      });
      setOrthoCredit({ venueId: venue.id, credit, url });
    }
    return { texture, credit, url };
  } catch (error) {
    if (key === currentKey) {
      diag({
        status: 'echec',
        url,
        detail: String(error),
        ms: Math.round(performance.now() - started),
      });
    }
    return null;
  } finally {
    window.clearTimeout(timer);
    decoded?.release();
  }
}

/**
 * Charge l'orthophoto du site. Renvoie null si l'image n'arrive pas : l'appelant
 * garde alors la neige procedurale.
 *
 * Le resultat est memorise par site (id + emprise) : une deuxieme visite est
 * servie depuis la memoire en quelques microsecondes, sans requete.
 */
export function loadOrtho(
  venue: { id: string; lat: number; lon: number },
  extent: number,
): Promise<OrthoResult | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return Promise.resolve(null);
  const key = `${venue.id}:${Math.round(extent)}`;
  const previousKey = currentKey;
  currentKey = key;

  const hit = cache.get(key);
  if (hit) {
    // remise en fin de Map : ordre de fraicheur pour l'eviction
    cache.delete(key);
    cache.set(key, hit);
    if (hit.result) {
      // credit immediat : pas de trou entre deux affichages
      setOrthoCredit({ venueId: venue.id, credit: hit.result.credit, url: hit.result.url });
      diag({ status: 'cache', url: hit.result.url, size: ORTHO_SIZE, cache: cache.size });
      return Promise.resolve(hit.result);
    }
    if (key === currentKey) setOrthoCredit(null);
    return hit.promise;
  }

  // changement de site : le credit precedent n'a plus lieu d'etre
  if (previousKey !== key) setOrthoCredit(null);

  const entry: CacheEntry = {
    result: null,
    promise: Promise.resolve(null),
  };
  entry.promise = fetchOrtho(venue, extent, key).then((result) => {
    entry.result = result;
    if (!result) {
      // un echec n'est pas memorise : une nouvelle visite retentera
      if (cache.get(key) === entry) cache.delete(key);
    }
    return result;
  });
  cache.set(key, entry);
  trimCache(key);
  return entry.promise;
}

/** Nombre d'images en cache (diagnostic, captures). Export conserve pour les harnais de mesure. */
export function orthoCacheSize(): number {
  return cache.size;
}

/**
 * Image deja en cache pour ce site, sans requete ni changement d'etat.
 * Permet de poser la texture des le premier rendu au retour sur un site,
 * sans la frame de neige procedurale qu'un chargement asynchrone imposerait.
 */
export function peekOrtho(
  venue: { id: string; lat: number; lon: number },
  extent: number,
): OrthoResult | null {
  return cache.get(`${venue.id}:${Math.round(extent)}`)?.result ?? null;
}

/** Vide le cache et libere les textures : utile aux captures et aux tests. Export conserve pour les harnais. */
export function clearOrthoCache(): void {
  for (const entry of cache.values()) {
    entry.promise
      .then((result) => result?.texture.dispose())
      .catch(() => {
        // rien a liberer
      });
  }
  cache.clear();
  currentKey = '';
  setOrthoCredit(null);
}
