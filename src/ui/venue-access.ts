/**
 * Acces defensif au catalogue des sites.
 *
 * `src/data/venues.ts` est livre par un autre agent : tant qu'un site n'est
 * pas resolu, l'ecran doit rester utilisable (fiche sans vue 3D) plutot que
 * de casser tout le rendu.
 */
import type { VenueProfile } from '../data/types';
import { venueById, venueForEvent } from '../data/venues';

export function venueOrNull(id: string): VenueProfile | null {
  try {
    return venueById(id) ?? null;
  } catch {
    return null;
  }
}

export function venueForEventOrNull(
  eventId: string,
  organizer: string,
  nat: string,
): VenueProfile | null {
  try {
    return venueForEvent(eventId, organizer, nat) ?? null;
  } catch {
    return null;
  }
}
