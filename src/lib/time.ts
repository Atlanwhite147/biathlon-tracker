/**
 * Helpers de temps de la couche donnees.
 *
 * Toutes les durees sont en secondes (number), les instants en ISO 8601.
 * Aucune dependance externe : utilisable dans le navigateur comme sous Node
 * pour les tests de normalisation.
 */

const TIME_RE = /^\+?(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:[.,]\d+)?)$/;
const PLAIN_SECONDS_RE = /^\+?(\d+(?:[.,]\d+)?)$/;

/**
 * "20:12.6", "1:02:12.3", "+1:11.8" ou "12.3" -> secondes.
 * Renvoie null si la chaine n'est pas un temps exploitable.
 */
export function parseRaceTime(value: string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const raw = value.trim();
  if (raw === '') return null;

  const m = raw.match(TIME_RE);
  if (m) {
    const [, h, min, sec] = m;
    const hours = h ? Number(h) : 0;
    const minutes = Number(min);
    const seconds = Number(sec.replace(',', '.'));
    if (!Number.isFinite(hours) || !Number.isFinite(minutes) || !Number.isFinite(seconds)) return null;
    // Un temps de course ne depasse pas quelques heures ; au dela c'est une
    // donnee corrompue (l'API renvoie parfois des chaines vides ou tronquees).
    const total = hours * 3600 + minutes * 60 + seconds;
    return total >= 0 && total < 24 * 3600 ? total : null;
  }

  // Certains champs (Behind) arrivent en secondes nues : "12.3".
  const plain = raw.match(PLAIN_SECONDS_RE);
  if (plain) {
    const seconds = Number(plain[1].replace(',', '.'));
    return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
  }

  return null;
}

/** secondes -> "20:12.6" (ou "1:02:12.3" au dela d'une heure). */
export function formatRaceTime(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '—';
  const total = Math.max(0, seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const secTxt = sec.toFixed(1).padStart(4, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${secTxt}` : `${m}:${secTxt}`;
}

/**
 * Ecart sur le leader -> "+12.3" ou "+1:11.8".
 * Renvoie une chaine vide pour le leader (0) et pour une valeur inconnue.
 */
export function formatGap(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '';
  if (seconds <= 0) return '';
  return seconds < 60 ? `+${seconds.toFixed(1)}` : `+${formatRaceTime(seconds)}`;
}

/** Instant ISO -> heure locale (Europe/Paris par defaut), ex "13:15". Utilitaire public date/heure. */
export function formatClock(
  iso: string | null | undefined,
  timeZone = 'Europe/Paris',
): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone,
    }).format(date);
  } catch {
    // Fuseau inconnu du runtime : on retombe sur l'heure locale du navigateur.
    return new Intl.DateTimeFormat('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
  }
}

/**
 * Ecart lisible en francais entre maintenant et un instant ISO (utilitaire public) :
 * "dans 2 h", "il y a 3 min", "a l'instant", "le 12 dec.".
 */
export function relativeTime(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '';
  const target = new Date(iso).getTime();
  if (Number.isNaN(target)) return '';

  const diffSec = (target - now) / 1000;
  const abs = Math.abs(diffSec);
  const future = diffSec > 0;

  if (abs < 45) return "à l'instant";

  if (abs < 3600) {
    const minutes = Math.max(1, Math.round(abs / 60));
    return future ? `dans ${minutes} min` : `il y a ${minutes} min`;
  }

  if (abs < 24 * 3600) {
    const hours = Math.max(1, Math.round(abs / 3600));
    return future ? `dans ${hours} h` : `il y a ${hours} h`;
  }

  if (abs < 7 * 24 * 3600) {
    const days = Math.max(1, Math.round(abs / (24 * 3600)));
    return future ? `dans ${days} j` : `il y a ${days} j`;
  }

  const label = new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'short',
  }).format(new Date(target));
  return `le ${label}`;
}
