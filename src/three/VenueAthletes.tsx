/**
 * Athletes : petits volumes colores par nation, dossard en sprite (toujours
 * face camera), orientation dans le sens de la course, carabine tendue vers
 * la cible pendant le tir.
 *
 * Le deplacement est interpole par venueMotion : jamais de teleportation, et
 * un athlete ajoute en cours de course apparait directement a sa position.
 *
 * Quand un athlete est suivi : un anneau pulse au sol le signale, sa pastille
 * de dossard reste lisible a toute distance, et les balises des autres sont
 * attenuees sans disparaitre.
 */

import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { AthleteState, VenueGeometry } from '../data/types';
import { bibTexture, nationColor } from './venueKit';
import { athletePose, createMotion, laneForAthlete, stepMotion } from './venueMotion';
import type { AthleteMotion } from './venueMotion';

/**
 * Balise de position : un disque de la couleur du pays, cerne de blanc.
 * De loin, un athlete de 1,8 m ne fait plus que deux pixels ; la balise garde
 * une taille constante a l'ecran (environ 12 px) quelle que soit la distance.
 */
const BEACON_CACHE = new Map<string, THREE.Texture>();

function beaconTexture(color: string): THREE.Texture {
  const hit = BEACON_CACHE.get(color);
  if (hit) return hit;
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 3, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 9, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  BEACON_CACHE.set(color, texture);
  return texture;
}

/** Le halo est purement decoratif : il ne doit pas intercepter les clics. */
const noRaycast = (): void => {};

/** Opacite et echelle des balises des athletes non suivis. */
const DIM_OPACITY = 0.45;
const DIM_SCALE = 0.8;

interface AthleteProps {
  athlete: AthleteState;
  geometry: VenueGeometry;
  lane: number;
  slot: number;
  accent: string;
  selectedAthleteId?: string | null;
  onSelect?: (ibuId: string) => void;
}

function Athlete({ athlete, geometry, lane, slot, accent, selectedAthleteId, onSelect }: AthleteProps) {
  const group = useRef<THREE.Group>(null);
  const motion = useRef<AthleteMotion>(createMotion(athlete.progress));
  const yaw = useRef(0);
  const selected = !!selectedAthleteId && athlete.ibuId === selectedAthleteId;
  const dimmed = !!selectedAthleteId && !selected;
  const latest = useRef({ athlete, lane, slot, selected, dimmed });
  latest.current = { athlete, lane, slot, selected, dimmed };

  const vector = useMemo(() => new THREE.Vector3(), []);
  const jersey = useMemo(() => nationColor(athlete.nat), [athlete.nat]);
  const pants = useMemo(() => new THREE.Color(jersey).multiplyScalar(0.55), [jersey]);
  const bib = useMemo(() => {
    const color = new THREE.Color(jersey);
    const luma = color.r * 0.299 + color.g * 0.587 + color.b * 0.114;
    return bibTexture(athlete.bib, jersey, luma > 0.62);
  }, [athlete.bib, jersey]);
  const phase = useRef(0);
  const beacon = useRef<THREE.Sprite>(null);
  const badge = useRef<THREE.Sprite>(null);
  const halo = useRef<THREE.Mesh>(null);
  const haloMaterial = useRef<THREE.MeshBasicMaterial>(null);
  const beaconMap = useMemo(() => beaconTexture(jersey), [jersey]);

  useFrame((state, delta) => {
    const node = group.current;
    if (!node) return;
    const current = latest.current.athlete;
    const isSelected = latest.current.selected;
    const isDimmed = latest.current.dimmed;
    stepMotion(motion.current, current, delta);

    const targetYaw = athletePose(geometry, current, motion.current, latest.current.lane, latest.current.slot, vector);
    node.position.copy(vector);

    let deltaYaw = (targetYaw - yaw.current) % (Math.PI * 2);
    if (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2;
    if (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2;
    yaw.current += deltaYaw * Math.min(1, delta * 7);
    node.rotation.y = yaw.current;

    // leger flottement de glisse, et inclinaison vers l'avant en course
    phase.current += delta;
    const skiing = current.phase === 'course';
    const bob = skiing ? Math.sin(state.clock.elapsedTime * 7.5 + slot * 1.7) : 0;
    node.position.y += bob * 0.06;
    node.rotation.x = skiing ? 0.1 + bob * 0.02 : current.phase === 'shooting' ? -0.06 : 0;
    node.visible = current.phase !== 'waiting';

    const distance = state.camera.position.distanceTo(node.position);

    // la balise garde une taille constante a l'ecran : elle grossit avec la
    // distance pour rester lisible a 700 m, et s'efface de pres pour laisser
    // voir le modele. En suivi, les autres balises sont simplement attenuees.
    const mark = beacon.current;
    if (mark) {
      const size = THREE.MathUtils.clamp(distance * 0.02, 2.2, 19) * (isDimmed ? DIM_SCALE : 1);
      mark.scale.set(size, size, 1);
      mark.position.y = 2.6 + size * 0.12;
      mark.visible = node.visible && distance > 42;
      mark.material.opacity = isDimmed ? DIM_OPACITY : 1;
    }

    // pastille de dossard : pour l'athlete suivi elle garde une taille
    // constante a l'ecran, sinon elle reste a sa taille d'origine.
    const tag = badge.current;
    if (tag) {
      if (isSelected) {
        const size = THREE.MathUtils.clamp(distance * 0.026, 2.6, 17);
        tag.scale.set(size, size, 1);
        tag.position.y = 3.3 + size * 0.12;
        tag.visible = node.visible;
        tag.material.opacity = 1;
      } else {
        tag.scale.set(2.1, 2.1, 1);
        tag.position.y = 2.3;
        tag.material.opacity = isDimmed ? DIM_OPACITY + 0.05 : 1;
      }
    }

    // anneau au sol : un seul mesh reutilise, pulse par echelle et opacite
    // uniquement (aucune geometrie, aucune allocation dans la frame).
    const ring = halo.current;
    if (ring) {
      ring.position.set(node.position.x, node.position.y - bob * 0.06 + 0.03, node.position.z);
      ring.visible = node.visible;
      const pulse = 0.5 + 0.5 * Math.sin(state.clock.elapsedTime * 1.6);
      const scale = 1 + pulse * 0.12;
      ring.scale.set(scale, scale, 1);
      if (haloMaterial.current) haloMaterial.current.opacity = 0.5 + pulse * 0.32;
    }
  });

  const shooting = athlete.phase === 'shooting';

  return (
    <>
      <group
        ref={group}
        scale={1.25}
        onClick={(event) => {
          event.stopPropagation();
          onSelect?.(athlete.ibuId);
        }}
        onPointerOver={(event) => {
          event.stopPropagation();
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={() => {
          document.body.style.cursor = 'auto';
        }}
      >
        {/* skis */}
        <mesh position={[0, 0.06, 0.1]} castShadow>
          <boxGeometry args={[0.62, 0.06, 2.05]} />
          <meshStandardMaterial color="#dfe8f3" roughness={0.5} metalness={0.1} />
        </mesh>
        {/* jambes */}
        <mesh position={[0, 0.42, 0]} castShadow>
          <boxGeometry args={[0.36, 0.72, 0.28]} />
          <meshStandardMaterial color={pants} roughness={0.7} metalness={0} />
        </mesh>
        {/* corps */}
        <mesh position={[0, 1.12, 0]} castShadow>
          <capsuleGeometry args={[0.27, 0.62, 4, 10]} />
          <meshStandardMaterial color={jersey} roughness={0.62} metalness={0.02} />
        </mesh>
        {/* tete */}
        <mesh position={[0, 1.72, 0.02]} castShadow>
          <sphereGeometry args={[0.19, 10, 8]} />
          <meshStandardMaterial color="#20262e" roughness={0.55} />
        </mesh>
        {/* carabine tendue vers la cible */}
        <mesh position={[0, 1.28, 0.5]} visible={shooting} castShadow>
          <boxGeometry args={[0.07, 0.07, 1.15]} />
          <meshStandardMaterial color="#151a20" roughness={0.45} metalness={0.4} />
        </mesh>
        <sprite ref={beacon} position={[0, 2.8, 0]} scale={[3, 3, 1]}>
          <spriteMaterial
            map={beaconMap}
            transparent
            depthWrite={false}
            depthTest
            toneMapped={false}
          />
        </sprite>
        {bib ? (
          <sprite ref={badge} position={[0, 2.3, 0]} scale={[2.1, 2.1, 1]}>
            <spriteMaterial map={bib} transparent depthWrite={false} toneMapped={false} />
          </sprite>
        ) : (
          <mesh position={[0, 2.3, 0]} visible={false}>
            <boxGeometry args={[0.01, 0.01, 0.01]} />
            <meshBasicMaterial color={accent} />
          </mesh>
        )}
      </group>
      {selected ? (
        <mesh ref={halo} rotation={[-Math.PI / 2, 0, 0]} raycast={noRaycast} visible={false}>
          <ringGeometry args={[1.05, 1.34, 48]} />
          <meshBasicMaterial
            ref={haloMaterial}
            color={accent}
            transparent
            opacity={0.7}
            depthWrite={false}
            side={THREE.DoubleSide}
            toneMapped={false}
          />
        </mesh>
      ) : null}
    </>
  );
}

interface Props {
  geometry: VenueGeometry;
  athletes: AthleteState[];
  accent: string;
  selectedAthleteId?: string | null;
  onSelectAthlete?: (ibuId: string) => void;
}

export default function VenueAthletes({ geometry, athletes, accent, selectedAthleteId, onSelectAthlete }: Props) {
  const list = Array.isArray(athletes) ? athletes : [];
  const lanes = useMemo(() => {
    const map = new Map<string, number>();
    for (const athlete of list) map.set(athlete.ibuId, laneForAthlete(athlete.ibuId));
    return map;
  }, [list]);

  return (
    <group>
      {list.map((athlete, index) => (
        <Athlete
          key={athlete.ibuId}
          athlete={athlete}
          geometry={geometry}
          lane={lanes.get(athlete.ibuId) ?? 0}
          slot={index}
          accent={accent}
          selectedAthleteId={selectedAthleteId}
          onSelect={onSelectAthlete}
        />
      ))}
    </group>
  );
}
