/**
 * Credit de la source de l'orthophoto affichee.
 *
 * Module autonome, sans dependance React : l'ecran qui affiche le credit
 * s'abonne ici (ou ecoute l'evenement `ortho:credit` sur window) sans que le
 * terrain ait besoin de remonter la valeur dans l'arbre des composants, et
 * sans modifier App.tsx.
 *
 * Usage :
 *   import { getOrthoCredit, subscribeOrthoCredit } from '../lib/orthoCredit';
 *   useSyncExternalStore(subscribeOrthoCredit, getOrthoCredit);
 * ou, en vanilla :
 *   window.addEventListener('ortho:credit', (e) => afficher(e.detail));
 *
 * Le credit vaut null tant qu'aucune image n'est posee (repli sur la neige).
 */

export interface OrthoCredit {
  /** Site concerne, pour ignorer un credit qui ne correspond plus a la vue. */
  venueId: string;
  /** Mention legale exacte de la source. */
  credit: string;
  /** URL de l'image, utile pour tracer l'origine dans les diagnostics. */
  url: string;
}

type Listener = (credit: OrthoCredit | null) => void;

/** Nom de l'evenement CustomEvent emis sur window a chaque changement. */
export const ORTHO_CREDIT_EVENT = 'ortho:credit';

let current: OrthoCredit | null = null;
const listeners = new Set<Listener>();

function same(a: OrthoCredit | null, b: OrthoCredit | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.venueId === b.venueId && a.credit === b.credit && a.url === b.url;
}

/** Credit courant, ou null si la scene affiche la neige procedurale. */
export function getOrthoCredit(): OrthoCredit | null {
  return current;
}

/** Fixe le credit courant et previent les abonnes. */
export function setOrthoCredit(next: OrthoCredit | null): void {
  if (same(current, next)) return;
  current = next;
  for (const listener of listeners) {
    // un abonne defaillant ne doit pas casser le chargement de l'image
    try {
      listener(current);
    } catch {
      // ignore
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<OrthoCredit | null>(ORTHO_CREDIT_EVENT, { detail: current }));
  }
}

/** Abonnement compatible useSyncExternalStore : renvoie la fonction de desabonnement. */
export function subscribeOrthoCredit(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
