/**
 * Terrain : surface lisse echantillonnee a 128 x 128 depuis la grille de
 * relief 64 x 64 (interpolation bicubique de venue.groundHeight), colorisee
 * par altitude et par pente, plus une couronne de cretes lointaines.
 *
 * Le maillage et le ruban de piste utilisent la meme fonction de hauteur :
 * la piste ne flotte jamais, meme en devers.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { VenueGeometry, VenuePalette } from '../data/types';
import { fbm2D, hash2, smoothstep } from './noise';
import { snowLiftTexture, snowMapsFor } from './snowTexture';
import { groundHeight, terrainGrid } from './venue';
import { loadOrtho, peekOrtho } from '../lib/ortho';

/** Nombre de cellules du maillage visuel (la grille de donnees reste 64). */
/** Rayon de la couronne de montagnes, en metres. */

/** Amplitude du micro-relief de neige : discret, sinon la piste parait floue.
 *  Mesure sur la vue d'ensemble : 0,42 -> 0,80 fait passer le detail local
 *  de 0,0670 a environ 0,0687 sans changer la luminance moyenne. */
const NORMAL_SCALE = new THREE.Vector2(0.8, 0.8);

interface SceneData {
  terrain: THREE.BufferGeometry;
  ridge: THREE.BufferGeometry;
}

function buildTerrain(geometry: VenueGeometry, palette: VenuePalette): SceneData {
  // Le relief est dessine plus large que les donnees (x 1,75). Au-dela de
  // l'emprise, groundHeight renvoie la hauteur du bord : le terrain se
  // prolonge en plateau au lieu de s'arreter net sur une falaise.
  const { size, res: RES } = terrainGrid(geometry);
  const seed = geometry.profile.seed;
  const step = size / RES;
  const half = size / 2;
  const cells = RES * RES;
  const positions = new Float32Array(cells * 18);
  const normals = new Float32Array(cells * 18);
  const colors = new Float32Array(cells * 18);
  // coordonnees de texture : l'orthophoto couvre exactement cette emprise
  const uvs = new Float32Array(cells * 12);

  // hauteurs lisses sur la grille fine
  const stride = RES + 1;
  const grid = new Float32Array(stride * stride);
  // Au-dela de l'emprise des donnees, groundHeight renvoie la hauteur du bord :
  // le terrain se prolongerait en plaine rigoureusement plate. On ajoute une
  // ondulation douce, nulle au bord des donnees et croissante vers l'exterieur.
  const dataHalf = geometry.heightfield.size / 2;
  const relief = (x: number, z: number, y: number): number => {
    const outside = Math.max(Math.abs(x), Math.abs(z)) - dataHalf;
    if (outside <= 0) return y;
    const t = Math.min(1, outside / 700);
    const wave = Math.sin(x * 0.0021) * Math.cos(z * 0.0018) + 0.45 * Math.sin(x * 0.0047 + z * 0.0039);
    return y + wave * 34 * t * t;
  };
  for (let j = 0; j <= RES; j++) {
    const z = -half + j * step;
    for (let i = 0; i <= RES; i++) {
      const x = -half + i * step;
      grid[j * stride + i] = relief(x, z, groundHeight(geometry, x, z));
    }
  }

  const snow = new THREE.Color(palette.snow).lerp(new THREE.Color('#ffffff'), 0.35);
  const rock = new THREE.Color(palette.ground);
  const wood = new THREE.Color(palette.tree);
  const high = new THREE.Color('#f7fbff');
  const shade = new THREE.Color('#a8bcd4');
  const tint = new THREE.Color();

  // Normales lissees par differences centrees sur la grille : le maillage
  // reste non indexe, mais les trois coins d'un triangle portent la meme
  // normale, donc les facettes ne se voient plus (avant : normales par face,
  // effet papier froisse). Le micro-relief est apporte par la carte de
  // normales de neige, bien moins cher que des sommets supplementaires.
  const gridNormals = new Float32Array(stride * stride * 3);
  for (let j = 0; j <= RES; j += 1) {
    for (let i = 0; i <= RES; i += 1) {
      const iL = i > 0 ? i - 1 : i;
      const iR = i < RES ? i + 1 : i;
      const jD = j > 0 ? j - 1 : j;
      const jU = j < RES ? j + 1 : j;
      const dx = (grid[j * stride + iR] - grid[j * stride + iL]) / (Math.max(1, iR - iL) * step);
      const dz = (grid[jU * stride + i] - grid[jD * stride + i]) / (Math.max(1, jU - jD) * step);
      let nx = -dx;
      let ny = 1;
      let nz = -dz;
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;
      const base = (j * stride + i) * 3;
      gridNormals[base] = nx;
      gridNormals[base + 1] = ny;
      gridNormals[base + 2] = nz;
    }
  }

  let offset = 0;
  let uvOffset = 0;
  const gx = (g: number): number => -half + (g % stride) * step;
  const gz = (g: number): number => -half + Math.floor(g / stride) * step;
  const emit = (ga: number, gb: number, gc: number, i: number, j: number): void => {
    const ia = ga % stride;
    const ja = Math.floor(ga / stride);
    const ib = gb % stride;
    const jb = Math.floor(gb / stride);
    const ic = gc % stride;
    const jc = Math.floor(gc / stride);
    const ax = gx(ga);
    const ay = grid[ga];
    const az = gz(ga);
    const bx = gx(gb);
    const by = grid[gb];
    const bz = gz(gb);
    const cx = gx(gc);
    const cy = grid[gc];
    const cz = gz(gc);

    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const vx = cx - ax;
    const vy = cy - ay;
    const vz = cz - az;
    let fnx = uy * vz - uz * vy;
    let fny = uz * vx - ux * vz;
    let fnz = ux * vy - uy * vx;
    const length = Math.sqrt(fnx * fnx + fny * fny + fnz * fnz) || 1;
    fnx /= length;
    fny /= length;
    fnz /= length;

    const px = (ax + bx + cx) / 3;
    const py = (ay + by + cy) / 3;
    const pz = (az + bz + cz) / 3;
    const slope = 1 - Math.max(0, Math.min(1, fny));
    // neige sur les replats, roche des que ca redresse, sous-bois entre les deux
    const rocky = smoothstep(0.05, 0.3, slope);
    const patch = fbm2D(px * 0.0125, pz * 0.0118, seed + 77, 3);
    const grove = fbm2D(px * 0.0046 + 6.1, pz * 0.0046 - 3.7, seed + 191, 3);
    const forest = smoothstep(-0.05, 0.45, patch * 0.55 + grove * 0.6) * (1 - rocky) * 0.5;
    const altitude = smoothstep(20, 120, py);

    tint.copy(snow).lerp(rock, rocky * 0.94).lerp(wood, forest);
    // fonds de vallon plus froids, cretes plus lumineuses
    tint.lerp(shade, smoothstep(30, -55, py) * 0.45);
    tint.lerp(high, altitude * 0.45);
    tint.multiplyScalar(0.93 + hash2(Math.floor(i / 3), Math.floor(j / 3), seed) * 0.14);

    const verts: ReadonlyArray<readonly [number, number, number, number, number]> = [
      [ax, ay, az, ia, ja],
      [bx, by, bz, ib, jb],
      [cx, cy, cz, ic, jc],
    ];
    for (const vertex of verts) {
      positions[offset] = vertex[0];
      positions[offset + 1] = vertex[1];
      positions[offset + 2] = vertex[2];
      const ni = (vertex[4] * stride + vertex[3]) * 3;
      normals[offset] = gridNormals[ni];
      normals[offset + 1] = gridNormals[ni + 1];
      normals[offset + 2] = gridNormals[ni + 2];
      colors[offset] = tint.r;
      colors[offset + 1] = tint.g;
      colors[offset + 2] = tint.b;
      // x vers l'est, z vers le sud : u = 0 a l'ouest, v = 0 au nord
      uvOffset = offset / 3 * 2;
      uvs[uvOffset] = (vertex[0] + half) / size;
      uvs[uvOffset + 1] = (vertex[2] + half) / size;
      offset += 3;
    }
  };

  for (let j = 0; j < RES; j++) {
    for (let i = 0; i < RES; i++) {
      const g00 = j * stride + i;
      const g01 = (j + 1) * stride + i;
      const g10 = j * stride + i + 1;
      const g11 = (j + 1) * stride + i + 1;
      // triangle (00, 01, 11)
      emit(g00, g01, g11, i, j);
      // triangle (00, 11, 10)
      emit(g00, g11, g10, i + 37, j + 71);
    }
  }

  const terrain = new THREE.BufferGeometry();
  terrain.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  terrain.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  terrain.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  terrain.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrain.computeBoundingSphere();

  // La crete se pose juste au-dela du terrain. Sa base descend sous le point
  // le plus bas, ses sommets partent de l'altitude moyenne du pourtour pour
  // rester visibles depuis le site.
  let low = Infinity;
  const pos = terrain.attributes.position;
  for (let i = 0; i < pos.count; i += 1) low = Math.min(low, pos.getY(i));
  const radius = half * 1.03;
  let borderSum = 0;
  let borderCount = 0;
  for (let i = 0; i < 48; i += 1) {
    const a = (i / 48) * Math.PI * 2;
    borderSum += groundHeight(geometry, Math.cos(a) * radius * 0.96, Math.sin(a) * radius * 0.96);
    borderCount += 1;
  }
  const borderMean = borderCount > 0 ? borderSum / borderCount : 0;
  const ridge = buildRidge(
    seed,
    palette,
    radius,
    (Number.isFinite(low) ? low : 0) - 160,
    borderMean + 40,
  );
  return { terrain, ridge };
}

/** Couronne de cretes : une muraille de pics lointains, fondue dans la brume. */
/**
 * Crete d'arriere-plan : un rideau de montagnes tout autour du site.
 * Le rayon doit passer AU-DELA du terrain, sinon le rideau traverse la carte
 * en pleine course (c'etait le cas : 800 m de rayon pour une emprise de
 * 3 200 m, la montagne coupait le site en deux).
 */
function buildRidge(
  seed: number,
  palette: VenuePalette,
  radius: number,
  baseY: number,
  crestBase: number,
): THREE.BufferGeometry {
  const segments = 128;
  const positions: number[] = [];
  const colors: number[] = [];
  const haze = new THREE.Color(palette.skyBottom);
  const stone = new THREE.Color(palette.ground);
  const crest = new THREE.Color('#dbe7f4');
  const base = new THREE.Color();
  const top = new THREE.Color();

  const heightAt = (angle: number): number => {
    const nx = Math.cos(angle);
    const nz = Math.sin(angle);
    const broad = fbm2D(nx * 2.1 + 12.5, nz * 2.1 - 4.2, seed + 311, 4);
    const sharp = Math.abs(fbm2D(nx * 6.4, nz * 6.4, seed + 907, 2));
    return 55 + (broad * 0.5 + 0.5) * 165 + sharp * 55;
  };

  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    const x0 = Math.cos(a0) * radius;
    const z0 = Math.sin(a0) * radius;
    const x1 = Math.cos(a1) * radius;
    const z1 = Math.sin(a1) * radius;
    const y0 = crestBase + heightAt(a0);
    const y1 = crestBase + heightAt(a1);

    base.copy(stone).lerp(haze, 0.72);
    top.copy(crest).lerp(haze, 0.3);

    const push = (x: number, y: number, z: number, color: THREE.Color): void => {
      positions.push(x, y, z);
      colors.push(color.r, color.g, color.b);
    };

    // deux triangles, faces tournees vers l'interieur du site
    push(x0, baseY, z0, base);
    push(x1, baseY, z1, base);
    push(x1, y1, z1, top);
    push(x0, baseY, z0, base);
    push(x1, y1, z1, top);
    push(x0, y0, z0, top);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

interface Props {
  geometry: VenueGeometry;
  palette: VenuePalette;
}

export default function VenueTerrain({ geometry, palette }: Props) {
  const data = useMemo(() => buildTerrain(geometry, palette), [geometry, palette]);

  // Orthophoto posee sur le relief. Sans elle, on garde la neige procedurale.
  // Le cache de lib/ortho est proprietaire des textures : on ne les libere pas
  // ici, sinon revenir sur un site deja vu relancerait la requete. Il libere
  // lui-meme celles qu'il evince.
  const [ortho, setOrtho] = useState<THREE.Texture | null>(null);
  const profile = geometry.profile;
  const extent = useMemo(() => terrainGrid(geometry).size, [geometry]);
  const gl = useThree((state) => state.gl);
  // L'orthophoto est deja graduee en hiver par lib/ortho. La rampe de
  // snowLiftTexture recupere le dessin du site (bois, pres, chemins), et le
  // voile ne remonte que les ombres : a 0,10 la texture garde 1,2 % de tons
  // sombres et un ecart-type de 0,155 contre 0,146 a 0,16, qui effacait tout
  // contraste. Pas de second eclaircissement de la neige deja blanche.
  const orthoMap = useMemo(
    () => (ortho ? snowLiftTexture(ortho, palette.snow, 0.1) : null),
    [ortho, palette.snow],
  );
  // Micro-relief de neige : carte de normales + rugosite noisee, generees sur
  // canvas. Copie propre a l'emprise (le `repeat` depend de la taille du site).
  const snowMaps = useMemo(() => snowMapsFor(extent), [extent]);

  useEffect(() => {
    return () => {
      snowMaps?.normal.dispose();
      snowMaps?.roughness.dispose();
    };
  }, [snowMaps]);

  useEffect(() => {
    let alive = true;
    // retour sur un site deja vu : la texture est posee des la premiere frame,
    // sinon la scene afficherait la neige le temps d'un rendu
    const hit = peekOrtho({ id: profile.id, lat: profile.lat, lon: profile.lon }, extent);
    setOrtho(hit ? hit.texture : null);
    // loadOrtho ne rejette jamais : source en erreur, en retard (20 s) ou
    // illisible, on reste simplement sur la neige procedurale.
    loadOrtho({ id: profile.id, lat: profile.lat, lon: profile.lon }, extent).then((result) => {
      if (alive && result) setOrtho(result.texture);
    });
    return () => {
      alive = false;
    };
  }, [profile.id, profile.lat, profile.lon, extent]);

  // Changer `map` sur un materiau deja compile ne suffit pas : three garde le
  // programme precedent (sans USE_MAP) et le sol reste uni. On force la
  // recompilation des que la texture change.
  const terrainMaterial = useRef<THREE.MeshStandardMaterial | null>(null);
  useEffect(() => {
    if (terrainMaterial.current) terrainMaterial.current.needsUpdate = true;
  }, [orthoMap]);

  // Filtrage anisotrope au maximum du GPU : le terrain se regarde en rasant,
  // et c'est la que le filtrage trilineaire seul rend l'image floue. En layout
  // effect, la valeur est posee avant le premier televersement de la texture.
  useLayoutEffect(() => {
    if (!orthoMap) return;
    const max = gl.capabilities.getMaxAnisotropy();
    if (orthoMap.anisotropy === max) return;
    orthoMap.anisotropy = max;
    orthoMap.needsUpdate = true;
  }, [orthoMap, gl]);

  // Meme filtrage pour la neige : vue rasante, c'est la que le grain bave.
  useLayoutEffect(() => {
    if (!snowMaps) return;
    const max = gl.capabilities.getMaxAnisotropy();
    for (const texture of [snowMaps.normal, snowMaps.roughness]) {
      if (texture.anisotropy === max) continue;
      texture.anisotropy = max;
      texture.needsUpdate = true;
    }
  }, [snowMaps, gl]);

  // Altitude du point le plus bas, pour poser la jupe juste en dessous.
  const floorY = useMemo(() => {
    let low = Infinity;
    const position = data.terrain.attributes.position;
    for (let i = 0; i < position.count; i += 1) low = Math.min(low, position.getY(i));
    return Number.isFinite(low) ? low : 0;
  }, [data.terrain]);

  return (
    <group>
      {/* Jupe : un grand disque de neige sous le bord du relief. Sans lui, une
          vue rasante montre le vide (ou la sphere celeste) sous la carte. */}
      <mesh position={[0, floorY - 12, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={-2}>
        <circleGeometry args={[9000, 48]} />
        <meshStandardMaterial color={palette.snow} roughness={1} metalness={0} />
      </mesh>
      <mesh geometry={data.terrain} receiveShadow frustumCulled={false}>
        {orthoMap ? (
          <meshStandardMaterial
            // une cle distincte force une NOUVELLE instance de materiau : passer
            // de "pas de texture" a "texture" sur la meme instance ne fait
            // pas recompiler le programme, et le sol reste alors uni.
            key="ortho"
            ref={terrainMaterial}
            map={orthoMap}
            normalMap={snowMaps?.normal ?? null}
            normalScale={NORMAL_SCALE}
            roughnessMap={snowMaps?.roughness ?? null}
            color="#ffffff"
            roughness={1}
            metalness={0}
          />
        ) : (
          <meshStandardMaterial
            key="neige"
            vertexColors
            normalMap={snowMaps?.normal ?? null}
            normalScale={NORMAL_SCALE}
            roughnessMap={snowMaps?.roughness ?? null}
            roughness={1}
            metalness={0}
          />
        )}
      </mesh>
      <mesh geometry={data.ridge} frustumCulled={false} renderOrder={-1}>
        <meshBasicMaterial vertexColors side={THREE.DoubleSide} fog />
      </mesh>
    </group>
  );
}
