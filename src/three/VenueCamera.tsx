/**
 * Camera : OrbitControls bride (jamais sous le sol) et trois cadrages
 * (overview / range / track) rejoints par interpolation dans useFrame.
 */

import { useEffect, useMemo, useRef } from 'react';
import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { VenueGeometry } from '../data/types';

export type Focus = 'overview' | 'range' | 'track';

export interface CameraPreset {
  position: THREE.Vector3;
  target: THREE.Vector3;
}

export type CameraPresets = Record<Focus, CameraPreset>;

interface ControlsLike {
  target: THREE.Vector3;
  update: () => void;
}

/** Cadrages calcules a partir de l'emprise du trace : valables pour tout site. */
export function computePresets(geometry: VenueGeometry): CameraPresets {
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  for (const p of geometry.track) {
    if (p.every((value) => Number.isFinite(value))) box.expandByPoint(point.set(p[0], p[1], p[2]));
  }
  if (box.isEmpty()) box.set(new THREE.Vector3(-200, 0, -200), new THREE.Vector3(200, 0, 200));

  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const radius = Math.max(180, Math.max(size.x, size.z) * 0.5);
  const line = geometry.shootingLines[0] ?? { stage: 0, x: 0, z: 0, facing: 0 };
  const facing = Number.isFinite(line.facing) ? line.facing : 0;
  const forward = new THREE.Vector3(Math.sin(facing), 0, Math.cos(facing));
  const right = new THREE.Vector3(Math.cos(facing), 0, -Math.sin(facing));
  const ground = new THREE.Vector3(0, 0, 0);

  const overviewPos = center
    .clone()
    .addScaledVector(forward, -radius * 0.9)
    .addScaledVector(right, -radius * 0.62)
    .add(new THREE.Vector3(0, radius * 0.95 + 120, 0));

  const rangePos = ground
    .clone()
    .add(new THREE.Vector3(line.x, 0, line.z))
    .addScaledVector(forward, -52)
    .addScaledVector(right, 34)
    .add(new THREE.Vector3(0, 34, 0));
  const rangeTarget = ground
    .clone()
    .add(new THREE.Vector3(line.x, 0, line.z))
    .addScaledVector(forward, 22)
    .add(new THREE.Vector3(0, 2, 0));

  const trackPos = center
    .clone()
    .addScaledVector(forward, radius * 0.35)
    .addScaledVector(right, radius * 1.15)
    .add(new THREE.Vector3(0, radius * 1.05 + 140, 0));

  return {
    overview: { position: overviewPos, target: center.clone().add(new THREE.Vector3(0, 10, 0)) },
    range: { position: rangePos, target: rangeTarget },
    track: { position: trackPos, target: center.clone().add(new THREE.Vector3(0, 20, 0)) },
  };
}

interface Props {
  geometry: VenueGeometry;
  focus: Focus;
}

export default function VenueCamera({ geometry, focus }: Props) {
  const presets = useMemo(() => computePresets(geometry), [geometry]);
  const controls = useThree((state) => state.controls) as unknown as ControlsLike | null;
  const camera = useThree((state) => state.camera);
  const animating = useRef(true);

  useEffect(() => {
    animating.current = true;
  }, [focus]);

  useFrame((_, delta) => {
    if (!controls) return;
    if (!animating.current) {
      // l'utilisateur a pris la main : on garde la camera au-dessus du sol
      camera.position.y = Math.max(camera.position.y, 4);
      return;
    }
    const preset = presets[focus];
    const k = 1 - Math.exp(-Math.min(delta, 0.1) * 2.1);
    camera.position.lerp(preset.position, k);
    camera.position.y = Math.max(camera.position.y, 6);
    controls.target.lerp(preset.target, k);
    controls.update();
  });

  return (
    <OrbitControls
      makeDefault
      enableDamping
      dampingFactor={0.08}
      enablePan
      screenSpacePanning={false}
      minDistance={35}
      maxDistance={1500}
      maxPolarAngle={Math.PI / 2 - 0.045}
      minPolarAngle={0.12}
      target={presets.overview.target}
      onStart={() => {
        animating.current = false;
      }}
    />
  );
}
