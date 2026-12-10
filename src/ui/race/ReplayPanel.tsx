/** Panneau de replay : horloge, timeline de chapitres, modes et vitesses. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Replay, ReplayFrame, ReplayHighlight, ReplayMode } from '../../lib/replay';
import { formatRaceTime } from '../../lib/time';

/** Vitesses de lecture proposees. */
const SPEEDS = [1, 2, 4, 8] as const;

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

/** Chapitre affiche sur la timeline : un temps fort, ou un groupe de tirs. */
interface Chapter {
  key: string;
  /** instant du premier temps fort du chapitre */
  t: number;
  /** indices des temps forts regroupes dans `replay.highlights` */
  from: number;
  to: number;
  items: ReplayHighlight[];
  label: string;
  detail: string;
  kind: ReplayHighlight['kind'];
}

/**
 * Regroupe les passages au pas de tir d'un meme pas de tir qui tombent
 * quasiment au meme instant (departs simultanes) : cinq traits superposes
 * seraient incliquables. Les libelles individuels restent dans l'infobulle.
 */
function buildChapters(highlights: ReplayHighlight[], duration: number): Chapter[] {
  const threshold = Math.max(10, duration * 0.02);
  const chapters: Chapter[] = [];

  highlights.forEach((highlight, index) => {
    const last = chapters[chapters.length - 1];
    const previous = last ? last.items[last.items.length - 1] : undefined;

    const merge =
      last !== undefined &&
      previous !== undefined &&
      highlight.kind === 'shooting' &&
      previous.kind === 'shooting' &&
      highlight.stage === previous.stage &&
      highlight.t - previous.t <= threshold;

    if (merge && last) {
      last.items.push(highlight);
      last.to = index;
      return;
    }

    chapters.push({
      key: `${highlight.kind}-${highlight.athleteId ?? 'course'}-${highlight.stage ?? 0}-${highlight.t.toFixed(2)}`,
      t: highlight.t,
      from: index,
      to: index,
      items: [highlight],
      label: highlight.label,
      detail: '',
      kind: highlight.kind,
    });
  });

  for (const chapter of chapters) {
    if (chapter.items.length === 1) {
      chapter.detail = `${formatRaceTime(chapter.t)} — ${chapter.items[0].label}`;
      continue;
    }

    const stageText = chapter.items[0].label.split(' — ')[0];
    chapter.label = `${stageText} · ${chapter.items.length} passages`;
    chapter.detail = chapter.items
      .map((item) => `${formatRaceTime(item.t)} ${item.label}`)
      .join(' · ');
  }

  return chapters;
}

/** Libelle accessible d'un chapitre (groupe compris). */
function chapterAriaLabel(chapter: Chapter): string {
  return `${formatRaceTime(chapter.t)} — ${chapter.label}. ${chapter.detail}`;
}

function PlayIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
      <path d="M5 3.3 12.4 8 5 12.7z" fill="currentColor" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
      <rect x="4" y="3" width="3" height="10" rx="1" fill="currentColor" />
      <rect x="9" y="3" width="3" height="10" rx="1" fill="currentColor" />
    </svg>
  );
}

export function ReplayPanel({
  replay,
  mode,
  onModeChange,
  selectedAthleteId,
  onTime,
}: {
  replay: Replay;
  mode: ReplayMode;
  onModeChange: (mode: ReplayMode) => void;
  selectedAthleteId: string | null;
  onTime: (frame: ReplayFrame) => void;
}) {
  const duration = replay.duration;

  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const [follow, setFollow] = useState(true);

  // References : la boucle d'animation lit toujours la derniere valeur sans
  // relancer d'effet a chaque rendu du parent.
  const timeRef = useRef(0);
  const replayRef = useRef(replay);
  const modeRef = useRef(mode);
  const speedRef = useRef(speed);
  const followRef = useRef(follow);
  const onTimeRef = useRef(onTime);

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
    followRef.current = follow;
  }, [follow]);

  /** Envoie l'image courante a l'ecran Course (scene 3D). */
  const emit = useCallback((instant: number, frameMode: ReplayMode) => {
    onTimeRef.current(replayRef.current.at(instant, frameMode));
  }, []);

  // Changement de mode venu du parent : on renvoie tout de suite une image.
  useEffect(() => {
    if (modeRef.current === mode) return;
    modeRef.current = mode;
    emit(timeRef.current, mode);
  }, [mode, emit]);

  // Changement de selection : si le suivi est actif, on recale la scene.
  useEffect(() => {
    if (followRef.current && selectedAthleteId) emit(timeRef.current, modeRef.current);
  }, [selectedAthleteId, emit]);

  // Nouvelle course (duree differente) : retour au depart, a l'arret.
  useEffect(() => {
    timeRef.current = 0;
    setTime(0);
    setPlaying(false);
    emit(0, modeRef.current);
  }, [duration, emit]);

  // Horloge : avance le temps reel multiplie par la vitesse choisie.
  // Les images sont toujours transmises pendant la lecture : c'est ce qui
  // fait avancer la scene. Le mode « suivre » ajoute un recalage explicite
  // quand l'athlete suivi change ou quand la lecture est a l'arret.
  useEffect(() => {
    if (!playing) return undefined;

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
        setPlaying(false);
        return;
      }

      handle = requestAnimationFrame(tick);
    };

    handle = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(handle);
  }, [playing]);

  const seek = useCallback(
    (value: number) => {
      const next = Math.min(duration, Math.max(0, value));
      timeRef.current = next;
      setTime(next);
      emit(next, modeRef.current);
    },
    [duration, emit],
  );

  const togglePlay = useCallback(() => {
    if (playing) {
      setPlaying(false);
      return;
    }

    // Relancer depuis la fin repart du depart.
    if (timeRef.current >= duration - 0.05) {
      timeRef.current = 0;
      setTime(0);
      emit(0, modeRef.current);
    }

    setPlaying(true);
  }, [playing, duration, emit]);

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

  const ratio = duration > 0 ? Math.min(1, Math.max(0, time / duration)) : 0;
  const percent = ratio * 100;

  // Chapitre actif : le dernier temps fort deja franchi.
  let activeIndex = -1;
  for (let index = 0; index < replay.highlights.length; index += 1) {
    if (replay.highlights[index].t <= time + 0.05) activeIndex = index;
  }
  const active = activeIndex >= 0 ? replay.highlights[activeIndex] : null;

  const chapters = useMemo(
    () => buildChapters(replay.highlights, duration),
    [replay.highlights, duration],
  );
  const activeChapter = chapters.findIndex(
    (chapter) => activeIndex >= chapter.from && activeIndex <= chapter.to,
  );

  return (
    <section className="replay-panel" aria-label="Replay de la course">
      <div className="replay-head">
        <p className="replay-eyebrow">Replay</p>
        <p className="replay-meta tnum">
          {formatRaceTime(time)} / {formatRaceTime(duration)}
        </p>
      </div>

      <div className="replay-chapters" role="group" aria-label="Chapitres de la course">
        {chapters.map((chapter, index) => {
          const ratio = duration > 0 ? chapter.t / duration : 0;
          const left = ratio * 100;
          const isActive = index === activeChapter;
          const align = ratio < 0.25 ? 'start' : ratio > 0.75 ? 'end' : null;
          return (
            <button
              key={chapter.key}
              type="button"
              className={`replay-chapter replay-chapter--${chapter.kind}${align ? ` replay-chapter--tip-${align}` : ''}${isActive ? ' is-active' : ''}`}
              style={{ left: `${left}%` }}
              aria-label={chapterAriaLabel(chapter)}
              aria-current={isActive ? 'true' : undefined}
              onClick={() => seek(chapter.t)}
            >
              <span className="replay-chapter__mark" aria-hidden="true" />
              <span className="replay-chapter__tip" aria-hidden="true">
                <strong className="replay-chapter__tip-title">{chapter.label}</strong>
                {chapter.items.length > 1 ? (
                  <span className="replay-chapter__tip-list">
                    {chapter.items
                      .slice(0, 4)
                      .map((item) => `${formatRaceTime(item.t)} ${item.label}`)
                      .join(' · ')}
                    {chapter.items.length > 4 ? ' · …' : ''}
                  </span>
                ) : null}
              </span>
            </button>
          );
        })}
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

      <p className="replay-now">
        {active ? (
          <>
            <span className={`replay-now__kind replay-now__kind--${active.kind}`}>
              {KIND_LABELS[active.kind]}
            </span>
            <span className="replay-now__label">{active.label}</span>
          </>
        ) : (
          <span className="replay-now__label">Départ de la course</span>
        )}
      </p>

      <div className="replay-controls">
        <button
          type="button"
          className="replay-play"
          onClick={togglePlay}
          aria-label={playing ? 'Mettre en pause' : 'Lancer la lecture'}
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>

        <div className="replay-group" role="group" aria-label="Vitesse de lecture">
          {SPEEDS.map((value) => (
            <button
              key={value}
              type="button"
              className="replay-seg"
              aria-pressed={speed === value}
              aria-label={`Vitesse ×${value}`}
              onClick={() => setSpeed(value)}
            >
              ×{value}
            </button>
          ))}
        </div>

        <div className="replay-group" role="group" aria-label="Mode de reconstitution">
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

        <button
          type="button"
          className="replay-follow"
          aria-pressed={follow}
          title={
            selectedAthleteId
              ? "Recaler la caméra sur l'athlète sélectionné à chaque image"
              : "Sélectionnez un athlète dans le classement pour recaler la caméra"
          }
          onClick={() => setFollow((value) => !value)}
        >
          Suivre l'athlète
        </button>
      </div>

      <p className="replay-hint">
        Temps de passage estimés à partir du temps final et des tirs officiels.
      </p>

      {replay.staggeredStarts === false ? (
        <p className="replay-hint">
          Départs simultanés : les heures de départ individuelles ne sont pas fournies.
        </p>
      ) : null}

      {mode === 'facts' ? (
        <p className="replay-hint replay-hint--facts">
          Les athlètes n'apparaissent qu'aux instants officiels : départ, pas de tir, arrivée.
        </p>
      ) : null}
    </section>
  );
}
