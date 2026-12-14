/**
 * Panneau replie « Statistiques de la course ».
 *
 * Chaque chiffre porte son denominateur ou sa formule ; une valeur absente
 * affiche « non publie », jamais 0. Le panneau reste replie par defaut pour
 * ne pas ajouter un bloc saillant de plus a l'ecran de course.
 */
import { useMemo } from 'react';
import type { AthleteState } from '../../data/types';
import { formatGap } from '../../lib/time';
import { penaltyRule, pelotonSummary, shootingSummary } from '../../lib/raceStats';

function pct(value: number | null): string {
  return value === null ? 'non publié' : `${value.toFixed(1)} %`;
}

function Item({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="stats__item">
      <dt>{label}</dt>
      <dd className="tnum">{value}{note ? <span className="stats__note">{note}</span> : null}</dd>
    </div>
  );
}

export function RaceStats({ athletes, penaltySeconds, bare = false }: {
  athletes: AthleteState[];
  penaltySeconds: number;
  /** Rendu sans volet propre, pour s'integrer a un panneau parent. */
  bare?: boolean;
}) {
  const shooting = useMemo(() => shootingSummary(athletes), [athletes]);
  const peloton = useMemo(() => pelotonSummary(athletes), [athletes]);
  if (athletes.length === 0) return null;

  const body = (
    <div className="panel panel--stats">
      <h3 className="stats__title">Réussite au tir</h3>
        <dl className="stats__grid">
          <Item label="Taux de réussite" value={pct(shooting.rate)}
            note={shooting.balls > 0 ? `${shooting.hits} / ${shooting.balls} balles publiées` : undefined} />
          <Item label="Couché" value={pct(shooting.prone.rate)}
            note={shooting.prone.balls > 0 ? `${shooting.prone.balls} balles` : undefined} />
          <Item label="Debout" value={pct(shooting.standing.rate)}
            note={shooting.standing.balls > 0 ? `${shooting.standing.balls} balles` : undefined} />
          <Item label="Séries sans faute" value={shooting.series > 0 ? `${shooting.clean} / ${shooting.series}` : 'non publié'} />
          <Item label="Manqués par série" value={shooting.meanMisses === null ? 'non publié' : shooting.meanMisses.toFixed(2)} />
          <Item label="Pénalité (règlement)" value={penaltyRule(shooting.misses, penaltySeconds)} />
        </dl>
        {shooting.byStage.length > 0 ? (
          <p className="stats__line">
            Par pas de tir : {shooting.byStage.map((entry) =>
              `T${entry.stage + 1} ${pct(entry.rate)}`).join(' · ')}
          </p>
        ) : null}
        <p className="stats__honnetete">
          Taux calculés d'après les manqués publiés et le format, {shooting.timestamped
            ? 'avec horodatages réels pour certaines séries'
            : 'sans ordre balle par balle publié'}. Le règlement n'est pas une mesure.
        </p>

        <h3 className="stats__title">Peloton</h3>
        <dl className="stats__grid">
          <Item label="Écarts publiés" value={peloton.published > 0
            ? `${peloton.published} sur ${peloton.classified} classés`
            : 'non publié'} />
          <Item label="Écart médian" value={peloton.median === null ? 'non publié' : formatGap(peloton.median)} />
          <Item label="1er → 2e" value={peloton.firstSecond === null ? 'non publié' : formatGap(peloton.firstSecond)} />
          <Item label="À moins de 10 s" value={peloton.published > 0 ? `${peloton.under10}` : 'non publié'} />
          <Item label="À moins de 30 s" value={peloton.published > 0 ? `${peloton.under30}` : 'non publié'} />
          <Item label="À moins de 60 s" value={peloton.published > 0 ? `${peloton.under60}` : 'non publié'} />
        </dl>
        <p className="stats__honnetete">
          Seuls les écarts officiellement publiés sont comptés : aucun écart reconstitué ni comblé.
        </p>
    </div>
  );

  return bare ? body : (
    <details className="tv-fold">
      <summary>Statistiques de la course</summary>
      {body}
    </details>
  );
}
