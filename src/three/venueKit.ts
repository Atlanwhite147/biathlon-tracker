/**
 * Petits utilitaires partages par la scene 3D : palettes, couleurs de nations,
 * textures de texte generees sur canvas (bannieres, dossards).
 *
 * Aucune dependance a react : ce module est du "three pur".
 */

import * as THREE from 'three';
import type { VenuePalette, VenueProfile } from '../data/types';
import { hashString } from './noise';

export const DEG = Math.PI / 180;

/** Palette de secours : un profil incomplet ne doit jamais casser la scene. */
export const FALLBACK_PALETTE: VenuePalette = {
  snow: '#eef3f9',
  ground: '#5d6570',
  tree: '#1d3529',
  skyTop: '#1c3f66',
  skyBottom: '#cfe0ee',
  accent: '#e2403c',
};

export function paletteOf(palette: VenuePalette | undefined | null): VenuePalette {
  return { ...FALLBACK_PALETTE, ...(palette ?? {}) };
}

/** Couleurs de dossard par nation (codes CIO). */
const NATION_COLORS: Record<string, string> = {
  NOR: '#c8102e',
  FRA: '#1b3f8f',
  GER: '#171a21',
  SWE: '#f2c800',
  ITA: '#1f7a4d',
  AUT: '#c8102e',
  SUI: '#d52b1e',
  CZE: '#11457e',
  POL: '#dc143c',
  UKR: '#f5d000',
  BLR: '#c8313e',
  RUS: '#1b3f8f',
  USA: '#1f3f7a',
  CAN: '#d80621',
  FIN: '#1f4fa0',
  SVN: '#0f6b3f',
  SVK: '#0b4ea2',
  EST: '#1a4f9c',
  LAT: '#9e1b32',
  LTU: '#f6c300',
  BUL: '#0f7a3d',
  ROU: '#1b4f9c',
  JPN: '#bc002d',
  KOR: '#ffffff',
  CHN: '#de2910',
  KAZ: '#00afca',
  MOLD: '#1b3f8f',
  BEL: '#f2c800',
  GBR: '#1b3f8f',
  AUS: '#0a7d3f',
  NZL: '#101820',
  GRE: '#0d5eaf',
  CRO: '#1b3f8f',
};

/** Couleur stable pour une nation inconnue : teinte derivee du code. */
export function nationColor(nat: string | null | undefined): string {
  const code = (nat ?? '').toUpperCase().trim();
  if (code && NATION_COLORS[code]) return NATION_COLORS[code];
  const hue = hashString(code || 'x', 7);
  const color = new THREE.Color().setHSL(hue, 0.62, 0.44);
  return `#${color.getHexString()}`;
}

/** Couleur de dossard : lisible sur la neige, distincte de la palette du site. Helper public de la scène. */
export function bibColor(nat: string | null | undefined, accent: string): string {
  return nat ? nationColor(nat) : accent;
}

interface LabelOptions {
  title: string;
  subtitle?: string;
  background: string;
  foreground: string;
  accent?: string;
  width?: number;
  height?: number;
}

const labelCache = new Map<string, THREE.CanvasTexture | null>();

/** Texture de banniere (texte sur fond plein), mise en cache par contenu. */
export function labelTexture(options: LabelOptions): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const key = `${options.title}|${options.subtitle ?? ''}|${options.background}|${options.foreground}|${options.accent ?? ''}|${options.width ?? 0}`;
  const cached = labelCache.get(key);
  if (cached !== undefined) return cached;

  const width = options.width ?? 1024;
  const height = options.height ?? 160;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    labelCache.set(key, null);
    return null;
  }

  ctx.fillStyle = options.background;
  ctx.fillRect(0, 0, width, height);
  if (options.accent) {
    ctx.fillStyle = options.accent;
    ctx.fillRect(0, 0, width, Math.max(6, height * 0.07));
    ctx.fillRect(0, height - Math.max(6, height * 0.07), width, Math.max(6, height * 0.07));
  }

  const subtitleSize = options.subtitle ? Math.round(height * 0.22) : 0;
  ctx.fillStyle = options.foreground;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.round(height * (options.subtitle ? 0.42 : 0.6))}px "Inter", "Helvetica Neue", Arial, sans-serif`;
  ctx.fillText(options.title.toUpperCase(), width / 2, height * (options.subtitle ? 0.42 : 0.52), width * 0.92);
  if (options.subtitle) {
    ctx.font = `600 ${subtitleSize}px "Inter", "Helvetica Neue", Arial, sans-serif`;
    ctx.globalAlpha = 0.82;
    ctx.fillText(options.subtitle.toUpperCase(), width / 2, height * 0.76, width * 0.9);
    ctx.globalAlpha = 1;
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  labelCache.set(key, texture);
  return texture;
}

const bibCache = new Map<string, THREE.CanvasTexture | null>();

/** Dossard : numero blanc sur plaque accentuee, lisible de loin. */
export function bibTexture(bib: number | null, accent: string, dark = false): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const label = bib === null || bib === undefined ? '–' : String(bib);
  const key = `${label}|${accent}|${dark ? 'd' : 'l'}`;
  const cached = bibCache.get(key);
  if (cached !== undefined) return cached;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bibCache.set(key, null);
    return null;
  }
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(4, 4, size - 8, size - 8, 16);
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.stroke();
  ctx.fillStyle = dark ? '#0d1520' : '#ffffff';
  ctx.font = `800 ${label.length > 2 ? 54 : 68}px "Inter", "Helvetica Neue", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, size / 2, size / 2 + 4);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  bibCache.set(key, texture);
  return texture;
}

/** Nom court affichable d'un profil, meme incomplet. */
export function venueTitle(profile: VenueProfile | null | undefined): string {
  const name = profile && typeof profile.name === 'string' && profile.name.trim() ? profile.name.trim() : 'Site de biathlon';
  return name;
}
