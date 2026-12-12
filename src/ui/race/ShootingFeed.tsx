/**
 * Panneau "Tirs" : passages au pas de tir, groupes par pas de tir.
 *
 * Ce panneau classe les series par pas de tir, du plus recent au plus ancien.
 * Quand la session live siwidata est branchee, les balles sont horodees : le
 * fil du direct (LiveTicker) donne alors la chronologie fine, sans rien
 * reconstituer ici.
 */
import { useMemo } from 'react';
import type { AthleteState, RaceState } from '../../data/types';
import { stageLabel, positionWord } from '../format';
import { ShotPips } from '../components/common';
import { useFreshKeys } from '../hooks';

interface ShotEntry {
  key: string;
  athlete: AthleteState;
  stage: number;
  shots: boolean[];
}

interface ShotGroup {
  stage: number;
  entries: ShotEntry[];
  balls: number;
  misses: number;
}

const MAX_PER_STAGE = 12;

/** Sanction d'un pas de tir : tours de penalite ou minutes ajoutees. */
function penaltyText(misses: number, penaltySeconds: number): string {
  if (misses <= 0) return '';
  if (penaltySeconds > 0) {
    const seconds = misses * penaltySeconds;
    if (seconds >= 60 && seconds % 60 === 0) return `+${seconds / 60} min`;
    return `+${seconds} s`;
  }
  return `${misses} tour${misses > 1 ? 's' : ''} de pénalité`;
}

export function ShootingFeed({
  athletes,
  pattern,
  live,
  state,
  penaltySeconds,
  selectedId,
  onSelect,
  startList = false,
  updatedAt,
  timestamped = false,
}: {
  athletes: AthleteState[];
  pattern: string;
  live: boolean;
  state: RaceState;
  penaltySeconds: number;
  selectedId: string | null;
  onSelect: (ibuId: string) => void;
  /** l'IBU sert encore la liste de depart : aucun tir n'est publiable */
  startList?: boolean;
  /** horodatage du dernier pointage, pour montrer que le flux est vivant */
  updatedAt?: string | null;
  /** vrai quand les tirs viennent de la session live, avec horodatages reels */
  timestamped?: boolean;
}) {
  const groups = useMemo<ShotGroup[]>(() => {
    const byStage = new Map<number, ShotEntry[]>();
    for (const athlete of athletes) {
      for (const shooting of athlete.shooting) {
        if (shooting.shots.length === 0) continue;
        const entry: ShotEntry = {
          key: `${athlete.ibuId}:${shooting.stage}:${shooting.shots.length}`,
          athlete,
          stage: shooting.stage,
          shots: shooting.shots,
        };
        const list = byStage.get(shooting.stage);
        if (list) list.push(entry);
        else byStage.set(shooting.stage, [entry]);
      }
    }
    return [...byStage.entries()]
      .map(([stage, entries]) => {
        const sorted = [...entries].sort((a, b) => {
          const ra = a.athlete.rank ?? 999;
          const rb = b.athlete.rank ?? 999;
          if (ra !== rb) return ra - rb;
          return a.athlete.name.localeCompare(b.athlete.name, 'fr');
        });
        return {
          stage,
          entries: sorted,
          balls: entries.reduce((total, entry) => total + entry.shots.length, 0),
          misses: entries.reduce(
            (total, entry) => total + entry.shots.filter((hit) => !hit).length,
            0,
          ),
        };
      })
      .sort((a, b) => b.stage - a.stage);
  }, [athletes]);

  const keys = useMemo(() => groups.flatMap((group) => group.entries.map((e) => e.key)), [groups]);
  const fresh = useFreshKeys(keys);
  const latestKey = keys.find((key) => fresh.has(key)) ?? null;
  const totalBalls = groups.reduce((total, group) => total + group.balls, 0);
  const totalMisses = groups.reduce((total, group) => total + group.misses, 0);

  const title = live ? 'Tirs en direct' : state === 'finished' ? 'Tirs de la course' : 'Tirs';
  const hint = live
    ? timestamped
      ? 'Balle par balle horodatée · session live de l’IBU'
      : startList
        ? 'Pointage IBU toutes les 10 s · en attente des premiers tirs'
        : 'Derniers passages au pas de tir, cible par cible'
    : 'Passages au pas de tir, cible par cible';
  const stamp = updatedAt ? new Date(updatedAt) : null;
  const stampLabel =
    stamp && Number.isFinite(stamp.getTime())
      ? stamp.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      : null;

  return (
    <section className="panel panel--feed" aria-labelledby="feed-title">
      <div className="panel__head">
        <div>
          <h2 id="feed-title">{title}</h2>
          <p className="panel__hint">{hint}</p>
        </div>
        <p className="panel__count tnum">
          {totalBalls} balle{totalBalls > 1 ? 's' : ''} publiée{totalBalls > 1 ? 's' : ''}
          {totalMisses > 0 ? ` · ${totalMisses} manquée${totalMisses > 1 ? 's' : ''}` : ''}
          {live ? <span className="panel__live" aria-label="Flux en direct" /> : null}
        </p>
      </div>

      {live && startList && groups.length === 0 ? (
        <div className="panel__empty panel__empty--explain">
          <strong>Course en cours : liste de départ seule.</strong>
          <p>
            La session live n'a pas encore transmis de balle. Le panneau se remplira au premier
            passage au pas de tir, avec les cinq cibles de chaque série et leur horodatage réel.
            Aucune cadence de tir n'est inventée.
          </p>
          <p className="panel__poll">
            Actualisation automatique toutes les 10 s
            {stampLabel ? ` · dernier pointage ${stampLabel}` : ''}
          </p>
        </div>
      ) : groups.length === 0 ? (
        <p className="panel__empty">
          {state === 'upcoming'
            ? "Aucun tir pour l'instant : la course n'a pas commencé."
            : state === 'finished'
              ? 'Aucun tir publié pour cette course.'
              : "Aucun tir enregistré pour l'instant. Les cibles apparaissent dès le premier passage au pas de tir."}
        </p>
      ) : (
        <div className="feed">
          {groups.map((group) => {
            const visible = group.entries.slice(0, MAX_PER_STAGE);
            const letter = pattern[group.stage]?.toUpperCase();
            const position = letter === 'P' ? 'prone' : letter === 'S' ? 'standing' : 'free';
            return (
              <section className={`feed__group feed__group--${position}`} key={group.stage}>
                <div className="feed__group-head">
                  <h3 className="feed__group-title" title={positionWord(letter)}>
                    {stageLabel(group.stage, pattern)}
                  </h3>
                  <span className="feed__group-count tnum">
                    {group.entries.length} athlète{group.entries.length > 1 ? 's' : ''} ·{' '}
                    {group.misses > 0
                      ? `${group.misses} manquée${group.misses > 1 ? 's' : ''}`
                      : 'sans faute'}
                  </span>
                </div>
                <ul className="feed__list">
                  {visible.map((entry) => {
                    const misses = entry.shots.filter((hit) => !hit).length;
                    const isNew = fresh.has(entry.key);
                    const isLatest = entry.key === latestKey;
                    const selected = entry.athlete.ibuId === selectedId;
                    return (
                      <li
                        key={entry.key}
                        className={[
                          'feed__row',
                          'feed__row--selectable',
                          selected ? 'is-selected' : '',
                          isNew ? 'feed__row--new' : '',
                          isLatest ? 'feed__row--flash' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                      >
                        <button
                          type="button"
                          className="feed__hit"
                          aria-pressed={selected}
                          title={`Suivre ${entry.athlete.name}`}
                          onClick={() => onSelect(entry.athlete.ibuId)}
                        >
                          <span className="feed__rank tnum" title={entry.athlete.rank === null ? 'Non classé' : undefined}>
                            {entry.athlete.rank ?? 'nc'}
                          </span>
                          <span className="feed__name">
                            {entry.athlete.bib !== null ? (
                              <span className="feed__bib tnum">{entry.athlete.bib}</span>
                            ) : null}
                            {entry.athlete.name}
                            <span className="feed__nat">{entry.athlete.nat}</span>
                            {isNew ? <span className="sr-only">Nouveau tir</span> : null}
                          </span>
                          <ShotPips shots={entry.shots} size="sm" />
                          <span className={`feed__misses tnum${misses > 0 ? ' is-miss' : ''}`}>
                            {misses > 0 ? `+${misses}` : '0'}
                          </span>
                          {misses > 0 ? (
                            <span className="feed__pen tnum">
                              {penaltyText(misses, penaltySeconds)}
                            </span>
                          ) : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {group.entries.length > MAX_PER_STAGE ? (
                  <p className="feed__more">
                    + {group.entries.length - MAX_PER_STAGE} autres athlètes à ce pas de tir
                  </p>
                ) : null}
              </section>
            );
          })}
        </div>
      )}
      <p className="feed__note">
        {timestamped
          ? 'Les balles sont horodatées par la session IBU : le fil du direct détaille leur chronologie réelle.'
          : "Les passages sont regroupés par pas de tir : aucune chronologie fine n'est inventée."}
      </p>
    </section>
  );
}
