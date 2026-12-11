/**
 * Polling adaptatif d'une course.
 *
 * - 10 s pendant la course (fenetre -15 min / +3 h autour du depart, statut
 *   live, ou session active cote /status) ;
 * - 30 s si le depart est dans moins de 2 h ;
 * - 5 min sinon ;
 * - aucune requete pour une course terminee dont la session live est eteinte.
 *
 * Le polling est suspendu quand l'onglet est cache et reprend immediatement
 * au retour de visibilite. En cas d'echec de l'API, on sert le dernier
 * snapshot statique produit par le script de snapshot (stale: true).
 *
 * Le hook expose la provenance et l'heure reelle du dernier pointage :
 * une reponse servie par le cache ne doit jamais passer pour un appel reseau,
 * sinon l'ecran afficherait un faux direct.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { IbuLiveSession, LiveRaceSnapshot } from '../data/types';
import { ApiError, fetchLiveStatus, fetchRace, isAbortError } from './api';
import type { CacheSource } from './api';
import { normalizeAthletes, normalizeRace } from './normalize';

const LIVE_INTERVAL_MS = 10_000;
const SOON_INTERVAL_MS = 30_000;
const IDLE_INTERVAL_MS = 300_000;

const LIVE_WINDOW_BEFORE_MS = 15 * 60_000;
const LIVE_WINDOW_AFTER_MS = 3 * 3600_000;
const SOON_WINDOW_MS = 2 * 3600_000;

/** Intervalle minimal entre deux clics sur "Actualiser". */
const MANUAL_REFRESH_MS = 4_000;

/** D'ou vient la donnee affichee. */
export type LiveOrigin = 'network' | 'cache' | 'stale' | 'static';

export interface LiveRaceResult {
  snapshot: LiveRaceSnapshot | null;
  error: string | null;
  loading: boolean;
  /** une session live IBU (ou le statut de la course) est active */
  live: boolean;
  /** provenance de la derniere reponse appliquee */
  origin: LiveOrigin | null;
  /** date (ms) du dernier pointage reellement recu (reseau ou cache) */
  dataAt: number | null;
  /** date (ms) du dernier essai reseau, reussi ou non */
  lastAttemptAt: number | null;
  /** date (ms) de la prochaine actualisation planifiee */
  nextPollAt: number | null;
  /** intervalle de polling courant, en ms (0 = aucun polling planifie) */
  intervalMs: number;
  /** echecs consecutifs depuis le dernier succes */
  failures: number;
  /** onglet cache : aucune requete n'est envoyee */
  paused: boolean;
  /** une actualisation manuelle est en cours */
  refreshing: boolean;
  /** actualisation manuelle : requete reseau, limitee a un clic par 4 s */
  refresh: () => void;
}

/**
 * Etat de la session IBU pour cette course.
 * `live` = le service live pousse des donnees ; `active` = la session existe
 * encore cote IBU (elle peut rester active apres l'arrivee du dernier).
 */
function sessionFlags(
  sessions: IbuLiveSession[] | null,
  raceId: string,
): { live: boolean; active: boolean } {
  const none = { live: false, active: false };
  if (!sessions || sessions.length === 0) return none;
  const needle = raceId.trim().toLowerCase();
  if (needle === '') return none;

  const match = sessions.find((session) => {
    const meta = (session.MetaInfo ?? '').toLowerCase();
    const id = (session.SessionId ?? '').toLowerCase();
    return meta.endsWith(needle) || id === needle;
  });
  if (!match) return none;

  return {
    live: match.IsLive === true,
    active: match.IsActive === true && match.IsInitialized === true,
  };
}

function errorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : '';
  // Le navigateur renvoie parfois un message technique en anglais : on ne
  // l'affiche pas tel quel a l'utilisateur.
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(raw)) {
    return 'Connexion au proxy IBU impossible. Vérifiez votre connexion ; une nouvelle tentative suivra automatiquement.';
  }
  if (error instanceof ApiError) {
    if (error.status === 404) {
      return "Cette course n'est pas ouverte par l'IBU : aucun résultat n'est encore publié.";
    }
    if (error.status === 429) {
      return 'Le proxy IBU limite les requêtes. Une nouvelle tentative suivra automatiquement.';
    }
    if (error.status !== null && error.status >= 500) {
      return `Le proxy IBU est en erreur (HTTP ${error.status}). Le dernier pointage connu reste affiché.`;
    }
    if (error.message) return error.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return 'Direct IBU indisponible.';
}

/** Snapshot statique de secours : public/data/race-<id>.json. */
async function loadStaticSnapshot(
  raceId: string,
  signal: AbortSignal | undefined,
): Promise<LiveRaceSnapshot | null> {
  try {
    const configuredBase = import.meta.env.BASE_URL || '/';
    const base = configuredBase.endsWith('/') ? configuredBase : `${configuredBase}/`;
    const url = `${base}data/race-${encodeURIComponent(raceId)}.json`;
    const response = await fetch(url, { signal, cache: 'no-store' });
    if (!response.ok) return null;

    const raw = (await response.json()) as unknown;
    if (!raw || typeof raw !== 'object') return null;
    const record = raw as Partial<LiveRaceSnapshot>;
    if (!record.race || typeof record.race !== 'object') return null;
    if (!Array.isArray(record.athletes)) return null;

    return {
      race: record.race,
      athletes: record.athletes,
      updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : '',
      stale: true,
      isStartList: record.isStartList === true,
    };
  } catch {
    return null;
  }
}

/**
 * Pas de polling, ou null si plus aucune requete n'est necessaire.
 * Une course terminee n'est plus interrogee : le classement final ne
 * changera pas et un polling rapide ferait croire a un direct eteint.
 */
function delayFor(
  snapshot: LiveRaceSnapshot | null,
  sessionLive: boolean,
  sessionActive: boolean,
  now: number,
): number | null {
  if (snapshot?.race.state === 'finished' && !sessionLive) return null;
  if (sessionLive || snapshot?.race.state === 'live') return LIVE_INTERVAL_MS;

  const startMs = snapshot ? Date.parse(snapshot.race.startTime) : Number.NaN;
  const delta = Number.isFinite(startMs) ? startMs - now : Number.NaN;

  // Fenetre live : de 15 min avant le depart a 3 h apres.
  if (
    Number.isFinite(delta) &&
    delta > -LIVE_WINDOW_AFTER_MS &&
    delta < LIVE_WINDOW_BEFORE_MS
  ) {
    return LIVE_INTERVAL_MS;
  }
  // Heure de depart inconnue mais session encore active : on reste reactif.
  if (sessionActive && !Number.isFinite(delta)) return LIVE_INTERVAL_MS;
  if (snapshot?.race.state === 'upcoming' && Number.isFinite(delta) && delta > 0 && delta < SOON_WINDOW_MS) {
    return SOON_INTERVAL_MS;
  }
  return IDLE_INTERVAL_MS;
}

function originFromCache(source: CacheSource | null): LiveOrigin {
  if (!source) return 'network';
  if (source.origin === 'cache') return 'cache';
  if (source.origin === 'stale') return 'stale';
  return 'network';
}

export function useLiveRace(raceId: string | null): LiveRaceResult {
  const [snapshot, setSnapshot] = useState<LiveRaceSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [live, setLive] = useState(false);
  const [origin, setOrigin] = useState<LiveOrigin | null>(null);
  const [dataAt, setDataAt] = useState<number | null>(null);
  const [lastAttemptAt, setLastAttemptAt] = useState<number | null>(null);
  const [nextPollAt, setNextPollAt] = useState<number | null>(null);
  const [intervalMs, setIntervalMs] = useState(0);
  const [failures, setFailures] = useState(0);
  const [paused, setPaused] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Le pas de polling vit dans l'effet ; ce ref permet au bouton "Actualiser"
  // de le declencher sans relancer l'effet ni perdre l'etat courant.
  const stepRef = useRef<((forceNetwork?: boolean) => Promise<void>) | null>(null);
  const manualAt = useRef(0);

  const refresh = useCallback((): void => {
    const now = Date.now();
    if (now - manualAt.current < MANUAL_REFRESH_MS) return;
    if (!stepRef.current) return;
    manualAt.current = now;
    setRefreshing(true);
    // Un clic doit franchir le cache de 8 s, sinon le bouton ne fait rien.
    void stepRef.current(true);
  }, []);

  useEffect(() => {
    if (!raceId) {
      setSnapshot(null);
      setError(null);
      setLoading(false);
      setLive(false);
      setOrigin(null);
      setDataAt(null);
      setLastAttemptAt(null);
      setNextPollAt(null);
      setIntervalMs(0);
      setFailures(0);
      setPaused(false);
      setRefreshing(false);
      stepRef.current = null;
      return;
    }

    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let controller: AbortController | null = null;
    let inFlight = false;
    let latest: LiveRaceSnapshot | null = null;
    let sessionLive = false;
    let sessionActive = false;
    let sequence = 0;
    let applied = 0;

    setSnapshot(null);
    setError(null);
    setLive(false);
    setOrigin(null);
    setDataAt(null);
    setLastAttemptAt(null);
    setNextPollAt(null);
    setIntervalMs(0);
    setFailures(0);
    setPaused(typeof document !== 'undefined' && document.hidden);
    setLoading(true);
    setRefreshing(false);

    const clearTimer = (): void => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const schedule = (ms: number | null): void => {
      if (!alive) return;
      clearTimer();
      setIntervalMs(ms ?? 0);
      if (ms === null || ms <= 0) {
        setNextPollAt(null);
        return;
      }
      setNextPollAt(Date.now() + ms);
      timer = setTimeout(() => {
        timer = null;
        setNextPollAt(null);
        void step();
      }, ms);
    };

    const applyFallback = async (failure: unknown): Promise<void> => {
      const fallback = await loadStaticSnapshot(raceId, controller?.signal);
      if (!alive) return;

      if (fallback) {
        latest = fallback;
        const parsed = Date.parse(fallback.updatedAt);
        const at = Number.isFinite(parsed) ? parsed : null;
        setSnapshot(fallback);
        setOrigin('static');
        setDataAt(at);
        setError(null);
        setLoading(false);
        setLive(false);
        setFailures((value) => value + 1);
      } else {
        setError(errorMessage(failure));
        setLoading(false);
        setFailures((value) => value + 1);
      }
    };

    /**
     * `force` : premier chargement ou clic "Actualiser". Il doit partir meme
     * si l'onglet est masque (page ouverte en arriere-plan), et franchir le
     * cache de 8 s pour qu'une action explicite produise une requete reseau.
     */
    const step = async (force = false): Promise<void> => {
      if (!alive) return;
      if (inFlight) {
        setRefreshing(false);
        return;
      }

      // Onglet cache : on ne consomme ni reseau ni quota.
      if (!force && typeof document !== 'undefined' && document.hidden) {
        setPaused(true);
        setNextPollAt(null);
        setRefreshing(false);
        return;
      }

      inFlight = true;
      setLastAttemptAt(Date.now());
      controller = new AbortController();
      const current = (sequence += 1);
      const sourceRef: { current: CacheSource | null } = { current: null };

      try {
        // Les deux appels partent ensemble : /status ne doit pas retarder
        // l'affichage des resultats.
        const [raceResult, statusResult] = await Promise.allSettled([
          fetchRace(raceId, {
            signal: controller.signal,
            force,
            onSource: (info) => {
              sourceRef.current = info;
            },
          }),
          fetchLiveStatus({ signal: controller.signal, force }),
        ]);

        if (raceResult.status === 'rejected') throw raceResult.reason;
        const payload = raceResult.value;
        const source = sourceRef.current;

        let sessions: IbuLiveSession[] | null = null;
        if (statusResult.status === 'fulfilled') {
          sessions = statusResult.value;
        } else if (isAbortError(statusResult.reason)) {
          throw statusResult.reason;
        }
        // Sinon /status indisponible : on garde le dernier etat connu.

        if (!alive) return;
        // Une reponse plus ancienne que celle deja appliquee est ignoree.
        if (current < applied) return;
        applied = current;

        const race = normalizeRace(payload, payload.SportEvt ?? null);
        const nextOrigin = originFromCache(source);
        // Le cache perime ne doit pas etre presente comme un pointage frais.
        const at = source?.at ?? Date.now();
        const next: LiveRaceSnapshot = {
          race,
          athletes: normalizeAthletes(payload.Results ?? [], payload.Competition),
          updatedAt: new Date(at).toISOString(),
          stale: nextOrigin === 'stale',
          // Le pointage peut rester une liste de depart pendant toute la
          // course : l'IBU ne publie les tirs qu'avec les resultats.
          isStartList: payload.IsStartList === true,
        };

        if (sessions !== null) {
          const flags = sessionFlags(sessions, raceId);
          sessionLive = flags.live || race.state === 'live';
          sessionActive = flags.active;
        } else {
          // /status muet : on conserve le dernier etat connu.
          sessionLive = sessionLive || race.state === 'live';
        }
        latest = next;

        setSnapshot(next);
        setOrigin(nextOrigin);
        setDataAt(at);
        setError(null);
        setLoading(false);
        setFailures(0);
        setLive(nextOrigin === 'network' || nextOrigin === 'cache' ? sessionLive : false);
      } catch (failure) {
        if (!alive || isAbortError(failure)) return;
        await applyFallback(failure);
        setLive(false);
      } finally {
        inFlight = false;
        setRefreshing(false);
        if (alive) schedule(delayFor(latest, sessionLive, sessionActive, Date.now()));
      }
    };

    stepRef.current = step;

    const onVisibilityChange = (): void => {
      if (!alive) return;
      if (document.hidden) {
        setPaused(true);
        clearTimer();
        setNextPollAt(null);
        return;
      }
      // Retour sur l'onglet : reprise immediate, sauf pour un classement
      // final qui n'a plus besoin d'etre recharge.
      setPaused(false);
      if (!inFlight && latest?.race.state !== 'finished') {
        clearTimer();
        void step();
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    void step(true);

    return () => {
      alive = false;
      stepRef.current = null;
      clearTimer();
      controller?.abort();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    };
  }, [raceId]);

  return {
    snapshot,
    error,
    loading,
    live,
    origin,
    dataAt,
    lastAttemptAt,
    nextPollAt,
    intervalMs,
    failures,
    paused,
    refreshing,
    refresh,
  };
}
