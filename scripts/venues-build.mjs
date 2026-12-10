#!/usr/bin/env node
/**
 * Construit la geometrie REELLE de chaque site de competition.
 *
 * Sources, toutes publiques et sans cle :
 *  - relief : tuiles "terrarium" (SRTM/Copernicus compilees) sur
 *    s3.amazonaws.com/elevation-tiles-prod ;
 *  - occupation du sol : API OSM (api.openstreetmap.org/api/0.6/map) pour les
 *    pistes de ski de fond, le stade de biathlon et les batiments.
 *
 * Sortie : public/data/venues/<id>.json, un fichier par site, charge a la
 * demande par l'application. Le relief est stocke en Int16 (metres) encode
 * base64, la geometrie en metres locaux (x = est, z = sud), origine au coin
 * sud-ouest de l'emprise.
 *
 * Usage : node scripts/venues-build.mjs [--only=id1,id2] [--force] [--grid=128]
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public', 'data', 'venues');
const CACHE = join(ROOT, '.cache', 'venues');

const args = process.argv.slice(2);
const argOf = (name, fallback) => {
  const found = args.find((a) => a.startsWith(`--${name}=`));
  return found ? found.split('=')[1] : fallback;
};
const ONLY = argOf('only', '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const FORCE = args.includes('--force');
const GRID = Number(argOf('grid', '128'));
/** demi-largeur de l'emprise autour du stade, en metres */
const HALF = Number(argOf('half', '1300'));
const UA = 'biathlon-tracker/1.0 (projet perso; contact: github Atlanwhite147)';

/* ------------------------------------------------------------------ */
/* Catalogue des sites                                                 */
/* ------------------------------------------------------------------ */

function readVenues() {
  const source = readFileSync(join(ROOT, 'src', 'data', 'venues.ts'), 'utf8');
  const venues = [];
  const re = /id:\s*'([^']+)',\s*\n\s*name:\s*'([^']+)',[\s\S]*?lat:\s*(-?\d+(?:\.\d+)?),\s*\n\s*lon:\s*(-?\d+(?:\.\d+)?),/g;
  let match;
  while ((match = re.exec(source)) !== null) {
    venues.push({ id: match[1], name: match[2], lat: Number(match[3]), lon: Number(match[4]) });
  }
  return venues;
}

/* ------------------------------------------------------------------ */
/* Relief : tuiles terrarium                                           */
/* ------------------------------------------------------------------ */

const TILE = 256;

function lonToX(lon, z) {
  return ((lon + 180) / 360) * 2 ** z;
}
function latToY(lat, z) {
  const rad = (lat * Math.PI) / 180;
  return ((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * 2 ** z;
}

/** Decodeur PNG minimal (8 bits, RGB ou RGBA, non entrelace). */
function decodePng(buffer) {
  let pos = 8; // signature
  let width = 0;
  let height = 0;
  let colorType = 0;
  let bitDepth = 0;
  const idat = [];
  while (pos < buffer.length) {
    const length = buffer.readUInt32BE(pos);
    const type = buffer.toString('ascii', pos + 4, pos + 8);
    const data = buffer.subarray(pos + 8, pos + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
        throw new Error(`PNG non supporte (bitDepth ${bitDepth}, colorType ${colorType})`);
      }
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    pos += 12 + length;
  }
  const channels = colorType === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(height * stride);
  let previous = Buffer.alloc(stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const current = Buffer.alloc(stride);
    for (let x = 0; x < stride; x += 1) {
      const a = x >= channels ? current[x - channels] : 0;
      const b = previous[x];
      const c = x >= channels ? previous[x - channels] : 0;
      let value = line[x];
      if (filter === 1) value += a;
      else if (filter === 2) value += b;
      else if (filter === 3) value += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        value += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      current[x] = value & 0xff;
    }
    current.copy(out, y * stride);
    previous = current;
  }
  return { width, height, channels, data: out };
}

async function fetchTile(z, x, y) {
  const file = join(CACHE, `dem-${z}-${x}-${y}.png`);
  if (existsSync(file)) return decodePng(readFileSync(file));
  const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`tuile DEM ${z}/${x}/${y} : HTTP ${res.status}`);
  const buffer = Buffer.from(await res.arrayBuffer());
  writeFileSync(file, buffer);
  return decodePng(buffer);
}

/** Mosaique de tuiles couvrant l'emprise, puis echantillonnage sur la grille. */
async function buildElevation(lat, lon, z, grid) {
  const dLat = HALF / 111_320;
  const dLon = HALF / (111_320 * Math.cos((lat * Math.PI) / 180));
  const bounds = {
    south: lat - dLat,
    north: lat + dLat,
    west: lon - dLon,
    east: lon + dLon,
  };

  const x0 = lonToX(bounds.west, z);
  const x1 = lonToX(bounds.east, z);
  const y0 = latToY(bounds.north, z);
  const y1 = latToY(bounds.south, z);
  const tx0 = Math.floor(x0);
  const tx1 = Math.floor(x1);
  const ty0 = Math.floor(y0);
  const ty1 = Math.floor(y1);
  const cols = tx1 - tx0 + 1;
  const rows = ty1 - ty0 + 1;
  const mosaicW = cols * TILE;
  const mosaicH = rows * TILE;
  const mosaic = new Float32Array(mosaicW * mosaicH);

  for (let ty = ty0; ty <= ty1; ty += 1) {
    for (let tx = tx0; tx <= tx1; tx += 1) {
      const tile = await fetchTile(z, tx, ty);
      const ox = (tx - tx0) * TILE;
      const oy = (ty - ty0) * TILE;
      for (let py = 0; py < TILE; py += 1) {
        for (let px = 0; px < TILE; px += 1) {
          const idx = (py * tile.width + px) * tile.channels;
          const r = tile.data[idx];
          const g = tile.data[idx + 1];
          const b = tile.data[idx + 2];
          mosaic[(oy + py) * mosaicW + ox + px] = r * 256 + g + b / 256 - 32768;
        }
      }
    }
  }

  const px0 = (x0 - tx0) * TILE;
  const px1 = (x1 - tx0) * TILE;
  const py0 = (y0 - ty0) * TILE;
  const py1 = (y1 - ty0) * TILE;

  const heights = new Int16Array(grid * grid);
  let min = Infinity;
  let max = -Infinity;
  for (let j = 0; j < grid; j += 1) {
    for (let i = 0; i < grid; i += 1) {
      const fx = px0 + ((px1 - px0) * i) / (grid - 1);
      const fy = py0 + ((py1 - py0) * j) / (grid - 1);
      const x = Math.min(mosaicW - 2, Math.max(0, Math.round(fx)));
      const y = Math.min(mosaicH - 2, Math.max(0, Math.round(fy)));
      // moyenne 2x2 pour lisser le bruit du modele numerique
      const h =
        (mosaic[y * mosaicW + x] +
          mosaic[y * mosaicW + x + 1] +
          mosaic[(y + 1) * mosaicW + x] +
          mosaic[(y + 1) * mosaicW + x + 1]) /
        4;
      const value = Math.round(h);
      heights[j * grid + i] = value;
      if (value < min) min = value;
      if (value > max) max = value;
    }
  }

  return { bounds, heights, min, max, z };
}

/* ------------------------------------------------------------------ */
/* OSM : pistes, stade, batiments                                      */
/* ------------------------------------------------------------------ */

function project(lat, lon, bounds) {
  const dLat = HALF / 111_320;
  const dLon = HALF / (111_320 * Math.cos((lat * Math.PI) / 180));
  const x = ((lon - bounds.west) / (bounds.east - bounds.west)) * 2 * HALF;
  const z = ((bounds.north - lat) / (bounds.north - bounds.south)) * 2 * HALF;
  return [Math.round(x * 10) / 10, Math.round(z * 10) / 10];
}

function bboxString(b) {
  return [b.west, b.south, b.east, b.north].map((v) => v.toFixed(6)).join(',');
}

async function fetchOsmOnce(bounds) {
  const bbox = bboxString(bounds);
  const file = join(CACHE, `osm-${bbox}.xml`);
  if (existsSync(file)) return readFileSync(file, 'utf8');
  const res = await fetch(`https://api.openstreetmap.org/api/0.6/map?bbox=${bbox}`, {
    headers: { 'User-Agent': UA },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const error = new Error(`OSM : HTTP ${res.status} ${body.slice(0, 120)}`);
    error.tooManyNodes = body.includes('too many nodes');
    throw error;
  }
  const text = await res.text();
  writeFileSync(file, text);
  return text;
}

/**
 * Recupere l'OSM de l'emprise. Les zones denses (Holmenkollen) depassent la
 * limite de 50 000 noeuds : on decoupe alors en quatre quadrants et on
 * concatene les reponses.
 */
async function fetchOsm(bounds) {
  try {
    return [await fetchOsmOnce(bounds)];
  } catch (error) {
    if (!error.tooManyNodes) throw error;
    const midLat = (bounds.south + bounds.north) / 2;
    const midLon = (bounds.west + bounds.east) / 2;
    const quads = [
      { south: bounds.south, north: midLat, west: bounds.west, east: midLon },
      { south: bounds.south, north: midLat, west: midLon, east: bounds.east },
      { south: midLat, north: bounds.north, west: bounds.west, east: midLon },
      { south: midLat, north: bounds.north, west: midLon, east: bounds.east },
    ];
    const parts = [];
    for (const quad of quads) {
      parts.push(await fetchOsmOnce(quad));
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    return parts;
  }
}

function parseOsm(xml) {
  const nodes = new Map();
  const nodeRe = /<node id="(\d+)"[^>]*lat="(-?\d+(?:\.\d+)?)"[^>]*lon="(-?\d+(?:\.\d+)?)"/g;
  let m;
  while ((m = nodeRe.exec(xml)) !== null) {
    nodes.set(m[1], [Number(m[2]), Number(m[3])]);
  }
  const ways = [];
  const wayRe = /<way id="(\d+)"[^>]*>([\s\S]*?)<\/way>/g;
  while ((m = wayRe.exec(xml)) !== null) {
    const refs = [];
    const refRe = /<nd ref="(\d+)"\/>/g;
    let r;
    while ((r = refRe.exec(m[2])) !== null) refs.push(r[1]);
    const tags = {};
    const tagRe = /<tag k="([^"]+)" v="([^"]*)"\/>/g;
    let t;
    while ((t = tagRe.exec(m[2])) !== null) tags[t[1]] = t[2];
    ways.push({ id: m[1], refs, tags });
  }
  return { nodes, ways };
}

function simplify(points, tolerance) {
  if (points.length < 3) return points;
  // Douglas-Peucker
  const sqTol = tolerance * tolerance;
  const sqSegDist = (p, a, b) => {
    let x = a[0];
    let y = a[1];
    let dx = b[0] - x;
    let dy = b[1] - y;
    if (dx !== 0 || dy !== 0) {
      const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
      if (t > 1) {
        x = b[0];
        y = b[1];
      } else if (t > 0) {
        x += dx * t;
        y += dy * t;
      }
    }
    dx = p[0] - x;
    dy = p[1] - y;
    return dx * dx + dy * dy;
  };
  const sqDistToSegment = (p, a, b) => sqSegDist(p, a, b);
  const rec = (first, last) => {
    let maxDist = sqTol;
    let index = -1;
    for (let i = first + 1; i < last; i += 1) {
      const dist = sqDistToSegment(points[i], points[first], points[last]);
      if (dist > maxDist) {
        index = i;
        maxDist = dist;
      }
    }
    if (index === -1) return [];
    return [...rec(first, index), index, ...rec(index, last)];
  };
  const indices = [0, ...rec(0, points.length - 1), points.length - 1];
  return indices.map((i) => points[i]);
}

function polylineLength(points) {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  return total;
}

function buildOsmGeometry(xml, bounds) {
  const { nodes, ways } = parseOsm(xml);
  const tracks = [];
  const buildings = [];
  let stadium = null;
  let stadiumArea = 0;

  for (const way of ways) {
    const coords = way.refs
      .map((ref) => nodes.get(ref))
      .filter(Boolean)
      .map(([lat, lon]) => project(lat, lon, bounds));
    if (coords.length < 2) continue;
    const tags = way.tags;

    const isNordic = tags['piste:type'] === 'nordic';
    const isBiathlon = tags.sport === 'biathlon' || /biathlon/i.test(tags.name ?? '');
    if (isNordic || isBiathlon) {
      const points = simplify(coords, 1.2);
      const length = polylineLength(points);
      if (length > 150) {
        tracks.push({ name: tags.name ?? tags.ref ?? '', kind: isNordic ? 'nordic' : 'biathlon', length: Math.round(length), points });
      }
    }

    if (isBiathlon) {
      const closed = way.refs[0] === way.refs[way.refs.length - 1];
      let area = 0;
      for (let i = 1; i < coords.length; i += 1) {
        area += coords[i - 1][0] * coords[i][1] - coords[i][0] * coords[i - 1][1];
      }
      area = Math.abs(area / 2);
      const score = closed ? area : 0;
      if (score > stadiumArea) {
        stadiumArea = score;
        const cx = coords.reduce((s, p) => s + p[0], 0) / coords.length;
        const cz = coords.reduce((s, p) => s + p[1], 0) / coords.length;
        stadium = { x: Math.round(cx), z: Math.round(cz), area: Math.round(area) };
      }
    }

    if (tags.building && way.refs[0] === way.refs[way.refs.length - 1] && coords.length <= 30) {
      const levels = Number(tags['building:levels']);
      const height = Number(tags.height) || (Number.isFinite(levels) ? levels * 3 : 6);
      buildings.push({
        points: simplify(coords, 0.8),
        height: Math.min(24, Math.max(2.5, Math.round(height))),
        name: tags.name ?? '',
      });
    }
  }

  // Les plus grands batiments d'abord, plafonnes pour la scene.
  buildings.sort((a, b) => polylineLength(b.points) - polylineLength(a.points));

  return { tracks, buildings: buildings.slice(0, 60), stadium };
}

/* ------------------------------------------------------------------ */
/* Assemblage                                                          */
/* ------------------------------------------------------------------ */

function encodeHeights(heights) {
  return Buffer.from(heights.buffer, heights.byteOffset, heights.byteLength).toString('base64');
}

async function buildVenue(venue, z, grid) {
  const elevation = await buildElevation(venue.lat, venue.lon, z, grid);
  let osm = { tracks: [], buildings: [], stadium: null };
  try {
    const parts = await fetchOsm(elevation.bounds);
    const merged = { tracks: [], buildings: [], stadium: null };
    const seen = new Set();
    for (const xml of parts) {
      const piece = buildOsmGeometry(xml, elevation.bounds);
      for (const track of piece.tracks) {
        const key = `${track.points.length}:${track.points[0].join(',')}`;
        if (seen.has(key)) continue;
        seen.add(key);
        merged.tracks.push(track);
      }
      for (const building of piece.buildings) {
        const key = `b${building.points.length}:${building.points[0].join(',')}`;
        if (seen.has(key)) continue;
        seen.add(key);
        merged.buildings.push(building);
      }
      if (piece.stadium && (!merged.stadium || piece.stadium.area > merged.stadium.area)) {
        merged.stadium = piece.stadium;
      }
    }
    merged.buildings.sort((a, b) => polylineLength(b.points) - polylineLength(a.points));
    merged.buildings = merged.buildings.slice(0, 60);
    osm = merged;
  } catch (error) {
    console.warn(`  ! OSM indisponible pour ${venue.id} : ${error.message}`);
  }

  const payload = {
    id: venue.id,
    name: venue.name,
    lat: venue.lat,
    lon: venue.lon,
    half: HALF,
    grid,
    bounds: elevation.bounds,
    elevation: {
      min: elevation.min,
      max: elevation.max,
      data: encodeHeights(elevation.heights),
    },
    stadium: osm.stadium,
    tracks: osm.tracks,
    buildings: osm.buildings,
    source: 'relief terrarium (SRTM/Copernicus) + OpenStreetMap, ODbL',
  };
  writeFileSync(join(OUT, `${venue.id}.json`), JSON.stringify(payload));
  return {
    id: venue.id,
    relief: `${elevation.min}-${elevation.max} m`,
    tracks: osm.tracks.length,
    buildings: osm.buildings.length,
    stadium: osm.stadium ? 'oui' : 'non',
    bytes: JSON.stringify(payload).length,
  };
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  mkdirSync(CACHE, { recursive: true });
  const all = readVenues();
  const venues = ONLY.length > 0 ? all.filter((v) => ONLY.includes(v.id)) : all;
  console.log(`${venues.length} site(s) a construire, grille ${GRID}x${GRID}, emprise ${2 * HALF} m`);

  const results = [];
  for (const venue of venues) {
    const target = join(OUT, `${venue.id}.json`);
    if (!FORCE && existsSync(target)) {
      console.log(`= ${venue.id} deja construit (--force pour refaire)`);
      continue;
    }
    try {
      const result = await buildVenue(venue, 15, GRID);
      results.push(result);
      console.log(
        `+ ${result.id.padEnd(22)} relief ${result.relief.padEnd(14)} pistes ${String(result.tracks).padStart(2)}  batiments ${String(result.buildings).padStart(2)}  stade ${result.stadium}  ${Math.round(result.bytes / 1024)} Ko`,
      );
    } catch (error) {
      console.error(`x ${venue.id} : ${error.message}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 350));
  }

  const files = readdirSync(OUT).filter((f) => f.endsWith('.json'));
  console.log(`\n${files.length} fichier(s) dans public/data/venues`);
}

main().catch((error) => {
  console.error('echec :', error);
  process.exit(1);
});
