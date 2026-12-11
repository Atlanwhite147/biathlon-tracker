/**
 * Tirs de l'athlete suivi : cinq pastilles par pas de tir, vert touche,
 * rouge manque. L'etat vient de l'image de replay (pas d'invention) : les
 * balles d'un pas de tir ne se devoilent qu'a la sortie du stand.
 *
 * Sans athlete choisi, la carte montre celui qui tire a cet instant : ce sont
 * de vraies donnees, et le bouton « Suivre » permet de le garder a l'ecran.
 */
import type { AthleteShooting, AthleteState } from '../../data/types';

interface StageGroup {
  key: 'prone' | 'standing' | 'unknown';
  title: string;
  stages: number[];
}

const GROUP_TITLES: Record<StageGroup['key'], string> = {
  prone: 'Couché',
  standing: 'Debout',
  unknown: 'Position non communiquée',
};

function positionOf(stage: AthleteShooting | undefined, pattern: string, index: number): boolean | null {
  if (stage) return stage.prone;
  const letter = pattern[index]?.toUpperCase();
  if (letter === 'P') return true;
  if (letter === 'S') return false;
  return null;
}

export function ReplayShootingCard({
  athlete,
  frameAthlete,
  pattern,
  stages,
  followed = false,
  onFollow,
}: {
  athlete: AthleteState | null;
  frameAthlete: AthleteState | null;
  pattern: string;
  stages: number;
  followed?: boolean;
  onFollow?: () => void;
}) {
  if (!athlete) {
    return (
      <section className="replay-shooting" aria-labelledby="replay-shooting-title">
        <div className="replay-card-head">
          <div>
            <h3 id="replay-shooting-title" className="replay-card-title">
              Tirs
            </h3>
            <p className="replay-card-hint">Couché puis debout, cible par cible</p>
          </div>
        </div>
        <p className="replay-empty">
          Touchez une ligne du classement pour suivre un athlète.
        </p>
      </section>
    );
  }

  const declared = athlete.shooting ?? [];
  const byStage = new Map(declared.map((stage) => [stage.stage, stage]));
  const count = Math.max(stages || 0, declared.length, pattern.length, 2);
  const completed = frameAthlete ? frameAthlete.shooting.length : 0;
  const currentStage =
    frameAthlete && frameAthlete.phase === 'shooting' ? frameAthlete.shootingStage : null;

  const legs = athlete.legs ?? [];
  const relay = legs.length > 0;
  const legIndex = relay
    ? Math.min(legs.length, Math.floor(completed / Math.max(1, stages / legs.length)) + 1)
    : 0;
  const legName = relay ? legs[legIndex - 1]?.name ?? '' : '';

  const groups: StageGroup[] = [
    { key: 'prone', title: GROUP_TITLES.prone, stages: [] },
    { key: 'standing', title: GROUP_TITLES.standing, stages: [] },
    { key: 'unknown', title: GROUP_TITLES.unknown, stages: [] },
  ];

  for (let index = 0; index < count; index += 1) {
    const position = positionOf(byStage.get(index), pattern, index);
    if (position === true) groups[0].stages.push(index);
    else if (position === false) groups[1].stages.push(index);
    else groups[2].stages.push(index);
  }

  const visibleGroups = groups.filter((group) => group.stages.length > 0);

  return (
    <section className="replay-shooting" aria-labelledby="replay-shooting-title">
      <div className="replay-card-head">
        <div>
          <h3 id="replay-shooting-title" className="replay-card-title">
            Tirs
          </h3>
          <p className="replay-card-hint">
            {relay && legName
              ? `Relais ${legIndex}/${legs.length} · ${legName}`
              : 'Couché puis debout, cible par cible'}
          </p>
        </div>
        {followed ? (
          <span className="replay-card-tag">{athlete.name}</span>
        ) : (
          <button type="button" className="replay-card-follow" onClick={onFollow}>
            Suivre
          </button>
        )}
      </div>

      <div className="replay-shoot-groups">
        {visibleGroups.map((group) => (
          <div className={`replay-shoot-group replay-shoot-group--${group.key}`} key={group.key}>
            <p className="replay-shoot-group__title">{group.title}</p>

            {group.stages.map((index) => {
              const stage = byStage.get(index);
              const done = index < completed;
              const current = currentStage === index;
              const known = stage !== undefined;
              const shots = done && known ? stage.shots : [];
              const capacity = Math.max(5, shots.length);
              const hits = shots.filter(Boolean).length;
              const misses = shots.length - hits;

              let result: string;
              if (done && known) {
                result = `${hits}/${shots.length}`;
                if (misses > 0) result += ` · ${misses} manquée${misses > 1 ? 's' : ''}`;
              } else if (done) {
                result = 'n/d';
              } else if (current) {
                result = 'Au tir';
              } else if (frameAthlete) {
                result = 'À venir';
              } else {
                result = 'Indisponible';
              }

              const aria =
                done && known
                  ? `${group.title}, tir ${index + 1} : ${hits} cible${
                      hits > 1 ? 's' : ''
                    } touchée${hits > 1 ? 's' : ''}, ${misses} manquée${misses > 1 ? 's' : ''}`
                  : `${group.title}, tir ${index + 1} : ${result.toLowerCase()}`;

              return (
                <div
                  className={`replay-shoot-row${done ? ' is-done' : ''}${
                    current ? ' is-current' : ''
                  }`}
                  key={`${group.key}-${index}`}
                >
                  <span className="replay-shoot-row__label">Tir {index + 1}</span>
                  <span className="replay-shots" role="img" aria-label={aria}>
                    {Array.from({ length: capacity }, (_, shotIndex) => {
                      const shot = done ? shots[shotIndex] : undefined;
                      const state = shot === undefined ? 'pending' : shot ? 'hit' : 'miss';
                      return (
                        <span
                          key={shotIndex}
                          className={`replay-shot replay-shot--${state}`}
                          aria-hidden="true"
                        />
                      );
                    })}
                  </span>
                  <span
                    className={`replay-shoot-row__result tnum${
                      done && misses > 0 ? ' is-miss' : ''
                    }${current ? ' is-current' : ''}`}
                  >
                    {result}
                  </span>
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <p className="replay-card-note">
        {frameAthlete
          ? "Les balles d'un pas de tir apparaissent à la sortie du stand."
          : "L'état des tirs n'est pas fourni à cet instant par le mode faits réels."}
      </p>
    </section>
  );
}
