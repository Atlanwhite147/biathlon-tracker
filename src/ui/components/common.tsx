/** Briques d'interface partagees : pastilles, drapeaux, etats, compte a rebours. */
import { useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type { RaceState } from '../../data/types';
import { STATE_LABELS, flagEmoji, levelGroup, levelLabel, pad2, durationParts, formatDateTimeLong } from '../format';
import { absoluteUrlFor } from '../router';
import { useNow } from '../hooks';

/* ------------------------------------------------------------------ */
/* Statut                                                              */
/* ------------------------------------------------------------------ */

export function StatusPill({ state, label }: { state: RaceState; label?: string }) {
  return (
    <span className={`status status--${state}`}>
      <span className="status__dot" aria-hidden="true" />
      {label ?? STATE_LABELS[state]}
    </span>
  );
}

/** Point rouge pulsant, purement decoratif. */
export function LiveDot() {
  return <span className="live-dot" aria-hidden="true" />;
}

/* ------------------------------------------------------------------ */
/* Niveaux, pays                                                       */
/* ------------------------------------------------------------------ */

export function LevelTag({ level }: { level: number }) {
  const group = levelGroup(level);
  return <span className={`level level--${group}`}>{levelLabel(level)}</span>;
}

export function NationTag({
  nat,
  name,
  showName = false,
}: {
  nat: string | null | undefined;
  name?: string | null;
  showName?: boolean;
}) {
  const flag = flagEmoji(nat);
  const code = nat ? nat.toUpperCase() : '—';
  const label = name ?? code;
  return (
    <span className="nation" title={label}>
      {flag ? (
        <span className="nation__flag" aria-hidden="true">
          {flag}
        </span>
      ) : null}
      {showName ? (
        <span className="nation__name">{label}</span>
      ) : (
        <span className="nation__code">{code}</span>
      )}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Tirs                                                                */
/* ------------------------------------------------------------------ */

export function ShotPips({
  shots,
  size = 'md',
  showLabel = false,
}: {
  shots: readonly boolean[] | null | undefined;
  size?: 'sm' | 'md';
  showLabel?: boolean;
}) {
  if (!shots || shots.length === 0) {
    return (
      <span className={`pips pips--${size} pips--idle`} aria-label="Aucun tir enregistré">
        {[0, 1, 2, 3, 4].map((index) => (
          <span key={index} className="pip pip--pending" aria-hidden="true" />
        ))}
      </span>
    );
  }
  const total = Math.max(5, shots.length);
  const hits = shots.filter(Boolean).length;
  const misses = shots.length - hits;
  const label =
    misses === 0
      ? `${hits} cible${hits > 1 ? 's' : ''} touchée${hits > 1 ? 's' : ''}`
      : `${misses} cible${misses > 1 ? 's' : ''} manquée${misses > 1 ? 's' : ''}`;
  return (
    <span className="pips-wrap">
      <span className={`pips pips--${size}`} role="img" aria-label={label}>
        {Array.from({ length: total }, (_, index) => {
          const shot = shots[index];
          const cls = shot === undefined ? 'pip--pending' : shot ? 'pip--hit' : 'pip--miss';
          return <span key={index} className={`pip ${cls}`} aria-hidden="true" />;
        })}
      </span>
      {showLabel && misses > 0 ? (
        <span className="pips__misses" aria-hidden="true">
          +{misses}
        </span>
      ) : null}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Compte a rebours                                                    */
/* ------------------------------------------------------------------ */

export function Countdown({
  target,
  now,
  variant = 'block',
}: {
  target: number;
  now: number;
  variant?: 'block' | 'inline';
}) {
  const remaining = Math.max(0, target - now);
  const { days, hours, minutes, seconds } = durationParts(remaining);
  const staticLabel = `Départ ${formatDateTimeLong(new Date(target).toISOString())}`;

  if (variant === 'inline') {
    return (
      <span className="countdown-inline tnum" title={staticLabel}>
        {days > 0 ? `${days} j ` : ''}
        {pad2(hours)}:{pad2(minutes)}:{pad2(seconds)}
      </span>
    );
  }

  return (
    <div className="countdown" title={staticLabel}>
      {days > 0 ? (
        <span className="countdown__cell">
          <span className="countdown__value tnum">{days}</span>
          <span className="countdown__unit">jours</span>
        </span>
      ) : null}
      <span className="countdown__cell">
        <span className="countdown__value tnum">{pad2(hours)}</span>
        <span className="countdown__unit">heures</span>
      </span>
      <span className="countdown__cell">
        <span className="countdown__value tnum">{pad2(minutes)}</span>
        <span className="countdown__unit">min</span>
      </span>
      <span className="countdown__cell">
        <span className="countdown__value tnum">{pad2(seconds)}</span>
        <span className="countdown__unit">sec</span>
      </span>
      <span className="sr-only">{staticLabel}</span>
    </div>
  );
}

/** Compte a rebours autonome : seul ce bloc se rafraichit chaque seconde. */
export function LiveCountdown({ target }: { target: number }) {
  const now = useNow(1000);
  return <Countdown target={target} now={now} />;
}

/* ------------------------------------------------------------------ */
/* Etats vides / erreurs                                               */
/* ------------------------------------------------------------------ */

export function RingMark({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 48 48"
      role="presentation"
      aria-hidden="true"
      fill="none"
    >
      <circle cx="24" cy="24" r="19" stroke="currentColor" strokeWidth="1.4" opacity="0.45" />
      <circle cx="24" cy="24" r="11" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="24" cy="24" r="3.2" fill="currentColor" />
      <path d="M24 1.5v7M24 39.5v7M1.5 24h7M39.5 24h7" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

export function EmptyState({
  title,
  children,
  tone = 'neutral',
}: {
  title: string;
  children?: ReactNode;
  tone?: 'neutral' | 'warn';
}) {
  return (
    <div className={`empty empty--${tone}`} role="status">
      <RingMark className="empty__mark" />
      <p className="empty__title">{title}</p>
      {children ? <div className="empty__body">{children}</div> : null}
    </div>
  );
}

export function ErrorCard({
  title,
  message,
  onRetry,
  children,
}: {
  title: string;
  message?: string | null;
  onRetry?: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="error-card" role="alert">
      <div className="error-card__head">
        <span className="error-card__icon" aria-hidden="true">
          !
        </span>
        <p className="error-card__title">{title}</p>
      </div>
      {message ? <p className="error-card__message">{message}</p> : null}
      {children}
      {onRetry ? (
        <button type="button" className="button button--primary" onClick={onRetry}>
          Réessayer
        </button>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Partage                                                             */
/* ------------------------------------------------------------------ */

export function ShareButton({ path, label = 'Copier le lien' }: { path: string; label?: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'error'>('idle');

  async function copy() {
    const url = absoluteUrlFor(path);
    try {
      await navigator.clipboard.writeText(url);
      setState('copied');
      window.setTimeout(() => setState('idle'), 2400);
    } catch {
      setState('error');
    }
  }

  return (
    <span className="share">
      <button type="button" className="button button--ghost button--small" onClick={copy}>
        {label}
      </button>
      <span className="share__status" aria-live="polite">
        {state === 'copied' ? 'Lien copié' : null}
        {state === 'error' ? (
          <span className="share__fallback">
            Copie impossible — <code>{absoluteUrlFor(path)}</code>
          </span>
        ) : null}
      </span>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Divers                                                              */
/* ------------------------------------------------------------------ */

export function Skeleton({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div className={`skeleton ${className ?? ''}`} aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => (
        <span key={index} className="skeleton__row" style={{ '--row': index } as CSSProperties} />
      ))}
    </div>
  );
}
