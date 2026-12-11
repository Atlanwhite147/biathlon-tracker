/**
 * Ciel : sphere retournee avec un degrade vertical, un halo de soleil bas et
 * une legere brume d'altitude. La sphere suit la camera pour ne jamais etre
 * traversee.
 *
 * Ambiance : matin d'hiver - zenith bleu profond, horizon pale et chaud du
 * cote du soleil, quelques cirrus fins. Aucune texture, aucun appel reseau :
 * le bruit est calcule dans le fragment shader.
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
  uniform vec3 uWarm;
  uniform vec3 uSunDirection;
  uniform vec3 uSunColor;
  uniform float uTime;
  varying vec3 vWorldPosition;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm(vec2 p) {
    float sum = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 4; i++) {
      sum += amp * vnoise(p);
      p *= 2.03;
      amp *= 0.5;
    }
    return sum;
  }

  void main() {
    vec3 dir = normalize(vWorldPosition - cameraPosition);
    vec3 sunDir = normalize(uSunDirection);
    float h = clamp(dir.y, -0.25, 1.0);

    // degrade vertical : horizon pale, zenith profond
    vec3 col = mix(uBottom, uTop, smoothstep(0.0, 0.78, h));
    float horizon = pow(1.0 - clamp(dir.y, 0.0, 1.0), 3.5);

    // bande chaude a l'horizon, plus marquee du cote du soleil
    float sunSide = max(dot(normalize(vec2(dir.x, dir.z)), normalize(vec2(sunDir.x, sunDir.z))), 0.0);
    float warmBand = horizon * (0.18 + 0.62 * pow(sunSide, 3.0));
    col = mix(col, uWarm, warmBand);

    // halo bas du soleil : disque net, couronne serree, diffusion d'horizon
    // (une couronne trop large cramait tout le haut du ciel en blanc)
    float align = max(dot(dir, sunDir), 0.0);
    float disc = smoothstep(0.9993, 0.9998, align);
    float crown = pow(align, 110.0) * 0.75 + pow(align, 10.0) * 0.1;
    float scatter = pow(sunSide, 10.0) * horizon * 0.2;
    col += uSunColor * (disc * 2.6 + crown + scatter);

    // cirrus fins : legerement etires, derives tres lentes
    if (dir.y > 0.02) {
      vec2 cuv = dir.xz / (dir.y + 0.16) * 0.85;
      cuv.x += uTime * 0.004;
      vec2 warped = cuv + vec2(3.1, 7.7);
      float n = fbm(warped * 1.25);
      float streak = fbm(vec2(warped.x * 0.42, warped.y * 2.2) + 11.0);
      // seuil haut : quelques cirrus seulement, sinon le ciel vire au blanc laiteux
      float cloud = smoothstep(0.62, 0.9, n * 0.66 + streak * 0.5);
      cloud *= smoothstep(0.02, 0.24, dir.y) * (1.0 - smoothstep(0.72, 1.0, dir.y) * 0.55);
      // les nuages prennent la lumiere rasante pres du soleil
      vec3 cloudCol = mix(vec3(0.86, 0.91, 0.98), uSunColor * 1.04, warmBand * 0.55);
      // 0,38 au lieu de 0,30 : les cirrus donnent un dessin au ciel sans le
      // rendre laiteux (le seuil haut limite deja leur nombre)
      col = mix(col, cloudCol, cloud * 0.38);
    }

    // brume d'altitude : voile froid qui avale l'horizon
    float haze = pow(1.0 - clamp(abs(dir.y), 0.0, 1.0), 9.0);
    col = mix(col, uBottom * 1.02, haze * 0.55);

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
          uWarm: { value: new THREE.Color('#f3d5b6') },
          uSunDirection: { value: sunDirection.clone().normalize() },
          uSunColor: { value: new THREE.Color('#ffdcae') },
          uTime: { value: 0 },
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

  useFrame(({ camera, clock }) => {
    material.uniforms.uTime.value = clock.elapsedTime;
    if (mesh.current) mesh.current.position.copy(camera.position);
  });

  return (
    <mesh ref={mesh} material={material} frustumCulled={false} renderOrder={-1000}>
      <sphereGeometry args={[15000, 40, 24]} />
    </mesh>
  );
}
