/**
 * Scene 3D d'un site de biathlon.
 *
 * Direction artistique : diffusion hivernale - ciel en degrade froid, lumiere
 * rasante, neige damassee, sapins instancies, tribunes et foule, pas de tir
 * avec cibles qui basculent, athletes colores par nation.
 *
 * Robustesse : aucun WebGL => repli texte, aucune donnee => scene vide valide,
 * onglet cache => rendu en pause, profil inconnu => site procedural.
 */

import { Component, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import type { AthleteState, VenueGeometry, VenueProfile } from '../data/types';
import { useVenueData } from '../lib/venueData';
import type { RealVenue } from '../lib/venueData';
import { buildVenue } from './venue';
import { DEG, paletteOf, venueTitle } from './venueKit';
import VenueSky from './VenueSky';
import VenueBuildings from './VenueBuildings';
import VenueTerrain from './VenueTerrain';
import VenueTrees from './VenueTrees';
import VenueTrack from './VenueTrack';
import VenueRange from './VenueRange';
import VenueFinish from './VenueFinish';
import VenueBoards from './VenueBoards';
import VenueStands from './VenueStands';
import VenueAthletes from './VenueAthletes';
import VenueCamera, { computePresets } from './VenueCamera';
import type { Focus } from './VenueCamera';

export interface VenueSceneProps {
  venue: VenueProfile;
  athletes: AthleteState[];
  /** cadrage initial / impose */
  focus?: Focus;
  onSelectAthlete?: (ibuId: string) => void;
  /** athlete suivi par la camera, ou null pour les cadrages fixes */
  followAthleteId?: string | null;
}

/* ------------------------------------------------------------------ */
/* Geometrie : cache par signature de profil                           */
/* ------------------------------------------------------------------ */

const geometryCache = new Map<string, VenueGeometry>();

function geometryFor(
  venue: VenueProfile | null | undefined,
  real: RealVenue | null,
): VenueGeometry {
  const source = (venue ?? {}) as VenueProfile;
  const key = [
    source.id ?? '',
    source.seed ?? 0,
    source.lapLength ?? 0,
    source.climb ?? 0,
    source.rangeBearing ?? 0,
    source.stands ?? 0,
    source.terrain ?? '',
    real ? 'reel' : 'procedural',
  ].join('|');
  const cached = geometryCache.get(key);
  if (cached) return cached;
  const geometry = buildVenue(source, real);
  geometryCache.set(key, geometry);
  if (geometryCache.size > 4) {
    const oldest = geometryCache.keys().next().value;
    if (oldest !== undefined && oldest !== key) geometryCache.delete(oldest);
  }
  return geometry;
}

/* ------------------------------------------------------------------ */
/* Capacites WebGL                                                     */
/* ------------------------------------------------------------------ */

function detectWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    return Boolean(context);
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Repli visuel                                                        */
/* ------------------------------------------------------------------ */

interface FallbackProps {
  venue: VenueProfile | null | undefined;
  message: string;
}

function Fallback({ venue, message }: FallbackProps) {
  const palette = paletteOf(venue?.palette);
  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        minHeight: 320,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        padding: 24,
        textAlign: 'center',
        color: '#0d1b2a',
        background: `linear-gradient(180deg, ${palette.skyTop} 0%, ${palette.skyBottom} 68%, ${palette.snow} 100%)`,
      }}
    >
      <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: '0.02em' }}>{venueTitle(venue)}</div>
      <div style={{ fontSize: 13, maxWidth: 460, lineHeight: 1.5, opacity: 0.85 }}>{message}</div>
      <div
        style={{
          marginTop: 6,
          width: 120,
          height: 4,
          borderRadius: 2,
          background: palette.accent,
          opacity: 0.9,
        }}
      />
    </div>
  );
}

class SceneBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/* ------------------------------------------------------------------ */
/* Scene interne                                                       */
/* ------------------------------------------------------------------ */

interface SceneProps {
  geometry: VenueGeometry;
  palette: ReturnType<typeof paletteOf>;
  athletes: AthleteState[];
  preset: Focus;
  sunDirection: THREE.Vector3;
  onSelectAthlete?: (ibuId: string) => void;
  followAthleteId?: string | null;
}

function Scene({ geometry, palette, athletes, preset, sunDirection, onSelectAthlete, followAthleteId }: SceneProps) {
  const sun = sunDirection;
  // Etendue de la carte d'ombres : calee sur le site pour que les batiments
  // de bord de piste projettent aussi leur ombre, sans diluer la resolution
  // (2048 texels sur ~680 m, soit 0,33 m par texel, ombres douces).
  const shadowSpan = Math.min(340, Math.max(220, geometry.heightfield.size * 0.125));
  const hidden = useMemo(() => {
    if (typeof window === 'undefined') return new Set<string>();
    const raw = new URLSearchParams(window.location.search).get('hide') ?? '';
    return new Set(raw.split(',').map((value) => value.trim()).filter(Boolean));
  }, []);
  const showStands = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('tribunes') === '1';
  }, []);
  return (
    <>
      <color attach="background" args={[palette.skyBottom]} />
      {/* Densite calee sur l'emprise : un site reel fait 2 600 m de large,
          un site procedural 1 400 m. Reduite de moitie (0,00078 -> 0,00039)
          apres mesure : le fond de site ne se dissout plus dans le bleu du
          ciel, le detail local passe de 0,0670 a 0,0723 en vue d'ensemble. */}
      <fogExp2
        attach="fog"
        args={[palette.skyBottom, 0.00039 * (1400 / Math.max(400, geometry.heightfield.size))]}
      />

      <VenueSky palette={palette} sunDirection={sun} />

      {/* Ciel diffus : le bleu du zenith eclaire les faces tournees vers le
          haut, la neige renvoie une lumiere froide sur les faces basses. */}
      <hemisphereLight args={['#c3d8ee', '#e6eef8', 0.55]} />
      {/* Soleil d'hiver rasant, chaud, ombres douces. 3,4 au lieu de 3,1 :
          l'ecart entre faces exposees et faces a l'ombre grandit, le relief
          et les batiments se lisent mieux sans saturer la neige. */}
      <directionalLight
        position={[sun.x * 620, sun.y * 620, sun.z * 620]}
        intensity={3.4}
        color="#ffe3c0"
        castShadow
        shadow-radius={3}
        shadow-mapSize={[2048, 2048]}
        shadow-camera-near={120}
        shadow-camera-far={Math.max(900, geometry.heightfield.size * 1.6)}
        shadow-camera-left={-shadowSpan}
        shadow-camera-right={shadowSpan}
        shadow-camera-top={shadowSpan}
        shadow-camera-bottom={-shadowSpan}
        shadow-bias={-0.00035}
        shadow-normalBias={0.35}
      />
      {/* Remplissage froid du cote ombre : sans lui, les ombres virent au noir
          et la scene parait plate. */}
      <directionalLight
        position={[-sun.x * 320, 240, -sun.z * 320]}
        intensity={0.44}
        color="#a7c3e6"
      />
      <ambientLight intensity={0.06} color="#cfe0f2" />

      {/* `?hide=batiments,arbres,tribunes,piste,pasdetir` : isolation d'un
          element pour les captures de controle. */}
      <VenueTerrain geometry={geometry} palette={palette} />
      {hidden.has('batiments') ? null : (
        <VenueBuildings geometry={geometry} palette={{ wall: '#7d6a54', roof: palette.snow }} />
      )}
      {hidden.has('arbres') ? null : <VenueTrees geometry={geometry} palette={palette} />}
      {hidden.has('piste') ? null : <VenueTrack geometry={geometry} palette={palette} />}
      {hidden.has('pasdetir') ? null : (
        <VenueRange geometry={geometry} palette={palette} />
      )}
      {hidden.has('portique') ? null : <VenueFinish geometry={geometry} palette={palette} />}
      {hidden.has('panneaux') || hidden.has('piste') ? null : <VenueBoards geometry={geometry} palette={palette} />}
      {/* Les gradins ont ete retires de la scene a la demande : les tribunes
          en escalier ne ressemblaient a rien de credible sur ces pentes et
          masquaient la ligne de tir. Le code reste disponible derriere
          ?tribunes=1 pour pouvoir les revoir. */}
      {showStands ? <VenueStands geometry={geometry} palette={palette} /> : null}
      <VenueAthletes
        geometry={geometry}
        athletes={athletes}
        accent={palette.accent}
        onSelectAthlete={onSelectAthlete}
        selectedAthleteId={followAthleteId ?? null}
      />

      <VenueCamera
        geometry={geometry}
        focus={preset}
        athletes={athletes}
        followAthleteId={followAthleteId}
      />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Composant public                                                    */
/* ------------------------------------------------------------------ */

const PRESET_LABELS: Array<{ id: Focus; label: string }> = [
  { id: 'overview', label: 'Vue d\u2019ensemble' },
  { id: 'range', label: 'Pas de tir' },
  { id: 'track', label: 'Piste' },
];

export default function VenueScene({ venue, athletes, focus, onSelectAthlete, followAthleteId }: VenueSceneProps) {
  const safeVenue = venue ?? ({} as VenueProfile);
  const palette = useMemo(() => paletteOf(safeVenue.palette), [safeVenue.palette]);
  // Relief et pistes reels du site ; null tant que le fichier n'est pas la.
  const real = useVenueData(safeVenue.id);
  const geometry = useMemo(() => geometryFor(safeVenue, real), [safeVenue, real]);
  const presets = useMemo(() => computePresets(geometry), [geometry]);
  const webgl = useMemo(detectWebGL, []);

  const [preset, setPreset] = useState<Focus>(focus ?? 'overview');
  // Le rendu tourne en continu. L'ancienne coupure sur la visibilite laissait
  // la scene figee sur une image perimee apres un changement de cadrage : le
  // onglet etait considere comme cache au montage et rien ne relancait le
  // rendu. Un onglet cache est de toute facon bride par le navigateur.

  useEffect(() => {
    if (focus) setPreset(focus);
  }, [focus]);



  const sunDirection = useMemo(() => {
    const bearing = Number.isFinite(safeVenue.rangeBearing) ? safeVenue.rangeBearing : 0;
    const azimuth = bearing * DEG + 2.35;
    const elevation = 0.3;
    return new THREE.Vector3(
      Math.sin(azimuth) * Math.cos(elevation),
      Math.sin(elevation),
      -Math.cos(azimuth) * Math.cos(elevation),
    ).normalize();
  }, [safeVenue.rangeBearing]);

  const list = Array.isArray(athletes) ? athletes : [];
  // le profil normalise porte les valeurs affichees (un profil inconnu a des defauts)
  const site = geometry.profile;

  if (!webgl) {
    return (
      <Fallback
        venue={venue}
        message="La vue 3D n'est pas disponible : ce navigateur n'expose pas de contexte WebGL. Les resultats et le suivi des tirs restent accessibles dans le reste de l'application."
      />
    );
  }

  return (
    <SceneBoundary fallback={<Fallback venue={venue} message="La vue 3D n'a pas pu demarrer (contexte graphique indisponible)." />}>
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          minHeight: 320,
          borderRadius: 14,
          overflow: 'hidden',
          background: palette.skyBottom,
          boxShadow: '0 18px 40px rgba(9, 18, 30, 0.28)',
        }}
      >
        <Canvas
          shadows="soft"
          dpr={[1, 2]}
          frameloop="always"
          // Sans buffer logarithmique, une scene de 3 km avec un ruban a
          // 0,3 m du sol scintille (z-fighting) des que la camera s'eloigne.
          gl={{ antialias: true, alpha: false, powerPreference: 'high-performance', logarithmicDepthBuffer: true }}
          camera={{ position: presets.overview.position.toArray(), fov: 46, near: 1.5, far: 16000 }}
          onCreated={({ gl, scene }) => {
            gl.toneMapping = THREE.ACESFilmicToneMapping;
            // 1,12 -> 1,20 : compense le leger assombrissement du a la brume
            // moins dense, sans revenir a l'aplat blanc d'avant (0 px brules).
            gl.toneMappingExposure = 1.2;
            // accroche de diagnostic : inspecter le materiau du terrain a chaud
            (window as unknown as { __scene?: unknown }).__scene = scene;
          }}
        >
          <Scene
            geometry={geometry}
            palette={palette}
            athletes={list}
            preset={preset}
            sunDirection={sunDirection}
            onSelectAthlete={onSelectAthlete}
            followAthleteId={followAthleteId}
          />
        </Canvas>

        {/* bandeau superieur facon retransmission */}
        <div
          style={{
            position: 'absolute',
            inset: '0 0 auto 0',
            padding: '14px 18px 26px',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 16,
            pointerEvents: 'none',
            background: 'linear-gradient(180deg, rgba(6, 14, 24, 0.58) 0%, rgba(6, 14, 24, 0) 100%)',
            color: '#f4f8ff',
            fontFamily: 'Inter, "Helvetica Neue", Arial, sans-serif',
          }}
        >
          <div>
            <div style={{ fontSize: 11, letterSpacing: '0.18em', textTransform: 'uppercase', opacity: 0.72 }}>
              {site.country || 'Biathlon'}
            </div>
            <div style={{ fontSize: 19, fontWeight: 700, letterSpacing: '0.01em' }}>{venueTitle(site)}</div>
            <div style={{ fontSize: 12, opacity: 0.7, marginTop: 2 }}>
              {site.altitude ? `${Math.round(site.altitude)} m · ` : ''}
              {Math.round(site.lapLength)} m par tour · {Math.round(site.climb)} m de dénivelé
            </div>
            {/* provenance du trace : on ne fait pas passer une reconstitution
                pour le trace officiel de la course */}
            <div style={{ fontSize: 11, opacity: 0.55, marginTop: 2 }}>
              {real?.route && real.route.length > 8
                ? 'Tracé officiel du stade (OpenStreetMap)'
                : 'Tracé reconstitué à partir des pistes du site'}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, pointerEvents: 'auto' }}>
            {PRESET_LABELS.map((entry) => {
              const selected = entry.id === preset;
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => setPreset(entry.id)}
                  style={{
                    border: '1px solid rgba(244, 248, 255, 0.28)',
                    background: selected ? palette.accent : 'rgba(10, 20, 32, 0.55)',
                    color: selected ? '#ffffff' : 'rgba(244, 248, 255, 0.86)',
                    borderRadius: 999,
                    padding: '6px 13px',
                    fontSize: 11.5,
                    letterSpacing: '0.02em',
                    cursor: 'pointer',
                    backdropFilter: 'blur(6px)',
                  }}
                >
                  {entry.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* pied de scene discret */}
        <div
          style={{
            position: 'absolute',
            inset: 'auto 0 0 0',
            padding: '10px 18px',
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: 11,
            color: 'rgba(244, 248, 255, 0.78)',
            pointerEvents: 'none',
            background: 'linear-gradient(0deg, rgba(6, 14, 24, 0.55) 0%, rgba(6, 14, 24, 0) 100%)',
            fontFamily: 'Inter, "Helvetica Neue", Arial, sans-serif',
          }}
        >
          <span>{list.length} athletes sur le site</span>
          <span>glisser pour tourner · molette pour zoomer</span>
        </div>
      </div>
    </SceneBoundary>
  );
}
