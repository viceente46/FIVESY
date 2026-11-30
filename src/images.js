import fs from 'node:fs';
import path from 'node:path';
import { CACHE } from './config.js';

// Escudos y fotos de jugadores: la web los pide a /img/t/<id> y /img/p/<id>.
// El servidor los descarga una sola vez del CDN de API-Football, los guarda en data/cache/img
// y los sirve desde ahí (rápido, sin depender del CDN en cada visita). Si no existen, responde 404
// y la página enseña las iniciales o la cara ilustrada.

const DIR = path.join(CACHE, 'img');
const KINDS = { t: 'teams', p: 'players' };
const FRESH_MS = 30 * 864e5; // pasados 30 días se vuelve a pedir; si falla, se sirve la copia vieja
const MISS_MS = 3 * 36e5; // un 404 del CDN no se repite durante 3 horas
const MAX_BYTES = 600_000;
const upstream = () => (process.env.IMG_UPSTREAM || 'https://media.api-sports.io/football').replace(/\/$/, '');

const inflight = new Map();
const misses = new Map();

// Solo imágenes reales: se mira la firma del archivo, no la cabecera que mande el servidor
function sniff(b) {
  if (b.length > 12 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

async function download(kind, id, file) {
  const res = await fetch(`${upstream()}/${KINDS[kind]}/${id}.png`, { signal: AbortSignal.timeout(8000), redirect: 'error' });
  if (!res.ok) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length || buf.length > MAX_BYTES || !sniff(buf)) return null;
  fs.mkdirSync(DIR, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, file);
  return buf;
}

export async function getImage(kind, id) {
  const key = `${kind}-${id}`;
  const file = path.join(DIR, `${key}.img`);
  let stale = null;
  try {
    const st = fs.statSync(file);
    const buf = fs.readFileSync(file);
    if (Date.now() - st.mtimeMs < FRESH_MS) return { buf, type: sniff(buf) };
    stale = buf;
  } catch { /* aún no está en caché */ }
  if (!stale && (misses.get(key) || 0) > Date.now()) return null;
  if (!inflight.has(key)) {
    inflight.set(key, download(kind, id, file).catch(() => null).finally(() => inflight.delete(key)));
  }
  const buf = (await inflight.get(key)) || stale;
  if (!buf) { misses.set(key, Date.now() + MISS_MS); return null; }
  return { buf, type: sniff(buf) };
}

// Responde a GET /img/<t|p>/<id>. resolve(kind, id) devuelve el identificador real del CDN
// (los equipos y jugadores creados a mano pueden llevar su identificador real en apiId / photo) o null si no hay imagen.
export async function serveImage(res, pathname, resolve) {
  const m = pathname.match(/^\/img\/([tp])\/(\d{1,9})$/);
  if (!m) return false;
  const [, kind, id] = m;
  const fail = () => { res.writeHead(404, { 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' }); res.end(); return true; };
  const real = resolve(kind, id);
  if (!real) return fail();
  const img = await getImage(kind, real);
  if (!img) return fail();
  res.writeHead(200, { 'Content-Type': img.type, 'Cache-Control': 'public, max-age=604800', 'X-Content-Type-Options': 'nosniff', 'Content-Length': img.buf.length });
  res.end(img.buf);
  return true;
}
