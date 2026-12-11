/**
 * Aides pures du panneau de replay : chapitres de diffusion, recherche
 * d'athlete et libelles. Aucun etat, aucun acces au moteur : le composant
 * consomme `buildReplay` sans le modifier.
 */

import type { AthleteState } from '../../data/types';
import type { ReplayHighlight } from '../../lib/replay';
import { formatGap, formatRaceTime } from '../../lib/time';

/** Vitesses de lecture proposees. */
export const SPEEDS = [0.5, 1, 2, 4, 8] as const;

/** Chapitre affiche sur la timeline : un temps fort, ou un groupe de tirs. */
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

/**
 * Regroupe les passages au pas de tir qui tombent quasiment au meme instant
 * (departs simultanes) : cinq traits superposes seraient incliquables.
 */
export function buildChapters(highlights: ReplayHighlight[], duration: number): ReplayChapter[] {
  const threshold = Math.max(10, duration * 0.02);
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
    });
  });

  for (const chapter of chapters) {
    if (chapter.items.length === 1) {
      chapter.detail = `${formatRaceTime(chapter.t)} · ${cleanLabel(chapter.items[0].label)}`;
      continue;
    }

    const first = chapter.items[0];
    const head = first.label.split(/\s+[\u2014\u2013]\s+/)[0] ?? first.label;
    chapter.label = `${cleanLabel(head)} · ${chapter.items.length} passages`;
    chapter.detail = chapter.items
      .map((item) => `${formatRaceTime(item.t)} ${cleanLabel(item.label)}`)
      .join(' · ');
  }

  return chapters;
}

/** Libelle accessible d'un chapitre (groupe compris). */
export function chapterAriaLabel(chapter: ReplayChapter): string {
  const detail = chapter.detail ? ` ${chapter.detail}` : '';
  return `${formatRaceTime(chapter.t)}. ${chapter.label}.${detail}`;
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
 * Tri de la liste de recherche : dossard exact d'abord, puis ordre
 * alphabetique francais. Le suivi en cours reste en tete s'il est present.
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
