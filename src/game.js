import crypto from 'node:crypto';
import { db, tx } from './db.js';
import { track, cleanSrc } from './analytics.js';
import { loadManual } from './manual.js';
import { scoreClubMatch, lineupErrors, lineupPoints, lineupPointsV2, coinsFromPoints, maxForRound, maxForRoundV2, maxForRoundCopa, QUALIFY_MAX, actualResult, BOOSTS, STARTER_COINS, REFERRAL_COINS, REFERRAL_MAX } from './scoring.js';
import { pairings, duelOutcome, DUEL_BYE } from './duels.js';
import { loadCopa, copaMatchId, COPA_BASE, isCopaRound, copaFile, passOf } from './copa.js';
import { readJson, writeJson } from './store.js';

export class GameError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, msg) => { throw new GameError(status, msg); };

// Los datos de equipos y plantillas salen del panel de admin; en los tests se sustituye
// deps.copa devuelve la Copa ya validada (o null si no hay data/copa.json o está mal escrito)
export const deps = { manual: () => loadManual(), now: () => new Date(), copa: () => { try { return loadCopa(); } catch (e) { console.error('[copa] copa.json no válido:', e.message); return null; } },
  copaRaw: () => readJson(copaFile(), null), saveCopaRaw: raw => writeJson(copaFile(), raw, true) };
const manual = () => deps.manual() || fail(503, 'Todavía no hay datos de la liga');
const nowIso = () => deps.now().toISOString();

// ---------- Partidos ----------
// Copia el calendario del panel de admin a la base de datos. Se llama al arrancar y tras cada cambio.
export function syncMatches(m = deps.manual()) {
  if (!m) return 0;
  const up = db.prepare(`INSERT INTO matches (id, round, kickoff, home, away, gh, ga, pass) VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET round=excluded.round, kickoff=excluded.kickoff, gh=excluded.gh, ga=excluded.ga, pass=excluded.pass`);
  let n = 0;
  tx(() => {
    for (const x of m.matches || []) {
      const gh = Number.isInteger(x.gh) && Number.isInteger(x.ga) ? x.gh : null;
      const ga = gh === null ? null : x.ga;
      up.run(`${x.home}-${x.away}`, x.round ?? null, x.date ?? null, String(x.home), String(x.away), gh, ga, null);
      n++;
    }
    // Copa del Rey: id propio y ronda +100, así no se mezcla con un Madrid–Barça de Liga
    for (const x of deps.copa()?.matches || []) {
      // Si copa.json no trae resultado pero se fijó uno desde el panel (y sobrevive en la base de datos), se mantiene
      const id = copaMatchId(x), ov = x.gh === null ? db.prepare('SELECT gh, ga, pass FROM copa_results WHERE match_id=?').get(id) : null;
      up.run(id, COPA_BASE + x.round, x.date, x.home, x.away, ov ? ov.gh : x.gh, ov ? ov.ga : x.ga, ov ? ov.pass : x.pass);
      n++;
    }
  });
  return n;
}

const matchRow = id => db.prepare('SELECT * FROM matches WHERE id=?').get(id) || fail(404, 'Partido no encontrado');
// Se bloquea al comenzar el partido. Un aplazado sin fecha o con fecha futura sigue editable.
const isLocked = m => (m.kickoff ? deps.now() >= new Date(m.kickoff) : false) || m.gh !== null;

// Cierre de equipos: los 5 clubes (1/X/2, once, capitán y potenciadores) se cierran cuando empieza la jornada de Liga
// (su primer partido); en la Copa, cuando empieza el primer partido de tus clubes. No se toca nada más hasta la siguiente. CIERRE_POR_PARTIDO=1 vuelve al cierre partido a partido.
const closeByRound = () => process.env.CIERRE_POR_PARTIDO !== '1';
// Los onces oficiales se publican ~1-2 h antes: los equipos se cierran CLOSE_LEAD_MIN minutos (por defecto 120) antes del primer partido
export const closeLeadMin = () => { const n = Number(process.env.CLOSE_LEAD_MIN ?? 120); return Number.isFinite(n) && n >= 0 ? n : 120; };
const lead = k => k ? new Date(new Date(k).getTime() - closeLeadMin() * 60000).toISOString() : null;
export function closeAt(userId, round, leagueId = null) { return lead(closeAtRaw(userId, round, leagueId)); }
function closeAtRaw(userId, round, leagueId = null) {
  // Liga: la jornada empieza con su primer partido y cierra los equipos de todos a la vez
  if (!isCopaRound(round)) return db.prepare('SELECT MIN(kickoff) AS k FROM matches WHERE round=? AND kickoff IS NOT NULL').get(Number(round))?.k || null;
  // Copa: cada ronda reparte los partidos en varios días, así que cuenta el primer partido de tus clubes
  const clubs = leagueId ? myClubs(leagueId, userId) : db.prepare('SELECT DISTINCT team_id FROM league_clubs WHERE user_id=?').all(userId).map(r => r.team_id);
  return clubMatches(clubs).filter(m => m.round === Number(round) && m.kickoff).map(m => m.kickoff).sort()[0] || null;
}
const roundClosed = (userId, round, leagueId = null) => { const c = closeAt(userId, round, leagueId); return !!c && deps.now() >= new Date(c); };
const lockedFor = (userId, m, leagueId = null) => isLocked(m) || (closeByRound() && m.round != null && roundClosed(userId, m.round, leagueId));
const LOCK_MSG = 'Los equipos están cerrados: se cierran 2 horas antes del primer partido de la jornada';

function squadOf(teamId) {
  return manual().players.filter(p => p.team === String(teamId));
}
function cleanLineup(ids, teamId) {
  if (!Array.isArray(ids) || ids.length !== 11) fail(400, 'La alineación debe tener 11 jugadores');
  const list = ids.map(String);
  if (new Set(list).size !== 11) fail(400, 'Hay jugadores repetidos');
  const squad = new Set(squadOf(teamId).map(p => p.id));
  if (list.some(id => !squad.has(id))) fail(400, 'Hay jugadores que no son de ese equipo');
  return list;
}

// Datos públicos que necesita la interfaz: equipos, jornadas y la jornada en curso
// Mantiene la base de datos al día con data/copa.json (se edita a mano o con el endpoint de admin) sin reiniciar el servidor
let copaSig = null;
function syncCopaIfChanged() {
  const sig = JSON.stringify(deps.copa()?.matches || []);
  if (sig !== copaSig) { copaSig = sig; try { syncMatches(); } catch { /* sin datos de liga todavía */ } }
}

export function meta() {
  const m = manual();
  syncCopaIfChanged();
  const copa = deps.copa();
  const all = db.prepare('SELECT DISTINCT round FROM matches WHERE round IS NOT NULL ORDER BY round').all().map(r => r.round);
  const rounds = all.filter(r => !isCopaRound(r));
  const copaRounds = all.filter(isCopaRound).map(r => ({ round: r, label: copa?.rounds?.[String(r - COPA_BASE)] || `Ronda ${r - COPA_BASE}` }));
  const since = new Date(deps.now().getTime() - 3 * 36e5).toISOString();
  const next = db.prepare('SELECT round FROM matches WHERE gh IS NULL AND kickoff >= ? ORDER BY kickoff LIMIT 1').get(since);
  const nextLiga = db.prepare('SELECT round FROM matches WHERE gh IS NULL AND round < ? AND kickoff >= ? ORDER BY kickoff LIMIT 1').get(COPA_BASE, since);
  const nextCopa = db.prepare('SELECT round FROM matches WHERE gh IS NULL AND round >= ? AND kickoff >= ? ORDER BY kickoff LIMIT 1').get(COPA_BASE, since);
  return {
    season: m.season || '', teams: m.teams.map(t => ({ id: t.id, name: t.name, code: t.code })), rounds,
    currentRound: nextLiga?.round || rounds[rounds.length - 1] || 1,
    copa: { name: copa?.name || 'Copa del Rey', rounds: copaRounds, currentRound: nextCopa?.round || copaRounds[copaRounds.length - 1]?.round || null },
    currentComp: next && isCopaRound(next.round) ? 'copa' : 'liga',
    ligaClose: (() => { const r = nextLiga?.round || rounds[rounds.length - 1] || null; return r ? { round: r, at: closeAt(0, r) } : null; })(),
    extraTeams: (copa?.teams || []).map(t => ({ id: t.id, name: t.name, code: t.code }))
  };
}

// ---------- Cuentas ----------
const hashPass = (pw, salt = crypto.randomBytes(16).toString('hex')) => `${salt}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
function checkPass(pw, stored) {
  const [salt, hash] = stored.split(':');
  const a = Buffer.from(hash, 'hex');
  const b = crypto.scryptSync(pw, salt, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

function newSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const exp = new Date(deps.now().getTime() + 30 * 864e5).toISOString();
  db.prepare('INSERT INTO sessions (token_hash, expires_at, user_id) VALUES (?,?,?)').run(sha(token), exp, userId);
  return token;
}

export function register({ email, name, password, src }) {
  email = String(email || '').trim().toLowerCase();
  name = String(name || '').trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 120) fail(400, 'Email no válido');
  if (name.length < 2 || name.length > 30) fail(400, 'El nombre debe tener entre 2 y 30 caracteres');
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) fail(400, 'La contraseña debe tener al menos 8 caracteres');
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) fail(409, 'Ya existe una cuenta con ese email');
  const r = db.prepare('INSERT INTO users (email, name, pass_hash, created_at, src) VALUES (?,?,?,?,?)').run(email, name, hashPass(password), nowIso(), cleanSrc(src));
  try { track(db, 'signup', src); } catch {}
  const id = Number(r.lastInsertRowid);
  return { token: newSession(id), user: { id, name, email, avatar: null } };
}

export function login({ email, password }) {
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(String(email || '').trim().toLowerCase());
  // Se calcula el hash aunque el usuario no exista, para no revelar qué emails tienen cuenta
  const ok = checkPass(String(password || ''), u ? u.pass_hash : hashPass('x'));
  if (!u || !ok) fail(401, 'Email o contraseña incorrectos');
  return { token: newSession(u.id), user: { id: u.id, name: u.name, email: u.email, avatar: u.avatar || null } };
}

export function userFromToken(token) {
  if (!token) return null;
  const s = db.prepare('SELECT u.id, u.name, u.email, u.avatar, s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?').get(sha(token));
  if (!s || s.expires_at < nowIso()) return null;
  return { id: s.id, name: s.name, email: s.email, avatar: s.avatar || null };
}

// Avatar: el escudo de un club de LaLiga (o null para volver a la inicial)
export function setAvatar(userId, teamId) {
  const t = teamId == null || teamId === '' ? null : String(teamId);
  if (t && !manual().teams.some(x => x.id === t)) fail(400, 'Ese club no existe');
  db.prepare('UPDATE users SET avatar=? WHERE id=?').run(t, userId);
  return { ok: true, avatar: t };
}

export function logout(token) {
  db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(token || ''));
}

// ---------- Ligas ----------
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin 0/O/1/I para evitar confusiones
const newCode = () => Array.from(crypto.randomBytes(6), b => CODE_CHARS[b % CODE_CHARS.length]).join('');

function cleanClubs(clubs) {
  if (!Array.isArray(clubs) || clubs.length !== 5) fail(400, 'Hay que elegir exactamente 5 clubes');
  const ids = clubs.map(String);
  if (new Set(ids).size !== 5) fail(400, 'Hay clubes repetidos');
  const known = new Set(manual().teams.map(t => t.id));
  if (ids.some(id => !known.has(id))) fail(400, 'Hay clubes que no existen');
  return ids;
}

function addMember(leagueId, userId, clubs) {
  db.prepare('INSERT INTO league_members (league_id, user_id, joined_at) VALUES (?,?,?)').run(leagueId, userId, nowIso());
  const ins = db.prepare('INSERT INTO league_clubs (league_id, user_id, team_id) VALUES (?,?,?)');
  for (const c of clubs) ins.run(leagueId, userId, c);
}

export function createLeague(userId, { name, clubs }, { rules = 'v2' } = {}) {
  name = String(name || '').trim();
  if (name.length < 2 || name.length > 40) fail(400, 'El nombre de la liga debe tener entre 2 y 40 caracteres');
  const ids = cleanClubs(clubs);
  return tx(() => {
    let code;
    do code = newCode(); while (db.prepare('SELECT 1 FROM leagues WHERE code=?').get(code));
    const r = db.prepare('INSERT INTO leagues (name, code, owner_id, season, created_at, rules) VALUES (?,?,?,?,?,?)').run(name, code, userId, manual().season || '', nowIso(), rules);
    const id = Number(r.lastInsertRowid);
    addMember(id, userId, ids);
    return { id, name, code };
  });
}

export function joinLeague(userId, { code, clubs, ref }) {
  const league = db.prepare('SELECT * FROM leagues WHERE code=?').get(String(code || '').trim().toUpperCase());
  if (!league) fail(404, 'Código de liga no válido');
  if (db.prepare('SELECT 1 FROM league_members WHERE league_id=? AND user_id=?').get(league.id, userId)) fail(409, 'Ya estás en esta liga');
  const ids = cleanClubs(clubs);
  tx(() => {
    addMember(league.id, userId, ids);
    // Invitación: solo vale si quien invita es otro miembro de esa liga
    const inviter = Number.isInteger(Number(ref)) ? Number(ref) : 0;
    if (inviter && inviter !== userId && db.prepare('SELECT 1 FROM league_members WHERE league_id=? AND user_id=?').get(league.id, inviter))
      db.prepare('INSERT OR IGNORE INTO referrals (league_id, inviter_id, invitee_id, created_at) VALUES (?,?,?,?)').run(league.id, inviter, userId, nowIso());
  });
  return { id: league.id, name: league.name };
}

// Borra la liga entera (solo su creador): miembros, clubes, capitanes y potenciadores. Las predicciones son del usuario y no se tocan.
export function deleteLeague(userId, leagueId) {
  const l = db.prepare('SELECT * FROM leagues WHERE id=?').get(leagueId);
  if (!l) fail(404, 'Liga no encontrada');
  if (l.owner_id !== userId) fail(403, 'Solo el creador puede eliminar la liga');
  tx(() => {
    db.prepare('DELETE FROM league_clubs WHERE league_id=?').run(leagueId);
    db.prepare('DELETE FROM leagues WHERE id=?').run(leagueId); // el resto cae en cascada
  });
  return { ok: true };
}

// Salir de una liga (cualquiera menos el creador, que debe eliminarla). Pierde sus clubes, capitanes y potenciadores de esa liga.
export function leaveLeague(userId, leagueId) {
  const l = db.prepare('SELECT * FROM leagues WHERE id=?').get(leagueId);
  if (!l) fail(404, 'Liga no encontrada');
  requireMember(leagueId, userId);
  if (l.owner_id === userId) fail(409, 'Eres el creador: elimina la liga en lugar de salir');
  tx(() => {
    for (const t of ['league_clubs', 'captains', 'boosts', 'league_members']) db.prepare(`DELETE FROM ${t} WHERE league_id=? AND user_id=?`).run(leagueId, userId);
  });
  return { ok: true };
}

export function myLeagues(userId) {
  return db.prepare(`SELECT l.id, l.name, l.code, l.season, l.rules, (l.owner_id = ?) AS owner,
      (SELECT COUNT(*) FROM league_members WHERE league_id=l.id) AS members
    FROM leagues l JOIN league_members m ON m.league_id=l.id WHERE m.user_id=? ORDER BY l.id`).all(userId, userId)
    .map(l => ({ ...l, owner: !!l.owner, clubs: db.prepare('SELECT team_id FROM league_clubs WHERE league_id=? AND user_id=?').all(l.id, userId).map(c => c.team_id) }));
}

function requireMember(leagueId, userId) {
  if (!db.prepare('SELECT 1 FROM league_members WHERE league_id=? AND user_id=?').get(leagueId, userId)) fail(403, 'No perteneces a esta liga');
}

// ---------- Predicciones ----------
export function savePrediction(userId, { matchId, teamId, pick, lineup, qualify }) {
  const m = matchRow(matchId);
  if (lockedFor(userId, m)) fail(423, isLocked(m) ? 'El partido ya ha comenzado: las predicciones están bloqueadas' : LOCK_MSG);
  if (pick === undefined && lineup === undefined && qualify === undefined) fail(400, 'No hay nada que guardar');
  tx(() => {
    if (pick !== undefined) {
      if (!['1', 'X', '2'].includes(pick)) fail(400, 'El resultado debe ser 1, X o 2');
      db.prepare(`INSERT INTO result_picks (user_id, match_id, pick, updated_at) VALUES (?,?,?,?)
        ON CONFLICT(user_id, match_id) DO UPDATE SET pick=excluded.pick, updated_at=excluded.updated_at`).run(userId, matchId, pick, nowIso());
    }
    if (qualify !== undefined) {
      if (!isCopaRound(m.round)) fail(400, 'Solo en la Copa se elige quién pasa de ronda');
      if (qualify !== null && !['home', 'away'].includes(qualify)) fail(400, 'Quién pasa debe ser «home» o «away»');
      if (qualify === null) db.prepare('DELETE FROM qualify_picks WHERE user_id=? AND match_id=?').run(userId, matchId);
      else {
        const has = db.prepare('SELECT 1 FROM qualify_picks WHERE user_id=? AND match_id=?').get(userId, matchId);
        const used = db.prepare('SELECT COUNT(*) n FROM qualify_picks q JOIN matches x ON x.id=q.match_id WHERE q.user_id=? AND x.round=?').get(userId, m.round).n;
        if (!has && used >= QUALIFY_MAX) fail(409, `Solo puedes apostar por quién pasa en ${QUALIFY_MAX} partidos por ronda. Quita una apuesta para cambiarla.`);
      db.prepare(`INSERT INTO qualify_picks (user_id, match_id, side, updated_at) VALUES (?,?,?,?)
        ON CONFLICT(user_id, match_id) DO UPDATE SET side=excluded.side, updated_at=excluded.updated_at`).run(userId, matchId, qualify, nowIso());
      }
    }
    if (lineup !== undefined) {
      if (![m.home, m.away].includes(String(teamId))) fail(400, 'Ese equipo no juega este partido');
      const ids = cleanLineup(lineup, teamId);
      db.prepare(`INSERT INTO lineup_picks (user_id, match_id, team_id, players, updated_at) VALUES (?,?,?,?,?)
        ON CONFLICT(user_id, match_id, team_id) DO UPDATE SET players=excluded.players, updated_at=excluded.updated_at`).run(userId, matchId, String(teamId), JSON.stringify(ids), nowIso());
    }
  });
  return { ok: true };
}

// Alineación comunitaria: los 11 más votados. Sin votos, parte de la alineación del panel de admin.
export function communityLineup(matchId, teamId) {
  matchRow(matchId);
  const rows = db.prepare('SELECT players FROM lineup_picks WHERE match_id=? AND team_id=?').all(matchId, String(teamId));
  const squad = squadOf(teamId);
  const pct = new Map(squad.map(p => [p.id, p.pct || 0]));
  const votes = new Map();
  for (const r of rows) for (const id of JSON.parse(r.players)) votes.set(id, (votes.get(id) || 0) + 1);
  if (!rows.length) {
    const t = manual().teams.find(t => t.id === String(teamId));
    const set = t?.lineup?.players?.length === 11 ? t.lineup.players.map(p => p.id) : [...squad].sort((a, b) => (b.pct || 0) - (a.pct || 0)).slice(0, 11).map(p => p.id);
    return { voters: 0, source: 'suggested', lineup: set, votes: {} };
  }
  const top = [...votes.entries()].sort((a, b) => b[1] - a[1] || (pct.get(b[0]) || 0) - (pct.get(a[0]) || 0)).slice(0, 11).map(([id]) => id);
  return { voters: rows.length, source: 'community', lineup: top, votes: Object.fromEntries(votes) };
}

// ---------- Alineaciones oficiales (admin) ----------
export const listOfficial = () => db.prepare('SELECT match_id, team_id FROM official_lineups').all().map(r => `${r.match_id}|${r.team_id}`);
export const hasOfficialLineup = (matchId, teamId) => !!db.prepare('SELECT 1 FROM official_lineups WHERE match_id=? AND team_id=?').get(matchId, String(teamId));
// Último once oficial publicado de un equipo (por hora de partido) y estado del once probable automático
export function lastOfficialLineup(teamId) {
  const r = db.prepare(`SELECT ol.match_id, ol.players FROM official_lineups ol JOIN matches m ON m.id = ol.match_id
    WHERE ol.team_id = ? ORDER BY m.kickoff DESC LIMIT 1`).get(String(teamId));
  return r ? { matchId: r.match_id, ids: JSON.parse(r.players) } : null;
}
export const probableState = () => Object.fromEntries(db.prepare('SELECT team_id, sig, based_on FROM probable_state').all().map(r => [r.team_id, { sig: r.sig, basedOn: r.based_on }]));
export const setProbableState = (teamId, sig, basedOn) => db.prepare(`INSERT INTO probable_state (team_id, sig, based_on) VALUES (?,?,?)
  ON CONFLICT(team_id) DO UPDATE SET sig=excluded.sig, based_on=excluded.based_on`).run(String(teamId), sig, basedOn);
// Onces oficiales recientes por equipo (hasta 6, el más nuevo primero): base de los porcentajes de titularidad
export function recentStarts(limit = 6) {
  const out = {};
  for (const r of db.prepare(`SELECT ol.team_id, ol.players FROM official_lineups ol JOIN matches m ON m.id = ol.match_id ORDER BY m.kickoff DESC`).all()) {
    const l = (out[r.team_id] ??= []); if (l.length < limit) l.push(JSON.parse(r.players));
  }
  return out;
}
export const cardRows = () => db.prepare('SELECT match_id AS matchId, player_id AS playerId, kind, minute FROM card_events').all();
export function saveCardRows(rows) {
  const ins = db.prepare('INSERT OR IGNORE INTO card_events (match_id, player_id, kind, minute) VALUES (?,?,?,?)');
  let n = 0; tx(() => { for (const r of rows) n += ins.run(r.matchId, r.playerId, r.kind, r.minute).changes; });
  return n;
}
export function setOfficialLineup(matchId, teamId, players) {
  const m = matchRow(matchId);
  if (![m.home, m.away].includes(String(teamId))) fail(400, 'Ese equipo no juega este partido');
  const ids = cleanLineup(players, teamId);
  db.prepare(`INSERT INTO official_lineups (match_id, team_id, players) VALUES (?,?,?)
    ON CONFLICT(match_id, team_id) DO UPDATE SET players=excluded.players`).run(matchId, String(teamId), JSON.stringify(ids));
  return { ok: true };
}

// ---------- Puntuación ----------
// Los puntos se calculan al consultar, a partir de los datos: nunca quedan desfasados si se corrige un resultado.
function clubMatches(clubs) {
  const marks = clubs.map(() => '?').join(',');
  return db.prepare(`SELECT * FROM matches WHERE home IN (${marks}) OR away IN (${marks}) ORDER BY round, kickoff`).all(...clubs, ...clubs);
}

const leagueRules = leagueId => db.prepare('SELECT rules FROM leagues WHERE id=?').get(leagueId)?.rules || 'v1';
const myClubs = (leagueId, userId) => db.prepare('SELECT team_id FROM league_clubs WHERE league_id=? AND user_id=?').all(leagueId, userId).map(c => c.team_id);

// Qué parte de los votantes eligió cada resultado en un partido (para el bonus por acertar lo que pocos aciertan)
function resultShare(matchId, actual) {
  const rows = db.prepare('SELECT pick, COUNT(*) AS n FROM result_picks WHERE match_id=? GROUP BY pick').all(matchId);
  const voters = rows.reduce((a, r) => a + r.n, 0);
  const hit = rows.find(r => r.pick === actual)?.n || 0;
  return { voters, share: voters ? hit / voters : 0 };
}

export function scoreUserInLeague(userId, leagueId, opts = {}) {
  const clubs = myClubs(leagueId, userId);
  const rules = leagueRules(leagueId);
  const caps = new Map(db.prepare('SELECT round, team_id FROM captains WHERE league_id=? AND user_id=?').all(leagueId, userId).map(c => [c.round, c.team_id]));
  const bst = boostMap(leagueId, userId);
  const entries = [];
  // Una liga nueva empieza de cero: solo cuentan los partidos que empiezan después de entrar en ella
  const joined = db.prepare('SELECT joined_at FROM league_members WHERE league_id=? AND user_id=?').get(leagueId, userId)?.joined_at;
  const since = joined ? new Date(joined).getTime() : 0;
  for (const m of clubMatches(clubs)) {
    if (since && new Date(m.kickoff).getTime() < since) continue;
    // Sin resultado (aplazado o aún sin terminar) solo puntúa el once de los clubes con once oficial ya cargado (provisional)
    const played = m.gh !== null;
    if (!played && ![m.home, m.away].some(t => clubs.includes(t) && db.prepare('SELECT 1 FROM official_lineups WHERE match_id=? AND team_id=?').get(m.id, t))) continue;
    const pick = db.prepare('SELECT pick FROM result_picks WHERE user_id=? AND match_id=?').get(userId, m.id)?.pick || null;
    const rarity = played ? resultShare(m.id, actualResult(m.gh, m.ga)) : null;
    const qualify = played && isCopaRound(m.round) ? { pick: db.prepare('SELECT side FROM qualify_picks WHERE user_id=? AND match_id=?').get(userId, m.id)?.side || null, actual: passOf(m) } : null;
    for (const teamId of [m.home, m.away].filter(t => clubs.includes(t))) {
      const lp = db.prepare('SELECT players FROM lineup_picks WHERE user_id=? AND match_id=? AND team_id=?').get(userId, m.id, teamId);
      const off = db.prepare('SELECT players FROM official_lineups WHERE match_id=? AND team_id=?').get(m.id, teamId);
      if (!played && !off) continue;
      const s = scoreClubMatch({ pick, lineup: lp ? JSON.parse(lp.players) : null, official: off ? JSON.parse(off.players) : null, gh: m.gh, ga: m.ga },
        { ...opts, rules, captain: caps.get(m.round) === teamId, rarity, qualify, boosts: bst.get(`${m.id}|${teamId}`) || [] });
      entries.push({ matchId: m.id, round: m.round, teamId, home: m.home, away: m.away, ...s });
    }
  }
  const points = entries.reduce((a, e) => a + e.total, 0);
  const spent = spentCoins(leagueId, userId);
  return { points, coins: coinsFromPoints(points, spent), entries, rules };
}

// ---------- Monedas y potenciadores ----------
function boostMap(leagueId, userId) {
  const map = new Map();
  for (const b of db.prepare('SELECT match_id, team_id, kind FROM boosts WHERE league_id=? AND user_id=?').all(leagueId, userId)) {
    const k = `${b.match_id}|${b.team_id}`;
    map.set(k, [...(map.get(k) || []), b.kind]);
  }
  return map;
}
const spentCoins = (leagueId, userId) => db.prepare('SELECT COALESCE(SUM(cost),0) AS n FROM boosts WHERE league_id=? AND user_id=?').get(leagueId, userId).n;

// Cartera de una liga: empieza en 0 (solo reglas v2) + 1 por cada 10 puntos ganados en esa liga − lo gastado
export function wallet(userId, leagueId) {
  requireMember(leagueId, userId);
  const v2 = leagueRules(leagueId) === 'v2';
  const s = scoreUserInLeague(userId, leagueId);
  const starter = v2 ? STARTER_COINS : 0;
  const earned = coinsFromPoints(s.points).earned;
  const spent = spentCoins(leagueId, userId);
  // Amigos invitados que ya han jugado su primera jornada en esta liga (hasta REFERRAL_MAX)
  const invited = db.prepare('SELECT invitee_id FROM referrals WHERE league_id=? AND inviter_id=? ORDER BY created_at').all(leagueId, userId).map(r => r.invitee_id);
  const played = v2 ? invited.filter(id => scoreUserInLeague(id, leagueId).entries.length > 0).length : 0;
  const referral = Math.min(played, REFERRAL_MAX) * REFERRAL_COINS;
  return { v2, starter, earned, spent, referral, invite: v2 ? { reward: REFERRAL_COINS, invited: invited.length, played, max: REFERRAL_MAX } : null, balance: Math.max(0, starter + earned + referral - spent), toNext: 10 - coinsFromPoints(s.points).carry, catalog: BOOSTS };
}

function boostTarget(userId, leagueId, { matchId, teamId, kind }) {
  requireMember(leagueId, userId);
  if (leagueRules(leagueId) !== 'v2') fail(400, 'Esta liga usa las reglas antiguas: no hay potenciadores');
  if (!BOOSTS[kind]) fail(400, 'Potenciador no válido');
  matchId = String(matchId); teamId = String(teamId);
  const m = matchRow(matchId);
  if (lockedFor(userId, m, leagueId)) fail(423, isLocked(m) ? 'El partido ya ha comenzado: ya no se pueden cambiar los potenciadores' : LOCK_MSG);
  if (![m.home, m.away].includes(teamId) || !myClubs(leagueId, userId).includes(teamId)) fail(400, 'Ese club no es uno de tus 5 en este partido');
  return { m, matchId, teamId, kind };
}

export function buyBoost(userId, leagueId, input) {
  const { m, matchId, teamId, kind } = boostTarget(userId, leagueId, input);
  if (db.prepare('SELECT 1 FROM boosts WHERE league_id=? AND user_id=? AND match_id=? AND team_id=? AND kind=?').get(leagueId, userId, matchId, teamId, kind)) fail(409, 'Ya tienes ese potenciador en este partido');
  const per = BOOSTS[kind].perRound;
  if (per) {
    const same = db.prepare('SELECT b.match_id FROM boosts b JOIN matches x ON x.id=b.match_id WHERE b.league_id=? AND b.user_id=? AND b.kind=? AND x.round=?').all(leagueId, userId, kind, m.round);
    if (same.length >= per) fail(409, `Solo puedes usar ${per} ${BOOSTS[kind].label} por jornada`);
  }
  const w = wallet(userId, leagueId);
  if (w.balance < BOOSTS[kind].cost) fail(402, `Te faltan monedas: tienes ${w.balance} y cuesta ${BOOSTS[kind].cost}`);
  db.prepare('INSERT INTO boosts (league_id, user_id, match_id, team_id, kind, cost, created_at) VALUES (?,?,?,?,?,?,?)').run(leagueId, userId, matchId, teamId, kind, BOOSTS[kind].cost, nowIso());
  return { ok: true, wallet: wallet(userId, leagueId) };
}

// Mientras el partido esté abierto se puede devolver el potenciador y se recuperan las monedas
export function refundBoost(userId, leagueId, input) {
  const { matchId, teamId, kind } = boostTarget(userId, leagueId, input);
  const r = db.prepare('DELETE FROM boosts WHERE league_id=? AND user_id=? AND match_id=? AND team_id=? AND kind=?').run(leagueId, userId, matchId, teamId, kind);
  if (!r.changes) fail(404, 'No tenías ese potenciador');
  return { ok: true, wallet: wallet(userId, leagueId) };
}

// comp: 'all' (total), 'liga' o 'copa'
export function leagueRanking(userId, leagueId, opts = {}, comp = 'all') {
  requireMember(leagueId, userId);
  const members = db.prepare('SELECT u.id, u.name FROM league_members m JOIN users u ON u.id=m.user_id WHERE m.league_id=?').all(leagueId);
  return members
    .map(u => {
      const s = scoreUserInLeague(u.id, leagueId, opts);
      const es = s.entries.filter(e => comp === 'all' || (comp === 'copa') === isCopaRound(e.round));
      const points = es.reduce((a, e) => a + e.total, 0);
      return { userId: u.id, name: u.name, points, coins: coinsFromPoints(points).earned, rounds: new Set(es.map(e => e.round)).size };
    })
    .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name))
    .map((r, i) => ({ pos: i + 1, ...r }));
}

// ---------- Reglas, capitán y duelos ----------
// El creador puede pasar su liga a las reglas nuevas (o volver a las antiguas). Los puntos se recalculan al consultar.
export function setLeagueRules(userId, leagueId, rules) {
  const l = db.prepare('SELECT owner_id FROM leagues WHERE id=?').get(leagueId) || fail(404, 'Liga no encontrada');
  if (l.owner_id !== userId) fail(403, 'Solo el creador de la liga puede cambiar las reglas');
  if (!['v1', 'v2'].includes(rules)) fail(400, 'Reglas no válidas');
  db.prepare('UPDATE leagues SET rules=? WHERE id=?').run(rules, leagueId);
  return { ok: true, rules };
}

// Capitán: un club por jornada cuyo partido puntúa doble. Se puede cambiar mientras ni el actual ni el nuevo hayan empezado.
export function setCaptain(userId, leagueId, round, teamId) {
  requireMember(leagueId, userId);
  if (leagueRules(leagueId) !== 'v2') fail(400, 'Esta liga usa las reglas antiguas: no hay capitán');
  round = Number(round); teamId = String(teamId);
  if (!myClubs(leagueId, userId).includes(teamId)) fail(400, 'Ese club no es uno de tus 5 en esta liga');
  const ofRound = t => clubMatches([t]).filter(m => m.round === round && (m.home === t || m.away === t));
  const ms = ofRound(teamId);
  if (!ms.length) fail(400, 'Ese club no juega en esta jornada');
  if (ms.some(x => lockedFor(userId, x, leagueId))) fail(423, ms.some(isLocked) ? 'El partido de ese club ya ha comenzado' : LOCK_MSG);
  const cur = db.prepare('SELECT team_id FROM captains WHERE league_id=? AND user_id=? AND round=?').get(leagueId, userId, round);
  if (cur && cur.team_id !== teamId && ofRound(cur.team_id).some(x => lockedFor(userId, x, leagueId))) fail(423, 'Tu capitán actual ya ha empezado a jugar: no se puede cambiar');
  db.prepare(`INSERT INTO captains (league_id, user_id, round, team_id) VALUES (?,?,?,?)
    ON CONFLICT(league_id, user_id, round) DO UPDATE SET team_id=excluded.team_id`).run(leagueId, userId, round, teamId);
  return { ok: true, round, teamId };
}

// Duelos: en cada jornada empezada, los participantes que ya estaban en la liga se emparejan y gana quien suma más
// puntos esa jornada (3 por victoria, 1 por empate, 1 si descansa). Cuenta para la tabla solo cuando la jornada
// está completa; mientras tanto se enseña como provisional.
export function leagueDuels(userId, leagueId) {
  requireMember(leagueId, userId);
  const members = db.prepare('SELECT u.id, u.name, m.joined_at FROM league_members m JOIN users u ON u.id=m.user_id WHERE m.league_id=? ORDER BY u.id').all(leagueId);
  const scores = new Map(members.map(u => [u.id, scoreUserInLeague(u.id, leagueId)]));
  const roundPts = (uid, r) => scores.get(uid).entries.filter(e => e.round === r).reduce((a, e) => a + e.total, 0);
  const allClubs = [...new Set(members.flatMap(u => myClubs(leagueId, u.id)))];
  const all = allClubs.length ? clubMatches(allClubs) : [];
  const nowMs = deps.now().getTime();
  const name = Object.fromEntries(members.map(u => [u.id, u.name]));
  const table = Object.fromEntries(members.map(u => [u.id, { userId: u.id, name: u.name, duelPts: 0, w: 0, d: 0, l: 0, byes: 0, points: scores.get(u.id).points }]));
  const rounds = [];

  for (const r of [...new Set(all.map(m => m.round).filter(Boolean))].sort((a, b) => a - b)) {
    const ms = all.filter(m => m.round === r);
    const first = ms.map(m => m.kickoff).filter(Boolean).sort()[0];
    if (!first || new Date(first).getTime() > nowMs) continue; // la jornada aún no ha empezado
    const eligible = members.filter(u => u.joined_at <= first).map(u => u.id);
    if (eligible.length < 2) continue;
    const final = ms.every(m => m.gh !== null);
    const duels = pairings(eligible, r).map(([a, b]) => {
      const pa = roundPts(a, r), pb = b === null ? null : roundPts(b, r);
      if (b === null) {
        if (final) { table[a].duelPts += DUEL_BYE; table[a].byes++; }
        return { a: { userId: a, name: name[a], points: pa }, b: null, winner: null };
      }
      const o = duelOutcome(pa, pb);
      if (final) {
        table[a].duelPts += o.a; table[b].duelPts += o.b;
        if (o.winner === 'a') { table[a].w++; table[b].l++; } else if (o.winner === 'b') { table[b].w++; table[a].l++; } else { table[a].d++; table[b].d++; }
      }
      return { a: { userId: a, name: name[a], points: pa }, b: { userId: b, name: name[b], points: pb }, winner: o.winner === 'a' ? a : o.winner === 'b' ? b : null };
    });
    rounds.push({ round: r, final, duels });
  }
  const rows = Object.values(table).sort((x, y) => y.duelPts - x.duelPts || y.points - x.points || x.name.localeCompare(y.name)).map((r, i) => ({ pos: i + 1, ...r }));
  return { table: rows, rounds: rounds.reverse() };
}

// Jornada del usuario en una liga: sus clubes que juegan, sus predicciones y si siguen abiertas
export function roundView(userId, leagueId, round) {
  requireMember(leagueId, userId);
  const clubs = myClubs(leagueId, userId);
  const rules = leagueRules(leagueId);
  const cap = db.prepare('SELECT team_id FROM captains WHERE league_id=? AND user_id=? AND round=?').get(leagueId, userId, Number(round))?.team_id || null;
  const matches = clubMatches(clubs).filter(m => m.round === Number(round));
  const bst = boostMap(leagueId, userId);
  syncCopaIfChanged();
  const names = Object.fromEntries([...(deps.copa()?.teams || []), ...manual().teams].map(t => [t.id, t.name]));
  const out = matches.map(m => {
    const pick = db.prepare('SELECT pick FROM result_picks WHERE user_id=? AND match_id=?').get(userId, m.id)?.pick || null;
    const rarity = m.gh === null ? null : resultShare(m.id, actualResult(m.gh, m.ga));
    const copaM = isCopaRound(m.round);
    const pass = copaM ? passOf(m) : null;
    const qpick = copaM ? db.prepare('SELECT side FROM qualify_picks WHERE user_id=? AND match_id=?').get(userId, m.id)?.side || null : null;
    return {
      copa: copaM, pass, qualifyPick: qpick, matchId: m.id, kickoff: m.kickoff, locked: lockedFor(userId, m, leagueId), played: m.gh !== null, score: m.gh === null ? null : [m.gh, m.ga], actual: actualResult(m.gh, m.ga),
      home: { id: m.home, name: names[m.home] || 'Equipo' }, away: { id: m.away, name: names[m.away] || 'Equipo' }, pick,
      clubs: [m.home, m.away].filter(t => clubs.includes(t)).map(t => {
        const lp = db.prepare('SELECT players FROM lineup_picks WHERE user_id=? AND match_id=? AND team_id=?').get(userId, m.id, t);
        const lineup = lp ? JSON.parse(lp.players) : null;
        // El once oficial se enseña cuando tus equipos ya están cerrados (2 h antes del primer partido, y se publica ~1 h antes): no da ventaja
        const off = lockedFor(userId, m, leagueId) ? db.prepare('SELECT players FROM official_lineups WHERE match_id=? AND team_id=?').get(m.id, t) : null;
        const official = off ? JSON.parse(off.players) : null;
        const scored = m.gh === null && !official ? null : scoreClubMatch({ pick, lineup, official, gh: m.gh, ga: m.ga }, { rules, captain: cap === t, rarity, qualify: copaM ? { pick: qpick, actual: pass } : null, boosts: bst.get(`${m.id}|${t}`) || [] });
        // Aciertos y puntos del once en cuanto hay oficial (aunque el partido no haya terminado)
        const lineupLive = official && lineup && lineup.length === 11 ? (() => { const e = lineupErrors(lineup, official); return { hits: 11 - e, points: rules === 'v2' ? lineupPointsV2(e) : lineupPoints(e) }; })() : null;
        return { teamId: t, lineup, official, lineupLive, scored, captain: cap === t, boosts: bst.get(`${m.id}|${t}`) || [] };
      })
    };
  });
  const clubsPlaying = new Set(out.flatMap(m => m.clubs.map(c => c.teamId))).size;
  // Clubes tuyos que no juegan esta ronda (en Copa: los que aún no han entrado o ya han caído)
  const playing = new Set(out.flatMap(m => m.clubs.map(c => c.teamId)));
  const resting = clubs.filter(c => !playing.has(c)).map(id => ({ id, name: names[id] || 'Equipo', status: isCopaRound(round) ? (copaEliminated(id) ? 'eliminado' : 'espera') : 'descansa' }));
  // Equipos cerrados = clubes con 1/X/2 y once guardados
  const entries = out.flatMap(x => x.clubs.map(c => ({ ok: !!(x.pick && c.lineup) })));
  const at = closeAt(userId, round, leagueId);
  const close = { liga: !isCopaRound(round), at, closed: at ? deps.now() >= new Date(at) : false, done: entries.filter(e => e.ok).length, total: entries.length, byRound: closeByRound() };
  return { close, wallet: rules === 'v2' ? wallet(userId, leagueId) : null, round: Number(round), comp: isCopaRound(round) ? 'copa' : 'liga', label: isCopaRound(round) ? (deps.copa()?.rounds?.[String(Number(round) - COPA_BASE)] || null) : null, rules, captain: cap, qualifyUsed: isCopaRound(round) ? db.prepare('SELECT COUNT(*) n FROM qualify_picks q JOIN matches x ON x.id=q.match_id WHERE q.user_id=? AND x.round=?').get(userId, Number(round)).n : 0, qualifyMax: QUALIFY_MAX, resting, clubsPlaying, maxPoints: rules === 'v2' ? (isCopaRound(round) ? maxForRoundCopa(clubsPlaying) : maxForRoundV2(clubsPlaying)) : maxForRound(clubsPlaying), matches: out };
}

// Onces y pronósticos de todos los miembros en una jornada. Solo se enseña lo que ya está cerrado para cada uno
// (el partido ha empezado o la jornada ha cerrado los equipos): antes sería copiar al rival.
export function leagueRoundPicks(userId, leagueId, round) {
  requireMember(leagueId, userId);
  const members = db.prepare('SELECT u.id, u.name FROM league_members m JOIN users u ON u.id=m.user_id WHERE m.league_id=? ORDER BY u.id').all(leagueId);
  let hidden = 0;
  const out = members.map(u => {
    const v = roundView(u.id, leagueId, round);
    const matches = v.matches.map(m => {
      if (!m.locked) { hidden++; return { matchId: m.matchId, kickoff: m.kickoff, home: m.home, away: m.away, hidden: true, clubs: m.clubs.map(c => ({ teamId: c.teamId })) }; }
      return {
        matchId: m.matchId, kickoff: m.kickoff, home: m.home, away: m.away, score: m.score, pick: m.pick, qualifyPick: m.qualifyPick, copa: m.copa,
        clubs: m.clubs.map(c => ({ teamId: c.teamId, lineup: c.lineup, official: c.official, captain: c.captain, boosts: c.boosts, points: c.scored ? c.scored.total : null }))
      };
    });
    const points = matches.reduce((a, m) => a + m.clubs.reduce((b, c) => b + (c.points || 0), 0), 0);
    // El capitán se enseña solo cuando ya ha empezado el partido de ese club (antes sería copiar al rival)
    const capMatch = v.matches.find(m => m.clubs.some(c => c.captain));
    const capShown = !!capMatch && (capMatch.locked || u.id === userId);
    return { userId: u.id, name: u.name, me: u.id === userId, captain: capShown ? v.captain : null, captainHidden: !!capMatch && !capShown, points, matches };
  });
  out.sort((a, b) => (b.me - a.me));
  return { round: Number(round), closeAt: closeAt(userId, round, leagueId), hidden, members: out };
}

// Partidos de las próximas 48 h (y los de las últimas 3 h): para el Inicio, también sin cuenta
export function todayMatches(userId = null, leagueId = null) {
  const names = Object.fromEntries([...(deps.copa()?.teams || []), ...manual().teams].map(t => [t.id, t.name]));
  const from = new Date(deps.now().getTime() - 3 * 36e5).toISOString(), to = new Date(deps.now().getTime() + 48 * 36e5).toISOString();
  const mine = new Set(userId && leagueId ? myClubs(leagueId, userId) : []);
  return db.prepare('SELECT * FROM matches WHERE kickoff IS NOT NULL AND kickoff >= ? AND kickoff <= ? ORDER BY kickoff LIMIT 14').all(from, to).map(m => ({
    matchId: m.id, round: m.round, kickoff: m.kickoff, score: m.gh === null ? null : [m.gh, m.ga], copa: isCopaRound(m.round),
    home: { id: m.home, name: names[m.home] || 'Equipo' }, away: { id: m.away, name: names[m.away] || 'Equipo' }, mine: mine.has(m.home) || mine.has(m.away)
  }));
}

// Panel de inicio de una persona: su jornada, su duelo, la clasificación, alertas de sus jugadores y lo último que pasó
export function homeView(userId, leagueId = null) {
  const all = myLeagues(userId);
  if (!all.length) return { leagues: [], today: todayMatches() };
  const l = all.find(x => x.id === Number(leagueId)) || all[0];
  const round = meta().currentRound;
  const rv = roundView(userId, l.id, round);
  const status = Object.fromEntries(manual().players.map(p => [p.id, p]));
  const clubs = rv.matches.flatMap(m => m.clubs.map(c => {
    const rival = c.teamId === m.home.id ? m.away : m.home;
    return { teamId: c.teamId, rival, home: c.teamId === m.home.id, kickoff: m.kickoff, score: m.score, matchId: m.matchId, pick: m.pick, hasXI: !!c.lineup, ready: !!(m.pick && c.lineup), captain: c.captain, boosts: c.boosts, points: c.scored ? c.scored.total : null };
  }));
  const alerts = rv.matches.flatMap(m => m.clubs.flatMap(c => (c.lineup || []).map(id => status[id]).filter(p => p && p.status && p.status !== 'ok' && !(c.official)).map(p => ({ player: p.name, playerId: p.id, team: p.team, status: p.status }))));
  const rank = leagueRanking(userId, l.id);
  const me = rank.find(r => r.userId === userId);
  const top = rank.slice(0, 5); if (me && !top.includes(me)) top.push(me);
  const duels = leagueDuels(userId, l.id);
  let duel = null;
  const dr = duels.rounds.find(r => r.duels.some(d => d.a.userId === userId || d.b?.userId === userId));
  if (dr) {
    const d = dr.duels.find(x => x.a.userId === userId || x.b?.userId === userId), mineA = d.a.userId === userId;
    duel = { round: dr.round, final: dr.final, me: mineA ? d.a : d.b, rival: d.b === null ? null : (mineA ? d.b : d.a) };
  }
  const lastFinal = duels.rounds.find(r => r.final);
  const last = lastFinal ? (() => { const ps = lastFinal.duels.flatMap(d => [d.a, d.b]).filter(Boolean).sort((a, b) => b.points - a.points); return { round: lastFinal.round, best: ps[0], mine: ps.find(p => p.userId === userId)?.points ?? null }; })() : null;
  return { leagues: all.map(x => ({ id: x.id, name: x.name })), league: { id: l.id, name: l.name, members: l.members }, round, close: rv.close, wallet: rv.wallet, clubs, resting: rv.resting, alerts, ranking: top, me: me ? { pos: me.pos, points: me.points, coins: me.coins } : null, duel, last, today: todayMatches(userId, l.id) };
}

// Un club está eliminado si ha perdido una eliminatoria de Copa (a los 90, en la prórroga o en los penaltis)
function copaEliminated(clubId) {
  return db.prepare('SELECT * FROM matches WHERE round >= ? AND (home=? OR away=?)').all(COPA_BASE, clubId, clubId).some(m => {
    const side = passOf(m);
    return side && (side === 'home' ? m.away : m.home) === clubId;
  });
}

// Lista de partidos de Copa para el panel (con el resultado que haya, también el fijado desde el panel)
export function copaAdminList() {
  const copa = deps.copa();
  if (!copa) return { teams: [], rounds: [] };
  const ov = Object.fromEntries(db.prepare('SELECT match_id, gh, ga, pass FROM copa_results').all().map(r => [r.match_id, r]));
  const byRound = {};
  for (const x of copa.matches) {
    const id = copaMatchId(x), o = x.gh === null ? ov[id] : null;
    (byRound[x.round] ??= []).push([x.home, x.away, x.date, null, o ? o.gh : x.gh, o ? o.ga : x.ga, id, o ? o.pass : x.pass]);
  }
  const rounds = Object.keys(byRound).map(Number).sort((a, b) => a - b).map(r => ({ round: COPA_BASE + r, label: `Copa · ${copa.rounds[String(r)] || 'ronda ' + r}`, copa: true, matches: byRound[r] }));
  return { teams: copa.teams, rounds };
}

// Resultado de un partido de Copa a los 90 minutos (sin prórroga ni penaltis). Si hay empate, «pass» dice quién pasa. Se guarda en data/copa.json.
export function setCopaResult(matchId, gh, ga, pass = null) {
  const m = matchRow(matchId);
  if (!isCopaRound(m.round)) fail(400, 'Solo se puede fijar aquí el resultado de partidos de Copa');
  const clear = gh === null || gh === undefined;
  if (!clear && !([gh, ga].every(n => Number.isInteger(n) && n >= 0 && n <= 30))) fail(400, 'Resultado no válido');
  const raw = deps.copaRaw() || fail(503, 'No hay data/copa.json');
  const x = (raw.matches || []).find(y => copaMatchId({ round: y.round, home: String(y.home), away: String(y.away) }) === matchId) || fail(404, 'Partido no encontrado');
  if (!clear && gh !== ga && pass) fail(400, 'Solo se indica quién pasa cuando hay empate a los 90 minutos');
  if (pass && !['home', 'away'].includes(pass)) fail(400, 'Quién pasa debe ser «home» o «away»');
  x.gh = clear ? null : gh; x.ga = clear ? null : ga; x.pass = !clear && gh === ga && pass ? pass : null;
  deps.saveCopaRaw(raw);
  if (clear) db.prepare('DELETE FROM copa_results WHERE match_id=?').run(matchId);
  else db.prepare('INSERT INTO copa_results (match_id, gh, ga, pass) VALUES (?,?,?,?) ON CONFLICT(match_id) DO UPDATE SET gh=excluded.gh, ga=excluded.ga, pass=excluded.pass').run(matchId, gh, ga, x.pass);
  syncMatches();
  return { ok: true };
}
