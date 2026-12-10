/**
 * Ciel : sphere retournee avec un degrade vertical + halo de soleil rasant.
 * La sphere suit la camera pour ne jamais etre traversee.
 */

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { VenuePalette } from '../data/types';

const vertexShader = /* glsl */ `
  varying vec3 vWorldPosition;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorldPosition = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uBottom;
  uniform vec3 uSunDirection;
  uniform vec3 uSunColor;
  varying vec3 vWorldPosition;

  void main() {
    vec3 dir = normalize(vWorldPosition - cameraPosition);
    float h = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 col = mix(uBottom, uTop, pow(smoothstep(0.43, 1.0, h), 0.85));

    float sunAlign = max(dot(dir, normalize(uSunDirection)), 0.0);
    float disc = pow(sunAlign, 340.0);
    float glow = pow(sunAlign, 9.0);
    col += uSunColor * (disc * 1.15 + glow * 0.16);

    // brume froide sur l'horizon
    float haze = pow(1.0 - clamp(abs(dir.y), 0.0, 1.0), 7.0);
    col = mix(col, uBottom, haze * 0.6);

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

interface Props {
  palette: VenuePalette;
  sunDirection: THREE.Vector3;
}

export default function VenueSky({ palette, sunDirection }: Props) {
  const mesh = useRef<THREE.Mesh>(null);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTop: { value: new THREE.Color(palette.skyTop) },
          uBottom: { value: new THREE.Color(palette.skyBottom) },
          uSunDirection: { value: sunDirection.clone().normalize() },
          uSunColor: { value: new THREE.Color('#ffd9ad') },
        },
        vertexShader,
        fragmentShader,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      }),
    [palette.skyTop, palette.skyBottom, sunDirection],
  );

  useEffect(() => () => material.dispose(), [material]);

  useFrame(({ camera }) => {
    if (mesh.current) mesh.current.position.copy(camera.position);
  });

  return (
    <mesh ref={mesh} material={material} frustumCulled={false} renderOrder={-1000}>
      <sphereGeometry args={[15000, 32, 20]} />
    </mesh>
  );
}
