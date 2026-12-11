/** Selecteur d'athlete a suivre : recherche par nom ou dossard, au clavier. */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { AthleteState } from '../../data/types';
import { formatRaceTime } from '../../lib/time';
import { athleteMatches, sortRoster } from './replayView';

const LIST_ID = 'replay-athlete-options';

export const ReplayAthletePicker = memo(function ReplayAthletePicker({
  roster,
  selectedId,
  onSelect,
  onClose,
}: {
  roster: AthleteState[];
  selectedId: string | null;
  onSelect: (ibuId: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);

  const options = useMemo(
    () => sortRoster(roster.filter((athlete) => athleteMatches(athlete, query)), query, selectedId),
    [roster, query, selectedId],
  );

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  // Le champ prend le focus a l'ouverture : on peut taper tout de suite.
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // La ligne active suit le suivi en cours, sinon la premiere proposition.
  useEffect(() => {
    const index = options.findIndex((athlete) => athlete.ibuId === selectedId);
    setActive(index >= 0 ? index : 0);
  }, [options, selectedId]);

  // La ligne active reste visible dans la liste (clavier compris).
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const node = list.querySelector<HTMLElement>(`[data-index="${active}"]`);
    node?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  // Un toucher hors du panneau referme la recherche. Le bouton qui ouvre et
  // ferme la recherche fait exception : il bascule deja au clic, sinon la
  // fermeture ici suivie du basculement rouvrirait le panneau aussitot.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const container = containerRef.current;
      const target = event.target;
      if (!container || !(target instanceof Node) || container.contains(target)) return;
      if (target instanceof Element && target.closest('.replay-followbar')) return;
      closeRef.current();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, []);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((value) => Math.min(options.length - 1, value + 1));
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((value) => Math.max(0, value - 1));
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      const chosen = options[active];
      if (chosen) onSelect(chosen.ibuId);
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  };

  const activeOption = options[active];
  const relay = roster.some((athlete) => (athlete.legs?.length ?? 0) > 0);
  const noun = relay ? 'équipe' : 'athlète';

  return (
    <div className="replay-picker" ref={containerRef}>
      <label className="sr-only" htmlFor="replay-athlete-search">
        Rechercher un athlète par nom ou dossard
      </label>

      <div className="replay-picker__field">
        <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" focusable="false">
          <circle cx="7" cy="7" r="4.4" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path d="m10.4 10.4 3 3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
        <input
          ref={inputRef}
          id="replay-athlete-search"
          className="replay-picker__input"
          type="search"
          role="combobox"
          aria-expanded="true"
          aria-controls={LIST_ID}
          aria-autocomplete="list"
          aria-activedescendant={activeOption ? `replay-athlete-option-${active}` : undefined}
          placeholder="Nom ou dossard"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={handleKeyDown}
        />
        <button
          type="button"
          className="replay-picker__close"
          aria-label="Fermer la recherche"
          onClick={onClose}
        >
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
            <path
              d="m4 4 8 8M12 4l-8 8"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>

      {roster.length === 0 ? (
        <p className="replay-picker__empty">Liste des partants indisponible pour cette course.</p>
      ) : options.length === 0 ? (
        <p className="replay-picker__empty">Aucun athlète ne correspond à cette recherche.</p>
      ) : (
        <>
          <ul
            className="replay-picker__list"
            id={LIST_ID}
            role="listbox"
            aria-label="Athlètes à suivre"
            ref={listRef}
          >
            {options.map((athlete, index) => {
              const selected = athlete.ibuId === selectedId;
              return (
                <li
                  key={athlete.ibuId}
                  id={`replay-athlete-option-${index}`}
                  role="option"
                  aria-selected={selected}
                  data-index={index}
                  className={`replay-picker__option${index === active ? ' is-active' : ''}${
                    selected ? ' is-selected' : ''
                  }`}
                  onMouseEnter={() => setActive(index)}
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => onSelect(athlete.ibuId)}
                >
                  <span className="replay-picker__bib tnum">{athlete.bib ?? 'n/d'}</span>
                  <span className="replay-picker__identity">
                    <span className="replay-picker__full">{athlete.name}</span>
                    {athlete.shortName && athlete.shortName !== athlete.name ? (
                      <span className="replay-picker__short">{athlete.shortName}</span>
                    ) : null}
                  </span>
                  {athlete.startOffset && athlete.startOffset > 0.5 ? (
                    <span className="replay-picker__start tnum">
                      +{formatRaceTime(athlete.startOffset)}
                    </span>
                  ) : null}
                  <span className="replay-picker__nat">{athlete.nat}</span>
                </li>
              );
            })}
          </ul>
          <p className="replay-picker__hint">
            {options.length} {noun}
            {options.length > 1 ? 's' : ''} · flèches pour parcourir, Entrée pour suivre, Échap
            pour fermer.
          </p>
        </>
      )}
    </div>
  );
});
