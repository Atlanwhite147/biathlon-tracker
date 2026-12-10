/** Petits hooks partages : horloge, detection de nouveautes, plein ecran. */
import { useEffect, useRef, useState } from 'react';

/** Horloge qui tique a intervalle fixe (compte a rebours, chronos). */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

/**
 * Retourne l'ensemble des cles apparues depuis le rendu precedent, pendant
 * `holdMs`. Sert a animer uniquement les nouvelles lignes (tirs recus,
 * athlètes qui viennent de partir).
 */
export function useFreshKeys(keys: string[], holdMs = 2200): ReadonlySet<string> {
  const signature = keys.join('|');
  const known = useRef<Set<string>>(new Set());
  const [fresh, setFresh] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    const next = new Set(keys);
    const added = [...next].filter((key) => !known.current.has(key));
    known.current = next;
    if (added.length === 0) {
      // Aucune nouveaute : on nettoie un eventuel flash restant (utile en
      // StrictMode, ou l'effet est rejoue apres le nettoyage du minuteur).
      setFresh((previous) => (previous.size === 0 ? previous : new Set()));
      return undefined;
    }
    setFresh(new Set(added));
    const timer = window.setTimeout(() => setFresh(new Set()), holdMs);
    return () => window.clearTimeout(timer);
    // `signature` resume `keys` : inutile de relancer sur une nouvelle reference.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, holdMs]);

  return fresh;
}

/** Verrouille le defilement du document (panneau plein ecran). */
export function useBodyLock(locked: boolean): void {
  useEffect(() => {
    if (!locked) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [locked]);
}

/** Titre de l'onglet, en francais. */
export function useDocumentTitle(title: string): void {
  useEffect(() => {
    if (!title) return;
    document.title = title;
  }, [title]);
}

/** Fermeture au clavier (Echap) d'un panneau. */
export function useEscape(enabled: boolean, onEscape: () => void): void {
  const handler = useRef(onEscape);
  handler.current = onEscape;
  useEffect(() => {
    if (!enabled) return undefined;
    const listener = (event: KeyboardEvent) => {
      if (event.key === 'Escape') handler.current();
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [enabled]);
}
