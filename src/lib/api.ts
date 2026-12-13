/**
 * Client type du proxy Cloudflare qui expose les API publiques de l'IBU.
 *
 * - base surchargeable par VITE_PROXY_BASE ;
 * - timeout 12 s par tentative, 2 tentatives avec backoff ;
 * - cache memoire + localStorage (TTL par endpoint) pour rester utilisable
 *   quand le proxy tombe quelques instants ;
 * - aucune exception silencieuse : ApiError porte le statut HTTP.
 */

import type {
  IbuCompetition,
  IbuEvent,
  IbuLiveSession,
  IbuRacePayload,
  IbuResultRow,
} from '../data/types';

/* ------------------------------------------------------------------ */
/* Configuration                                                       */
/* ------------------------------------------------------------------ */

/** Base par defaut du proxy (Worker CORS + cache edge). */
const DEFAULT_PROXY_BASE = 'https://biathlon-proxy.bounette14701.workers.dev';

/** Valeur de VITE_PROXY_BASE si elle est definie, sinon la base par defaut. */
const CONFIGURED_PROXY_BASE = import.meta.env.VITE_PROXY_BASE;
export const PROXY_BASE: string = (
  (typeof CONFIGURED_PROXY_BASE === 'string' ? CONFIGURED_PROXY_BASE.trim() : '') ||
  DEFAULT_PROXY_BASE
).replace(/\/+$/, '');

/** TTL de cache par endpoint, en millisecondes. */
export const CACHE_TTL = {
  events: 5 * 60_000,
  competitions: 5 * 60_000,
  race: 8_000,
  status: 8_000,
} as const;

const TIMEOUT_MS = 12_000;
const MAX_ATTEMPTS = 2;
const RETRY_DELAY_MS = 400;
const RETRY_429_MS = 1_200;
const MAX_STALE_MS = 24 * 3600_000;
const STORAGE_PREFIX = 'bt:cache:v1:';

/* ------------------------------------------------------------------ */
/* Erreurs                                                             */
/* ------------------------------------------------------------------ */

/** Erreur d'appel au proxy : statut HTTP eventuel et caractere reessayable. */
export class ApiError extends Error {
  readonly status: number | null;
  readonly retryable: boolean;

  constructor(message: string, status: number | null, retryable: boolean) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.retryable = retryable;
  }
}

/** Vrai si l'erreur est une annulation volontaire (changement de course, demontage). */
export function isAbortError(error: unknown): boolean {
  if (error instanceof ApiError) return error.status === null && error.message === 'requete annulee';
  return error instanceof DOMException && (error.name === 'AbortError' || error.name === 'TimeoutError');
}

/* ------------------------------------------------------------------ */
/* Saison                                                              */
/* ------------------------------------------------------------------ */

/**
 * Identifiant de saison IBU a la date donnee, au format YY+YY.
 * La saison va de novembre a mars : de juillet a decembre on est sur
 * l'annee de debut (2026 -> "2627"), de janvier a juin sur l'annee
 * precedente (janvier 2027 -> "2627").
 */
export function currentSeasonId(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = date.getMonth(); // 0 = janvier
  const startYear = month >= 6 ? year : year - 1;
  const twoDigits = (value: number): string => String(((value % 100) + 100) % 100).padStart(2, '0');
  return `${twoDigits(startYear)}${twoDigits(startYear + 1)}`;
}

/** Saison courante, calculee au chargement du module. */
export const SEASON_ID: string = currentSeasonId();

/* ------------------------------------------------------------------ */
/* Cache                                                               */
/* ------------------------------------------------------------------ */

interface CacheEntry<T> {
  at: number;
  data: T;
}

const memoryCache = new Map<string, CacheEntry<unknown>>();

function storage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    // localStorage inaccessible (mode prive strict, iframe sandbox...).
    return null;
  }
}

function readCache<T>(key: string, ttl: number): CacheEntry<T> | undefined {
  const now = Date.now();
  const local = memoryCache.get(key);
  if (local && now - local.at <= ttl) return local as CacheEntry<T>;

  const store = storage();
  if (!store) return undefined;
  try {
    const raw = store.getItem(STORAGE_PREFIX + key);
    if (!raw) return undefined;
    const entry = JSON.parse(raw) as CacheEntry<T>;
    if (typeof entry?.at !== 'number') return undefined;
    // On remonte l'entree en memoire meme si elle est perimee : elle servira
    // de secours si le proxy est injoignable.
    memoryCache.set(key, entry as CacheEntry<unknown>);
    return now - entry.at <= ttl ? entry : undefined;
  } catch {
    return undefined;
  }
}

/** Derniere valeur connue, meme perimee, dans la limite de MAX_STALE_MS. */
function readStale<T>(key: string): CacheEntry<T> | undefined {
  const now = Date.now();
  const local = memoryCache.get(key);
  if (local && now - local.at <= MAX_STALE_MS) return local as CacheEntry<T>;

  const store = storage();
  if (!store) return undefined;
  try {
    const raw = store.getItem(STORAGE_PREFIX + key);
    if (!raw) return undefined;
    const entry = JSON.parse(raw) as CacheEntry<T>;
    if (typeof entry?.at !== 'number' || now - entry.at > MAX_STALE_MS) return undefined;
    memoryCache.set(key, entry as CacheEntry<unknown>);
    return entry;
  } catch {
    return undefined;
  }
}

function writeCache<T>(key: string, data: T): void {
  const entry: CacheEntry<T> = { at: Date.now(), data };
  memoryCache.set(key, entry as CacheEntry<unknown>);

  const store = storage();
  if (!store) return;
  try {
    store.setItem(STORAGE_PREFIX + key, JSON.stringify(entry));
  } catch {
    // Quota depasse ou stockage refuse : le cache memoire suffit.
  }
}

/* ------------------------------------------------------------------ */
/* Requete HTTP                                                        */
/* ------------------------------------------------------------------ */

/**
 * Provenance d'une reponse : reseau, cache encore frais, ou cache perime
 * resserti faute de proxy. L'UI s'en sert pour afficher une fraicheur honnete
 * (un cache ne doit jamais passer pour un pointage reseau).
 */
export type CacheOrigin = 'network' | 'cache' | 'stale';

export interface CacheSource {
  origin: CacheOrigin;
  /** date (ms) a laquelle la donnee a ete obtenue du reseau */
  at: number;
}

export interface RequestOptions {
  signal?: AbortSignal;
  /** ignore le cache frais (bouton "rafraichir") */
  force?: boolean;
  /** provenance de la reponse effectivement servie */
  onSource?: (source: CacheSource) => void;
}

interface InternalOptions extends RequestOptions {
  ttl: number;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function timeoutSignal(
  external: AbortSignal | undefined,
  ms: number,
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const onExternalAbort = (): void => controller.abort(external?.reason);

  if (external) {
    if (external.aborted) controller.abort(external.reason);
    else external.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = setTimeout(() => {
    controller.abort(new DOMException('delai depasse', 'TimeoutError'));
  }, ms);

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      external?.removeEventListener('abort', onExternalAbort);
    },
  };
}

function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof DOMException && error.name === 'TimeoutError') {
    return new ApiError('le proxy IBU ne repond pas (delai depasse)', null, true);
  }
  if (error instanceof Error) return new ApiError(error.message, null, true);
  return new ApiError('erreur reseau inconnue', null, true);
}

async function requestJson<T>(
  path: string,
  options: InternalOptions,
  parse: (raw: unknown) => T,
): Promise<T> {
  const key = path;
  // Une requete annulee ne doit pas etre servie depuis le cache : l'appelant
  // (effet React demonte) attend un rejet, pas une valeur.
  if (options.signal?.aborted) throw new ApiError('requete annulee', null, false);

  if (options.ttl > 0 && options.force !== true) {
    const fresh = readCache<T>(key, options.ttl);
    if (fresh !== undefined) {
      options.onSource?.({ origin: 'cache', at: fresh.at });
      return fresh.data;
    }
  }

  const url = `${PROXY_BASE}${path}`;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    if (options.signal?.aborted) throw new ApiError('requete annulee', null, false);

    const { signal, cleanup } = timeoutSignal(options.signal, TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        signal,
        headers: { Accept: 'application/json' },
        // Le proxy gere son propre cache edge ; pas de cache HTTP navigateur.
        cache: 'no-store',
      });

      if (!response.ok) {
        const status = response.status;
        const retryable = status === 429 || status >= 500;
        throw new ApiError(
          `proxy IBU : HTTP ${status} sur ${path}`,
          status,
          retryable,
        );
      }

      const raw = (await response.json()) as unknown;
      const data = parse(raw);
      if (options.ttl > 0) writeCache(key, data);
      options.onSource?.({ origin: 'network', at: Date.now() });
      return data;
    } catch (error) {
      lastError = error;

      if (options.signal?.aborted) throw new ApiError('requete annulee', null, false);

      const apiError = error instanceof ApiError ? error : toApiError(error);
      if (!apiError.retryable || attempt === MAX_ATTEMPTS) break;

      const wait = apiError.status === 429 ? RETRY_429_MS : RETRY_DELAY_MS * attempt;
      await delay(wait);
      if (options.signal?.aborted) throw new ApiError('requete annulee', null, false);
    } finally {
      cleanup();
    }
  }

  // Le proxy est tombe : on ressert la derniere valeur connue si elle existe.
  const notFound = lastError instanceof ApiError && lastError.status === 404;
  if (options.ttl > 0 && !notFound) {
    const stale = readStale<T>(key);
    if (stale !== undefined) {
      options.onSource?.({ origin: 'stale', at: stale.at });
      return stale.data;
    }
  }

  throw toApiError(lastError);
}

/* ------------------------------------------------------------------ */
/* Validation des payloads                                             */
/* ------------------------------------------------------------------ */

function extractArray(raw: unknown, keys: string[]): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === 'object') {
    const record = raw as Record<string, unknown>;
    for (const key of keys) {
      const value = record[key];
      if (Array.isArray(value)) return value;
    }
  }
  throw new ApiError('reponse du proxy illisible (liste attendue)', null, false);
}

function parseEventList(raw: unknown): IbuEvent[] {
  return extractArray(raw, ['Events']).filter(
    (item): item is IbuEvent =>
      Boolean(item) && typeof item === 'object' && typeof (item as IbuEvent).EventId === 'string',
  );
}

function parseCompetitionList(raw: unknown): IbuCompetition[] {
  return extractArray(raw, ['Competitions']).filter(
    (item): item is IbuCompetition =>
      Boolean(item) && typeof item === 'object' && typeof (item as IbuCompetition).RaceId === 'string',
  );
}

function parseRacePayload(raw: unknown): IbuRacePayload {
  if (!raw || typeof raw !== 'object') {
    throw new ApiError('reponse du proxy illisible (course attendue)', null, false);
  }
  const record = raw as Partial<IbuRacePayload> & Record<string, unknown>;
  const competition = record.Competition;
  if (!competition || typeof competition !== 'object') {
    throw new ApiError('course sans competition', null, false);
  }

  const raceId =
    typeof record.RaceId === 'string' && record.RaceId !== ''
      ? record.RaceId
      : typeof (competition as IbuCompetition).RaceId === 'string'
        ? (competition as IbuCompetition).RaceId
        : '';

  return {
    RaceId: raceId,
    IsStartList: record.IsStartList === true,
    IsResult: record.IsResult === true,
    Competition: competition as IbuCompetition,
    SportEvt: (record.SportEvt ?? null) as IbuEvent,
    Results: Array.isArray(record.Results) ? (record.Results as IbuResultRow[]) : [],
  };
}

function parseLiveStatus(raw: unknown): IbuLiveSession[] {
  let list: unknown[];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (raw && typeof raw === 'object' && Array.isArray((raw as Record<string, unknown>).Sessions)) {
    list = (raw as Record<string, unknown>).Sessions as unknown[];
  } else {
    throw new ApiError('reponse du proxy illisible (sessions attendues)', null, false);
  }

  return list.filter(
    (item): item is IbuLiveSession =>
      Boolean(item) && typeof item === 'object' && typeof (item as IbuLiveSession).SessionId === 'string',
  );
}

/* ------------------------------------------------------------------ */
/* Classement de coupe (pas dans le contrat partage)                   */
/* ------------------------------------------------------------------ */

export interface IbuCupResultRow {
  Rank?: string | number | null;
  IBUId?: string | null;
  Name?: string | null;
  ShortName?: string | null;
  Nat?: string | null;
  Points?: number | string | null;
  Races?: number | null;
  Behind?: string | null;
  [key: string]: unknown;
}

export interface IbuCupResults {
  CupId: string;
  CupName: string | null;
  CupShortName: string | null;
  CupInfo: string | null;
  AsOf: string | null;
  RaceCount: number;
  TotalRaces: number;
  MaxPossiblePoints: number;
  Notes: string | null;
  Rows: IbuCupResultRow[];
}

function parseCupResults(raw: unknown): IbuCupResults {
  if (!raw || typeof raw !== 'object') {
    throw new ApiError('reponse du proxy illisible (classement attendu)', null, false);
  }
  const record = raw as Record<string, unknown>;
  const rows = Array.isArray(record.Rows) ? (record.Rows as IbuCupResultRow[]) : [];
  return {
    CupId: typeof record.CupId === 'string' ? record.CupId : '',
    CupName: typeof record.CupName === 'string' ? record.CupName : null,
    CupShortName: typeof record.CupShortName === 'string' ? record.CupShortName : null,
    CupInfo: typeof record.CupInfo === 'string' ? record.CupInfo : null,
    AsOf: typeof record.AsOf === 'string' ? record.AsOf : null,
    RaceCount: typeof record.RaceCount === 'number' ? record.RaceCount : 0,
    TotalRaces: typeof record.TotalRaces === 'number' ? record.TotalRaces : 0,
    MaxPossiblePoints: typeof record.MaxPossiblePoints === 'number' ? record.MaxPossiblePoints : 0,
    Notes: typeof record.Notes === 'string' ? record.Notes : null,
    Rows: rows.filter((row) => Boolean(row) && typeof row === 'object'),
  };
}

/* ------------------------------------------------------------------ */
/* API publique                                                        */
/* ------------------------------------------------------------------ */

/** Calendrier complet d'une saison (Events). */
export function fetchEvents(seasonId: string = SEASON_ID, options: RequestOptions = {}): Promise<IbuEvent[]> {
  return requestJson(
    `/api/Events?SeasonId=${encodeURIComponent(seasonId)}`,
    { ttl: CACHE_TTL.events, signal: options.signal, force: options.force },
    parseEventList,
  );
}

/** Competitions d'un evenement, dans l'ordre du programme. */
export function fetchCompetitions(eventId: string, options: RequestOptions = {}): Promise<IbuCompetition[]> {
  return requestJson(
    `/api/Competitions?EventId=${encodeURIComponent(eventId)}`,
    { ttl: CACHE_TTL.competitions, signal: options.signal, force: options.force },
    parseCompetitionList,
  );
}

/** Resultats d'une course (payload complet, parfois partiel en direct). */
export function fetchRace(raceId: string, options: RequestOptions = {}): Promise<IbuRacePayload> {
  return requestJson(
    `/api/Results?RaceId=${encodeURIComponent(raceId)}`,
    { ttl: CACHE_TTL.race, signal: options.signal, force: options.force, onSource: options.onSource },
    parseRacePayload,
  );
}

/** Liste de depart d'une course (IsStartList = true). API publique du proxy, non encore branchée à l'UI. */
export async function fetchStartList(raceId: string, options: RequestOptions = {}): Promise<IbuRacePayload> {
  const payload = await requestJson(
    `/api/StartList?RaceId=${encodeURIComponent(raceId)}`,
    { ttl: CACHE_TTL.race, signal: options.signal, force: options.force },
    parseRacePayload,
  );
  // Le proxy omet parfois IsStartList : l'endpoint, lui, ne ment pas.
  return payload.IsStartList ? payload : { ...payload, IsStartList: true };
}

/** Classement d'une coupe (World Cup, IBU Cup...). API publique du proxy, non encore branchée à l'UI. */
export function fetchCupResults(
  cupId: string,
  seasonId: string = SEASON_ID,
  options: RequestOptions = {},
): Promise<IbuCupResults> {
  return requestJson(
    `/api/CupResults?CupId=${encodeURIComponent(cupId)}&SeasonId=${encodeURIComponent(seasonId)}`,
    { ttl: CACHE_TTL.events, signal: options.signal, force: options.force },
    parseCupResults,
  );
}

/** Sessions du service live IBU (une entree par course en cours). */
export function fetchLiveStatus(options: RequestOptions = {}): Promise<IbuLiveSession[]> {
  return requestJson(
    '/status',
    { ttl: CACHE_TTL.status, signal: options.signal, force: options.force },
    parseLiveStatus,
  );
}