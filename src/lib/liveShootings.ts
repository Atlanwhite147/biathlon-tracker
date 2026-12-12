/**
 * Tirs en direct balle par balle, depuis la session siwidata de l'IBU.
 *
 * L'endpoint `Results` du datacenter ne publie les `Shootings` qu'avec le
 * classement final. Pendant la course, la vraie donnee live est dans les
 * changesets de la session :
 *   GET  /live/<session>                -> changeset initial (Connect)
 *   GET  /live/<session>/<since>/<guid> -> changesets suivants (GetNewChangeSets)
 * Le Worker ne fait que lever l'interdiction CORS et mettre ces reponses en
 * cache ; la reconstruction du graphe d'objets se fait ici, cote client.
 *
 * Format des operations : 7 = enregistrement de type, 1 = creation d'objet,
 * 2 = propriete, 4 = ajout a une collection. Les `BTHShooting` portent le
 * code du pas de tir (S1..S4), le `Competitor` et la collection de `BTHShot`,
 * chacun avec `Hit`/`Miss` et un `DayTime` en microsecondes. Aucun tir ni
 * aucune cadence n'est invente : on ne lit que ce que l'IBU a publie.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { PROXY_BASE } from './api';
import type { AthleteShooting } from '../data/types';

interface ChangeObject {
  type: string | null;
  props: Record<string, unknown>;
  items: string[];
}

interface ChangeState {
  types: Map<string, string>;
  objects: Map<string, ChangeObject>;
  lastId: number;
  guid: string;
}

interface ChangeSet {
  N?: number;
  R?: number;
  G?: string;
  O?: Record<string, unknown>[];
}

export interface LiveShotEvent {
  ibuId: string;
  stage: number;
  shotNr: number;
  hit: boolean;
  /** horodatage réel de la balle (ms), jamais reconstitué */
  at: number;
}

/** Pointage intermediaire reel de la session live (pas une estimation). */
export interface LivePassing {
  ibuId: string;
  /** code du secteur, ex I11N, R2SN, E2SN, FINN */
  code: string;
  /** horodatage reel du passage (ms) */
  at: number;
  rank: number | null;
  behind: string | null;
}

/** Evenement date de la session, pour la simulation TV acceleree. */
export interface LiveRaceEvent {
  ibuId: string;
  /** horodatage reel (ms) */
  at: number;
  kind: 'passing' | 'shot';
  code?: string;
  stage?: number;
  shotNr?: number;
  hit?: boolean;
  rank?: number | null;
  behind?: string | null;
}

/** Fenetre de tir : les balles d'une serie, jouee plus lentement. */
export interface ShootingWindow { start: number; end: number }

/** Position sur la boucle deduite d'un code de pointage officiel. */
export interface PassingPosition {
  lap: number;
  /** fraction du tour au moment du pointage, 0 = sortie du stade, 1 = retour */
  fraction: number;
  label: string;
}

/**
 * Codes des pointages siwidata : I<tour><1|2|S>N (intermediaires),
 * R<tour>SN (entree au pas de tir), E<tour>SN (sortie), FINN (arrivee).
 * Ce sont des points de detection reels, pas une interpolation.
 */
export function passingPosition(code: string): PassingPosition | null {
  const match = /^([IRE])(\d)([12S])N$/.exec(code);
  if (match) {
    const [, kind, lapText, sector] = match;
    const lap = Number(lapText);
    if (lap < 1 || lap > 9) return null;
    if (kind === 'R') {
      return { lap, fraction: 1, label: `Pas de tir ${lap} · entrée` };
    }
    if (kind === 'E') {
      return { lap, fraction: 1, label: `Pas de tir ${lap} · sortie` };
    }
    const order = sector === '1' ? 1 : sector === '2' ? 2 : 3;
    return {
      lap,
      fraction: [0.25, 0.5, 0.75][order - 1],
      label: `Intermédiaire ${order} · tour ${lap}`,
    };
  }
  if (/^FIN/.test(code)) return { lap: 0, fraction: 1, label: 'Arrivée' };
  return null;
}

export interface LiveActiveShooting {
  ibuId: string;
  stage: number;
  /** balles déjà publiées : une série en cours a moins de 5 entrées */
  shots: boolean[];
}

export interface LiveShootings {
  /** tirs publiés, par IBUId, dans le même contrat que normalizeAthletes */
  byAthlete: Map<string, AthleteShooting[]>;
  /** les dernières balles, dans l'ordre chronologique réel */
  events: LiveShotEvent[];
  /** dernier pointage intermédiaire réel, par IBUId */
  passings: Map<string, LivePassing>;
  lastPassingAt: number | null;
  /** chronologie complète des événements réels, par athlète */
  timeline: Map<string, LiveRaceEvent[]>;
  /** fenêtres de tir (ralenties dans la simulation) */
  shootingWindows: ShootingWindow[];
  firstAt: number | null;
  lastAt: number | null;
  /** athlètes dont la série n'est pas encore complète : ils sont au tir */
  active: LiveActiveShooting[];
  /** timestamp du dernier tir publié (ms), pour afficher la fraîcheur */
  lastShotAt: number | null;
  /** nombre de séries et de balles réellement publiées */
  series: number;
  balls: number;
}

function newState(): ChangeState {
  return { types: new Map(), objects: new Map(), lastId: 0, guid: '' };
}

function objectOf(state: ChangeState, id: unknown): ChangeObject {
  if (typeof id !== 'string') return { type: null, props: {}, items: [] };
  let obj = state.objects.get(id);
  if (!obj) {
    obj = { type: null, props: {}, items: [] };
    state.objects.set(id, obj);
  }
  return obj;
}

/** Applique un lot d'opérations siwidata au graphe d'objets. */
export function applyChangeSets(state: ChangeState, sets: ChangeSet[]): number {
  let applied = 0;
  for (const set of sets) {
    const ops = Array.isArray(set.O) ? set.O : [];
    for (const op of ops) {
      const kind = op.O;
      const id = op.I;
      if (kind === 7 && typeof op.X === 'string') {
        const value = op.V;
        if (typeof value === 'string') state.types.set(op.X, value);
      } else if (kind === 1 && typeof id === 'string') {
        objectOf(state, id).type = state.types.get(String(op.N ?? '')) ?? null;
      } else if (kind === 2 && typeof id === 'string' && typeof op.X === 'string') {
        objectOf(state, id).props[op.X] = op.V;
      } else if (kind === 4 && typeof id === 'string' && typeof op.V === 'string') {
        objectOf(state, id).items.push(op.V);
      }
    }
    if (typeof set.G === 'string' && set.G !== '') state.guid = set.G;
    const number = typeof set.N === 'number' ? set.N : typeof set.R === 'number' ? set.R : null;
    if (number !== null && Number.isFinite(number)) state.lastId = Math.max(state.lastId, number);
    applied += ops.length;
  }
  return applied;
}

/**
 * Une réponse est soit un changeset JSON unique, soit un lot « bas coût » :
 * <nombre>|<longueur 1>|...|<longueur n>|<changesets concaténés>.
 */
export function parseChangeSets(text: string): ChangeSet[] {
  const trimmed = text.trim();
  if (trimmed === '') return [];
  if (trimmed.startsWith('{')) {
    try {
      const one = JSON.parse(trimmed) as ChangeSet;
      return [one];
    } catch {
      return [];
    }
  }
  // Trouver la position de la fin du nième séparateur sans découper le JSON.
  const first = trimmed.indexOf('|');
  if (first < 0) return [];
  const count = Number(trimmed.slice(0, first));
  if (!Number.isFinite(count) || count <= 0 || count > 100000) return [];
  let pos = first + 1;
  const lengths: number[] = [];
  for (let index = 0; index < count; index += 1) {
    const next = trimmed.indexOf('|', pos);
    if (next < 0) return [];
    const length = Number(trimmed.slice(pos, next));
    if (!Number.isFinite(length) || length <= 0) return [];
    lengths.push(length);
    pos = next + 1;
  }
  const sets: ChangeSet[] = [];
  for (const length of lengths) {
    if (pos + length > trimmed.length) break;
    const chunk = trimmed.slice(pos, pos + length);
    pos += length;
    try {
      const parsed = JSON.parse(chunk) as ChangeSet;
      if (parsed && typeof parsed === 'object') sets.push(parsed);
    } catch {
      // Un changeset illisible ne doit pas casser les suivants.
    }
  }
  return sets;
}

function stageOf(code: unknown): number | null {
  if (typeof code !== 'string') return null;
  const match = /^S(\d+)$/i.exec(code.trim());
  if (!match) return null;
  const stage = Number(match[1]) - 1;
  return stage >= 0 && stage < 12 ? stage : null;
}

/** Derniers pointages intermédiaires réels, par athlète. */
export function extractPassings(state: ChangeState): {
  passings: Map<string, LivePassing>; all: LivePassing[]; lastPassingAt: number | null;
} {
  const passings = new Map<string, LivePassing>();
  let lastPassingAt: number | null = null;
  const all: LivePassing[] = [];
  for (const obj of state.objects.values()) {
    if (!obj.type || !obj.type.includes('Siwidata.Sessions.PassingData')) continue;
    const code = typeof obj.props.Code === 'string' ? obj.props.Code : '';
    const dayTime = typeof obj.props.DayTime === 'number' ? obj.props.DayTime : null;
    if (!code || dayTime === null || dayTime <= 0) continue;
    const row = objectOf(state, obj.props.RankingRow);
    const starter = objectOf(state, row.props.Starter);
    const competitor = objectOf(state, starter.props.Competitor);
    const ibuId = typeof competitor.props.IFId === 'string'
      ? competitor.props.IFId
      : typeof competitor.props.Code === 'string' ? competitor.props.Code : '';
    if (!ibuId) continue;
    const rankValue = row.props.Rank;
    const rank = typeof rankValue === 'number' ? rankValue
      : typeof rankValue === 'string' && /^\d+$/.test(rankValue) ? Number(rankValue) : null;
    const behind = typeof row.props.Behind === 'string' ? row.props.Behind : null;
    all.push({ ibuId, code, at: dayTime / 1000, rank, behind });
  }
  all.sort((a, b) => a.at - b.at);
  for (const passing of all) {
    passings.set(passing.ibuId, passing);
    lastPassingAt = passing.at;
  }
  return { passings, all, lastPassingAt };
}

/** Extrait les séries de tirs publiées, sans rien reconstituer. */
export function extractShootings(state: ChangeState, pattern: string): LiveShootings {
  const chosen = new Map<string, {
    stage: number; rank: number; shots: boolean[]; times: number[]; ibuId: string;
  }>();
  let lastShotAt: number | null = null;
  let series = 0;
  let balls = 0;

  for (const obj of state.objects.values()) {
    if (!obj.type || !obj.type.includes('Siwidata.Sessions.BTHShooting')) continue;
    const stage = stageOf(obj.props.Code);
    const competitor = objectOf(state, obj.props.Competitor);
    const ibuId =
      (typeof competitor.props.IFId === 'string' && competitor.props.IFId) ||
      (typeof competitor.props.Code === 'string' && /^BT[A-Z]{3}\d/.test(competitor.props.Code)
        ? competitor.props.Code
        : '');
    if (stage === null || !ibuId) continue;

    const collection = objectOf(state, obj.props.Shots);
    const entries: { nr: number; hit: boolean; at: number }[] = [];
    for (const child of collection.items) {
      const shot = objectOf(state, child);
      if (!shot.type || !shot.type.includes('Siwidata.Sessions.BTHShot')) continue;
      const nr = typeof shot.props.ShotNr === 'number' ? shot.props.ShotNr : entries.length + 1;
      const hit = shot.props.Hit === true || shot.props.Miss === false;
      const at = typeof shot.props.DayTime === 'number' ? shot.props.DayTime / 1000 : 0;
      entries.push({ nr, hit, at });
      if (at > 0) lastShotAt = Math.max(lastShotAt ?? 0, at);
    }
    if (entries.length === 0) continue;
    entries.sort((a, b) => a.nr - b.nr);
    const update = typeof obj.props.UpdateNr === 'number' ? obj.props.UpdateNr : 0;
    const arrival = typeof obj.props.ArrivalTime === 'number' ? obj.props.ArrivalTime : 0;
    const rank = update * 1e12 + arrival;
    const key = `${ibuId}:${stage}`;
    const previous = chosen.get(key);
    // La session peut contenir plusieurs unités : on garde la série la plus
    // récente pour un même athlète et un même pas de tir.
    if (!previous || rank > previous.rank || (rank === previous.rank && entries.length > previous.shots.length)) {
      chosen.set(key, {
        stage, rank, ibuId,
        shots: entries.map((entry) => entry.hit),
        times: entries.map((entry) => entry.at),
      });
    }
  }

  const byAthlete = new Map<string, AthleteShooting[]>();
  const events: LiveShotEvent[] = [];
  const active: LiveActiveShooting[] = [];
  for (const value of chosen.values()) {
    const { ibuId } = value;
    const letter = (pattern[value.stage] ?? (value.stage % 2 === 0 ? 'P' : 'S')).toUpperCase();
    const entry: AthleteShooting = {
      stage: value.stage,
      prone: letter !== 'S',
      shots: value.shots,
      recordedAt: value.times,
    };
    value.shots.forEach((hit, index) => {
      if (value.times[index] > 0) {
        events.push({ ibuId, stage: value.stage, shotNr: index + 1, hit, at: value.times[index] });
      }
    });
    if (value.shots.length > 0 && value.shots.length < 5) {
      active.push({ ibuId, stage: value.stage, shots: value.shots });
    }
    const list = byAthlete.get(ibuId) ?? [];
    list.push(entry);
    list.sort((a, b) => a.stage - b.stage);
    byAthlete.set(ibuId, list);
    series += 1;
    balls += value.shots.length;
  }
  events.sort((a, b) => b.at - a.at);
  const { passings, all: allPassings, lastPassingAt } = extractPassings(state);

  // Chronologie complete : pointages ET balles, tous horodates, pour pouvoir
  // rejouer la course a vitesse intelligente (tours de ski compresses, tirs
  // ralentis) sans jamais inventer un evenement.
  const timeline = new Map<string, LiveRaceEvent[]>();
  const pushEvent = (event: LiveRaceEvent) => {
    const list = timeline.get(event.ibuId) ?? [];
    list.push(event);
    timeline.set(event.ibuId, list);
  };
  for (const passing of allPassings) {
    pushEvent({
      ibuId: passing.ibuId, at: passing.at, kind: 'passing', code: passing.code,
      rank: passing.rank, behind: passing.behind,
    });
  }
  for (const event of events) {
    if (event.at > 0) {
      pushEvent({
        ibuId: event.ibuId, at: event.at, kind: 'shot',
        stage: event.stage, shotNr: event.shotNr, hit: event.hit,
      });
    }
  }
  let firstAt: number | null = null;
  let lastAt: number | null = null;
  for (const list of timeline.values()) {
    list.sort((a, b) => a.at - b.at);
    for (const event of list) {
      firstAt = Math.min(firstAt ?? event.at, event.at);
      lastAt = Math.max(lastAt ?? event.at, event.at);
    }
  }

  // Fenetres de tir : de la premiere a la derniere balle d'une serie, avec
  // une petite marge pour voir les cibles se lever avant et se lire apres.
  const rawWindows: ShootingWindow[] = [];
  for (const value of chosen.values()) {
    const times = value.times.filter((time) => time > 0);
    if (times.length < 2) continue;
    rawWindows.push({ start: Math.min(...times) - 1500, end: Math.max(...times) + 2500 });
  }
  rawWindows.sort((a, b) => a.start - b.start);
  const shootingWindows: ShootingWindow[] = [];
  for (const window of rawWindows) {
    const last = shootingWindows[shootingWindows.length - 1];
    if (last && window.start <= last.end) last.end = Math.max(last.end, window.end);
    else shootingWindows.push({ ...window });
  }

  return {
    byAthlete,
    events: events.slice(0, 80),
    passings,
    lastPassingAt,
    timeline,
    shootingWindows,
    firstAt,
    lastAt,
    active,
    lastShotAt,
    series,
    balls,
  };
}

async function getText(url: string, signal: AbortSignal): Promise<string> {
  const response = await fetch(url, { signal, cache: 'no-store' });
  if (!response.ok) throw new Error(`live ${response.status}`);
  return response.text();
}

/**
 * Pointage des tirs live d'une course. Le changeset initial pèse environ
 * 1 Mo compressé une fois ; ensuite on ne demande que les deltas (10 s).
 */
export function useLiveShootings(raceId: string | null, enabled: boolean, pattern: string): LiveShootings {
  const state = useRef<ChangeState>(newState());
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!enabled || !raceId) return;
    const session = raceId.trim().toLowerCase();
    if (session === '') return;
    const controller = new AbortController();
    let cancelled = false;
    let busy = false;
    let timer: ReturnType<typeof setInterval> | null = null;

    const poll = async (): Promise<void> => {
      if (cancelled || busy || state.current.lastId === 0) return;
      busy = true;
      try {
        const url = `${PROXY_BASE}/live/${session}/${state.current.lastId}/${encodeURIComponent(state.current.guid)}`;
        const sets = parseChangeSets(await getText(url, controller.signal));
        const applied = applyChangeSets(state.current, sets);
        if (!cancelled && applied > 0) setVersion((value) => value + 1);
      } catch {
        // Un pointage manqué n'efface rien : le suivant repart du même id.
      } finally {
        busy = false;
      }
    };

    const start = async (): Promise<void> => {
      try {
        const text = await getText(`${PROXY_BASE}/live/${session}`, controller.signal);
        if (cancelled) return;
        const sets = parseChangeSets(text);
        if (sets.length === 0) return;
        state.current = newState();
        if (applyChangeSets(state.current, sets) > 0) setVersion((value) => value + 1);
        timer = setInterval(() => void poll(), 10_000);
      } catch {
        // Session absente ou indisponible : le panneau reste sur l'état connu.
      }
    };

    void start();
    return () => {
      cancelled = true;
      controller.abort();
      if (timer) clearInterval(timer);
    };
  }, [raceId, enabled]);

  return useMemo(() => extractShootings(state.current, pattern), [version, pattern]);
}
