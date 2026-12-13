import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { cfg, ROOT, DATA } from './config.js';
import { readJson, writeJson } from './store.js';
import { loadCopaPatch, applyCopaPatch, validateCopa, copaFile } from './copa.js';
import { sync } from './sync.js';
import { syncCalendar, readStatus, writeStatus, autoHours } from './calendar.js';
import { syncResults, pendingRounds } from './results.js';
import { handleGame } from './game-api.js';
import { renderPage } from './pages.js';
import { serveImage } from './images.js';
import { quiniela } from './quiniela.js';
import { syncMatches, hasOfficialLineup, setOfficialLineup, listOfficial, lastOfficialLineup, probableState, setProbableState, recentStarts, cardRows, saveCardRows } from './game.js';
import { buildProbables } from './probables.js';
import { liveManual } from './forma.js';
import { fetchCardRows, computeCards } from './cards.js';
import { syncLineups } from './lineups.js';
import { refreshNews, pickNews } from './news.js';
import { loadHorarios, applyHorarios } from './horarios.js';
import { espnCall } from './lineups-espn.js';
import { track, trackFromClient, stats as visitStats, cleanSrc } from './analytics.js';
import { db as appDb } from './db.js';
import { api, callsLeft } from './api.js';
import { mirrorPanelFile, patchDone, markPatch } from './db.js';
import { loadEstados, applyEstados, activeSanciones, loadPosiciones, applyPosiciones, loadRoles, applyRoles, relayoutLineups } from './estados.js';
import { loadManual, saveManual, validateManual, seedFromApi, manualToLiga, listBackups, makeBackup, restoreBackup, MANUAL } from './manual.js';

const PUBLIC = path.join(ROOT, 'public');
const LIGA = path.join(DATA, 'liga.json');
const OVERRIDES = path.join(DATA, 'overrides.json');
const ALERTS = path.join(DATA, 'alerts.json');
const SOURCES = ['Oficial', 'Declaración', 'Prensa'];
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json'
};

function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

const trackHits = new Map();
setInterval(() => { const now = Date.now(); for (const [ip, h] of trackHits) if (!h.some(t => now - t < 60000)) trackHits.delete(ip); }, 120000).unref();

function isAdmin(req) {
  if (!cfg.adminToken) return false;
  const given = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const hash = s => crypto.createHash('sha256').update(s).digest();
  return crypto.timingSafeEqual(hash(given), hash(cfg.adminToken));
}

function readBody(req, limit = 10_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('Cuerpo demasiado grande'));
        req.destroy();
      } else chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString() || '{}'));
      } catch (e) {
        reject(e);
      }
    });
  });
}

// Identificador real del CDN de cada equipo y jugador de la liga (y así /img no sirve de proxy de cualquier número)
let idsCache = { mtime: -1, t: new Map(), p: new Map() };
function resolveImage(kind, id) {
  try {
    const mtime = fs.statSync(MANUAL).mtimeMs;
    if (mtime !== idsCache.mtime) {
      const m = readJson(MANUAL, { teams: [], players: [] });
      idsCache = {
        mtime,
        t: new Map((m.teams || []).map(t => [t.id, t.apiId || (Number(t.id) < 9000 ? t.id : null)])),
        p: new Map((m.players || []).map(p => [p.id, (p.photo || '').match(/\/players\/(\d{1,9})\.png/)?.[1] || null]))
      };
    }
    return idsCache[kind].get(id) || null;
  } catch { return id; } // sin datos manuales (modo API) se usa el identificador tal cual
}

// Lo que se guarda desde el panel se copia también a la base de datos (ver db.js) para que no se pierda al reiniciar
const keep = name => { try { mirrorPanelFile(name, fs.readFileSync(path.join(DATA, name), 'utf8')); } catch (e) { console.error('[panel]', e.message); } };
const text = (v, max) => (typeof v === 'string' && v.trim().length > 0 && v.length <= max ? v.trim() : null);

// Resultados de partidos terminados: cada pocos minutos mientras haya un partido jugado sin marcador
let syncingResults = false;
async function runResultsSync() {
  if (syncingResults) return null;
  syncingResults = true;
  try {
    const manual = loadManual();
    if (!manual || !pendingRounds(manual).length) return null;
    const rep = await syncResults(manual);
    if (rep.applied.length) { makeBackup(true); const doc = validateManual(manual); saveManual(doc); keep('manual.json'); syncMatches(doc); }
    writeJson(path.join(DATA, 'results-sync.json'), rep, true);
    return rep;
  } catch (e) { console.error('[resultados]', e.message); return null; }
  finally { syncingResults = false; }
}

// Onces oficiales: desde ~75 min antes de cada partido se piden a la API hasta que salen
// Actualidad (RSS de la prensa deportiva): se refresca cada NEWS_MINUTES (20 por defecto); NEWS=0 lo desactiva
const newsFile = () => path.join(DATA, 'news.json');
let newsDoc = null, refreshingNews = false;
async function runNews() {
  if (refreshingNews || process.env.NEWS === '0') return newsDoc;
  refreshingNews = true;
  try {
    const manual = loadManual(); if (!manual) return newsDoc;
    newsDoc = await refreshNews({ teams: manual.teams, previous: (newsDoc || readJson(newsFile(), null))?.items || [] });
    try { writeJson(newsFile(), newsDoc); } catch {}
    if (newsDoc.errors.length) console.log('[noticias]', newsDoc.errors.join(' | '));
  } catch (e) { console.error('[noticias]', e.message); }
  finally { refreshingNews = false; }
  return newsDoc;
}

let syncingLineups = false, apiBadUntil = 0, lastDeep = 0;
const lineupsFile = () => path.join(DATA, 'lineups-sync.json');
async function runLineupsSync() {
  if (syncingLineups) return readJson(lineupsFile(), null);
  syncingLineups = true;
  const st = { at: new Date().toISOString(), keyPresent: !!cfg.apiKey, callsLeft: cfg.apiKey ? callsLeft() : null, due: 0, saved: [], pending: [], errors: [], detail: [], note: '' };
  try {
    const manual = loadManual();
    if (process.env.LINEUPS_SYNC === '0') st.note = 'Desactivada (LINEUPS_SYNC=0)';
    else if (!manual) st.note = 'No hay datos de partidos cargados';
    else {
      const src = (process.env.LINEUPS_SOURCE || 'auto').toLowerCase(); // auto | api | espn
      const common = { have: hasOfficialLineup, save: setOfficialLineup, season: cfg.season, leagueId: cfg.leagueId };
      let rep = null;
      const deep = Date.now() - lastDeep > 55 * 60000; // los partidos de hace más de 3 h solo se repasan cada hora
      // 1) API-Football (si hay clave y no ha fallado hace poco)  2) ESPN, gratis y sin clave (también como respaldo)
      if (src !== 'espn' && cfg.apiKey && Date.now() > apiBadUntil) {
        rep = await syncLineups(manual, { ...common, call: api, source: 'API-Football' });
        const dead = rep.errors.some(e => /suspended|L[ií]mite diario|La API respondi[oó] [45]|access/i.test(e));
        if (dead && !rep.saved.length) { apiBadUntil = Date.now() + 30 * 60000; st.apiNote = 'API-Football no disponible: ' + rep.errors[0]; rep = null; }
      }
      if (!rep && src !== 'api') rep = await syncLineups(manual, { ...common, call: espnCall(), backMin: deep ? 2 * 24 * 60 : 180, source: 'ESPN (gratis)' });
      if (deep && src !== 'api') lastDeep = Date.now();
      if (!rep) rep = { at: st.at, source: '—', saved: [], pending: [], errors: ['Sin fuente disponible'], detail: [], due: 0 };
      Object.assign(st, rep, { callsLeft: cfg.apiKey ? callsLeft() : null });
      if (rep.saved?.length) runProbables();
      if (!rep.due) {
        const next = manual.matches.map(m => new Date(m.date).getTime()).filter(t => t > Date.now()).sort((a, b) => a - b)[0];
        st.note = next ? `Sin partidos en ventana (se mira desde 75 min antes). Próximo partido: ${new Date(next).toLocaleString('es-ES', { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' })}` : 'Sin partidos pendientes';
      }
    }
  } catch (e) { st.errors.push(e.message); console.error('[onces]', e.message); }
  finally { syncingLineups = false; }
  try { writeJson(lineupsFile(), st, true); } catch {}
  return st;
}

// Datos para mostrar: porcentajes recalculados y tarjetas (copia; no toca manual.json)
let estadosMemo;
let cardMemo = { at: 0, n: -1, val: {} };
function live(manual) {
  const rows = cardRows();
  if (Date.now() - cardMemo.at > 60_000 || cardMemo.n !== rows.length) cardMemo = { at: Date.now(), n: rows.length, val: computeCards(manual, rows) };
  return liveManual(manual, { cards: { ...cardMemo.val, ...activeSanciones(manual, (estadosMemo ??= loadEstados() || {})) }, recent: recentStarts() });
}
// Tarjetas desde ESPN (CARDS_SYNC=0 lo desactiva). La primera vez (o con full) lee toda la temporada; luego los últimos días.
let cardsBusy = false;
async function runCardsSync(full = false) {
  if (cardsBusy || process.env.CARDS_SYNC === '0') return { skipped: true };
  cardsBusy = true;
  try {
    const manual = loadManual(); if (!manual) return { error: 'Sin datos de liga' };
    const seasonStart = new Date(`${String(manual.season).slice(0, 4)}-08-01`);
    const first = !cardRows().length || full;
    const from = first ? seasonStart : new Date(Date.now() - 4 * 864e5);
    const { rows, unmatched } = await fetchCardRows(manual, from, new Date(Date.now() + 864e5));
    const saved = saveCardRows(rows); cardMemo.at = 0;
    return { from: from.toISOString().slice(0, 10), found: rows.length, saved, unmatched };
  } catch (e) { console.error('[tarjetas]', e.message); return { error: e.message }; }
  finally { cardsBusy = false; }
}

// Once probable automático de cada equipo (PROBABLES=0 lo desactiva): se recalcula tras cada once oficial nuevo y cada hora
let probBusy = false;
function runProbables() {
  if (probBusy || process.env.PROBABLES === '0') return { changes: [], skipped: [] };
  probBusy = true;
  try {
    const manual = loadManual();
    if (!manual) return { changes: [], skipped: [] };
    const { changes, skipped } = buildProbables({ manual: live(manual), lastOfficial: lastOfficialLineup, state: probableState() });
    const edits = changes.filter(c => c.changed);
    if (edits.length) {
      makeBackup(true);
      for (const c of edits) { const t = manual.teams.find(x => x.id === c.teamId); t.lineup = c.lineup; t.formation = c.formation; }
      const doc = validateManual(manual); saveManual(doc); keep('manual.json'); syncMatches(doc);
    }
    for (const c of changes) setProbableState(c.teamId, c.sig, c.basedOn);
    if (edits.length) console.log(`[probables] ${edits.length} onces probables actualizados`);
    return { changes: changes.map(({ team, replaced, changed, basedOn }) => ({ team, replaced, changed, basedOn })), skipped };
  } catch (e) { console.error('[probables]', e.message); return { changes: [], skipped: [], error: e.message }; }
  finally { probBusy = false; }
}

let syncing = false;
async function runCalendarSync(apply) {
  if (syncing) return { ok: false, message: 'Ya hay una búsqueda en marcha', rounds: [], at: new Date().toISOString() };
  syncing = true;
  try {
    const manual = loadManual();
    if (!manual) return { ok: false, message: 'Todavía no hay datos manuales', rounds: [], at: new Date().toISOString() };
    const { report, changed } = await syncCalendar(manual, { apply });
    if (changed) { makeBackup(true); const doc = validateManual(manual); saveManual(doc); keep('manual.json'); syncMatches(doc); }
    if (apply) writeStatus(report);
    return report;
  } catch (e) {
    return { ok: false, message: e.message, rounds: [], at: new Date().toISOString() };
  } finally { syncing = false; }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');

    if (req.method === 'GET' && url.pathname === '/api/news') {
      const doc = newsDoc || readJson(newsFile(), null) || { items: [], updated: null, errors: [] };
      const teams = (url.searchParams.get('team') || '').split(',').filter(Boolean).slice(0, 12);
      return send(res, 200, { updated: doc.updated, items: pickNews(doc, { teams, limit: Number(url.searchParams.get('limit')) || 20, rumores: url.searchParams.get('rumores') === '1' }).map(({ title, link, at, source, teams: t, img, seed }) => ({ title, link, at, source, teams: t, img, seed })) });
    }
    if (req.method === 'GET' && url.pathname === '/api/liga') {
      const manual = loadManual();
      if (manual) {
        const liga = manualToLiga(live(manual));
        const alerts = readJson(ALERTS, []).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60);
        return send(res, 200, { updatedAt: liga.updatedAt, source: 'manual', teams: liga.teams, calendar: liga.calendar, standings: liga.standings, alerts, overrides: {} });
      }
      const liga = readJson(LIGA, null);
      if (!liga) return send(res, 503, { error: 'Todavía no hay datos. Ejecuta npm run sync.' });
      const alerts = [...liga.autoAlerts, ...readJson(ALERTS, [])].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60);
      return send(res, 200, { updatedAt: liga.updatedAt, teams: liga.teams, calendar: liga.calendar || [], standings: liga.standings || [], alerts, overrides: readJson(OVERRIDES, {}) });
    }

    if (req.method === 'GET' && url.pathname === '/api/quiniela') {
      const manual = loadManual();
      if (!manual) return send(res, 503, { error: 'La quiniela necesita los datos del panel de administración' });
      return send(res, 200, quiniela(manual, Number(url.searchParams.get('round'))));
    }

    if (url.pathname.startsWith('/api/game/') && await handleGame(req, res, url, { isAdmin })) return;

    // ---- Enlaces cortos y analítica propia (sin cookies ni datos personales) ----
    { const m = url.pathname.match(/^\/r\/([A-Za-z0-9_-]{1,24})$/);
      if (m && req.method === 'GET') {
        const src = cleanSrc(m[1]); try { track(appDb, 'click', src); } catch {}
        res.writeHead(302, { Location: '/jugar?src=' + src, 'Cache-Control': 'no-store' }); return res.end();
      } }
    if (url.pathname === '/api/track' && req.method === 'POST') {
      const ip = req.socket.remoteAddress || '?', now = Date.now(), h = (trackHits.get(ip) || []).filter(t => now - t < 60000);
      if (h.length >= 20) return send(res, 429, { error: 'Demasiadas peticiones' });
      h.push(now); trackHits.set(ip, h);
      try { const b = await readBody(req, 500); return send(res, 200, { ok: trackFromClient(appDb, String(b.kind), b.src) }); } catch { return send(res, 400, { error: 'Petición no válida' }); }
    }
    if (url.pathname === '/api/admin/stats' && req.method === 'GET') {
      if (!isAdmin(req)) return send(res, 401, { error: 'No autorizado' });
      return send(res, 200, visitStats(appDb, url.searchParams.get('days')));
    }

    // ---- Panel de administración ----
    if (url.pathname === '/api/admin/manual' && req.method === 'GET') {
      if (!isAdmin(req)) return send(res, 401, { error: 'No autorizado' });
      return send(res, 200, { manual: loadManual(), hasApi: fs.existsSync(LIGA) });
    }

    if (url.pathname === '/api/admin/manual' && req.method === 'PUT') {
      if (!isAdmin(req)) return send(res, 401, { error: 'No autorizado' });
      let doc;
      try {
        const body = await readBody(req, 3_000_000);
        const cur = loadManual();
        // Si el servidor actualizó los datos (horarios automáticos) mientras el panel estaba abierto, no se pisan
        if (cur && body.updatedAt && body.updatedAt !== cur.updatedAt) return send(res, 409, { error: 'Los datos se actualizaron en el servidor' });
        doc = validateManual(body);
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
      makeBackup();
      saveManual(doc); keep('manual.json');
      syncMatches(doc);
      return send(res, 200, { ok: true, updatedAt: doc.updatedAt });
    }

    // Resultado de un partido: se guarda solo ese dato, sin depender de que el panel tenga la última versión
    if (url.pathname === '/api/admin/match-result' && req.method === 'PUT') {
      if (!isAdmin(req)) return send(res, 401, { error: 'No autorizado' });
      let doc;
      try {
        const body = await readBody(req, 2_000);
        const cur = loadManual();
        const m = cur?.matches.find(x => String(x.id) === String(body.id));
        if (!m) return send(res, 404, { error: 'Partido no encontrado' });
        const clear = body.gh === null || body.gh === '' || body.ga === null || body.ga === '';
        if (clear) { m.gh = null; m.ga = null; }
        else {
          const gh = Number(body.gh), ga = Number(body.ga);
          if (![gh, ga].every(v => Number.isInteger(v) && v >= 0 && v <= 30)) return send(res, 400, { error: 'Goles no válidos (0 a 30)' });
          m.gh = gh; m.ga = ga;
        }
        doc = validateManual(cur);
      } catch (e) { return send(res, 400, { error: e.message }); }
      makeBackup(); saveManual(doc); keep('manual.json'); syncMatches(doc);
      return send(res, 200, { ok: true, updatedAt: doc.updatedAt });
    }

    if (url.pathname === '/api/admin/backups' && req.method === 'GET') {
      if (!isAdmin(req)) return send(res, 401, { error: 'No autorizado' });
      return send(res, 200, { backups: listBackups() });
    }
    if (url.pathname === '/api/admin/backups' && req.method === 'POST') {
      if (!isAdmin(req)) return send(res, 401, { error: 'No autorizado' });
      const name = makeBackup(true);
      return send(res, 200, { ok: !!name, name });
    }
    if (url.pathname === '/api/admin/restore' && req.method === 'POST') {
      if (!isAdmin(req)) return send(res, 401, { error: 'No autorizado' });
      try {
        const b = await readBody(req);
        { const manual = restoreBackup(String(b.name || '')); keep('manual.json'); return send(res, 200, { manual }); }
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
    }

    if (url.pathname === '/api/admin/official-loaded' && req.method === 'GET') {
      if (!isAdmin(req)) return send(res, 401, { error: 'No autorizado' });
      return send(res, 200, { keys: listOfficial() });
    }
    if (url.pathname === '/api/admin/lineups-sync' && ['GET', 'POST'].includes(req.method)) {
      if (!isAdmin(req)) return send(res, 401, { error: 'No autorizado' });
      return send(res, 200, req.method === 'POST' ? await runLineupsSync() : (readJson(lineupsFile(), null) || { note: 'Aún no se ha comprobado desde que arrancó el servidor', keyPresent: !!cfg.apiKey }));
    }
    if (url.pathname === '/api/admin/cards' && (req.method === 'GET' || req.method === 'POST')) {
      if (!isAdmin(req)) return send(res, 401, { error: 'No autorizado' });
      const r = await runCardsSync(url.searchParams.get('full') === '1');
      const m = loadManual();
      return send(res, 200, { ...r, state: m ? Object.entries(computeCards(m, cardRows())).map(([id, c]) => ({ player: m.players.find(p => p.id === id)?.name, ...c })) : [] });
    }
    if (url.pathname === '/api/admin/probables' && (req.method === 'GET' || req.method === 'POST')) {
      if (!isAdmin(req)) return send(res, 401, { error: 'No autorizado' });
      return send(res, 200, runProbables());
    }
    if (url.pathname === '/api/admin/calendar-sync' && req.method === 'GET') {
      if (!isAdmin(req)) return send(res, 401, { error: 'No autorizado' });
      return send(res, 200, { status: readStatus(), auto: autoHours() });
    }
    if (url.pathname === '/api/admin/calendar-sync' && req.method === 'POST') {
      if (!isAdmin(req)) return send(res, 401, { error: 'No autorizado' });
      const b = await readBody(req);
      return send(res, 200, { report: await runCalendarSync(b.apply === true) });
    }

    if (url.pathname === '/api/admin/seed' && req.method === 'POST') {
      if (!isAdmin(req)) return send(res, 401, { error: 'No autorizado' });
      if (loadManual()) return send(res, 409, { error: 'Ya hay datos manuales. Bórralos a mano si quieres empezar de nuevo.' });
      try {
        const doc = seedFromApi();
        saveManual(doc); keep('manual.json');
        return send(res, 200, { manual: doc });
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
    }

    if (url.pathname === '/api/alert/delete' && req.method === 'POST') {
      if (!isAdmin(req)) return send(res, 401, { error: 'No autorizado' });
      const b = await readBody(req);
      const all = readJson(ALERTS, []);
      const left = all.filter(a => a.at !== b.at);
      writeJson(ALERTS, left, true); keep('alerts.json');
      return send(res, 200, { ok: true, removed: all.length - left.length });
    }

    if (req.method === 'POST' && url.pathname === '/api/override') {
      if (!isAdmin(req)) return send(res, 401, { error: 'No autorizado' });
      const { id, override } = await readBody(req);
      if (typeof id !== 'string' || !/^\d+-\d+$/.test(id)) return send(res, 400, { error: 'Jugador no válido' });
      const all = readJson(OVERRIDES, {});
      if (override === null) {
        delete all[id];
      } else {
        const value = Number(override?.value);
        if (!Number.isInteger(value) || value < 0 || value > 100) return send(res, 400, { error: 'El porcentaje debe estar entre 0 y 100' });
        all[id] = { value, reason: String(override.reason || '').slice(0, 90), at: new Date().toISOString() };
      }
      writeJson(OVERRIDES, all, true); keep('overrides.json');
      return send(res, 200, { ok: true, override: all[id] || null });
    }

    if (req.method === 'POST' && url.pathname === '/api/alert') {
      if (!isAdmin(req)) return send(res, 401, { error: 'No autorizado' });
      const b = await readBody(req);
      const alert = {
        team: /^\d+$/.test(b.team) ? b.team : null,
        pid: /^\d+$/.test(b.pid) ? b.pid : undefined,
        who: text(b.who, 60),
        kind: text(b.kind, 40),
        src: SOURCES.includes(b.src) ? b.src : null,
        text: text(b.text, 200),
        at: new Date().toISOString()
      };
      if (!alert.team || !alert.who || !alert.kind || !alert.src || !alert.text) return send(res, 400, { error: 'Faltan datos o no son válidos' });
      const all = [alert, ...readJson(ALERTS, [])].slice(0, 200);
      writeJson(ALERTS, all, true); keep('alerts.json');
      return send(res, 200, alert);
    }

    if (req.method === 'GET' && url.pathname.startsWith('/img/') && await serveImage(res, url.pathname, resolveImage)) return;

    if (req.method === 'GET') {
      const page = renderPage(url.pathname, (m => (m ? live(m) : m))(loadManual()));
      if (page) {
        if (page.location) { res.writeHead(page.status, { Location: page.location }); return res.end(); }
        return send(res, page.status, page.body, page.type);
      }
      if (url.pathname === '/roles.js') return send(res, 200, fs.readFileSync(new URL('./roles.js', import.meta.url), 'utf8'), 'text/javascript; charset=utf-8');
      const rel = url.pathname === '/' ? '/index.html' : url.pathname === '/jugar' ? '/jugar.html' : url.pathname === '/alineaciones' ? '/alineaciones.html' : url.pathname === '/onces' ? '/onces.html' : url.pathname === '/oficial' ? '/oficial.html' : url.pathname === '/stats' ? '/stats.html' : decodeURIComponent(url.pathname);
      const file = path.join(PUBLIC, rel);
      if (!file.startsWith(PUBLIC + path.sep)) return send(res, 403, 'Prohibido', 'text/plain; charset=utf-8');
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, 'No encontrado', 'text/plain; charset=utf-8');
      if (path.extname(file) === '.html') {
        // Las vistas previas de WhatsApp necesitan direcciones absolutas: __SITE__ se sustituye por SITE_URL o por el dominio de la petición
        const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0] || (/^localhost|^127\./.test(req.headers.host || '') ? 'http' : 'https');
        const site = (process.env.SITE_URL || `${proto}://${req.headers.host || 'localhost'}`).replace(/\/$/, '');
        return send(res, 200, fs.readFileSync(file, 'utf8').replaceAll('__SITE__', site), TYPES['.html']);
      }
      return send(res, 200, fs.readFileSync(file), TYPES[path.extname(file)] || 'application/octet-stream');
    }

    return send(res, 405, { error: 'Método no permitido' });
  } catch (e) {
    console.error(e);
    return send(res, 500, { error: 'Error interno' });
  }
});

try {
  const m = loadManual();
  if (m && applyHorarios(m, loadHorarios())) { saveManual(m); try { mirrorPanelFile('manual.json', fs.readFileSync(MANUAL, 'utf8')); } catch {} console.log('[horarios] cargados los horarios confirmados'); }
} catch (e) { console.error('[horarios]', e.message); }
try {
  const patch = loadEstados();
  if (patch?.id && !patchDone(patch.id)) {
    const m = loadManual();
    if (m) { const n = applyEstados(m, patch); if (n) { makeBackup(true); saveManual(validateManual(m)); keep('manual.json'); } markPatch(patch.id); console.log(`[estados] ${n} jugadores actualizados (${patch.id})`); if (n) { try { runProbables(); } catch {} } }
  }
} catch (e) { console.error('[estados]', e.message); }
try {
  const pp = loadPosiciones();
  if (pp?.id && !patchDone(pp.id)) {
    const m = loadManual();
    if (m) { const n = applyPosiciones(m, pp); if (n) { makeBackup(true); saveManual(validateManual(m)); keep('manual.json'); } markPatch(pp.id); console.log(`[posiciones] ${n} jugadores cambiados de posición (${pp.id})`); if (n) { try { runProbables(); } catch {} } }
  }
} catch (e) { console.error('[posiciones]', e.message); }
try {
  const rp = loadRoles();
  if (rp?.id && !patchDone(rp.id)) {
    const m = loadManual();
    if (m) {
      const n = applyRoles(m, rp), l = relayoutLineups(m);
      makeBackup(true); saveManual(validateManual(m)); keep('manual.json'); markPatch(rp.id);
      console.log(`[roles] ${n} jugadores con rol y ${l} onces recolocados (${rp.id})`);
    }
  }
} catch (e) { console.error('[roles]', e.message); }
try {
  const cp = loadCopaPatch();
  if (cp?.id && !patchDone(cp.id)) {
    const raw = readJson(copaFile(), null);
    if (raw) {
      const n = applyCopaPatch(raw, cp);
      const ok = validateCopa(raw); // si algo no cuadra, no se guarda nada
      if (n) writeJson(copaFile(), ok, true);
      markPatch(cp.id); console.log(`[copa] ${n} rivales/partidos añadidos (${cp.id})`);
    }
  }
} catch (e) { console.error('[copa]', e.message); }
try { syncMatches(); } catch (e) { console.error('[juego] no se pudo sincronizar el calendario', e.message); }

server.listen(cfg.port, () => {
  console.log(`Fivesy en http://localhost:${cfg.port}`);
  if (!cfg.adminToken) console.log('Aviso: sin ADMIN_TOKEN no se pueden hacer ajustes ni publicar novedades.');
});

// Actualiza los datos al arrancar (si faltan) y cada cierto número de horas
if (cfg.apiKey) {
  const run = () => sync().catch(e => console.error(e));
  if (!fs.existsSync(LIGA)) run();
  setInterval(run, cfg.syncEveryHours * 36e5);
} else {
  console.log('Aviso: falta API_FOOTBALL_KEY en .env, no se descargarán datos.');
}

// Actualización automática de horarios y partidos (CALENDAR_SYNC_HOURS=0 la desactiva)
if (process.env.RESULTS_SYNC !== '0') {
  const tickR = () => runResultsSync().then(r => { if (r?.applied.length) console.log(`[resultados] ${r.applied.length} resultados nuevos`); else if (r?.errors.length) console.log('[resultados]', r.errors.join(' | ')); });
  setTimeout(tickR, 45_000);
  setInterval(tickR, Number(process.env.RESULTS_SYNC_MINUTES || 15) * 60000);
}
if (process.env.NEWS !== '0') {
  setTimeout(runNews, 20_000);
  setInterval(runNews, Number(process.env.NEWS_MINUTES || 20) * 60000);
}
if (process.env.LINEUPS_SYNC !== '0') {
  const tickL = () => runLineupsSync().then(r => { if (r?.saved.length) console.log(`[onces] ${r.saved.length} onces oficiales cargados`); else if (r?.errors.length) console.log('[onces]', r.errors.join(' | ')); });
  setTimeout(tickL, 60_000);
  setInterval(tickL, Number(process.env.LINEUPS_SYNC_MINUTES || 5) * 60000);
}
if (process.env.CARDS_SYNC !== '0') {
  setTimeout(() => runCardsSync().then(r => console.log('[tarjetas]', JSON.stringify(r))), 40_000);
  setInterval(() => runCardsSync().then(r => { if (r.saved) console.log('[tarjetas]', r.saved, 'nuevas'); }), 30 * 60000);
}
if (process.env.PROBABLES !== '0') {
  setTimeout(runProbables, 50_000);
  setInterval(runProbables, 36e5);
}
if (autoHours() > 0) {
  const tick = () => runCalendarSync(true).then(r => console.log(`[calendario] ${r.message}${r.applied ? ` (${r.applied.add} nuevos, ${r.applied.upd} actualizados)` : ''}`)).catch(e => console.error(e));
  setTimeout(tick, 30_000);
  setInterval(tick, autoHours() * 36e5);
}
