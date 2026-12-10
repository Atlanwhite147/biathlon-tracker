#!/usr/bin/env node
/**
 * Snapshot statique des donnees IBU.
 *
 * Le site est heberge sur GitHub Pages : il n'y a pas de serveur pour mettre en
 * cache les reponses de l'API. Ce script interroge le proxy Cloudflare Worker
 * une fois, normalise les donnees et ecrit un repli consomme par l'UI quand le
 * direct n'est pas disponible (ou pour eviter de marteler l'API).
 *
 * Sorties (par defaut dans public/data/) :
 *   - season.json            : calendrier de la saison + competitions par evenement
 *   - race-<raceId>.json     : LiveRaceSnapshot de la derniere course terminee et
 *                              de la prochaine course de chaque evenement
 *
 * Contraintes :
 *   - Node 22, modules natifs uniquement (fetch inclus) ;
 *   - idempotent : relancer le script reecrit les memes fichiers a l'identique ;
 *   - tolerant : une API en 404 ou en erreur ne fait pas echouer le script ;
 *   - concurrence limitee a 4 requetes simultanees vers le proxy ;
 *   - cache local .cache/snapshot/<saison>/ pour ne pas tout refaire.
 *
 * Usage :
 *   node scripts/snapshot.mjs [--season=2627] [--out=public/data] [--force]
 *                             [--concurrency=4] [--cache-ttl=900]
 */

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PROXY_BASE = (process.env.BIATHLON_PROXY ?? 'https://biathlon-proxy.bounette14701.workers.dev').replace(/\/+$/, '');
const CACHE_ROOT = join(ROOT, '.cache', 'snapshot');

/* ------------------------------------------------------------------ */
/* Arguments                                                           */
/* ------------------------------------------------------------------ */

function parseArgs(argv) {
  const options = {
    season: '2627',
    out: 'public/data',
    force: false,
    concurrency: 4,
    cacheTtl: 900,
  };

  for (const raw of argv) {
    if (raw === '--force') {
      options.force = true;
      continue;
    }
    if (raw === '--help' || raw === '-h') {
      console.log('Usage: node scripts/snapshot.mjs [--season=2627] [--out=public/data] [--force] [--concurrency=4] [--cache-ttl=900]');
      process.exit(0);
    }
    const match = /^--([a-z-]+)=(.*)$/.exec(raw);
    if (!match) {
      console.warn(`[snapshot] argument ignore : ${raw}`);
      continue;
    }
    const [, key, value] = match;
    if (key === 'season') options.season = value.trim();
    else if (key === 'out') options.out = value.trim();
    else if (key === 'concurrency') options.concurrency = Math.max(1, Math.min(8, Number(value) || 4));
    else if (key === 'cache-ttl') options.cacheTtl = Math.max(0, Number(value) || 0);
    else console.warn(`[snapshot] argument inconnu : --${key}`);
  }

  options.outDir = isAbsolute(options.out) ? options.out : resolve(ROOT, options.out);
  options.cacheDir = join(CACHE_ROOT, options.season);
  return options;
}

/* ------------------------------------------------------------------ */
/* Cache local                                                         */
/* ------------------------------------------------------------------ */

async function readCache(cacheDir, url, ttlSeconds) {
  if (ttlSeconds <= 0) return null;
  const file = join(cacheDir, `${createHash('sha1').update(url).digest('hex').slice(0, 20)}.json`);
  try {
    const entry = JSON.parse(await readFile(file, 'utf8'));
    if (entry.url !== url) return null;
    const age = (Date.now() - Date.parse(entry.fetchedAt)) / 1000;
    if (!Number.isFinite(age) || age > ttlSeconds) return null;
    return entry;
  } catch {
    return null;
  }
}

async function writeCache(cacheDir, url, status, body) {
  const file = join(cacheDir, `${createHash('sha1').update(url).digest('hex').slice(0, 20)}.json`);
  const entry = { url, fetchedAt: new Date().toISOString(), status, body };
  try {
    await mkdir(cacheDir, { recursive: true });
    // Empeche git de voir le cache local sans toucher au .gitignore du projet.
    await writeFile(join(cacheDir, '..', '.gitignore'), '*\n', { flag: 'wx' }).catch(() => {});
    await writeFile(file, JSON.stringify(entry));
  } catch (error) {
    console.warn(`[snapshot] cache non ecrit (${file}) : ${error.message}`);
  }
}

/* ------------------------------------------------------------------ */
/* Acces API                                                           */
/* ------------------------------------------------------------------ */

const stats = {
  requests: 0,
  cacheHits: 0,
  notFound: 0,
  errors: 0,
};

function apiUrl(path, params) {
  const url = new URL(`${PROXY_BASE}${path}`);
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
  }
  return url.toString();
}

/** Une requete JSON, avec cache, 2 tentatives et tolerance aux erreurs. */
async function fetchJson(path, params, options, { cacheable = true } = {}) {
  const url = apiUrl(path, params);

  if (cacheable && !options.force) {
    const cached = await readCache(options.cacheDir, url, options.cacheTtl);
    if (cached) {
      stats.cacheHits += 1;
      if (cached.status === 404) {
        stats.notFound += 1;
        return null;
      }
      return cached.body;
    }
  }

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    stats.requests += 1;
    try {
      const response = await fetch(url, {
        headers: { accept: 'application/json', 'user-agent': 'biathlon-tracker-snapshot/1.0' },
        signal: AbortSignal.timeout(20_000),
      });

      if (response.status === 404) {
        stats.notFound += 1;
        if (cacheable) await writeCache(options.cacheDir, url, 404, null);
        return null;
      }
      if (!response.ok) {
        if (attempt === 2) {
          stats.errors += 1;
          console.warn(`[snapshot] ${response.status} sur ${path}`);
          return null;
        }
        await sleep(400 * attempt);
        continue;
      }

      const body = await response.json();
      if (cacheable) await writeCache(options.cacheDir, url, 200, body);
      return body;
    } catch (error) {
      if (attempt === 2) {
        stats.errors += 1;
        console.warn(`[snapshot] echec ${path} : ${error.message}`);
        return null;
      }
      await sleep(400 * attempt);
    }
  }
  return null;
}

function sleep(ms) {
  return new Promise((done) => setTimeout(done, ms));
}

/** Applique `fn` a chaque element avec une limite de parallelisme. */
async function mapPool(items, limit, fn) {
  const results = new Array(items.length);
  let cursor = 0;

  async function worker() {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      results[index] = await fn(items[index], index);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/* ------------------------------------------------------------------ */
/* Petits utilitaires de normalisation                                 */
/* ------------------------------------------------------------------ */

/** "20:12.6" ou "1:02:03.4" -> secondes ; null si pas un temps. */
function parseTime(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim().replace(',', '.');
  if (!/^\d+(:\d{1,2}){1,2}(\.\d+)?$/.test(text)) return null;
  const parts = text.split(':').map(Number);
  let seconds = 0;
  for (const part of parts) seconds = seconds * 60 + part;
  return Number.isFinite(seconds) ? Math.round(seconds * 10) / 10 : null;
}

/** "+2.4" -> 2.4 ; "0.0" -> 0 ; null sinon. */
function parseBehind(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim().replace(',', '.');
  if (!/^[+-]?\d+(\.\d+)?$/.test(text)) return null;
  const seconds = Number(text);
  return Number.isFinite(seconds) ? Math.round(seconds * 10) / 10 : null;
}

function toNumber(value, fallback = 0) {
  const parsed = Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** Miroir de normalizeKey() de src/data/venues.ts (le script ne compile pas TS). */
function slugify(input) {
  return String(input ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Slugs du catalogue de src/data/venues.ts. Tous les organisateurs IBU de la
 * saison se normalisent exactement sur l'un d'eux ; sinon on garde le slug
 * calcule, que l'UI resoudra via son repli deterministe.
 */
const KNOWN_VENUE_SLUGS = new Set([
  'munich',
  'kontiolahti',
  'hochfilzen',
  'sjusjoen',
  'le-grand-bornand',
  'vuokatti',
  'obertilliach',
  'pokljuka',
  'arber',
  'ruhpolding',
  'antholz-anterselva',
  'goms',
  'madona',
  'martell-val-martello',
  'nove-mesto-na-morave',
  'ridnaun-val-ridanna',
  'brezno-osrblie',
  'otepaa',
  'brasov',
  'szklarska-poreba-jakuszyce',
  'oberhof',
  'oestersund',
  'idre-fjaell',
  'torsby',
  'oslo-holmenkollen',
]);

const DISCIPLINE_LABELS = {
  IN: 'Individuel',
  SP: 'Sprint',
  PU: 'Poursuite',
  MS: 'Départ en masse',
  RL: 'Relais',
  SR: 'Relais simple mixte',
  SI: 'Super sprint',
  MR: 'Relais mixte',
};

const DEFAULT_PATTERNS = {
  IN: 'PPSS',
  SP: 'PS',
  PU: 'PPSS',
  MS: 'PPSS',
  RL: 'PSPS',
  SR: 'PSPS',
  SI: 'PS',
  MR: 'PSPS',
};

/* ------------------------------------------------------------------ */
/* Normalisation (miroir de src/lib/normalize.ts, en JS pur)           */
/* ------------------------------------------------------------------ */

function categoryOf(competition) {
  if (competition.catId === 'SM') return 'hommes';
  if (competition.catId === 'SW') return 'femmes';
  if (competition.catId === 'MX') return 'mixte';
  const text = `${competition.Description ?? ''} ${competition.ShortDescription ?? ''}`.toLowerCase();
  if (text.includes("women") || text.includes('dames')) return 'femmes';
  if (text.includes('mixed') || text.includes('mixte')) return 'mixte';
  return 'hommes';
}

function stateOf(competition, now) {
  const schedule = String(competition.ScheduleStatus ?? '').toUpperCase();
  const result = String(competition.ResultStatus ?? '').toUpperCase();
  if (schedule === 'FINISHED' || result === 'OFFICIAL' || result === 'UNOFFICIAL') return 'finished';
  if (String(competition.StatusText ?? '').toLowerCase().includes('finish')) return 'finished';
  if (competition.IsLive) return 'live';
  const start = Date.parse(competition.StartTime);
  if (Number.isFinite(start) && start <= now && Number(competition.StatusId) >= 10) return 'finished';
  return 'upcoming';
}

const warnedVenues = new Set();

/**
 * Les payloads StartList/Results renvoient une Competition partielle (pas de
 * lieu, compteurs a 0). On complete avec la competition du calendrier.
 */
function mergeCompetition(base, patch) {
  if (!patch) return base;
  const merged = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === undefined) continue;
    if (typeof value === 'string' && value.trim() === '') continue;
    // 0 signifie "non renseigne" pour ces compteurs dans une liste de depart.
    if (['NrShootings', 'NrSpareRounds', 'NrLegs'].includes(key) && value === 0 && Number(base[key]) > 0) continue;
    if (key === 'km' && !(Number(value) > 0)) continue;
    merged[key] = value;
  }
  return merged;
}

/** RaceView a partir d'une competition IBU et de son evenement. */
function normalizeRace(competition, event, now) {
  const discipline = competition.DisciplineId ?? 'SP';
  const stages = Number(competition.NrShootings) || 0;
  const pattern = competition.ShootingPositions || DEFAULT_PATTERNS[discipline] || 'PS';
  const organizer = event.Organizer ?? event.ShortDescription ?? '';
  const venueId = slugify(organizer);
  if (!KNOWN_VENUE_SLUGS.has(venueId) && !warnedVenues.has(venueId)) {
    warnedVenues.add(venueId);
    console.warn(`[snapshot] site hors catalogue : ${organizer} (${venueId})`);
  }

  return {
    raceId: competition.RaceId,
    eventId: event.EventId,
    title: `${event.ShortDescription ?? organizer} — ${competition.Description ?? competition.ShortDescription ?? competition.RaceId}`,
    discipline,
    disciplineLabel: DISCIPLINE_LABELS[discipline] ?? discipline,
    category: categoryOf(competition),
    venueId,
    venueName: event.ShortDescription ?? organizer,
    country: event.NatLong || event.Nat || '',
    startTime: competition.StartTime,
    state: stateOf(competition, now),
    km: toNumber(competition.km, 0),
    stages,
    shootingPattern: pattern,
    penaltySeconds: Number(competition.PenaltySeconds) || 0,
    location: competition.Location ?? '',
  };
}

/**
 * "0+1+2" -> un objet AthleteShooting par pas de tir. Seul le nombre de cibles
 * manquees est publie : les balles sont donc placees touchees puis manquees.
 */
function parseShootings(value, pattern, bullets = 5) {
  if (typeof value !== 'string' || value.trim() === '') return [];
  const missesPerStage = value
    .split('+')
    .map((part) => Number(part.trim()))
    .filter((count) => Number.isFinite(count));

  return missesPerStage.map((misses, stage) => {
    const prone = (pattern[stage] ?? 'P').toUpperCase() === 'P';
    const safeMisses = Math.max(0, Math.min(bullets, misses));
    const shots = [];
    for (let i = 0; i < bullets; i += 1) shots.push(i < bullets - safeMisses);
    return { stage, prone, shots };
  });
}

function splitName(row) {
  const family = row.FamilyName ?? (row.Name ?? '').split(' ')[0] ?? '';
  const given = row.GivenName ?? (row.Name ?? '').split(' ').slice(1).join(' ');
  return { family: family.trim(), given: given.trim() };
}

/** AthleteState[] a partir des lignes Results/StartList. */
function normalizeAthletes(rows, race) {
  const list = Array.isArray(rows) ? rows : [];

  return list.filter((row) => row && row.IBUId).map((row) => {
    const { family, given } = splitName(row);
    // Un relais dispose de 8 balles par pas de tir (3 de rechange), le reste de 5.
    const bulletsPerStage = ['RL', 'SR', 'MR'].includes(race.discipline) ? 8 : 5;
    const shooting = parseShootings(row.Shootings, race.shootingPattern, bulletsPerStage);
    const misses = shooting.reduce((total, stage) => total + stage.shots.filter((hit) => !hit).length, 0);
    const totalTime = parseTime(row.TotalTime) ?? parseTime(row.Result);
    const behind = parseBehind(row.Behind);
    const finished = race.state === 'finished' && totalTime !== null;

    let phase = 'waiting';
    let progress = 0;
    if (finished) {
      phase = 'finished';
      progress = 1;
    } else if (race.state === 'live' && totalTime !== null) {
      phase = 'course';
      // L'API ne publie pas la position sur le parcours : valeur neutre.
      progress = 0.5;
    }

    return {
      ibuId: row.IBUId,
      name: row.Name ?? `${family} ${given}`.trim(),
      shortName: row.ShortName ?? [family, given ? `${given.charAt(0)}.` : ''].join(' ').trim(),
      familyName: family,
      nat: row.Nat ?? '',
      bib: row.Bib ? Number(row.Bib) : null,
      rank: row.Rank !== null && row.Rank !== undefined && row.Rank !== '' ? Number(row.Rank) : (row.ResultOrder ?? null),
      totalTime,
      behind,
      shooting,
      misses,
      penaltyLaps: misses,
      progress,
      phase,
      shootingStage: null,
    };
  });
}

/* ------------------------------------------------------------------ */
/* Construction du snapshot                                            */
/* ------------------------------------------------------------------ */

function isUpcoming(competition, now) {
  const start = Date.parse(competition.StartTime);
  return Number.isFinite(start) && start > now;
}

/** Trie les competitions par heure de depart. */
function sortCompetitions(competitions) {
  return [...competitions].sort((a, b) => {
    const left = Date.parse(a.StartTime ?? '') || 0;
    const right = Date.parse(b.StartTime ?? '') || 0;
    return left - right;
  });
}

/**
 * Candidates d'un evenement, par ordre de priorite : la derniere course terminee
 * d'abord (de la plus recente a la plus ancienne), puis la prochaine (de la plus
 * proche a la plus lointaine). Plusieurs candidates permettent d'ignorer une
 * course annulee ou dont les donnees ne sont pas encore publiees.
 */
function pickRaces(competitions, now) {
  const sorted = sortCompetitions(competitions);
  const finished = sorted
    .filter((competition) => stateOf(competition, now) === 'finished')
    .reverse()
    .slice(0, 3);
  const upcoming = sorted
    .filter((competition) => isUpcoming(competition, now) && stateOf(competition, now) !== 'finished')
    .slice(0, 3);

  return [
    ...finished.map((competition) => ({ competition, kind: 'finished' })),
    ...upcoming.map((competition) => ({ competition, kind: 'next' })),
  ];
}

/** Charge la charge utile d'une course (resultats si terminee, sinon depart). */
async function loadRacePayload(competition, event, options, now) {
  const finished = stateOf(competition, now) === 'finished';
  const primary = finished ? '/api/Results' : '/api/StartList';
  const fallback = finished ? '/api/StartList' : '/api/Results';

  let payload = await fetchJson(primary, { RaceId: competition.RaceId }, options);
  if (!payload || !Array.isArray(payload.Results) || payload.Results.length === 0) {
    const other = await fetchJson(fallback, { RaceId: competition.RaceId }, options);
    if (other && Array.isArray(other.Results) && other.Results.length > 0) payload = other;
  }
  if (!payload) return null;

  // L'evenement du calendrier fait foi pour le site : le SportEvt d'une course
  // peut designer un stade different (ex. Cheile Gradistei pour l'evenement Brasov).
  const race = normalizeRace(mergeCompetition(competition, payload.Competition), event, now);
  const athletes = normalizeAthletes(payload.Results, race);

  return {
    race,
    athletes,
    updatedAt: new Date().toISOString(),
    stale: true,
  };
}

function safeFilePart(value) {
  return String(value).replace(/[^A-Za-z0-9._-]+/g, '_');
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const startedAt = Date.now();
  const now = Date.now();

  console.log(`[snapshot] saison ${options.season} -> ${options.outDir}`);
  console.log(`[snapshot] source ${PROXY_BASE}`);

  await mkdir(options.outDir, { recursive: true });

  const eventsRaw = await fetchJson('/api/Events', { SeasonId: options.season }, options);
  if (!Array.isArray(eventsRaw)) {
    // 404 ou panne du proxy : on n'ecrit rien et on sort proprement, pour ne
    // jamais bloquer un build a cause d'une API indisponible.
    console.warn('[snapshot] calendrier indisponible : aucun fichier ecrit');
    return;
  }

  const events = [...eventsRaw].sort((a, b) => (Date.parse(a.StartDate ?? '') || 0) - (Date.parse(b.StartDate ?? '') || 0));
  console.log(`[snapshot] ${events.length} evenements`);

  const competitionsByEvent = {};
  const competitionLists = await mapPool(events, options.concurrency, async (event) => {
    const competitions = await fetchJson('/api/Competitions', { EventId: event.EventId }, options);
    const list = Array.isArray(competitions) ? sortCompetitions(competitions) : [];
    competitionsByEvent[event.EventId] = list;
    return list;
  });

  let competitionCount = 0;
  for (const list of competitionLists) competitionCount += list.length;
  console.log(`[snapshot] ${competitionCount} competitions`);

  // Une course ne peut appartenir qu'a un evenement, mais on peut la retrouver
  // comme "derniere terminee" et comme "prochaine" : on dedouble par RaceId.
  const written = [];
  const planned = await mapPool(events, options.concurrency, async (event, index) => {
    const candidates = pickRaces(competitionLists[index] ?? [], now);
    const entries = [];

    // Deux fichiers par evenement : la derniere course terminee et la prochaine.
    for (const kind of ['finished', 'next']) {
      const seen = new Set();
      let raceOnly = null;
      let chosen = null;

      for (const candidate of candidates.filter((item) => item.kind === kind)) {
        const { competition } = candidate;
        if (!competition || !competition.RaceId || seen.has(competition.RaceId)) continue;
        seen.add(competition.RaceId);

        const snapshot = await loadRacePayload(competition, event, options, now);
        if (!snapshot) continue;

        // Des athletes signifient une liste de depart ou des resultats publies.
        if (snapshot.athletes.length > 0) {
          chosen = { snapshot, kind, event };
          break;
        }
        // Course a venir sans liste de depart : on garde la premiere candidate
        // et on continue d'essayer les suivantes.
        if (!raceOnly && kind === 'next') raceOnly = { snapshot, kind, event };
      }

      const entry = chosen ?? raceOnly;
      if (entry) entries.push(entry);
    }

    return entries;
  });

  const seenRaceIds = new Set();
  for (const entry of planned.flat()) {
    if (!entry) continue;
    const { snapshot, kind, event } = entry;
    if (seenRaceIds.has(snapshot.race.raceId)) {
      for (const item of written) {
        if (item.raceId === snapshot.race.raceId && !item.kinds.includes(kind)) item.kinds.push(kind);
      }
      continue;
    }
    seenRaceIds.add(snapshot.race.raceId);

    const filename = `race-${safeFilePart(snapshot.race.raceId)}.json`;
    await writeFile(join(options.outDir, filename), `${JSON.stringify(snapshot, null, 2)}\n`);
    written.push({
      raceId: snapshot.race.raceId,
      file: filename,
      state: snapshot.race.state,
      eventId: snapshot.race.eventId,
      eventName: event.ShortDescription ?? '',
      startTime: snapshot.race.startTime,
      athleteCount: snapshot.athletes.length,
      kinds: [kind],
    });
  }

  for (const item of written) item.kinds.sort();
  console.log(`[snapshot] ${written.length} courses figees`);

  written.sort((a, b) => a.raceId.localeCompare(b.raceId));

  const racesIndex = {};
  for (const entry of written) {
    racesIndex[entry.raceId] = {
      file: entry.file,
      state: entry.state,
      eventId: entry.eventId,
      startTime: entry.startTime,
      athleteCount: entry.athleteCount,
      kinds: entry.kinds,
    };
  }

  const season = {
    seasonId: options.season,
    generatedAt: new Date().toISOString(),
    source: PROXY_BASE,
    stale: true,
    events,
    competitionsByEvent,
    races: racesIndex,
  };

  const seasonFile = join(options.outDir, 'season.json');
  await writeFile(seasonFile, `${JSON.stringify(season, null, 2)}\n`);

  const files = [...written.map((entry) => entry.file), 'season.json'];
  let bytes = 0;
  for (const file of files) {
    try {
      bytes += (await readFile(join(options.outDir, file))).byteLength;
    } catch {
      // fichier deja compte, rien a faire
    }
  }

  const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log('');
  console.log('[snapshot] resume');
  console.log(`  evenements ......... ${events.length}`);
  console.log(`  competitions ....... ${competitionCount}`);
  const coveredEvents = new Set(written.map((entry) => entry.eventId)).size;
  const withAthletes = written.filter((entry) => entry.athleteCount > 0).length;
  console.log(`  courses figees ..... ${written.length} (${withAthletes} avec athletes)`);
  console.log(`  evenements couverts  ${coveredEvents}/${events.length}`);
  console.log(`  fichiers ecrits .... ${files.length}`);
  console.log(`  volume total ....... ${(bytes / 1024).toFixed(1)} Ko`);
  console.log(`  requetes API ....... ${stats.requests} (cache : ${stats.cacheHits}, 404 : ${stats.notFound}, erreurs : ${stats.errors})`);
  console.log(`  duree .............. ${seconds} s`);
}

main().catch((error) => {
  console.error('[snapshot] echec :', error);
  process.exitCode = 1;
});
