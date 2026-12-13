/**
 * Routage par hash, sans dependance.
 *
 * Trois routes :
 *   #/                 calendrier
 *   #/race/<raceId>    course en direct
 *   #/site/<venueId>   fiche d'un site
 *
 * Les liens sont de vraies ancres : navigation clavier native, bouton
 * "ouvrir dans un nouvel onglet" du navigateur et URL complete partageable
 * (base GitHub Pages incluse).
 */
import { useMemo, useSyncExternalStore } from 'react';
import type { AnchorHTMLAttributes, ReactNode } from 'react';

export type Route =
  | { kind: 'calendar' }
  | { kind: 'race'; raceId: string }
  | { kind: 'site'; venueId: string }
  | { kind: 'unknown'; path: string };

const HASH_FALLBACK = '#/';

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange);
  window.addEventListener('popstate', onChange);
  return () => {
    window.removeEventListener('hashchange', onChange);
    window.removeEventListener('popstate', onChange);
  };
}

function readHash(): string {
  return window.location.hash;
}

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Analyse un hash ("#/race/BT...") en route typée. */
export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, '').replace(/^\/+/, '');
  if (!path) return { kind: 'calendar' };
  const segments = path.split('/');
  const head = segments[0] ?? '';
  const value = decode(segments.slice(1).join('/'));
  if (head === 'race' && value) return { kind: 'race', raceId: value };
  if (head === 'site' && value) return { kind: 'site', venueId: value };
  return { kind: 'unknown', path };
}

export function useHashRoute(): Route {
  const hash = useSyncExternalStore(subscribe, readHash, () => HASH_FALLBACK);
  return useMemo(() => parseRoute(hash), [hash]);
}

/** Hash interne pour un chemin logique ("/race/x"). */
export function hrefFor(path: string): string {
  const clean = path.startsWith('/') ? path : `/${path}`;
  return `#${clean}`;
}

/** Change le hash courant (API publique du routeur, les liens HashLink restent la voie normale). */
export function navigate(path: string): void {
  const next = hrefFor(path);
  if (window.location.hash === next) return;
  window.location.hash = next;
}

/** URL absolue, base GitHub Pages incluse, pour le partage. */
export function absoluteUrlFor(path: string): string {
  const base = import.meta.env.BASE_URL || '/';
  const origin = window.location.origin;
  const withBase = base.endsWith('/') ? base : `${base}/`;
  return `${origin}${withBase}${hrefFor(path)}`;
}

interface HashLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  to: string;
  children: ReactNode;
}

/** Ancre interne : conserve le comportement natif du navigateur. */
export function HashLink({ to, children, ...rest }: HashLinkProps) {
  return (
    <a href={hrefFor(to)} {...rest}>
      {children}
    </a>
  );
}
