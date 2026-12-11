/**
 * Tableau de chronometrage : rang, temps, ecart, tirs et ski.
 *
 * Le classement complet peut compter plus de cent lignes. On en montre dix par
 * groupe (classes / encore en course) avec un compteur explicite et un bouton
 * pour afficher la suite : l'ecran ne laisse jamais croire que le top 10 est
 * le classement entier.
 */
import { useMemo, useState } from 'react';
import type { AthleteState, RaceState } from '../../data/types';
import { formatRaceTime } from '../../lib/time';
import { stageLabel } from '../format';
import { ShotPips } from '../components/common';
import { gapLabel, phaseLabel, skiTime, sortAthletes } from './athletes';

const TOP_ROWS = 10;

/** Valeur absente du flux : un libelle court et explicite, jamais un tiret. */
function Missing({ label }: { label: string }) {
  return (
    <span className="muted" title={label}>
      nc
    </span>
  );
}

function leaderOf(rows: AthleteState[]): AthleteState | null {
  const first = rows.find((athlete) => athlete.rank === 1);
  if (first) return first;
  const times = rows
    .map((athlete) => athlete.totalTime)
    .filter((value): value is number => value !== null && Number.isFinite(value));
  if (times.length === 0) return null;
  const best = Math.min(...times);
  return rows.find((athlete) => athlete.totalTime !== null && Math.abs(athlete.totalTime - best) < 0.05) ?? null;
}

function gapOf(athlete: AthleteState, leader: AthleteState | null): number | null {
  if (athlete.behind !== null && Number.isFinite(athlete.behind)) return athlete.behind;
  if (
    leader &&
    athlete.totalTime !== null &&
    leader.totalTime !== null &&
    Number.isFinite(athlete.totalTime) &&
    Number.isFinite(leader.totalTime)
  ) {
    return Math.max(0, athlete.totalTime - leader.totalTime);
  }
  return null;
}

export function TimingTable({
  athletes,
  stages,
  pattern,
  penaltySeconds,
  selectedId,
  onSelect,
  onHover,
  state,
}: {
  athletes: AthleteState[];
  stages: number;
  pattern: string;
  penaltySeconds: number;
  selectedId: string | null;
  onSelect: (ibuId: string) => void;
  onHover: (ibuId: string | null) => void;
  state: RaceState;
}) {
  const [expanded, setExpanded] = useState(false);
  const rows = useMemo(() => sortAthletes(athletes), [athletes]);
  const stageCount = Math.max(1, stages || 2);

  const ranked = rows.filter((athlete) => athlete.rank !== null);
  const unranked = rows.filter((athlete) => athlete.rank === null);
  // Un athlete sans rang mais parti est encore en course (ou abandon) : il
  // doit rester visible, ne serait-ce que pour son etat.
  const racing = unranked.filter((athlete) => athlete.phase !== 'waiting');
  const waiting = unranked.filter((athlete) => athlete.phase === 'waiting');

  const leader = leaderOf(ranked);
  const showSki = rows.some((athlete) => skiTime(athlete, penaltySeconds) !== null);

  const rankedVisible = expanded ? ranked : ranked.slice(0, TOP_ROWS);
  const racingVisible = expanded ? racing : racing.slice(0, TOP_ROWS);
  const hidden = ranked.length + racing.length - rankedVisible.length - racingVisible.length;
  // Le bouton doit rester visible apres expansion, sinon on ne peut plus
  // revenir au top 10.
  const canExpand = ranked.length > TOP_ROWS || racing.length > TOP_ROWS;

  // Sept ou huit colonnes de donnees, plus la colonne de suivi.
  const colCount = (showSki ? 8 : 7) + 1;

  return (
    <section className="panel panel--table" aria-labelledby="timing-title">
      <div className="panel__head">
        <div>
          <h2 id="timing-title">Chronométrage</h2>
          <p className="panel__hint">
            Temps, écarts et tirs par pas de tir
            {racing.length > 0 ? ' · positions estimées' : ''}
          </p>
        </div>
        <p className="panel__count tnum">
          {ranked.length} classé{ranked.length > 1 ? 's' : ''}
          {racing.length > 0 ? ` · ${racing.length} en course` : ''}
          {waiting.length > 0 ? ` · ${waiting.length} au départ` : ''}
        </p>
      </div>

      {rows.length === 0 ? (
        <p className="panel__empty">
          {state === 'upcoming'
            ? "Aucun athlète publié pour l'instant : la liste de départ n'est pas encore disponible."
            : state === 'finished'
              ? 'Aucun résultat publié pour cette course.'
              : "Aucun athlète classé pour le moment. Le chronométrage arrive dès le premier départ."}
        </p>
      ) : (
        <div className="table-scroll">
          <table className="timing timing--live">
            <caption className="sr-only">
              {state === 'finished' ? 'Classement final' : 'Classement en direct'} de la course,{' '}
              {ranked.length} athlètes classés
              {racing.length > 0 ? `, ${racing.length} encore en course` : ''}
            </caption>
            <thead>
              <tr>
                <th scope="col" className="col-rank">
                  Rang
                </th>
                <th scope="col" className="col-bib">
                  Dossard
                </th>
                <th scope="col" className="col-name">
                  Athlète
                </th>
                <th scope="col" className="col-nat">
                  Nat.
                </th>
                <th scope="col" className="col-shoot" aria-label="Tirs : couché (C) et debout (D)">
                  <abbr title="C = tir couché, D = tir debout">Tirs</abbr>
                </th>
                <th scope="col" className="col-time">
                  Temps
                </th>
                <th scope="col" className="col-gap">
                  Écart
                </th>
                {showSki ? (
                  <th scope="col" className="col-ski">
                    Ski
                  </th>
                ) : null}
                <th scope="col" className="col-follow">
                  Suivi
                </th>
              </tr>
            </thead>
            <tbody>
              {rankedVisible.map((athlete) => (
                <TimingRow
                  key={athlete.ibuId}
                  athlete={athlete}
                  leader={leader}
                  stageCount={stageCount}
                  pattern={pattern}
                  penaltySeconds={penaltySeconds}
                  selected={athlete.ibuId === selectedId}
                  showSki={showSki}
                  onSelect={onSelect}
                  onHover={onHover}
                />
              ))}

              {racingVisible.length > 0 ? (
                <tr className="timing__divider">
                  <th scope="rowgroup" colSpan={colCount}>
                    En course ou non classés ({racing.length})
                  </th>
                </tr>
              ) : null}

              {racingVisible.map((athlete) => (
                <TimingRow
                  key={athlete.ibuId}
                  athlete={athlete}
                  leader={leader}
                  stageCount={stageCount}
                  pattern={pattern}
                  penaltySeconds={penaltySeconds}
                  selected={athlete.ibuId === selectedId}
                  showSki={showSki}
                  onSelect={onSelect}
                  onHover={onHover}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {canExpand ? (
        <div className="timing__more">
          <button
            type="button"
            className="button button--ghost button--small"
            aria-expanded={expanded}
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? 'Réduire au top 10' : `Afficher la suite (${hidden})`}
          </button>
          <span className="timing__more-note tnum">
            {expanded
              ? 'Classement complet'
              : `${rankedVisible.length + racingVisible.length} sur ${ranked.length + racing.length}`}
          </span>
        </div>
      ) : null}

      {waiting.length > 0 ? (
        <p className="timing__foot">
          {waiting.length} athlète{waiting.length > 1 ? 's' : ''} au départ, sans temps ni tir
          publié{waiting.length > 1 ? 's' : ''}.
        </p>
      ) : null}
    </section>
  );
}

function TimingRow({
  athlete,
  leader,
  stageCount,
  pattern,
  penaltySeconds,
  selected,
  showSki,
  onSelect,
  onHover,
}: {
  athlete: AthleteState;
  leader: AthleteState | null;
  stageCount: number;
  pattern: string;
  penaltySeconds: number;
  selected: boolean;
  showSki: boolean;
  onSelect: (ibuId: string) => void;
  onHover: (ibuId: string | null) => void;
}) {
  const isLeader = leader !== null && leader.ibuId === athlete.ibuId;
  const gap = gapOf(athlete, leader);
  const ski = skiTime(athlete, penaltySeconds);
  const estimated = athlete.phase === 'shooting';

  return (
    <tr
      className={selected ? 'is-selected' : undefined}
      aria-current={selected ? 'true' : undefined}
      onMouseEnter={() => onHover(athlete.ibuId)}
      onMouseLeave={() => onHover(null)}
      onClick={() => onSelect(athlete.ibuId)}
    >
      <td className="cell-rank tnum">
        {athlete.rank !== null ? (
          <span className={athlete.rank === 1 ? 'rank rank--first' : 'rank'}>{athlete.rank}</span>
        ) : (
          <span className="rank rank--none" title="Non classé">
            nc
          </span>
        )}
      </td>
      <td className="cell-bib tnum">
        {athlete.bib !== null ? <span className="bib">{athlete.bib}</span> : <Missing label="Dossard non publié" />}
      </td>
      <td className="cell-name">
        <button
          type="button"
          className="athlete-button"
          aria-pressed={selected}
          aria-label={`Suivre ${athlete.name}`}
          title={athlete.name}
          onClick={(event) => {
            event.stopPropagation();
            onSelect(athlete.ibuId);
          }}
          onFocus={() => onHover(athlete.ibuId)}
          onBlur={() => onHover(null)}
        >
          <span className="athlete-button__name athlete-button__name--long">{athlete.name}</span>
          <span className="athlete-button__name athlete-button__name--short">
            {athlete.shortName || athlete.name}
          </span>
          <span className={`athlete-button__phase phase--${athlete.phase}`}>
            {phaseLabel(athlete)}
            {estimated ? (
              <span className="phase-est" title="Position estimée d'après le chrono">
                est.
              </span>
            ) : null}
            {athlete.misses > 0 ? (
              <span className="athlete-button__misses">
                {athlete.misses} manquée{athlete.misses > 1 ? 's' : ''}
              </span>
            ) : null}
          </span>
        </button>
      </td>
      <td className="cell-nat">
        <span className="nat-code" title={athlete.nat}>
          {athlete.nat}
        </span>
      </td>
      <td className="cell-shoot">
        <span className="shoot-groups shoot-groups--live">
          {Array.from({ length: stageCount }, (_, stage) => {
            const shooting = athlete.shooting.find((item) => item.stage === stage);
            const stageMisses = shooting ? shooting.shots.filter((hit) => !hit).length : 0;
            const letter = pattern[stage]?.toUpperCase();
            const position = letter === 'P' ? 'prone' : letter === 'S' ? 'standing' : 'free';
            const previous = stage > 0 ? pattern[stage - 1]?.toUpperCase() : undefined;
            // Separateur net entre le bloc couche et le bloc debout.
            const switchPosition = previous !== undefined && previous !== letter && position !== 'free';
            const letterShown = position === 'prone' ? 'C' : position === 'standing' ? 'D' : stage + 1;
            return (
              <span
                key={stage}
                className={`shoot-group shoot-group--${position}${
                  switchPosition ? ' shoot-group--switch' : ''
                }`}
                title={stageLabel(stage, pattern)}
              >
                <span className="shoot-group__pos" aria-hidden="true">
                  {letterShown}
                </span>
                <ShotPips shots={shooting?.shots} size="sm" />
                <span
                  className={`shoot-group__miss tnum${stageMisses > 0 ? ' is-miss' : ''}`}
                  aria-label={`${stageMisses} cible${stageMisses > 1 ? 's' : ''} manquée${stageMisses > 1 ? 's' : ''}`}
                >
                  {stageMisses > 0 ? `+${stageMisses}` : ''}
                </span>
              </span>
            );
          })}
        </span>
      </td>
      <td className="cell-time tnum">
        {athlete.totalTime !== null ? (
          formatRaceTime(athlete.totalTime)
        ) : (
          <Missing label="Temps non publié" />
        )}
        {athlete.phase === 'shooting' ? (
          <span
            className="cell-time__pulse"
            title="Position au pas de tir estimée d'après le chrono"
            aria-hidden="true"
          />
        ) : null}
      </td>
      <td className="cell-gap tnum">
        {isLeader ? (
          <span className="gap gap--lead">leader</span>
        ) : (
          <span className="gap">{gapLabel(gap) || <Missing label="Écart non publié" />}</span>
        )}
      </td>
      {showSki ? (
        <td className="cell-ski tnum" title="Temps total moins les pénalités chronométrées">
          {ski !== null ? formatRaceTime(ski) : <Missing label="Temps de ski non publié" />}
        </td>
      ) : null}
      <td className="cell-follow">
        <button
          type="button"
          className={`follow-button${selected ? ' is-active' : ''}`}
          aria-pressed={selected}
          aria-label={
            selected ? `Ne plus suivre ${athlete.name}` : `Suivre ${athlete.name}`
          }
          title={selected ? "Quitter le suivi" : "Suivre cet athlète"}
          onClick={(event) => {
            event.stopPropagation();
            onSelect(athlete.ibuId);
          }}
          onFocus={() => onHover(athlete.ibuId)}
          onBlur={() => onHover(null)}
        >
          {selected ? 'Suivi' : 'Suivre'}
        </button>
      </td>
    </tr>
  );
}
