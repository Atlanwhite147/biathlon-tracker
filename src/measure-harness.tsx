/**
 * Harnais de mesure TEMPORAIRE (supprime avant livraison).
 *
 * Il monte les composants reels (terrain, arbres, batiments, ciel) avec une
 * lumiere et un brouillard recopies de VenueScene, rend une frame a taille
 * fixe sur framebuffer non preserve, relit les pixels et publie des
 * statistiques dans #stats. Aucune requete distante : orthophoto locale.
 */
import { StrictMode, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Canvas, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { VenueGeometry, VenuePalette, VenueProfile } from './data/types';
import { useVenueData } from './lib/venueData';
import { buildVenue } from './three/venue';
import { paletteOf } from './three/venueKit';
import { DEG } from './three/venueKit';
import VenueSky from './three/VenueSky';
import VenueBuildings from './three/VenueBuildings';
import VenueTerrain from './three/VenueTerrain';
import VenueTrees from './three/VenueTrees';
import { computePresets } from './three/VenueCamera';
import { venueById } from './data/venues';

const params = new URLSearchParams(window.location.search);
const VENUE = params.get('venue') ?? 'hochfilzen';
const FOCUS = (params.get('focus') ?? 'overview') as 'overview' | 'range' | 'track';
const SHADOWS = params.get('shadows') !== '0';
/** mode de diagnostic : neutralise une couche de neige du terrain */
const MODE = params.get('mode') ?? '';
const HIDE = new Set((params.get('hide') ?? '').split(',').filter(Boolean));

const W = 720;
const H = 405;

interface Stats {
  calls: number;
  triangles: number;
  meshes: number;
  instanced: number;
  staticVerts: number;
  instancedVerts: number;
  lumaMean: number;
  lumaStd: number;
  lumaP5: number;
  lumaP50: number;
  lumaP95: number;
  blown: number;
  veryDark: number;
  detail: number;
  groundMean: number;
  groundStd: number;
}

function analyse(gl: THREE.WebGLRenderer): Stats {
  const renderer = gl.getContext();
  const pixels = new Uint8Array(W * H * 4);
  renderer.readPixels(0, 0, W, H, renderer.RGBA, renderer.UNSIGNED_BYTE, pixels);
  const luma = new Float32Array(W * H);
  for (let i = 0; i < W * H; i += 1) {
    const r = pixels[i * 4] / 255;
    const g = pixels[i * 4 + 1] / 255;
    const b = pixels[i * 4 + 2] / 255;
    luma[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const sorted = Float32Array.from(luma).sort();
  const pick = (q: number): number => sorted[Math.min(sorted.length - 1, Math.round(q * (sorted.length - 1)))];
  let sum = 0;
  let sum2 = 0;
  for (let i = 0; i < luma.length; i += 1) {
    sum += luma[i];
    sum2 += luma[i] * luma[i];
  }
  const mean = sum / luma.length;
  const std = Math.sqrt(Math.max(0, sum2 / luma.length - mean * mean));

  // detail : ecart a une moyenne locale (boite 9x9), en luminance
  const box = new Float32Array(W * H);
  const radius = 4;
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      let acc = 0;
      let n = 0;
      for (let dy = -radius; dy <= radius; dy += 1) {
        const yy = y + dy;
        if (yy < 0 || yy >= H) continue;
        for (let dx = -radius; dx <= radius; dx += 1) {
          const xx = x + dx;
          if (xx < 0 || xx >= W) continue;
          acc += luma[yy * W + xx];
          n += 1;
        }
      }
      box[y * W + x] = acc / n;
    }
  }
  let dsum = 0;
  let dsum2 = 0;
  let ground = 0;
  let ground2 = 0;
  let groundCount = 0;
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const i = y * W + x;
      const d = luma[i] - box[i];
      dsum += d;
      dsum2 += d * d;
      if (y < H * 0.3) {
        ground += luma[i];
        ground2 += luma[i] * luma[i];
        groundCount += 1;
      }
    }
  }
  const detail = Math.sqrt(Math.max(0, dsum2 / luma.length - (dsum / luma.length) ** 2));
  const groundMean = ground / Math.max(1, groundCount);
  const groundStd = Math.sqrt(Math.max(0, ground2 / Math.max(1, groundCount) - groundMean * groundMean));

  let blown = 0;
  let veryDark = 0;
  for (let i = 0; i < luma.length; i += 1) {
    if (luma[i] > 0.9) blown += 1;
    if (luma[i] < 0.3) veryDark += 1;
  }

  let meshes = 0;
  let instanced = 0;
  let staticVerts = 0;
  let instancedVerts = 0;
  const scene = (gl as unknown as { __scene?: THREE.Scene }).__scene;
  scene?.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    meshes += 1;
    const count = mesh.geometry?.attributes.position?.count ?? 0;
    staticVerts += count;
    if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
      instanced += 1;
      instancedVerts += count * (mesh as THREE.InstancedMesh).count;
    }
  });

  return {
    calls: gl.info.render.calls,
    triangles: gl.info.render.triangles,
    meshes,
    instanced,
    staticVerts,
    instancedVerts,
    lumaMean: mean,
    lumaStd: std,
    lumaP5: pick(0.05),
    lumaP50: pick(0.5),
    lumaP95: pick(0.95),
    blown: blown / luma.length,
    veryDark: veryDark / luma.length,
    detail,
    groundMean,
    groundStd,
  };
}

function tuneTerrain(scene: THREE.Scene): void {
  let terrain: THREE.Mesh | null = null;
  let best = 0;
  scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const material = mesh.material as THREE.MeshStandardMaterial;
    if (!material || !material.map || !material.map.image) return;
    const count = mesh.geometry?.attributes.position?.count ?? 0;
    if (count > best) {
      best = count;
      terrain = mesh;
    }
  });
  if (!terrain) return;
  const material = (terrain as THREE.Mesh).material as THREE.MeshStandardMaterial;
  if (MODE === 'nonormal') material.normalScale.set(0, 0);
  if (MODE === 'norough') material.roughnessMap = null;
  if (MODE === 'flat') {
    material.normalScale.set(0, 0);
    material.roughnessMap = null;
    material.roughness = 1;
  }
  material.needsUpdate = true;
}

function StatsProbe({ ready }: { ready: boolean }) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const done = useRef(false);

  useEffect(() => {
    if (!ready || done.current) return;
    const timer = window.setTimeout(() => {
      tuneTerrain(scene);
      // trois frames : textures televersees, matrice d'ombre rendue
      for (let i = 0; i < 2; i += 1) gl.render(scene, camera);
      gl.render(scene, camera);
      const stats = analyse(gl);
      done.current = true;
      const text = JSON.stringify(stats);
      document.getElementById('stats')!.textContent = `STATS ${text}`;
      document.title = `STATS ${text}`;
    }, 400);
    return () => window.clearTimeout(timer);
  }, [ready, gl, scene, camera]);
  return null;
}

function TerrainReady({ onReady }: { onReady: () => void }) {
  const scene = useThree((state) => state.scene);
  useEffect(() => {
    let alive = true;
    const timer = window.setInterval(() => {
      let found = false;
      scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh || !mesh.material) return;
        const material = mesh.material as THREE.MeshStandardMaterial;
        if (material.map && material.map.image) found = true;
      });
      if (found && alive) {
        onReady();
        window.clearInterval(timer);
      }
    }, 150);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [scene, onReady]);
  return null;
}

function Scene({ geometry, palette }: { geometry: VenueGeometry; palette: VenuePalette }) {
  const [ready, setReady] = useState(false);
  const sunDirection = useMemo(() => {
    const bearing = Number.isFinite(geometry.profile.rangeBearing) ? geometry.profile.rangeBearing : 0;
    const azimuth = bearing * DEG + 2.35;
    const elevation = 0.3;
    return new THREE.Vector3(
      Math.sin(azimuth) * Math.cos(elevation),
      Math.sin(elevation),
      -Math.cos(azimuth) * Math.cos(elevation),
    ).normalize();
  }, [geometry]);
  const sun = sunDirection;
  const shadowSpan = Math.min(340, Math.max(220, geometry.heightfield.size * 0.125));

  return (
    <>
      <color attach="background" args={[palette.skyBottom]} />
      <fogExp2
        attach="fog"
        args={[palette.skyBottom, 0.00078 * (1400 / Math.max(400, geometry.heightfield.size))]}
      />
      <VenueSky palette={palette} sunDirection={sun} />
      <hemisphereLight args={['#c3d8ee', '#e6eef8', 0.55]} />
      <directionalLight
        position={[sun.x * 620, sun.y * 620, sun.z * 620]}
        intensity={3.1}
        color="#ffe3c0"
        castShadow={SHADOWS}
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
      <directionalLight position={[-sun.x * 320, 240, -sun.z * 320]} intensity={0.44} color="#a7c3e6" />
      <ambientLight intensity={0.06} color="#cfe0f2" />

      <VenueTerrain geometry={geometry} palette={palette} />
      {HIDE.has('batiments') ? null : (
        <VenueBuildings geometry={geometry} palette={{ wall: '#7d6a54', roof: palette.snow }} />
      )}
      {HIDE.has('arbres') ? null : <VenueTrees geometry={geometry} palette={palette} />}

      <StatsProbe ready={ready} />
      <TerrainReady onReady={() => setReady(true)} />
    </>
  );
}

function App() {
  const real = useVenueData(VENUE);
  const geometry = useMemo(
    () => buildVenue(venueById(VENUE) ?? ({ id: VENUE } as VenueProfile), real),
    [real],
  );
  const palette = useMemo(() => paletteOf(geometry.profile.palette), [geometry]);
  const presets = useMemo(() => computePresets(geometry, W / H, 46), [geometry]);
  const preset = presets[FOCUS];

  return (
    <div id="stage">
      <Canvas
        shadows={SHADOWS ? 'soft' : false}
        dpr={1}
        frameloop="always"
        gl={{ antialias: true, alpha: false, powerPreference: 'high-performance', logarithmicDepthBuffer: true }}
        camera={{ position: preset.position.toArray(), fov: 46, near: 1.5, far: 16000 }}
        onCreated={({ gl, scene, camera }) => {
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.12;
          (gl as unknown as { __scene?: THREE.Scene }).__scene = scene;
          camera.lookAt(preset.target);
          camera.updateProjectionMatrix();
        }}
      >
        <Scene geometry={geometry} palette={palette} />
      </Canvas>
    </div>
  );
}

createRoot(document.getElementById('stage')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
