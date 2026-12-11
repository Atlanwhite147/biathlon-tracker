/**
 * Panneau de replay facon retransmission : horloge lisible, timeline de
 * chapitres, vitesses, athlete suivi, ecarts et tirs.
 *
 * Une seule source de verite pour l'image affichee : `replay.at(time, mode)`.
 * Les panneaux, la pastille de tir et la scene lisent donc exactement la meme
 * image que l'horloge, sans decalage d'une frame. Le parent recoit la meme
 * image par `onTime` pour la scene 3D ; il ne la renvoie pas au panneau.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AthleteState } from '../../data/types';
import type { Replay, ReplayFrame, ReplayHighlight, ReplayMode } from '../../lib/replay';
import { formatRaceTime } from '../../lib/time';
import { ReplayAthletePicker } from './ReplayAthletePicker';
import { ReplayGapBoard } from './ReplayGapBoard';
import { ReplayShootingCard } from './ReplayShootingCard';
import TargetStrip from './TargetStrip';
import { phaseLabel } from './athletes';
import {
  SPEEDS,
  buildChapters,
  chapterAriaLabel,
  cleanLabel,
  formatSpeed,
  gapText,
  modeSummary,
  rankLabel,
  startSummary,
} from './replayView';

const KIND_LABELS: Record<ReplayHighlight['kind'], string> = {
  start: 'Départ',
  shooting: 'Pas de tir',
  lead: 'Leader',
  finish: 'Arrivée',
};

const MODE_LABELS: Record<ReplayMode, string> = {
  continuous: 'Reconstitution',
  facts: 'Faits réels',
};

/** Un champ texte ou un controle garde ses touches : on n'intercepte pas. */
function isTypingTarget(element: HTMLElement): boolean {
  if (element.isContentEditable) return true;
  const tag = element.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag !== 'INPUT') return false;
  const type = (element as HTMLInputElement).type;
  return type !== 'range' && type !== 'button' && type !== 'checkbox' && type !== 'radio';
}

/** Un bouton ou un champ garde Espace et les fleches pour son propre usage. */
function isControlTarget(element: HTMLElement): boolean {
  const tag = element.tagName;
  return tag === 'BUTTON' || tag === 'A' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
}

function PlayIcon() {
  return (
    <svg viewBox="0 0 16 16" width="17" height="17" aria-hidden="true" focusable="false">
      <path d="M5 3.3 12.4 8 5 12.7z" fill="currentColor" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg viewBox="0 0 16 16" width="17" height="17" aria-hidden="true" focusable="false">
      <rect x="4" y="3" width="3" height="10" rx="1" fill="currentColor" />
      <rect x="9" y="3" width="3" height="10" rx="1" fill="currentColor" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
      <path
        d="m5.5 3.5 4.5 4.5-4.5 4.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" focusable="false">
      <circle cx="7" cy="7" r="4.4" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path d="m10.4 10.4 3 3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

export function ReplayPanel({
  replay,
  mode,
  onModeChange,
  selectedAthleteId,
  onSelectAthlete,
  roster,
  stages,
  pattern,
  onTime,
}: {
  replay: Replay;
  mode: ReplayMode;
  onModeChange: (mode: ReplayMode) => void;
  selectedAthleteId: string | null;
  onSelectAthlete: (ibuId: string | null) => void;
  roster: AthleteState[];
  stages: number;
  pattern: string;
  /** image envoyee au parent ; le panneau n'affiche que `replay.at(time, mode)` */
  frame?: ReplayFrame | null;
  onTime: (frame: ReplayFrame) => void;
}) {
  const duration = replay.duration;

  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const [pickerOpen, setPickerOpen] = useState(false);

  // References : la boucle d'animation lit toujours la derniere valeur sans
  // relancer d'effet a chaque rendu du parent.
  const timeRef = useRef(0);
  const playingRef = useRef(false);
  const speedRef = useRef(1);
  const modeRef = useRef(mode);
  const replayRef = useRef(replay);
  const onTimeRef = useRef(onTime);
  const selectedRef = useRef(selectedAthleteId);
  const onSelectRef = useRef(onSelectAthlete);
  const pickerRef = useRef(false);

  useEffect(() => {
    replayRef.current = replay;
  }, [replay]);

  useEffect(() => {
    onTimeRef.current = onTime;
  }, [onTime]);

  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  useEffect(() => {
    selectedRef.current = selectedAthleteId;
  }, [selectedAthleteId]);

  useEffect(() => {
    onSelectRef.current = onSelectAthlete;
  }, [onSelectAthlete]);

  useEffect(() => {
    pickerRef.current = pickerOpen;
  }, [pickerOpen]);

  /** Envoie l'image courante a l'ecran Course (scene 3D et classement). */
  const emit = useCallback((instant: number, frameMode: ReplayMode) => {
    onTimeRef.current(replayRef.current.at(instant, frameMode));
  }, []);

  const seek = useCallback(
    (value: number) => {
      const next = Math.min(replayRef.current.duration, Math.max(0, value));
      timeRef.current = next;
      setTime(next);
      emit(next, modeRef.current);
    },
    [emit],
  );

  const togglePlay = useCallback(() => {
    if (playingRef.current) {
      playingRef.current = false;
      setPlaying(false);
      return;
    }

    const current = replayRef.current;
    if (timeRef.current >= current.duration - 0.05) {
      timeRef.current = 0;
      setTime(0);
      emit(0, modeRef.current);
    }

    playingRef.current = true;
    setPlaying(true);
  }, [emit]);

  const changeSpeed = useCallback((value: number) => {
    speedRef.current = value;
    setSpeed(value);
  }, []);

  const changeMode = useCallback(
    (next: ReplayMode) => {
      if (next === modeRef.current) return;
      modeRef.current = next;
      // Image immediate : la scene ne doit pas attendre le prochain rendu.
      emit(timeRef.current, next);
      onModeChange(next);
    },
    [emit, onModeChange],
  );

  const chooseAthlete = useCallback(
    (ibuId: string | null) => {
      setPickerOpen(false);
      pickerRef.current = false;
      onSelectRef.current(ibuId);
      // Recalage de la scene sur le nouveau suivi.
      emit(timeRef.current, modeRef.current);
    },
    [emit],
  );

  const closePicker = useCallback(() => {
    setPickerOpen(false);
    pickerRef.current = false;
  }, []);

  // Premiere image : la scene et le classement sont alimentes des le montage.
  useEffect(() => {
    emit(timeRef.current, modeRef.current);
  }, [emit]);

  // Nouvelle version du moteur (rafraichissement du snapshot) : on redonne
  // l'image courante pour ne pas garder un classement perime.
  useEffect(() => {
    emit(timeRef.current, modeRef.current);
  }, [replay, emit]);

  // Nouvelle course (duree differente) : retour au depart, a l'arret.
  useEffect(() => {
    timeRef.current = 0;
    setTime(0);
    setPlaying(false);
    playingRef.current = false;
    emit(0, modeRef.current);
  }, [duration, emit]);

  // Horloge : avance le temps reel multiplie par la vitesse choisie.
  useEffect(() => {
    if (!playing) {
      playingRef.current = false;
      return undefined;
    }

    playingRef.current = true;
    let handle = 0;
    let previous = performance.now();

    const tick = (now: number) => {
      // Un onglet en arriere-plan peut produire un ecart enorme : on le borne
      // pour ne pas sauter plusieurs minutes de course d'un coup.
      const delta = Math.min(0.25, Math.max(0, (now - previous) / 1000));
      previous = now;

      const current = replayRef.current;
      let next = timeRef.current + delta * speedRef.current;
      const ended = next >= current.duration;
      if (ended) next = current.duration;

      timeRef.current = next;
      setTime(next);
      onTimeRef.current(current.at(next, modeRef.current));

      if (ended) {
        playingRef.current = false;
        setPlaying(false);
        return;
      }

      handle = requestAnimationFrame(tick);
    };

    handle = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(handle);
  }, [playing]);

  // Raccourcis : espace lecture/pause, fleches 10 s, Echap quitte le suivi.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;

      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target && isTypingTarget(target)) return;

      const onControl = target ? isControlTarget(target) : false;

      if (event.code === 'Space' || event.key === ' ') {
        if (onControl) return;
        event.preventDefault();
        togglePlay();
        return;
      }

      if (event.key === 'ArrowRight') {
        if (onControl) return;
        event.preventDefault();
        seek(timeRef.current + 10);
        return;
      }

      if (event.key === 'ArrowLeft') {
        if (onControl) return;
        event.preventDefault();
        seek(timeRef.current - 10);
        return;
      }

      if (event.key === 'Escape') {
        if (pickerRef.current) {
          closePicker();
          return;
        }
        // Le plein ecran de la scene gere aussi Echap : on le laisse faire.
        if (document.querySelector('.scene--full')) return;
        if (selectedRef.current) onSelectRef.current(null);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [seek, togglePlay, closePicker]);

  // Image unique : horloge, panneaux, tirs et scene partent du meme instant.
  const viewFrame = useMemo(() => replay.at(time, mode), [replay, time, mode]);

  const athletes = replay.roster.length > 0 ? replay.roster : roster;
  const stageCount = Math.max(1, replay.stages || stages || 0);

  const rosterById = useMemo(
    () => new Map(athletes.map((athlete) => [athlete.ibuId, athlete])),
    [athletes],
  );

  const followedRoster = selectedAthleteId ? rosterById.get(selectedAthleteId) ?? null : null;
  const followedFrame = selectedAthleteId
    ? viewFrame.athletes.find((athlete) => athlete.ibuId === selectedAthleteId) ?? null
    : null;

  // Le panneau de cibles suit l'athlete choisi quand il y en a un ; sinon il
  // montre le tir en cours, puis le leader, comme a la television. Melanger
  // les cibles d'un autre athlete a un suivi en cours serait trompeur.
  const following = Boolean(followedRoster) || Boolean(followedFrame);
  const shootingNow = viewFrame.athletes.find((athlete) => athlete.phase === 'shooting') ?? null;
  const leaderNow = viewFrame.leaderId
    ? viewFrame.athletes.find((athlete) => athlete.ibuId === viewFrame.leaderId) ?? null
    : null;
  const targetSubject = following ? followedFrame : (shootingNow ?? leaderNow);

  // Fiche des tirs : athlete suivi, sinon un athlete de l'image (tir en cours,
  // leader, puis premier de l'image). Jamais une zone vide faute de suivi, et
  // jamais l'etat d'un autre athlete applique a la fiche de l'athlete suivi.
  const fallbackFrame = shootingNow ?? leaderNow ?? viewFrame.athletes[0] ?? null;
  const shootingSubject = followedRoster ?? followedFrame ?? fallbackFrame;
  const shootingFrame = followedFrame ?? (following ? null : fallbackFrame);

  const followedName = followedRoster?.name ?? followedFrame?.name ?? null;
  const followedBib = followedRoster?.bib ?? followedFrame?.bib ?? null;
  const followedNat = followedRoster?.nat ?? followedFrame?.nat ?? null;

  let followedMeta = '';
  if (followedName) {
    const parts: string[] = [];
    if (followedNat) parts.push(followedNat);

    if (followedFrame) {
      if (followedFrame.phase === 'waiting') {
        const offset = followedRoster?.startOffset ?? 0;
        parts.push(offset > 0.5 ? `départ à +${formatRaceTime(offset)}` : 'pas encore parti');
      } else {
        if (followedFrame.rank !== null) parts.push(rankLabel(followedFrame.rank));
        if (followedFrame.rank === 1) {
          parts.push('leader');
        } else {
          // Un ecart interpole n'est pas un temps officiel : il est marque
          // comme estime tant que l'athlete n'est pas arrive.
          parts.push(`${gapText(followedFrame.behind)}${followedFrame.phase === 'finished' ? '' : ' est.'}`);
        }
        if (followedFrame.phase !== 'finished' && (followedRoster?.legs?.length ?? 0) > 0) {
          const leg = Math.min(
            followedRoster?.legs?.length ?? 0,
            Math.floor(followedFrame.shooting.length / 2) + 1,
          );
          parts.push(`relais ${leg}/${followedRoster?.legs?.length}`);
        }
        parts.push(phaseLabel(followedFrame).toLowerCase());
      }
    } else {
      parts.push('position indisponible à cet instant');
    }

    followedMeta = parts.join(' · ');
  }

  const chapters = useMemo(
    () => buildChapters(replay.highlights, duration),
    [replay.highlights, duration],
  );

  // Chapitre actif : le dernier temps fort deja franchi.
  let activeIndex = -1;
  for (let index = 0; index < replay.highlights.length; index += 1) {
    if (replay.highlights[index].t <= time + 0.05) activeIndex = index;
  }
  const active = activeIndex >= 0 ? replay.highlights[activeIndex] : null;
  const activeChapter = chapters.findIndex(
    (chapter) => activeIndex >= chapter.from && activeIndex <= chapter.to,
  );

  const ratio = duration > 0 ? Math.min(1, Math.max(0, time / duration)) : 0;
  const percent = ratio * 100;

  return (
    <section className="replay-panel" aria-label="Replay de la course">
      <div className="replay-console">
        <div className="replay-top">
          <div className="replay-title">
            <p className="replay-eyebrow">Replay</p>
            <p className="replay-sub">
              Course terminée ·{' '}
              <span className={`replay-mode-tag replay-mode-tag--${mode}`}>
                {MODE_LABELS[mode]}
              </span>
            </p>
          </div>
          <p className="replay-clock">
            <span className="replay-clock__now tnum" aria-live="off">
              {formatRaceTime(time)}
            </span>
            <span className="replay-clock__total tnum">/ {formatRaceTime(duration)}</span>
          </p>
        </div>

        <div className="replay-timeline">
          <div className="replay-chapters" role="group" aria-label="Chapitres de la course">
            {chapters.map((chapter, index) => {
              const chapterRatio = duration > 0 ? chapter.t / duration : 0;
              const left = chapterRatio * 100;
              const isActive = index === activeChapter;
              const align = chapterRatio < 0.25 ? 'start' : chapterRatio > 0.75 ? 'end' : null;
              return (
                <button
                  key={chapter.key}
                  type="button"
                  className={`replay-chapter replay-chapter--${chapter.kind}${
                    chapter.estimated ? ' is-estimated' : ''
                  }${align ? ` replay-chapter--tip-${align}` : ''}${isActive ? ' is-active' : ''}`}
                  style={{ left: `${left}%` }}
                  aria-label={chapterAriaLabel(chapter)}
                  aria-current={isActive ? 'true' : undefined}
                  onClick={() => seek(chapter.t)}
                >
                  <span className="replay-chapter__mark" aria-hidden="true" />
                  <span className="replay-chapter__tip" aria-hidden="true">
                    <strong className="replay-chapter__tip-title">{chapter.label}</strong>
                    {chapter.items.length > 1 ? (
                      <span className="replay-chapter__tip-list">{chapter.detail}</span>
                    ) : null}
                  </span>
                </button>
              );
            })}
            <span className="replay-playhead" style={{ left: `${percent}%` }} aria-hidden="true" />
          </div>

          <div className="replay-rail">
            <div className="replay-track" aria-hidden="true">
              <span className="replay-track__fill" style={{ width: `${percent}%` }} />
            </div>

            <input
              className="replay-range"
              type="range"
              min={0}
              max={duration}
              step={0.1}
              value={time}
              aria-label="Position dans la course"
              aria-valuetext={`${formatRaceTime(time)} sur ${formatRaceTime(duration)}`}
              onChange={(event) => seek(Number(event.currentTarget.value))}
            />
          </div>
        </div>

        <p className="replay-now">
          {active ? (
            <>
              <span className={`replay-now__kind replay-now__kind--${active.kind}`}>
                {KIND_LABELS[active.kind]}
              </span>
              <span className="replay-now__label">{cleanLabel(active.label)}</span>
            </>
          ) : (
            <span className="replay-now__label">Départ de la course</span>
          )}
        </p>

        {followedName ? (
          <div className="replay-followbar has-athlete">
            <button
              type="button"
              className="replay-followbar__pick"
              aria-label={`Changer d'athlète suivi, ${followedName} sélectionné`}
              aria-expanded={pickerOpen}
              aria-controls={pickerOpen ? 'replay-picker-region' : undefined}
              onClick={() => setPickerOpen((value) => !value)}
            >
              <span className="replay-bib tnum">{followedBib ?? 'n/d'}</span>
              <span className="replay-followbar__text">
                <span className="replay-followbar__name">{followedName}</span>
                <span className="replay-followbar__meta">{followedMeta}</span>
              </span>
              <span className="replay-followbar__chevron" aria-hidden="true">
                <ChevronIcon />
              </span>
            </button>

            <button type="button" className="replay-quit" onClick={() => chooseAthlete(null)}>
              Quitter
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="replay-followbar replay-followbar--empty"
            aria-expanded={pickerOpen}
            aria-controls={pickerOpen ? 'replay-picker-region' : undefined}
            onClick={() => setPickerOpen((value) => !value)}
          >
            <span className="replay-followbar__icon" aria-hidden="true">
              <SearchIcon />
            </span>
            <span className="replay-followbar__text">
              <span className="replay-followbar__name">Suivre un athlète</span>
              <span className="replay-followbar__meta">Nom ou dossard, ou touchez une ligne du top 3</span>
            </span>
            <span className="replay-followbar__cta">Choisir</span>
          </button>
        )}

        {pickerOpen ? (
          <div id="replay-picker-region">
            <ReplayAthletePicker
              roster={athletes}
              selectedId={selectedAthleteId}
              onSelect={chooseAthlete}
              onClose={closePicker}
            />
          </div>
        ) : null}

        <div className="replay-controls">
          <div className="replay-transport" role="group" aria-label="Lecture">
            <button
              type="button"
              className="replay-play"
              onClick={togglePlay}
              aria-label={playing ? 'Mettre en pause' : 'Lancer la lecture'}
            >
              {playing ? <PauseIcon /> : <PlayIcon />}
            </button>
            <button
              type="button"
              className="replay-jump"
              aria-label="Reculer de 10 secondes"
              onClick={() => seek(timeRef.current - 10)}
            >
              -10 s
            </button>
            <button
              type="button"
              className="replay-jump"
              aria-label="Avancer de 10 secondes"
              onClick={() => seek(timeRef.current + 10)}
            >
              +10 s
            </button>
          </div>

          <div className="replay-group replay-speeds" role="group" aria-label="Vitesse de lecture">
            {SPEEDS.map((value) => (
              <button
                key={value}
                type="button"
                className="replay-seg"
                aria-pressed={speed === value}
                aria-label={`Vitesse ${formatSpeed(value)}`}
                onClick={() => changeSpeed(value)}
              >
                {formatSpeed(value)}
              </button>
            ))}
          </div>

          <div className="replay-group replay-modes" role="group" aria-label="Mode de reconstitution">
            <button
              type="button"
              className="replay-seg"
              aria-pressed={mode === 'continuous'}
              onClick={() => changeMode('continuous')}
            >
              {MODE_LABELS.continuous}
            </button>
            <button
              type="button"
              className="replay-seg"
              aria-pressed={mode === 'facts'}
              onClick={() => changeMode('facts')}
            >
              {MODE_LABELS.facts}
            </button>
          </div>
        </div>
      </div>

      {targetSubject && (targetSubject.phase === 'shooting' || targetSubject.shooting.length > 0) ? (
        <TargetStrip athlete={targetSubject} t={time} paused={!playing} />
      ) : null}

      <div className="replay-data">
        <p className="replay-data__label">Données de course</p>
        <div className={`replay-board${shootingSubject ? '' : ' replay-board--solo'}`}>
          <ReplayGapBoard
            frame={viewFrame}
            time={time}
            selectedId={selectedAthleteId}
            onSelect={chooseAthlete}
            facts={mode === 'facts'}
          />
          {shootingSubject ? (
            <ReplayShootingCard
              athlete={shootingSubject}
              frameAthlete={shootingFrame}
              pattern={pattern}
              stages={stageCount}
              followed={Boolean(followedRoster)}
              onFollow={() => chooseAthlete(shootingSubject.ibuId)}
            />
          ) : null}
        </div>
      </div>

      <div className="replay-notes">
        <p className="replay-hint">{startSummary(replay.start)}</p>
        <p className="replay-hint">{modeSummary(mode)}</p>
        <p className="replay-hint replay-hint--facts">
          Temps de passage, positions et écarts sont estimés à partir du temps final et des tirs
          officiels. Seuls le départ, les tirs et l'arrivée sont des faits IBU.
        </p>
        <p className="replay-keys">
          <span>
            <kbd>Espace</kbd> lecture
          </span>
          <span>
            <kbd>←</kbd>
            <kbd>→</kbd> 10 s
          </span>
          <span>
            <kbd>Échap</kbd> quitter le suivi
          </span>
        </p>
      </div>
    </section>
  );
}
