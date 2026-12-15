import { db } from './db.js';
import { status as persistStatus, backupNow } from './persist.js';
import * as game from './game.js';

const json = (res, code, body) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(body));
};

function readBody(req, limit = 20_000) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(new game.GameError(413, 'Cuerpo demasiado grande')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString() || '{}')); } catch { reject(new game.GameError(400, 'JSON no válido')); } });
  });
}

// Limitador sencillo en memoria: máximo de intentos de registro/login por IP y ventana de 10 minutos
const hits = new Map();
function throttle(req, max = 15) {
  const ip = req.socket.remoteAddress || '?';
  const now = Date.now();
  const h = (hits.get(ip) || []).filter(t => now - t < 600_000);
  if (h.length >= max) throw new game.GameError(429, 'Demasiados intentos. Prueba en unos minutos.');
  h.push(now); hits.set(ip, h);
}
setInterval(() => { const now = Date.now(); for (const [ip, h] of hits) if (!h.some(t => now - t < 600_000)) hits.delete(ip); }, 600_000).unref();

const bearer = req => (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || null;

// Devuelve true si la ruta era del juego (/api/game/...) y ya se respondió
export async function handleGame(req, res, url, { isAdmin }) {
  const p = url.pathname;
  if (!p.startsWith('/api/game/')) return false;
  const m = req.method;
  try {
    // --- públicas ---
    if (m === 'POST' && p === '/api/game/register') { throttle(req); return json(res, 201, game.register(await readBody(req))), true; }
    if (m === 'POST' && p === '/api/game/login') { throttle(req); return json(res, 200, game.login(await readBody(req))), true; }

    if (m === 'GET' && p === '/api/game/meta') return json(res, 200, game.meta()), true;
    if (m === 'GET' && p === '/api/game/today') return json(res, 200, { matches: game.todayMatches() }), true;

    let r;
    if (m === 'GET' && (r = p.match(/^\/api\/game\/community\/([\w-]+)\/(\d+)$/))) return json(res, 200, game.communityLineup(r[1], r[2])), true;

    // --- administración ---
    if (m === 'PUT' && (r = p.match(/^\/api\/game\/admin\/official\/([\w-]+)\/(\d+)$/))) {
      if (!isAdmin(req)) return json(res, 401, { error: 'No autorizado' }), true;
      const b = await readBody(req);
      return json(res, 200, game.setOfficialLineup(r[1], r[2], b.players)), true;
    }

    if (m === 'GET' && p === '/api/game/admin/copa') {
      if (!isAdmin(req)) return json(res, 401, { error: 'No autorizado' }), true;
      return json(res, 200, game.copaAdminList()), true;
    }
    if (m === 'PUT' && (r = p.match(/^\/api\/game\/admin\/copa\/([\w-]+)$/))) {
      if (!isAdmin(req)) return json(res, 401, { error: 'No autorizado' }), true;
      const b = await readBody(req);
      return json(res, 200, game.setCopaResult(r[1], b.gh ?? null, b.ga ?? null, b.pass ?? null)), true;
    }

    if (p === '/api/game/admin/backup' && (m === 'GET' || m === 'POST')) {
      if (!isAdmin(req)) return json(res, 401, { error: 'No autorizado' }), true;
      const result = m === 'POST' ? await backupNow(db, { force: true }) : undefined;
      return json(res, 200, { ...persistStatus(), ...(result ? { result } : {}) }), true;
    }

    // --- con sesión ---
    const user = game.userFromToken(bearer(req));
    if (!user) return json(res, 401, { error: 'Inicia sesión para continuar' }), true;

    if (m === 'GET' && p === '/api/game/home') return json(res, 200, game.homeView(user.id, url.searchParams.get('liga'))), true;
    if (m === 'GET' && p === '/api/game/me') return json(res, 200, { user, leagues: game.myLeagues(user.id) }), true;
    if (m === 'PUT' && p === '/api/game/me/avatar') return json(res, 200, game.setAvatar(user.id, (await readBody(req)).team)), true;
    if (m === 'POST' && p === '/api/game/logout') { game.logout(bearer(req)); return json(res, 200, { ok: true }), true; }
    if (m === 'POST' && p === '/api/game/leagues') return json(res, 201, game.createLeague(user.id, await readBody(req))), true;
    if (m === 'DELETE' && (r = p.match(/^\/api\/game\/leagues\/(\d+)$/))) return json(res, 200, game.deleteLeague(user.id, Number(r[1]))), true;
    if (m === 'POST' && (r = p.match(/^\/api\/game\/leagues\/(\d+)\/leave$/))) return json(res, 200, game.leaveLeague(user.id, Number(r[1]))), true;
    if (m === 'POST' && p === '/api/game/leagues/join') return json(res, 200, game.joinLeague(user.id, await readBody(req))), true;
    if (m === 'GET' && (r = p.match(/^\/api\/game\/leagues\/(\d+)\/ranking$/))) return json(res, 200, { ranking: game.leagueRanking(user.id, Number(r[1]), {}, ['liga', 'copa'].includes(url.searchParams.get('comp')) ? url.searchParams.get('comp') : 'all') }), true;
    if (m === 'GET' && (r = p.match(/^\/api\/game\/leagues\/(\d+)\/rounds\/(\d+)$/))) return json(res, 200, game.roundView(user.id, Number(r[1]), Number(r[2]))), true;
    if (m === 'GET' && (r = p.match(/^\/api\/game\/leagues\/(\d+)\/rounds\/(\d+)\/picks$/))) return json(res, 200, game.leagueRoundPicks(user.id, Number(r[1]), Number(r[2]))), true;
    if (m === 'GET' && (r = p.match(/^\/api\/game\/leagues\/(\d+)\/history$/))) {
      game.leagueRanking(user.id, Number(r[1])); // comprueba que es miembro
      return json(res, 200, game.scoreUserInLeague(user.id, Number(r[1]))), true;
    }
    if (m === 'GET' && (r = p.match(/^\/api\/game\/leagues\/(\d+)\/duels$/))) return json(res, 200, game.leagueDuels(user.id, Number(r[1]))), true;
    if (m === 'PUT' && (r = p.match(/^\/api\/game\/leagues\/(\d+)\/captain$/))) { const b = await readBody(req); return json(res, 200, game.setCaptain(user.id, Number(r[1]), b.round, b.teamId)), true; }
    if (m === 'POST' && (r = p.match(/^\/api\/game\/leagues\/(\d+)\/rules$/))) { const b = await readBody(req); return json(res, 200, game.setLeagueRules(user.id, Number(r[1]), b.rules)), true; }
    if (m === 'GET' && (r = p.match(/^\/api\/game\/leagues\/(\d+)\/wallet$/))) return json(res, 200, game.wallet(user.id, Number(r[1]))), true;
    if (m === 'POST' && (r = p.match(/^\/api\/game\/leagues\/(\d+)\/boosts$/))) return json(res, 200, game.buyBoost(user.id, Number(r[1]), await readBody(req))), true;
    if (m === 'POST' && (r = p.match(/^\/api\/game\/leagues\/(\d+)\/boosts\/remove$/))) return json(res, 200, game.refundBoost(user.id, Number(r[1]), await readBody(req))), true;
    if (m === 'PUT' && p === '/api/game/predictions') return json(res, 200, game.savePrediction(user.id, await readBody(req))), true;

    return json(res, 404, { error: 'No encontrado' }), true;
  } catch (e) {
    if (e instanceof game.GameError) return json(res, e.status, { error: e.message }), true;
    console.error(e);
    return json(res, 500, { error: 'Error interno' }), true;
  }
}
