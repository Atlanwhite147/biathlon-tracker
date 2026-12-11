/**
 * Aides pures du panneau de replay : chapitres de diffusion, recherche
 * d'athlete et libelles. Aucun etat, aucun acces au moteur : le composant
 * consomme `buildReplay` sans le modifier.
 */

import type { AthleteState } from '../../data/types';
import type { ReplayHighlight, ReplayMode, ReplayStartInfo } from '../../lib/replay';
import { formatGap, formatRaceTime } from '../../lib/time';

/** Vitesses de lecture proposees. */
export const SPEEDS = [0.5, 1, 2, 4, 8] as const;

/** Nombre maximal de chapitres sur la timeline (lisibilite en 390 px). */
export const MAX_CHAPTERS = 14;

/** Chapitre affiche sur la timeline : un temps fort, ou un groupe de faits. */
export interface ReplayChapter {
  key: string;
  /** instant du premier temps fort du chapitre */
  t: number;
  /** indices des temps forts regroupes dans `replay.highlights` */
  from: number;
  to: number;
  items: ReplayHighlight[];
  label: string;
  detail: string;
  kind: ReplayHighlight['kind'];
  /** true si l'instant du chapitre est reconstitue, pas officiel */
  estimated: boolean;
}

/**
 * Nettoie un libelle venu du moteur : les textes affiches ne doivent pas
 * contenir de tiret cadratin. On le remplace par un point median.
 */
export function cleanLabel(text: string): string {
  return text
    .replace(/\s*[\u2014\u2013]\s*/g, ' · ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Libelle court d'une vitesse : "0,5x", "4x". */
export function formatSpeed(value: number): string {
  const text = Number.isInteger(value) ? String(value) : value.toFixed(1).replace('.', ',');
  return `${text}x`;
}

/** Rang lisible : "1er", "2e". */
export function rankLabel(rank: number | null | undefined): string {
  if (rank === null || rank === undefined || !Number.isFinite(rank)) return 'n/d';
  return rank === 1 ? '1er' : `${rank}e`;
}

/**
 * Ecart lisible sur le leader. Un ecart nul n'est pas une donnee manquante :
 * on l'affiche "+0.0" plutot que de le confondre avec "n/d".
 */
export function gapText(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return 'n/d';
  if (seconds <= 0) return '+0.0';
  return formatGap(seconds);
}

/** Phrase qui explique comment le depart a ete reconstitue. */
export function startSummary(start: ReplayStartInfo, disciplineLabel = ''): string {
  if (start.mode === 'staggered') {
    return `Départs échelonnés réels (heures IBU), du premier au dernier : ${formatRaceTime(start.spread)}.`;
  }

  if (start.format === 'mass') {
    const format = disciplineLabel ? ` (${disciplineLabel.toLowerCase()})` : '';
    return `Départ groupé${format} : tous les athlètes s'élancent ensemble.`;
  }

  if (start.published) {
    return "Départs simultanés : l'IBU publie la même heure de départ pour tous.";
  }

  const missing =
    start.missing > 0
      ? ` ${start.missing} athlète${start.missing > 1 ? 's' : ''} sans heure de départ.`
      : '';
  const interval =
    start.format === 'interval'
      ? " Cette course se dispute pourtant à intervalles : l'ordre de départ réel n'est pas reconstitué."
      : '';
  return `Départs simultanés par défaut : les heures de départ individuelles ne sont pas fournies.${missing}${interval}`;
}

/** Ce que montre chaque mode, en une phrase. */
export function modeSummary(mode: ReplayMode): string {
  return mode === 'facts'
    ? "Seuls les instants officiels sont montrés : départ, pas de tir, arrivée. Les positions intermédiaires sont masquées."
    : "Positions et écarts interpolés entre les passages officiels : la reconstitution est plausible, pas officielle.";
}

/** Le chapitre ne contient-il que des faits dont l'instant est officiel ? */
function chapterIsEstimated(items: ReplayHighlight[]): boolean {
  return items.some((item) => item.estimated === true);
}

function chapterKindLabel(count: number, kind: ReplayHighlight['kind']): string {
  if (kind === 'shooting') return `${count} passages au tir`;
  if (kind === 'lead') return `${count} changements de leader`;
  if (kind === 'start') return 'Départs';
  return `${count} arrivées`;
}

/** Fusionne deux chapitres voisins en conservant l'ordre des temps forts. */
function mergeChapters(first: ReplayChapter, second: ReplayChapter): ReplayChapter {
  first.items = [...first.items, ...second.items];
  first.to = second.to;
  first.estimated = first.estimated || second.estimated;
  return first;
}

/**
 * Regroupe les passages au pas de tir qui tombent quasiment au meme instant
 * (departs simultanes) : cinq traits superposes seraient incliquables.
 * Le nombre de chapitres est ensuite borne pour rester lisible a 390 px :
 * les groupes les plus proches fusionnent, sans jamais perdre un fait.
 */
export function buildChapters(highlights: ReplayHighlight[], duration: number): ReplayChapter[] {
  const threshold = Math.max(15, duration * 0.03);
  const chapters: ReplayChapter[] = [];

  highlights.forEach((highlight, index) => {
    const last = chapters[chapters.length - 1];
    const previous = last ? last.items[last.items.length - 1] : undefined;

    const merge =
      last !== undefined &&
      previous !== undefined &&
      highlight.kind === 'shooting' &&
      previous.kind === 'shooting' &&
      highlight.stage === previous.stage &&
      highlight.t - previous.t <= threshold;

    if (merge && last) {
      last.items.push(highlight);
      last.to = index;
      return;
    }

    chapters.push({
      key: `${highlight.kind}-${highlight.athleteId ?? 'course'}-${highlight.stage ?? 0}-${highlight.t.toFixed(2)}`,
      t: highlight.t,
      from: index,
      to: index,
      items: [highlight],
      label: cleanLabel(highlight.label),
      detail: '',
      kind: highlight.kind,
      estimated: highlight.estimated === true,
    });
  });

  // Borne du nombre de chapitres : on fusionne les paires adjacentes les plus
  // proches, en privilegiant deux chapitres de meme nature.
  while (chapters.length > MAX_CHAPTERS) {
    let bestIndex = 0;
    let bestGap = Infinity;
    let bestSameKind = false;

    for (let index = 0; index < chapters.length - 1; index += 1) {
      const gap = chapters[index + 1].t - chapters[index].t;
      const sameKind = chapters[index].kind === chapters[index + 1].kind;
      const better = (sameKind && !bestSameKind) || (sameKind === bestSameKind && gap < bestGap);
      if (better) {
        bestIndex = index;
        bestGap = gap;
        bestSameKind = sameKind;
      }
    }

    mergeChapters(chapters[bestIndex], chapters[bestIndex + 1]);
    chapters.splice(bestIndex + 1, 1);
  }

  for (const chapter of chapters) {
    if (chapter.items.length === 1) {
      chapter.label = cleanLabel(chapter.items[0].label);
      chapter.detail = `${formatRaceTime(chapter.t)} · ${chapter.label}`;
      chapter.estimated = chapterIsEstimated(chapter.items);
      continue;
    }

    chapter.label = chapterKindLabel(chapter.items.length, chapter.kind);
    const shown = chapter.items
      .slice(0, 6)
      .map((item) => `${formatRaceTime(item.t)} ${cleanLabel(item.label)}`)
      .join(' · ');
    chapter.detail = chapter.items.length > 6 ? `${shown} · …` : shown;
    chapter.estimated = chapterIsEstimated(chapter.items);
  }

  return chapters;
}

/** Libelle accessible d'un chapitre (groupe compris). */
export function chapterAriaLabel(chapter: ReplayChapter): string {
  const detail = chapter.detail ? ` ${chapter.detail}` : '';
  const precision = chapter.estimated ? ' instant reconstitué.' : ' instant officiel.';
  return `${formatRaceTime(chapter.t)}. ${chapter.label}.${detail}${precision}`;
}

/** Minuscules sans accents, pour une recherche tolerante. */
export function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/** Recherche par nom, nom court, nom de famille, nationalite ou dossard. */
export function athleteMatches(athlete: AthleteState, query: string): boolean {
  const needle = normalizeSearch(query);
  if (!needle) return true;

  const haystack = normalizeSearch(
    [athlete.name, athlete.shortName, athlete.familyName, athlete.nat].join(' '),
  );
  if (haystack.includes(needle)) return true;

  return athlete.bib !== null && String(athlete.bib).includes(needle);
}

/**
 * Tri de la liste de recherche : dossard exact d'abord, puis suivi en cours,
 * puis ordre alphabetique francais.
 */
export function sortRoster(
  athletes: AthleteState[],
  query: string,
  selectedId: string | null,
): AthleteState[] {
  const needle = normalizeSearch(query);
  return [...athletes].sort((a, b) => {
    if (needle) {
      const exactA = a.bib !== null && String(a.bib) === needle ? 0 : 1;
      const exactB = b.bib !== null && String(b.bib) === needle ? 0 : 1;
      if (exactA !== exactB) return exactA - exactB;
    }
    if (a.ibuId === selectedId) return -1;
    if (b.ibuId === selectedId) return 1;
    return a.name.localeCompare(b.name, 'fr');
  });
}
