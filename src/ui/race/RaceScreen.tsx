/** Ecran Course : fraicheur, scene 3D, chronometrage et tirs en direct. */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AthleteState, RaceState, RaceView } from '../../data/types';
import { useLiveRace } from '../../lib/useLive';
import { useLiveShootings } from '../../lib/liveShootings';
import { passingPosition } from '../../lib/liveShootings';
import type { LiveOrigin } from '../../lib/useLive';
import { buildReplay } from '../../lib/replay';
import type { ReplayFrame, ReplayMode } from '../../lib/replay';
import { formatRaceTime, parseRaceTime } from '../../lib/time';
import { useDocumentTitle, useNow } from '../hooks';
import { formatDateTimeLong, formatDayLong, formatDayMonth, formatTimeWithSeconds } from '../format';
import { HashLink } from '../router';
import { venueOrNull } from '../venue-access';
import { EmptyState, ErrorCard, LiveCountdown, Skeleton } from '../components/common';
import { RaceHeader } from './RaceHeader';
import { ScenePanel } from './ScenePanel';
import type { SceneFocus } from './ScenePanel';
import TargetStrip from './TargetStrip';
import { TimingTable } from './TimingTable';
import { StartList } from './StartList';
import { ShootingFeed } from './ShootingFeed';
import { LiveTicker } from './LiveTicker';
import { TvMode } from './TvMode';
import { RaceStats } from './RaceStats';
import { gapLabel, phaseLabel } from './athletes';
import { ReplayPanel } from './ReplayPanel';

/* ------------------------------------------------------------------ */
/* Fraicheur affichee                                                  */
/* ------------------------------------------------------------------ */

/** "il y a 8 s", "il y a 3 min", jamais une heure seule. */
function ageText(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '';
  const seconds = Math.floor(ms / 1000);
  if (seconds < 5) return "à l'instant";
  if (seconds < 60) return `il y a ${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return `il y a ${hours} h`;
}

function intervalText(ms: number): string {
  if (!ms) return 'non planifiée';
  if (ms < 60_000) return `toutes les ${Math.round(ms / 1000)} s`;
  return `toutes les ${Math.round(ms / 60_000)} min`;
}

function originText(origin: LiveOrigin | null): string {
  switch (origin) {
    case 'network':
      return 'Flux IBU';
    case 'cache':
      return 'Cache local';
    case 'stale':
      return 'Cache ancien';
    case 'static':
      return 'Snapshot de secours';
    default:
      return 'Connexion';
  }
}

function fullStamp(ts: number): string {
  const date = new Date(ts);
  const iso = date.toISOString();
  return `${formatDayLong(iso)} ${date.getFullYear()} · ${formatTimeWithSeconds(iso)}`;
}

/** Date complete compacte : jour, mois, annee et heure. */
function completeStamp(ts: number): string {
  const date = new Date(ts);
  const iso = date.toISOString();
  return `${formatDayMonth(iso)} ${date.getFullYear()} · ${formatTimeWithSeconds(iso)}`;
}

function shortStamp(ts: number): string {
  const iso = new Date(ts).toISOString();
  const date = new Date(ts);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  const time = formatTimeWithSeconds(iso);
  if (sameDay) return time;
  // Une heure seule est ambigue : on ajoute le jour et l'annee.
  return `${formatDayMonth(iso)} ${date.getFullYear()} · ${time}`;
}

interface Headline {
  tone: 'live' | 'slow' | 'waiting' | 'stale' | 'error' | 'paused' | 'upcoming' | 'finished';
  title: string;
  detail: string;
}

/** Message d'etat honnete : jamais "en direct" pour une course finie. */
function headlineFor(
  state: RaceState,
  age: number | null,
  stale: boolean,
  error: string | null,
  paused: boolean,
  failures: number,
): Headline {
  // Une course terminee n'a plus de direct : ni erreur de flux, ni cache
  // ancien ne doivent laisser croire a une retransmission en cours.
  if (state === 'finished') {
    return {
      tone: 'finished',
      title: 'Course terminée',
      detail: error
        ? "Classement final affiché. Aucune donnée en direct n'est attendue pour cette course."
        : "Classement final. Plus aucune donnée en direct n'est attendue.",
    };
  }
  if (stale) {
    return {
      tone: 'stale',
      title: 'Données figées',
      detail: 'Le flux IBU ne répond plus. Le dernier pointage connu reste affiché, sans valeur inventée.',
    };
  }
  if (error) {
    return {
      tone: 'error',
      title: 'Connexion interrompue',
      detail:
        failures > 1
          ? `Nouvelle tentative automatique (${failures} échecs consécutifs).`
          : 'Nouvelle tentative automatique dans quelques secondes.',
    };
  }
  if (paused) {
    return {
      tone: 'paused',
      title: 'Suivi en pause',
      detail: "Onglet masqué : aucune requête envoyée. Reprise automatique au retour.",
    };
  }
  if (state === 'upcoming') {
    return {
      tone: 'upcoming',
      title: 'Avant le départ',
      detail: "Les horaires et la liste de départ se mettent à jour jusqu'au départ.",
    };
  }
  const value = age ?? Number.POSITIVE_INFINITY;
  if (value < 45_000) {
    return {
      tone: 'live',
      title: 'En direct',
      detail: 'Les données arrivent au rythme du service de chronométrage.',
    };
  }
  if (value < 150_000) {
    return {
      tone: 'slow',
      title: 'Direct ralenti',
      detail: `Dernier pointage ${ageText(value)}. La course est peut-être terminée.`,
    };
  }
  return {
    tone: 'waiting',
    title: 'Direct en attente',
    detail: `Aucune donnée depuis ${ageText(value)}. Le flux est peut-être interrompu.`,
  };
}

function LiveStatusBar({
  race,
  dataAt,
  origin,
  intervalMs,
  failures,
  paused,
  stale,
  error,
  refreshing,
  onRefresh,
  onRetry,
}: {
  race: RaceView;
  dataAt: number | null;
  origin: LiveOrigin | null;
  intervalMs: number;
  failures: number;
  paused: boolean;
  stale: boolean;
  error: string | null;
  refreshing: boolean;
  onRefresh: () => void;
  onRetry: () => void;
}) {
  const now = useNow(1000);
  const age = dataAt !== null ? Math.max(0, now - dataAt) : null;
  const info = headlineFor(race.state, age, stale, error, paused, failures);
  // Pour une course terminee, une heure seule laisserait croire a un
  // pointage du jour : on affiche la date complete et l'anciennete.
  const stamp =
    dataAt !== null
      ? race.state === 'finished'
        ? completeStamp(dataAt)
        : shortStamp(dataAt)
      : 'date inconnue';

  // Une seule ligne : l'etat lisible d'abord, les details techniques sur
  // demande. Le bandeau ne raconte plus deux fois l'heure du dernier pointage.
  return (
    <section className={`live-bar live-bar--${info.tone}`} aria-label="État du suivi de la course">
      <div className="live-bar__row">
        <div className="live-bar__state">
          <span className="live-bar__dot" aria-hidden="true" />
          <strong>{info.title}</strong>
          <span className="live-bar__inline">{info.detail}</span>
        </div>

        <div className="live-bar__tools">
          <details className="live-bar__more">
            <summary>Détails</summary>
            <div className="live-bar__sheet">
              <p className="live-bar__prose">{info.detail}</p>
              <dl className="live-bar__facts">
                <div className="live-bar__fact">
                  <dt>{race.state === 'finished' ? 'Chargé le' : 'Dernier pointage'}</dt>
                  <dd className="tnum" title={dataAt !== null ? fullStamp(dataAt) : undefined}>
                    <span className="live-bar__stamp">{stamp}</span>
                    {age !== null ? <span className="live-bar__age">{ageText(age)}</span> : null}
                  </dd>
                </div>
                <div className="live-bar__fact">
                  <dt>Rythme</dt>
                  <dd>
                    {paused
                      ? 'en pause'
                      : race.state === 'finished' && intervalMs === 0
                        ? 'arrêté (résultats finaux)'
                        : intervalText(intervalMs)}
                  </dd>
                </div>
                <div className="live-bar__fact">
                  <dt>Source</dt>
                  <dd>{originText(origin)}</dd>
                </div>
              </dl>
            </div>
          </details>
          <button
            type="button"
            className="live-bar__refresh"
            onClick={error ? onRetry : onRefresh}
            disabled={refreshing}
          >
            {refreshing ? 'Actualisation…' : error ? 'Réessayer' : 'Actualiser'}
          </button>
        </div>
      </div>
      {error ? <p className="live-bar__error">{error}</p> : null}
    </section>
  );
}

/** Compteur d'attente : au-dela de 20 s, on propose une action explicite. */
function PendingHint({ onRetry }: { onRetry: () => void }) {
  const now = useNow(1000);
  const started = useRef(now);
  const seconds = Math.max(0, Math.floor((now - started.current) / 1000));

  if (seconds < 20) {
    return (
      <p className="live-pending" role="status">
        Connexion au flux IBU ({seconds} s). Le proxy répond parfois en quelques dizaines de
        secondes.
      </p>
    );
  }
  return (
    <div className="live-pending live-pending--late" role="status">
      <p>
        Aucune réponse après {seconds} s. La course n'est peut-être pas encore ouverte par le
        service de chronométrage.
      </p>
      <button type="button" className="button button--ghost button--small" onClick={onRetry}>
        Réessayer maintenant
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Athlete suivi                                                       */
/* ------------------------------------------------------------------ */

function penaltySummary(athlete: AthleteState, penaltySeconds: number): string {
  // Une serie non publiee n'est pas une serie sans faute : ne pas affirmer
  // « aucune cible manquee » tant qu'aucun tir n'est arrive.
  if (!athlete.shooting.some((stage) => stage.shots.length > 0)) return 'non publié';
  if (athlete.misses <= 0) return 'Aucune cible manquée';
  if (penaltySeconds > 0) {
    const seconds = athlete.misses * penaltySeconds;
    const amount = seconds >= 60 && seconds % 60 === 0 ? `${seconds / 60} min` : `${seconds} s`;
    return `${athlete.misses} manquée${athlete.misses > 1 ? 's' : ''} · +${amount}`;
  }
  return `${athlete.misses} manquée${athlete.misses > 1 ? 's' : ''} · ${athlete.misses} tour${
    athlete.misses > 1 ? 's' : ''
  } de pénalité`;
}

function AthleteFocus({
  athlete,
  race,
  onClear,
  startList,
  reason,
  pattern,
}: {
  athlete: AthleteState;
  race: RaceView;
  onClear: () => void;
  startList: boolean;
  reason: 'selected' | 'range' | 'leader' | 'start';
  pattern: string;
}) {
  const auto = reason !== 'selected';
  const isLeader = athlete.rank === 1;
  const gap = isLeader ? 'leader' : gapLabel(athlete.behind) || 'non publié';
  const heading =
    reason === 'selected' ? 'Athlète suivi'
      : reason === 'range' ? 'Au pas de tir'
        : reason === 'leader' ? 'Cibles du leader'
          : 'Cibles du direct';
  const hint =
    reason === 'selected' ? 'Sélection liée au chronométrage et à la vue 3D'
      : reason === 'range' ? 'Sélection automatique : position estimée d’après le chrono'
        : reason === 'leader' ? 'Sélection automatique : premier du classement publié'
          : 'Sélection automatique : premier partant, en attente du classement';

  return (
    <section className="panel panel--athlete" aria-labelledby="athlete-focus-title">
      <div className="panel__head">
        <div>
          <h2 id="athlete-focus-title">{heading}</h2>
          <p className="panel__hint">{hint}</p>
        </div>
        {!auto ? (
          <button type="button" className="panel__action" onClick={onClear}>
            Retirer
          </button>
        ) : null}
      </div>

      <div className="athlete-focus__facts">
        <span className="athlete-focus__who">
          {athlete.bib !== null ? <span className="bib tnum">{athlete.bib}</span> : null}
          <span className="athlete-focus__name">{athlete.name}</span>
          {athlete.nat ? <span className="nat-code">{athlete.nat}</span> : null}
        </span>
        <span className="athlete-focus__fact">
          <span className="athlete-focus__label">État</span>
          {phaseLabel(athlete)}
          {athlete.phase === 'shooting' ? (
            <span className="phase-est" title="Position estimée d'après le chrono">
              est.
            </span>
          ) : null}
        </span>
        <span className="athlete-focus__fact">
          <span className="athlete-focus__label">Rang</span>
          {athlete.rank !== null ? `${athlete.rank}` : 'non classé'}
        </span>
        <span className="athlete-focus__fact">
          <span className="athlete-focus__label">Temps</span>
          {athlete.totalTime !== null ? formatRaceTime(athlete.totalTime) : 'non publié'}
        </span>
        <span className="athlete-focus__fact">
          <span className="athlete-focus__label">Écart</span>
          {gap}
        </span>
        <span className="athlete-focus__fact">
          <span className="athlete-focus__label">Pénalité</span>
          {penaltySummary(athlete, race.penaltySeconds)}
        </span>
      </div>

      <div className="athlete-focus__strip">
        <TargetStrip
          athlete={athlete}
          t={0}
          paused
          variant="live"
          penaltySeconds={race.penaltySeconds}
          startList={startList}
          pattern={pattern}
        />
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Ecran                                                               */
/* ------------------------------------------------------------------ */

export function RaceScreen({ raceId }: { raceId: string }) {
  const [attempt, setAttempt] = useState(0);
  return (
    <RaceLive
      key={`${raceId}:${attempt}`}
      raceId={raceId}
      onRetry={() => setAttempt((value) => value + 1)}
    />
  );
}

function RaceLive({ raceId, onRetry }: { raceId: string; onRetry: () => void }) {
  const {
    snapshot,
    error,
    loading,
    origin,
    dataAt,
    intervalMs,
    failures,
    paused,
    refreshing,
    refresh,
  } = useLiveRace(raceId);
  // Horloge locale : l'etat "direct" doit s'eteindre meme si le polling est
  // suspendu (onglet masque, session muette), sans attendre une requete.
  const clock = useNow(15_000);
  const [focus, setFocus] = useState<SceneFocus>('overview');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [view, setView] = useState<'live' | 'replay'>('live');
  // `?tv=1&nat=FRA` ouvre directement la simulation TV sur une nation :
  // lien partageable pour suivre un groupe pendant la course.
  const initialTv = useMemo(() => {
    if (typeof window === 'undefined') return { on: false, nation: 'FRA' };
    const params = new URLSearchParams(window.location.search);
    // Ordre de priorite : lien partageable, puis preference locale, puis FRA.
    let saved = '';
    try { saved = window.localStorage.getItem('bt:nation') ?? ''; } catch { /* stockage indisponible */ }
    const nation = (params.get('nat') ?? saved ?? 'FRA').trim().toUpperCase().slice(0, 3);
    return { on: params.get('tv') === '1', nation: /^[A-Z]{3}$/.test(nation) ? nation : 'FRA' };
  }, []);
  const [tvMode, setTvMode] = useState(initialTv.on);
  const [tvNation, setTvNation] = useState(initialTv.nation);
  /** Preference 100 % locale : aucun compte, aucun serveur, aucune requete. */
  const chooseNation = (code: string) => {
    setTvNation(code);
    try { window.localStorage.setItem('bt:nation', code); } catch { /* stockage indisponible */ }
  };
  const [replayMode, setReplayMode] = useState<ReplayMode>('continuous');
  const [replayFrame, setReplayFrame] = useState<ReplayFrame | null>(null);

  const venueId = snapshot?.race.venueId ?? null;
  const venue = useMemo(() => (venueId ? venueOrNull(venueId) : null), [venueId]);

  // La reconstitution n'a de sens qu'avec des resultats : le moteur renvoie
  // null tant qu'il n'y a pas deux athletes classes.
  const replay = useMemo(() => (snapshot ? buildReplay(snapshot) : null), [snapshot]);
  const canReplay = replay !== null;
  const liveAthletes = snapshot?.athletes ?? [];
  // Tirs balle par balle de la session live siwidata : ils arrivent pendant la
  // course, alors que l'endpoint Results ne publie les Shootings qu'au final.
  const liveShootings = useLiveShootings(
    raceId,
    view === 'live' && snapshot?.race.state === 'live',
    snapshot?.race.shootingPattern ?? 'PS',
  );
  const athletes = useMemo(() => {
    if (view === 'replay' && replayFrame !== null) return replayFrame.athletes;
    if (liveShootings.byAthlete.size === 0) return liveAthletes;
    return liveAthletes.map((athlete) => {
      const shooting = liveShootings.byAthlete.get(athlete.ibuId);
      // Les pointages intermediaires de la session live portent le rang et
      // l'ecart en cours : pendant la course, Results ne les publie pas encore.
      const passing = liveShootings.passings.get(athlete.ibuId);
      const gap = passing?.behind ? parseRaceTime(passing.behind) : null;
      let next = athlete;
      if (shooting && shooting.length > 0) {
        const misses = shooting.reduce(
          (total, stage) => total + stage.shots.filter((hit) => !hit).length,
          0,
        );
        next = { ...next, shooting, misses };
      }
      if (passing?.rank !== null && passing?.rank !== undefined) next = { ...next, rank: passing.rank };
      if (gap !== null) next = { ...next, behind: gap };
      // Un pointage officiel dit ou se trouve reellement l'athlete : on
      // remplace l'estimation du chrono pour la 3D, la mini-carte et le mode
      // TV, qui affichent alors tous la meme position.
      const position = passing ? passingPosition(passing.code) : null;
      if (position) {
        // `race` est extrait du snapshot plus bas dans le rendu : dans ce
        // useMemo on lit directement le snapshot pour eviter la zone morte TDZ.
        const laps = (snapshot?.race.stages ?? 2) + 1;
        const overall = position.lap === 0 ? 1 : Math.min(1, (position.lap - 1 + position.fraction) / laps);
        const loopT = overall >= 1 ? 0 : (overall * laps) % 1;
        const finished = position.lap === 0;
        const atRange = liveShootings.active.some((entry) => entry.ibuId === athlete.ibuId);
        next = {
          ...next,
          progress: overall,
          loopT,
          phase: finished ? 'finished' : atRange ? 'shooting' : 'course',
          shootingStage: atRange
            ? liveShootings.active.find((entry) => entry.ibuId === athlete.ibuId)?.stage ?? null
            : null,
        };
      }
      return next;
    });
  }, [view, replayFrame, liveAthletes, liveShootings]);
  const selected = athletes.find((athlete) => athlete.ibuId === selectedId) ?? null;
  const hovered = athletes.find((athlete) => athlete.ibuId === hoverId) ?? null;

  useDocumentTitle(
    snapshot
      ? `${snapshot.race.disciplineLabel} ${snapshot.race.category} · ${snapshot.race.venueName} · Biathlon Tracker`
      : 'Course en direct · Biathlon Tracker',
  );

  // Sur petit ecran, entrer dans le suivi amene la scene collante en haut :
  // sans ce geste, les en-tetes de course la laisseraient hors du champ.
  useEffect(() => {
    if (!selectedId || view !== 'live') return;
    if (!window.matchMedia('(max-width: 959px)').matches) return;
    const layout = document.querySelector('.race-layout--following');
    if (!layout) return;
    // Saut instantane : le defilement doux n'est pas fiable partout et le
    // mouvement reduit interdit de toute facon l'animation.
    layout.scrollIntoView({ behavior: 'auto', block: 'start' });
  }, [selectedId, view]);

  // Panneau de cibles du direct : l'athlete choisi, sinon celui qui est
  // signale au stand, sinon le leader, sinon le premier partant. Sans ce
  // repli, le panneau disparaissait completement tant que personne n'etait
  // dans la fenetre de tir estimee : c'est le « je vois toujours pas » d'une
  // course en cours servie en liste de depart. La position au stand est une
  // estimation du chrono : l'interface le dit explicitement.
  const selectedLive = selectedId
    ? athletes.find((athlete) => athlete.ibuId === selectedId) ?? null
    : null;
  const atRange = athletes.find((athlete) => athlete.phase === 'shooting') ?? null;
  const leader = athletes.find((athlete) => athlete.rank === 1) ?? null;
  const liveSubject = selectedLive ?? atRange ?? leader ?? athletes[0] ?? null;
  const liveSubjectReason: 'selected' | 'range' | 'leader' | 'start' = selectedLive
    ? 'selected'
    : atRange
      ? 'range'
      : leader
        ? 'leader'
        : 'start';

  const handleSelect = (ibuId: string) => {
    const next = selectedId === ibuId ? null : ibuId;
    setSelectedId(next);
    if (next === null) return;
    const athlete = athletes.find((item) => item.ibuId === next);
    if (!athlete) return;
    if (athlete.phase === 'shooting') setFocus('range');
    else if (athlete.phase === 'course') setFocus('track');
  };

  // Changer de vue repart d'une image propre : le panneau de replay emet la
  // sienne au montage, sans heriter d'un instant de la session precedente.
  const showView = (next: 'live' | 'replay') => {
    setView(next);
    setReplayFrame(null);
  };

  if (!snapshot) {
    return (
      <div className="race race--pending">
        <div className="race-head__top">
          <HashLink to="/" className="backlink">
            <svg viewBox="0 0 16 16" aria-hidden="true" fill="none">
              <path
                d="M10 3.5 5.5 8 10 12.5"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            Calendrier
          </HashLink>
        </div>

        <header className="pending-head">
          <p className="eyebrow">Course</p>
          <h1>Chronométrage en direct</h1>
          <p className="pending-head__id tnum">{raceId}</p>
        </header>

        {loading ? (
          <div className="pending-block">
            <PendingHint onRetry={onRetry} />
            <Skeleton rows={6} />
          </div>
        ) : null}

        {error ? (
          <ErrorCard
            title="Le flux de cette course est injoignable"
            message={error}
            onRetry={onRetry}
          >
            <p className="error-card__hint">
              Le serveur de résultats n'a pas répondu. Vous pouvez réessayer ou revenir au
              calendrier.
            </p>
          </ErrorCard>
        ) : null}

        {!loading && !error ? (
          <EmptyState title="Aucune donnée reçue pour cette course.">
            <p>
              Cette course n'est pas encore ouverte par le service de chronométrage. Réessayez
              quelques minutes avant le départ.
            </p>
            <button type="button" className="button button--ghost" onClick={onRetry}>
              Réessayer
            </button>
            <HashLink to="/" className="button button--ghost">
              Retour au calendrier
            </HashLink>
          </EmptyState>
        ) : null}
      </div>
    );
  }

  const { race } = snapshot;
  const start = Date.parse(race.startTime);
  const upcoming = race.state === 'upcoming';
  // Pendant la course, l'IBU sert souvent la liste de depart : aucun tir
  // n'est encore publiable. On le dit explicitement plutot que de laisser un
  // panneau vide qui a l'air casse.
  const startList = snapshot?.isStartList === true;
  const ageMs = dataAt !== null ? Math.max(0, clock - dataAt) : Number.POSITIVE_INFINITY;
  // Un point "direct" ne s'allume que si des donnees fraiches arrivent
  // vraiment et que la course n'est pas terminee.
  const honestlyLive =
    !snapshot.stale && !error && race.state === 'live' && ageMs < 90_000;
  const liveViewLabel = race.state === 'finished' ? 'Résultats' : 'Direct';
  // Le suivi refond la mise en page du direct : la scene 3D passe devant et
  // les panneaux de donnees deviennent des bandeaux. Le Replay garde sa
  // propre mise en page (sa console, sa scene et son suivi).
  // Le suivi met la 3D au premier plan dans le direct COMME dans le replay :
  // sur mobile, un suivi lance depuis la console de replay laissait la scene
  // en bas de page, minuscule et couverte par le HUD.
  const following = selected !== null;

  // Les cibles suivent la selection : un athlète choisi montre ses cibles,
  // une course en direct garde le sujet du moment. Une course terminee sans
  // selection n'ajoute pas de panneau : il n'y a plus rien a suivre.
  const showAthleteFocus = Boolean(liveSubject) && (selectedLive !== null || race.state === 'live');

  return (
    <div className={`race${following ? ' race--following' : ''}${tvMode && view === 'live' ? ' race--tv' : ''}`}>
      <RaceHeader race={race} athletes={athletes} />

      <LiveStatusBar
        race={race}
        dataAt={dataAt}
        origin={origin}
        intervalMs={intervalMs}
        failures={failures}
        paused={paused}
        stale={snapshot.stale}
        error={error}
        refreshing={refreshing}
        onRefresh={refresh}
        onRetry={refresh}
      />

      {/* En course en direct, le replay n'est pas encore construit : la barre
          doit quand meme exister pour donner acces au mode TV. */}
      {canReplay || (view === 'live' && race.state === 'live') ? (
        <div className="race-view" role="group" aria-label="Mode d'affichage de la course">
          <button
            type="button"
            className={view === 'live' ? 'race-view__btn is-active' : 'race-view__btn'}
            aria-pressed={view === 'live'}
            onClick={() => showView('live')}
          >
            {liveViewLabel}
          </button>
          {canReplay ? (
            <button
              type="button"
              className={view === 'replay' ? 'race-view__btn is-active' : 'race-view__btn'}
              aria-pressed={view === 'replay'}
              onClick={() => showView('replay')}
            >
              Replay
            </button>
          ) : null}
          <button
            type="button"
            className={tvMode && view === 'live' ? 'race-view__btn is-active' : 'race-view__btn'}
            aria-pressed={tvMode && view === 'live'}
            onClick={() => {
              if (view !== 'live') showView('live');
              setTvMode((value) => !value);
            }}
          >
            Mode TV
          </button>
          {/* La fraicheur du direct vit dans le bandeau d'etat, juste au-dessus :
              la repeter ici ajoutait une ligne qui ne disait rien de plus.
              Le replay, lui, doit annoncer qu'il reconstitue. */}
          {view === 'replay' ? (
            <span className="race-view__hint">
              Reconstitution de la course à partir des temps finaux et des tirs officiels.
            </span>
          ) : null}
        </div>
      ) : null}

      {view === 'replay' && replay ? (
        <ReplayPanel
          replay={replay}
          mode={replayMode}
          onModeChange={setReplayMode}
          selectedAthleteId={selectedId}
          onSelectAthlete={setSelectedId}
          roster={liveAthletes}
          stages={race.stages}
          pattern={race.shootingPattern}
          frame={replayFrame}
          onTime={setReplayFrame}
        />
      ) : null}

      <div className={`race-layout${following ? ' race-layout--following' : ''}`}>
        <ScenePanel
          venue={venue}
          venueName={race.venueName}
          athletes={athletes}
          focus={focus}
          onFocus={setFocus}
          selected={selected}
          hovered={hovered}
          onSelectAthlete={handleSelect}
          onClearFollow={() => setSelectedId(null)}
          penaltySeconds={race.penaltySeconds}
          live={honestlyLive}
        />

        <div className={`race-panels${following ? ' race-panels--compact' : ''}`}>
          {upcoming ? (
            <>
              <section className="panel panel--countdown" aria-labelledby="countdown-title">
                <div className="panel__head">
                  <div>
                    <h2 id="countdown-title">Avant le départ</h2>
                    <p className="panel__hint">
                      {formatDateTimeLong(race.startTime)} · {race.venueName}
                    </p>
                  </div>
                </div>
                {Number.isFinite(start) ? (
                  <LiveCountdown target={start} />
                ) : (
                  <p className="panel__empty">Heure de départ non communiquée.</p>
                )}
              </section>
              <StartList
                athletes={athletes}
                stages={race.stages}
                km={race.km}
                category={race.category === 'hommes' ? 'SM' : race.category === 'femmes' ? 'SW' : 'MX'}
              />
            </>
          ) : (
            <>
              {liveAthletes.length === 0 ? (
                <p className="notice notice--info" role="status">
                  <strong>Aucune ligne de résultat publiée.</strong> Le service de chronométrage
                  n'a pas encore transmis d'athlètes pour cette course. La page se rafraîchit
                  automatiquement.
                </p>
              ) : null}

              {tvMode && view === 'live' ? (
                <TvMode
                  athletes={athletes}
                  live={liveShootings}
                  replay={replay}
                  pattern={race.shootingPattern}
                  stages={race.stages}
                  nation={tvNation}
                  onNation={chooseNation}
                  onSelect={handleSelect}
                  liveNow={race.state === 'live'}
                  initialWarped={(() => {
                    const value = Number(new URLSearchParams(window.location.search).get('tvt'));
                    return Number.isFinite(value) && value > 0 ? value : undefined;
                  })()}
                  />
              ) : null}

              {/* Le mode TV remplace le fil du direct, la fiche athlete et le
                  flux de tirs : ces trois panneaux repetent les memes balles.
                  Le classement complet reste accessible, mais replie. */}
              {!tvMode && view === 'live' && (race.state === 'live' || liveShootings.events.length > 0) ? (
                <LiveTicker
                  athletes={athletes}
                  events={liveShootings.events}
                  active={liveShootings.active}
                  lastShotAt={liveShootings.lastShotAt}
                  pattern={race.shootingPattern}
                  onSelect={handleSelect}
                />
              ) : null}

              {tvMode && view === 'live' ? (
                <details className="tv-fold">
                  <summary>Classement complet</summary>
                  <TimingTable
                    athletes={athletes}
                    stages={race.stages}
                    pattern={race.shootingPattern}
                    penaltySeconds={race.penaltySeconds}
                    selectedId={selectedId}
                    onSelect={handleSelect}
                    onHover={setHoverId}
                    state={race.state}
                  />
                </details>
              ) : (
                <TimingTable
                  athletes={athletes}
                  stages={race.stages}
                  pattern={race.shootingPattern}
                  penaltySeconds={race.penaltySeconds}
                  selectedId={selectedId}
                  onSelect={handleSelect}
                  onHover={setHoverId}
                  state={race.state}
                />
              )}

              {!tvMode && view === 'live' && showAthleteFocus && liveSubject ? (
                <AthleteFocus
                  athlete={liveSubject}
                  race={race}
                  onClear={() => setSelectedId(null)}
                  startList={startList}
                  reason={liveSubjectReason}
                  pattern={race.shootingPattern}
                />
              ) : null}

              {/* Les chiffres de la course et le detail des tirs repondaient a
                  la meme question par deux portes : une seule entree, « Analyse ». */}
              {!tvMode && view === 'live' ? (
                <details className="tv-fold tv-fold--analyse">
                  <summary>Analyse de la course</summary>
                  <div className="analyse">
                    <RaceStats bare athletes={athletes} penaltySeconds={race.penaltySeconds} />
                    <ShootingFeed
                      athletes={athletes}
                      pattern={race.shootingPattern}
                      live={honestlyLive}
                      state={race.state}
                      penaltySeconds={race.penaltySeconds}
                      selectedId={selectedId}
                      onSelect={handleSelect}
                      startList={startList}
                      updatedAt={snapshot?.updatedAt ?? null}
                      timestamped={liveShootings.balls > 0}
                    />
                  </div>
                </details>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
