/**
 * Saison complete : calendrier puis competitions de chaque evenement.
 *
 * Les competitions sont chargees en parallele avec au plus 6 requetes en vol.
 * Le cache de src/lib/api.ts (5 min) evite de refaire le travail au remontage
 * du hook ; `refresh()` force une nouvelle passe.
 */

import { useCallback, useEffect, useState } from 'react';
import type { IbuCompetition, IbuEvent } from '../data/types';
import { fetchCompetitions, fetchEvents, SEASON_ID } from './api';

const MAX_CONCURRENT = 6;

interface SeasonState {
  events: IbuEvent[];
  competitions: Record<string, IbuCompetition[]>;
  loading: boolean;
  error: string | null;
  /** true quand le calendrier vient du fichier statique de secours. */
  stale: boolean;
}

export interface SeasonResult extends SeasonState {
  refresh: () => void;
}

/** Execute `task` sur `items` avec une limite de parallelisme, sans rejet global. */
async function mapLimit<T, R>(
  items: T[],
  limit: number,
  task: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;

  const worker = async (): Promise<void> => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await task(items[index]);
    }
  };

  const workers = Array.from(
    { length: Math.min(Math.max(1, limit), items.length) },
    () => worker(),
  );
  await Promise.all(workers);
  return results;
}

/**
 * Calendrier statique de secours (`public/data/season.json`), ecrit par le
 * cron et deja deploye sur Pages. Le format est celui de l'API IBU : pas de
 * conversion, donc aucune donnee inventee.
 */
async function fetchSeasonBackup(
  signal: AbortSignal,
): Promise<{ events: IbuEvent[]; competitions: Record<string, IbuCompetition[]> } | null> {
  try {
    const base = import.meta.env.BASE_URL || '/';
    const response = await fetch(`${base}data/season.json`, { signal });
    if (!response.ok) return null;
    const data = (await response.json()) as {
      events?: unknown;
      competitionsByEvent?: unknown;
    };
    if (!Array.isArray(data.events) || !data.competitionsByEvent) return null;
    const competitions: Record<string, IbuCompetition[]> = {};
    for (const [eventId, list] of Object.entries(data.competitionsByEvent)) {
      if (Array.isArray(list)) competitions[eventId] = list as IbuCompetition[];
    }
    return { events: data.events as IbuEvent[], competitions };
  } catch {
    return null;
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'impossible de charger le calendrier IBU';
}

export function useSeason(seasonId: string = SEASON_ID): SeasonResult {
  const [state, setState] = useState<SeasonState>({
    events: [],
    competitions: {},
    loading: true,
    error: null,
    stale: false,
  });
  const [version, setVersion] = useState(0);

  const refresh = useCallback(() => {
    setVersion((current) => current + 1);
  }, []);

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    // Apres un refresh explicite, on ignore le cache frais de 5 min.
    const force = version > 0;

    setState((current) => ({ ...current, loading: true, error: null }));

    const load = async (): Promise<void> => {
      try {
        const events = await fetchEvents(seasonId, { signal: controller.signal, force });
        if (!alive) return;

        const lists = await mapLimit(events, MAX_CONCURRENT, async (event) => {
          try {
            return await fetchCompetitions(event.EventId, { signal: controller.signal, force });
          } catch {
            // Un evenement sans competitions ne doit pas casser tout le
            // calendrier : on le laisse vide, l'UI affichera "programme a venir".
            return [] as IbuCompetition[];
          }
        });
        if (!alive) return;

        const competitions: Record<string, IbuCompetition[]> = {};
        events.forEach((event, index) => {
          competitions[event.EventId] = lists[index] ?? [];
        });

        setState({ events, competitions, loading: false, error: null, stale: false });
      } catch (error) {
        if (!alive) return;
        // Le proxy peut etre indisponible au premier chargement, en particulier
        // hors ligne : le snapshot statique deploye par le cron prend le relais.
        // Sans lui, le calendrier n'affichait qu'une carte d'erreur.
        const backup = await fetchSeasonBackup(controller.signal);
        if (!alive) return;
        if (backup) {
          setState({
            events: backup.events,
            competitions: backup.competitions,
            loading: false,
            error: null,
            stale: true,
          });
          return;
        }
        setState((current) => ({ ...current, loading: false, error: errorMessage(error) }));
      }
    };

    void load();

    return () => {
      alive = false;
      controller.abort();
    };
  }, [seasonId, version]);

  return { ...state, refresh };
}
