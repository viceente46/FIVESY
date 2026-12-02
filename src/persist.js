// Copia de seguridad de la base de datos en un repositorio privado de GitHub (gratis).
// Pensado para hostings gratuitos como Render, donde el disco se borra al dormirse o reiniciarse el servicio:
//   - al arrancar, si no hay base de datos local, la recupera de GitHub (si no puede, NO arranca: así nunca se empieza de cero por error);
//   - mientras funciona, sube una copia cifrada cuando hay cambios (cada BACKUP_EVERY_SECONDS, 30 por defecto);
//   - al recibir la orden de apagado (SIGTERM) sube una última copia.
// Variables: BACKUP_REPO=usuario/repo-privado, BACKUP_TOKEN=token de GitHub con permiso de contenido en ese repo,
// BACKUP_SECRET=clave para cifrar (se pierde = no se puede recuperar), BACKUP_BRANCH (opcional), BACKUP_FILE (opcional).
// Solo se guarda la base de datos (cuentas, ligas, pronósticos). Las plantillas y el calendario siguen saliendo del repositorio del código.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const conf = () => ({
  repo: process.env.BACKUP_REPO || '', token: process.env.BACKUP_TOKEN || '', secret: process.env.BACKUP_SECRET || '',
  branch: process.env.BACKUP_BRANCH || '', file: process.env.BACKUP_FILE || 'game.db.enc',
  api: (process.env.BACKUP_API || 'https://api.github.com').replace(/\/$/, ''),
  every: Math.max(5, Number(process.env.BACKUP_EVERY_SECONDS) || 30)
});
export const enabled = () => { const c = conf(); return !!(c.repo && c.token); };

const MAGIC = Buffer.from('FVS1');
const key = secret => crypto.scryptSync(secret, 'fivesy-backup-v1', 32);
export function encrypt(buf, secret) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key(secret), iv);
  const body = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([MAGIC, iv, c.getAuthTag(), body]);
}
export function decrypt(buf, secret) {
  if (buf.length < 32 || !buf.subarray(0, 4).equals(MAGIC)) throw new Error('la copia no tiene el formato esperado');
  const d = crypto.createDecipheriv('aes-256-gcm', key(secret), buf.subarray(4, 16));
  d.setAuthTag(buf.subarray(16, 32));
  try { return Buffer.concat([d.update(buf.subarray(32)), d.final()]); } catch { throw new Error('no se pudo descifrar: ¿BACKUP_SECRET distinta a la usada al guardar?'); }
}

const state = { enabled: false, lastOk: null, lastError: null, restored: null, uploads: 0 };
export const status = () => ({ ...state, enabled: enabled() });

async function gh(method, p, body) {
  const c = conf();
  const r = await fetch(c.api + p, {
    method,
    headers: { authorization: `Bearer ${c.token}`, accept: 'application/vnd.github+json', 'user-agent': 'fivesy-backup', 'x-github-api-version': '2022-11-28', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20_000)
  });
  let data = null; try { data = await r.json(); } catch { /* sin cuerpo */ }
  return { status: r.status, data };
}
const filePath = c => `/repos/${c.repo}/contents/${encodeURIComponent(c.file)}${c.branch ? `?ref=${encodeURIComponent(c.branch)}` : ''}`;

// Devuelve {sha} si hay copia o null si de verdad no hay ninguna. Cualquier otro caso (sin acceso, token mal, GitHub caído) lanza error.
async function remoteInfo() {
  const c = conf();
  const repo = await gh('GET', `/repos/${c.repo}`);
  if (repo.status !== 200) throw new Error(`no se puede acceder al repositorio ${c.repo} (HTTP ${repo.status}): revisa BACKUP_REPO y que BACKUP_TOKEN tenga permiso`);
  if (repo.data && repo.data.private === false && process.env.BACKUP_ALLOW_PUBLIC !== '1') console.warn(`[copia] OJO: ${c.repo} es público. La copia va cifrada, pero lo recomendable es un repositorio privado.`);
  const f = await gh('GET', filePath(c));
  if (f.status === 404) return null;
  if (f.status !== 200 || !f.data?.sha) throw new Error(`respuesta inesperada de GitHub (HTTP ${f.status})`);
  return { sha: f.data.sha };
}

async function download(sha) {
  const c = conf();
  const b = await gh('GET', `/repos/${c.repo}/git/blobs/${sha}`);
  if (b.status !== 200) throw new Error(`no se pudo descargar la copia (HTTP ${b.status})`);
  return Buffer.from(b.data.content, 'base64');
}

// Antes de abrir la base de datos: si no hay archivo local y hay copia en GitHub, la restaura.
export async function restore(dbFile) {
  if (!enabled() || dbFile === ':memory:') return 'desactivada';
  const c = conf();
  if (!c.secret) throw new Error('Falta BACKUP_SECRET (clave para cifrar la copia de seguridad)');
  if (fs.existsSync(dbFile) && fs.statSync(dbFile).size > 0) { state.restored = 'local'; return 'local'; }
  let lastErr;
  for (let i = 1; i <= 3; i++) {
    try {
      const info = await remoteInfo();
      if (!info) { state.restored = 'ninguna'; console.log('[copia] no hay copia anterior: se empieza con base de datos nueva'); return 'ninguna'; }
      const plain = decrypt(await download(info.sha), c.secret);
      fs.mkdirSync(path.dirname(dbFile), { recursive: true });
      fs.writeFileSync(dbFile + '.tmp', plain); fs.renameSync(dbFile + '.tmp', dbFile);
      state.restored = 'github'; console.log(`[copia] base de datos recuperada de GitHub (${plain.length} bytes)`);
      return 'github';
    } catch (e) { lastErr = e; if (/descifrar|formato/.test(e.message)) break; await new Promise(r => setTimeout(r, 1500 * i)); }
  }
  state.lastError = lastErr.message;
  throw new Error(`[copia] No se pudo recuperar la base de datos: ${lastErr.message}. El servidor no arranca para no perder datos.`);
}

let running = false, lastHash = null, lastChanges = -1, handle = null;
export async function backupNow(db, { force = false } = {}) {
  if (!enabled() || running) return 'omitida';
  const c = conf();
  running = true;
  const tmp = path.join(os.tmpdir(), `fivesy-snap-${process.pid}-${Date.now()}.db`);
  try {
    const changes = db.prepare('SELECT total_changes() AS n').get().n;
    if (!force && changes === lastChanges) return 'sin cambios';
    db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`); // copia coherente aunque haya escrituras en curso
    const plain = fs.readFileSync(tmp);
    const hash = crypto.createHash('sha256').update(plain).digest('hex');
    if (!force && hash === lastHash) { lastChanges = changes; return 'sin cambios'; }
    const body = { message: `copia ${new Date().toISOString()}`, content: encrypt(plain, c.secret).toString('base64'), ...(c.branch ? { branch: c.branch } : {}) };
    for (let intento = 0; intento < 2; intento++) {
      const info = await remoteInfo();
      const r = await gh('PUT', `/repos/${c.repo}/contents/${encodeURIComponent(c.file)}`, { ...body, ...(info ? { sha: info.sha } : {}) });
      if (r.status === 200 || r.status === 201) { lastHash = hash; lastChanges = changes; state.lastOk = new Date().toISOString(); state.lastError = null; state.uploads++; return 'subida'; }
      if (r.status !== 409 && r.status !== 422) throw new Error(`GitHub respondió ${r.status}: ${r.data?.message || ''}`);
    }
    throw new Error('conflicto al subir la copia (se reintentará)');
  } catch (e) { state.lastError = e.message; console.error('[copia] fallo al guardar:', e.message); return 'error'; }
  finally { running = false; fs.rmSync(tmp, { force: true }); }
}

// Después de abrir la base de datos: copias periódicas y última copia al apagar.
export function startBackups(db) {
  if (!enabled() || handle) return;
  const c = conf();
  handle = setInterval(() => { backupNow(db); }, c.every * 1000); handle.unref();
  const bye = async sig => {
    console.log(`[copia] ${sig}: guardando última copia…`);
    await Promise.race([backupNow(db, { force: true }), new Promise(r => setTimeout(r, 20_000))]);
    process.exit(0);
  };
  process.once('SIGTERM', () => bye('SIGTERM')); process.once('SIGINT', () => bye('SIGINT'));
  console.log(`[copia] activada: ${c.repo}, cada ${c.every}s si hay cambios`);
}
