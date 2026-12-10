/**
 * Polling adaptatif d'une course.
 *
 * - 10 s pendant la course (fenetre -15 min / +3 h autour du depart, statut
 *   live, ou session active cote /status) ;
 * - 30 s si le depart est dans moins de 2 h ;
 * - 5 min sinon.
 *
 * Le polling est suspendu quand l'onglet est cache et reprend immediatement
 * au retour de visibilite. En cas d'echec de l'API, on sert le dernier
 * snapshot statique produit par le script de snapshot (stale: true).
 */

import { useEffect, useState } from 'react';
import type { IbuLiveSession, LiveRaceSnapshot } from '../data/types';
import { fetchLiveStatus, fetchRace, isAbortError } from './api';
import { normalizeAthletes, normalizeRace } from './normalize';

const LIVE_INTERVAL_MS = 10_000;
const SOON_INTERVAL_MS = 30_000;
const IDLE_INTERVAL_MS = 300_000;

const LIVE_WINDOW_BEFORE_MS = 15 * 60_000;
const LIVE_WINDOW_AFTER_MS = 3 * 3600_000;
const SOON_WINDOW_MS = 2 * 3600_000;

export interface LiveRaceResult {
  snapshot: LiveRaceSnapshot | null;
  error: string | null;
  loading: boolean;
  /** une session live IBU (ou le statut de la course) est active */
  live: boolean;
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
  if (error instanceof Error && error.message) return error.message;
  return 'direct IBU indisponible';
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
    };
  } catch {
    return null;
  }
}

function delayFor(
  snapshot: LiveRaceSnapshot | null,
  sessionLive: boolean,
  sessionActive: boolean,
  now: number,
): number {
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

export function useLiveRace(raceId: string | null): LiveRaceResult {
  const [snapshot, setSnapshot] = useState<LiveRaceSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [live, setLive] = useState(false);

  useEffect(() => {
    if (!raceId) {
      setSnapshot(null);
      setError(null);
      setLoading(false);
      setLive(false);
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
    setLoading(true);

    const clearTimer = (): void => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const schedule = (ms: number): void => {
      if (!alive) return;
      clearTimer();
      timer = setTimeout(() => {
        timer = null;
        void step();
      }, ms);
    };

    const applyFallback = async (failure: unknown): Promise<void> => {
      const fallback = await loadStaticSnapshot(raceId, controller?.signal);
      if (!alive) return;

      if (fallback) {
        latest = fallback;
        setSnapshot(fallback);
        setError(null);
        setLoading(false);
        setLive(false);
      } else {
        setError(errorMessage(failure));
        setLoading(false);
      }
    };

    /**
     * `force` : premier chargement. Il doit partir même si l'onglet est
     * masqué (page ouverte en arrière-plan), sinon l'écran reste sur
     * « Connexion… » jusqu'au prochain retour de visibilité.
     */
    const step = async (force = false): Promise<void> => {
      if (!alive || inFlight) return;

      // Onglet cache : on ne consomme ni reseau ni quota.
      if (!force && typeof document !== 'undefined' && document.hidden) return;

      inFlight = true;
      controller = new AbortController();
      const current = (sequence += 1);

      try {
        // Les deux appels partent ensemble : /status ne doit pas retarder
        // l'affichage des resultats.
        const [raceResult, statusResult] = await Promise.allSettled([
          fetchRace(raceId, { signal: controller.signal }),
          fetchLiveStatus({ signal: controller.signal }),
        ]);

        if (raceResult.status === 'rejected') throw raceResult.reason;
        const payload = raceResult.value;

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
        const next: LiveRaceSnapshot = {
          race,
          athletes: normalizeAthletes(payload.Results ?? [], payload.Competition),
          updatedAt: new Date().toISOString(),
          stale: false,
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
        setError(null);
        setLoading(false);
        setLive(sessionLive);
      } catch (failure) {
        if (!alive || isAbortError(failure)) return;
        await applyFallback(failure);
      } finally {
        inFlight = false;
        if (alive) schedule(delayFor(latest, sessionLive, sessionActive, Date.now()));
      }
    };

    const onVisibilityChange = (): void => {
      if (!alive) return;
      if (document.hidden) {
        clearTimer();
        return;
      }
      // Retour sur l'onglet : reprise immediate.
      if (!inFlight) {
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
      clearTimer();
      controller?.abort();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    };
  }, [raceId]);

  return { snapshot, error, loading, live };
}
