/**
 * Prepare les orthophotos des sites une fois pour toutes.
 *
 * Pour chaque site : emprise Mercator de l'emprise du terrain, une seule image
 * de 1 024 px, enregistree dans public/data/ortho/<id>.jpg. Le service les
 * sert depuis GitHub Pages, donc sans requete tierce, sans lenteur et sans
 * dependance a la disponibilite d'Esri ou de l'IGN au moment de la visite.
 *
 * Sources : BD ORTHO de l'IGN (Licence Ouverte 2.0) pour la France,
 * World Imagery d'Esri ailleurs. Credit obligatoire, deja present au pied de
 * page de l'application.
 *
 * Usage : node scripts/ortho-build.mjs [--force] [id...]
 */

import { readFile, stat, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const VENUES = join(ROOT, 'public', 'data', 'venues');
const OUT = join(ROOT, 'public', 'data', 'ortho');
const SIZE = 1024;
const FORCE = process.argv.includes('--force');
const ONLY = process.argv.slice(2).filter((a) => !a.startsWith('--'));

const FRANCE = new Set(['le-grand-bornand', 'premanon', 'les-rousses', 'bessans']);

function mercator(lat, lon) {
  const R = 20037508.34;
  const x = (lon * R) / 180;
  const y = (Math.log(Math.tan(((90 + lat) * Math.PI) / 360)) * R) / Math.PI;
  return [x, y];
}

async function buildOne(id) {
  const raw = JSON.parse(await readFile(join(VENUES, `${id}.json`), 'utf8'));
  const extent = raw.half * 2 * 1.75;
  const [cx, cy] = mercator(raw.lat, raw.lon);
  const half = (extent / 2) / Math.cos((raw.lat * Math.PI) / 180);
  const bbox = [cx - half, cy - half, cx + half, cy + half].map((v) => Math.round(v)).join(',');
  const url = FRANCE.has(id)
    ? 'https://data.geopf.fr/wms-r/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap' +
      '&LAYERS=HR.ORTHOIMAGERY.ORTHOPHOTOS&CRS=EPSG:3857&STYLES=&FORMAT=image/jpeg' +
      `&BBOX=${bbox}&WIDTH=${SIZE}&HEIGHT=${SIZE}`
    : 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export' +
      `?bbox=${bbox}&bboxSR=3857&imageSR=3857&size=${SIZE},${SIZE}&format=jpg&f=image`;

  const res = await fetch(url, { headers: { Accept: 'image/jpeg,image/*', 'User-Agent': 'biathlon-tracker/1.0' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = res.headers.get('content-type') ?? '';
  if (!type.startsWith('image/')) throw new Error(`type ${type}`);
  const body = Buffer.from(await res.arrayBuffer());
  if (body.length < 20000) throw new Error(`image trop petite (${body.length} o)`);
  const file = join(OUT, `${id}.jpg`);
  await writeFile(file, body);
  return { id, source: FRANCE.has(id) ? 'ign' : 'esri', bytes: body.length };
}

const files = (await import('node:fs')).readdirSync(VENUES).filter((f) => f.endsWith('.json'));
const ids = files.map((f) => f.slice(0, -5)).sort();
const todo = ONLY.length ? ids.filter((id) => ONLY.includes(id)) : ids;

if (!existsSync(OUT)) await mkdir(OUT, { recursive: true });

let done = 0;
for (const id of todo) {
  const target = join(OUT, `${id}.jpg`);
  if (!FORCE && existsSync(target)) {
    continue;
  }
  try {
    const info = await buildOne(id);
    done += 1;
    console.log(`+ ${id.padEnd(24)} ${info.source}  ${Math.round(info.bytes / 1024)} Ko`);
  } catch (error) {
    console.log(`! ${id.padEnd(24)} echec : ${String(error).slice(0, 70)}`);
  }
  await new Promise((r) => setTimeout(r, 400));
}
console.log(`\n${done} orthophoto(s) ecrite(s) dans public/data/ortho`);
