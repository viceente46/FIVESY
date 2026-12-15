import path from 'node:path';
import fs from 'node:fs';
import { DATA, CACHE } from './config.js';
import { readJson, writeJson } from './store.js';
import { standings } from './table.js';
import { ROLE_KEYS } from './roles.js';

// Datos manuales: lo que el administrador escribe y coloca a mano en el panel.
// Cuando existe data/manual.json, la web usa estos datos en lugar de los de la API.
export const MANUAL = path.join(DATA, 'manual.json');
export const POS = ['POR', 'DEF', 'MED', 'DEL'];
export const STATUS = ['ok', 'duda', 'baja'];
export const FORMATIONS = ['4-3-3', '4-4-2', '4-2-3-1', '3-5-2', '5-3-2', '4-5-1', '3-4-3'];

const ROW_Y = { POR: 90, DEF: 70, MED: 45, DEL: 18 };
const coord = v => Math.round(Math.max(0, Math.min(100, Number(v))) * 10) / 10;

// Una alineación son hasta 11 jugadores, cada uno con su posición libre en el campo (x, y en %).
// x: 0 izquierda, 100 derecha. y: 0 es el ataque (arriba), 100 es la portería propia (abajo).
// Acepta también el formato antiguo por filas ({ POR: [ids], DEF: [...] }) y lo convierte.
export function cleanLineup(L, teamId, owner) {
  if (!L || typeof L !== 'object') return null;
  let raw;
  if (Array.isArray(L.players)) {
    raw = L.players.map(q => ({ id: String(q?.id ?? ''), x: q?.x, y: q?.y }));
  } else {
    raw = POS.flatMap(k => {
      const row = Array.isArray(L[k]) ? L[k].filter(Boolean) : [];
      return row.map((id, i) => ({ id: String(id), x: row.length === 1 ? 50 : 12 + (i * 76) / (row.length - 1), y: ROW_Y[k] }));
    });
  }
  const seen = new Set();
  const players = [];
  for (const q of raw) {
    if (owner[q.id] !== teamId || seen.has(q.id) || !Number.isFinite(Number(q.x)) || !Number.isFinite(Number(q.y))) continue;
    seen.add(q.id);
    players.push({ id: q.id, x: coord(q.x), y: coord(q.y) });
  }
  return players.length && players.length <= 11 ? { players } : null;
}

export function loadManual() {
  const m = readJson(MANUAL, null);
  if (!m) return null;
  const owner = Object.fromEntries((m.players || []).map(p => [p.id, p.team]));
  (m.teams || []).forEach(t => { t.lineup = cleanLineup(t.lineup, t.id, owner); });
  return m;
}
export const saveManual = doc => writeJson(MANUAL, doc, true);

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const intIn = (v, min, max, def) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : def;
};
const idOf = v => {
  const s = String(v ?? '');
  if (!/^\d{1,9}$/.test(s)) throw new Error(`Identificador no válido: ${s.slice(0, 20)}`);
  return s;
};

// Comprueba y limpia lo que llega del panel. Si algo está mal lanza un error con el motivo.
export function validateManual(input) {
  if (!input || typeof input !== 'object') throw new Error('Datos no válidos');
  const teamIds = new Set();
  const teams = (Array.isArray(input.teams) ? input.teams : []).slice(0, 60).map(t => {
    const id = idOf(t.id);
    if (teamIds.has(id)) throw new Error('Hay dos equipos con el mismo identificador');
    teamIds.add(id);
    const name = str(t.name, 60);
    if (!name) throw new Error('Hay un equipo sin nombre');
    return {
      id,
      name,
      code: str(t.code, 4).toUpperCase() || name.slice(0, 3).toUpperCase(),
      apiId: /^\d{1,6}$/.test(String(t.apiId ?? '')) ? String(t.apiId) : undefined,
      rank: intIn(t.rank, 1, 60, 10),
      formation: FORMATIONS.includes(t.formation) ? t.formation : '4-3-3',
      lineup: t.lineup && typeof t.lineup === 'object' ? t.lineup : null
    };
  });

  const playerIds = new Set();
  const players = (Array.isArray(input.players) ? input.players : []).slice(0, 1800).map(p => {
    const id = idOf(p.id);
    if (playerIds.has(id)) throw new Error('Hay dos jugadores con el mismo identificador');
    playerIds.add(id);
    const team = idOf(p.team);
    if (!teamIds.has(team)) throw new Error(`El jugador ${str(p.name, 40)} pertenece a un equipo que no existe`);
    const name = str(p.name, 60);
    if (!name) throw new Error('Hay un jugador sin nombre');
    const photo = typeof p.photo === 'string' && /^https?:\/\//.test(p.photo) && p.photo.length <= 300 ? p.photo : null;
    return {
      id,
      team,
      name,
      pos: POS.includes(p.pos) ? p.pos : 'MED',
      ...(ROLE_KEYS.includes(p.role) ? { role: p.role } : {}),
      ...(POS.includes(p.alt) && p.alt !== p.pos ? { alt: p.alt } : {}),
      pct: intIn(p.pct, 0, 100, 0),
      status: STATUS.includes(p.status) ? p.status : 'ok',
      photo
    };
  });

  // La alineación solo puede usar jugadores de su equipo, sin repetir, y 11 como máximo
  const owner = Object.fromEntries(players.map(p => [p.id, p.team]));
  for (const t of teams) t.lineup = cleanLineup(t.lineup, t.id, owner);

  const matchIds = new Set();
  const matches = (Array.isArray(input.matches) ? input.matches : []).slice(0, 800).map(m => {
    const id = idOf(m.id);
    if (matchIds.has(id)) throw new Error('Hay dos partidos con el mismo identificador');
    matchIds.add(id);
    const home = idOf(m.home);
    const away = idOf(m.away);
    if (!teamIds.has(home) || !teamIds.has(away)) throw new Error('Un partido usa un equipo que no existe');
    if (home === away) throw new Error('Un partido tiene el mismo equipo como local y visitante');
    const date = new Date(m.date);
    if (Number.isNaN(date.getTime())) throw new Error('Un partido tiene una fecha no válida');
    const gh = m.gh === null || m.gh === undefined || m.gh === '' ? null : intIn(m.gh, 0, 30, null);
    const ga = m.ga === null || m.ga === undefined || m.ga === '' ? null : intIn(m.ga, 0, 30, null);
    return { id, round: intIn(m.round, 1, 60, 1), date: date.toISOString(), tbc: m.tbc === true, home, away, gh: gh !== null && ga !== null ? gh : null, ga: gh !== null && ga !== null ? ga : null };
  });

  return { version: 1, season: str(input.season, 20) || '2026-27', updatedAt: new Date().toISOString(), teams, players, matches };
}

function basePct([, , starts, min, last, rot, status]) {
  if (status === 'baja') return 0;
  const v = 0.5 * (starts / 5) + 0.25 * (min / 90) + 0.15 * (last ? 1 : 0) + 0.1 * (1 - rot);
  const pct = Math.round(v * 100);
  return status === 'duda' ? Math.round(pct / 2) : pct;
}

// Punto de partida: copia lo que ya se descargó de la API para no empezar de cero
export function seedFromApi() {
  const liga = readJson(path.join(DATA, 'liga.json'), null);
  if (!liga) throw new Error('Todavía no hay datos descargados de la API. Ejecuta npm run sync primero, o empieza con un panel vacío.');
  const rank = Object.fromEntries(readJson(path.join(CACHE, 'standings.json'), []).map(x => [x.team, x.rank]));
  const teams = liga.teams.map(t => ({
    id: t.id,
    name: t.name,
    code: (t.code || t.name.slice(0, 3)).toUpperCase().slice(0, 4),
    rank: rank[t.id] || 10,
    formation: '4-3-3',
    lineup: null
  }));
  const players = liga.teams.flatMap(t =>
    t.players.map(p => ({ id: p[8], team: t.id, name: p[0], pos: p[1], pct: basePct(p), status: p[6], photo: p[7] || null }))
  );
  return validateManual({ season: '2026-27', teams, players, matches: [] });
}

// Dificultad del rival según su posición esperada
function difficulty(rank) {
  if (!rank) return 3;
  if (rank <= 4) return 5;
  if (rank <= 8) return 4;
  if (rank <= 14) return 3;
  if (rank <= 17) return 2;
  return 1;
}

// Convierte los datos manuales al formato que lee la página pública
export function manualToLiga(m) {
  const now = Date.now();
  const name = Object.fromEntries(m.teams.map(t => [t.id, t.name]));
  const rank = Object.fromEntries(m.teams.map(t => [t.id, t.rank]));
  // La dificultad usa la clasificación real cuando el rival ya ha jugado al menos 3 partidos; antes, la posición esperada
  const table = standings(m.teams.map(t => t.id), m.matches.filter(x => x.gh !== null));
  const place = Object.fromEntries(table.map(r => [r.team, r.pj >= 3 ? r.pos : null]));
  const strength = id => place[id] || rank[id];
  // NS: por jugar · FT: con resultado · NR: ya pasó la fecha y falta el resultado
  const status = x => (x.gh !== null ? 'FT' : new Date(x.date).getTime() >= now - 3 * 36e5 ? 'NS' : 'NR');
  const upcoming = m.matches.filter(x => status(x) === 'NS').sort((a, b) => a.date.localeCompare(b.date));

  const teams = m.teams.map(t => {
    const players = m.players
      .filter(p => p.team === t.id)
      .map(p => [p.name, p.pos, 0, 0, 0, 0, p.status, p.photo, p.id, p.pct, p.card || null, p.role || null, p.alt || null]);
    const next = upcoming
      .filter(x => x.home === t.id || x.away === t.id)
      .slice(0, 3)
      .map(x => {
        const home = x.home === t.id;
        const rival = home ? x.away : x.home;
        return [x.date, name[rival], home ? 'Casa' : 'Fuera', difficulty(strength(rival)), rival];
      });
    const L = t.lineup;
    return { id: t.id, name: t.name, code: t.code, next, players, lineup: L && L.players.length === 11 ? { formation: t.formation, players: L.players } : null };
  });

  const rounds = {};
  for (const x of m.matches) (rounds[x.round] ??= []).push([x.home, x.away, x.date, status(x), x.gh, x.ga, x.tbc === true]);
  const calendar = Object.keys(rounds)
    .map(Number)
    .sort((a, b) => a - b)
    .map(r => ({ round: r, matches: rounds[r].sort((a, b) => a[2].localeCompare(b[2])) }));

  return { updatedAt: m.updatedAt, source: 'manual', season: m.season, teams, calendar, standings: table };
}

// ---- Copias de seguridad de manual.json ----
const BACKUPS = path.join(DATA, 'backups');
const BK_RE = /^manual-\d{8}T\d{6}Z\.json$/;
export function listBackups() {
  if (!fs.existsSync(BACKUPS)) return [];
  return fs.readdirSync(BACKUPS).filter(f => BK_RE.test(f)).sort().reverse().map(name => {
    const d = readJson(path.join(BACKUPS, name), {});
    return { name, at: d.updatedAt || null, teams: (d.teams || []).length, players: (d.players || []).length, matches: (d.matches || []).length };
  });
}
// Guarda una copia como mucho cada 10 minutos (o siempre con force) y conserva las 40 últimas
export function makeBackup(force = false) {
  if (!fs.existsSync(MANUAL)) return null;
  fs.mkdirSync(BACKUPS, { recursive: true });
  const files = fs.readdirSync(BACKUPS).filter(f => BK_RE.test(f)).sort();
  const last = files[files.length - 1];
  if (!force && last && Date.now() - fs.statSync(path.join(BACKUPS, last)).mtimeMs < 10 * 60000) return null;
  const name = `manual-${new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')}.json`;
  fs.copyFileSync(MANUAL, path.join(BACKUPS, name));
  files.concat(name).slice(0, -40).forEach(f => fs.rmSync(path.join(BACKUPS, f), { force: true }));
  return name;
}
export function restoreBackup(name) {
  if (!BK_RE.test(name)) throw new Error('Copia no válida');
  const file = path.join(BACKUPS, name);
  if (!fs.existsSync(file)) throw new Error('Esa copia ya no existe');
  const doc = validateManual(readJson(file, null));
  makeBackup(true); // antes de restaurar se guarda lo que había
  saveManual(doc);
  return doc;
}
