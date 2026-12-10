/** Panneau "Tirs en direct" : derniers tirs recus, groupes par pas de tir. */
import { useMemo } from 'react';
import type { AthleteState } from '../../data/types';
import { stageLabel } from '../format';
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
  shotsDone: number;
  capacity: number;
}

const MAX_PER_STAGE = 12;

export function ShootingFeed({
  athletes,
  pattern,
  live,
}: {
  athletes: AthleteState[];
  pattern: string;
  live: boolean;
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
          shotsDone: entries.reduce((total, entry) => total + entry.shots.length, 0),
          capacity: entries.length * 5,
        };
      })
      .sort((a, b) => b.stage - a.stage);
  }, [athletes]);

  const keys = useMemo(() => groups.flatMap((group) => group.entries.map((e) => e.key)), [groups]);
  const fresh = useFreshKeys(keys);
  const latestKey = keys.find((key) => fresh.has(key)) ?? null;
  const totalShots = groups.reduce((total, group) => total + group.shotsDone, 0);

  return (
    <section className="panel panel--feed" aria-labelledby="feed-title">
      <div className="panel__head">
        <div>
          <h2 id="feed-title">Tirs en direct</h2>
          <p className="panel__hint">Derniers passages au pas de tir, cible par cible</p>
        </div>
        <p className="panel__count tnum">
          {totalShots} balle{totalShots > 1 ? 's' : ''} tirée{totalShots > 1 ? 's' : ''}
          {live ? <span className="panel__live" aria-label="Flux en direct" /> : null}
        </p>
      </div>

      {groups.length === 0 ? (
        <p className="panel__empty">
          Aucun tir enregistré pour l'instant. Les cibles apparaissent dès la première balle.
        </p>
      ) : (
        <div className="feed">
          {groups.map((group) => {
            const ratio = group.capacity > 0 ? Math.min(1, group.shotsDone / group.capacity) : 0;
            const visible = group.entries.slice(0, MAX_PER_STAGE);
            return (
              <section className="feed__group" key={group.stage}>
                <div className="feed__group-head">
                  <h3 className="feed__group-title">{stageLabel(group.stage, pattern)}</h3>
                  <span className="feed__group-count tnum">
                    {group.entries.length} athlète{group.entries.length > 1 ? 's' : ''}
                  </span>
                </div>
                <div
                  className="feed__bar"
                  role="img"
                  aria-label={`${Math.round(ratio * 100)} % des balles de ce pas de tir`}
                >
                  <span className="feed__bar-fill" style={{ width: `${Math.round(ratio * 100)}%` }} />
                </div>
                <ul className="feed__list">
                  {visible.map((entry) => {
                    const misses = entry.shots.filter((shot) => !shot).length;
                    const isNew = fresh.has(entry.key);
                    const isLatest = entry.key === latestKey;
                    return (
                      <li
                        key={entry.key}
                        className={[
                          'feed__row',
                          isNew ? 'feed__row--new' : '',
                          isLatest ? 'feed__row--flash' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                      >
                        <span className="feed__rank tnum">{entry.athlete.rank ?? '—'}</span>
                        <span className="feed__name">
                          {entry.athlete.name}
                          <span className="feed__nat">{entry.athlete.nat}</span>
                          {isNew ? <span className="sr-only">Nouveau tir</span> : null}
                        </span>
                        <ShotPips shots={entry.shots} size="sm" />
                        <span className={`feed__misses tnum${misses > 0 ? ' is-miss' : ''}`}>
                          {misses > 0 ? `+${misses}` : '0'}
                        </span>
                        {entry.athlete.shootingStage === entry.stage &&
                        entry.athlete.phase === 'shooting' ? (
                          <span className="feed__now">au tir</span>
                        ) : null}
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
    </section>
  );
}
