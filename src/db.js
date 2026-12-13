import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite'; // incluido en Node 22: no hace falta instalar nada
import { DATA } from './config.js';
import { restore, startBackups } from './persist.js';

// GAME_DB=':memory:' se usa en los tests
const file = process.env.GAME_DB || path.join(DATA, 'game.db');
if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });

// Si hay copia de seguridad en GitHub y no hay base de datos local (Render gratis), se recupera antes de abrirla
await restore(file);
export const db = new DatabaseSync(file);

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  pass_hash TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, expires_at TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS leagues (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, code TEXT NOT NULL UNIQUE,
  owner_id INTEGER NOT NULL REFERENCES users(id), season TEXT NOT NULL, created_at TEXT NOT NULL
);
-- Invitaciones: quién invitó a quién a una liga. El Five de regalo se cobra cuando el invitado ha jugado su primera jornada
CREATE TABLE IF NOT EXISTS referrals (
  league_id INTEGER NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  inviter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invitee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL, PRIMARY KEY (league_id, invitee_id)
);
CREATE TABLE IF NOT EXISTS league_members (
  league_id INTEGER NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at TEXT NOT NULL, PRIMARY KEY (league_id, user_id)
);
-- Los cinco clubes de cada participante en cada liga: se fijan al entrar y no cambian en toda la temporada
CREATE TABLE IF NOT EXISTS league_clubs (
  league_id INTEGER NOT NULL, user_id INTEGER NOT NULL, team_id TEXT NOT NULL,
  PRIMARY KEY (league_id, user_id, team_id),
  FOREIGN KEY (league_id, user_id) REFERENCES league_members(league_id, user_id) ON DELETE CASCADE
);

-- El id del partido es "local-visitante": estable aunque se reimporte el calendario
CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY, round INTEGER, kickoff TEXT, home TEXT NOT NULL, away TEXT NOT NULL,
  gh INTEGER, ga INTEGER
);
CREATE TABLE IF NOT EXISTS official_lineups (
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE, team_id TEXT NOT NULL,
  players TEXT NOT NULL, PRIMARY KEY (match_id, team_id)
);
CREATE TABLE IF NOT EXISTS visits (day TEXT NOT NULL, src TEXT NOT NULL, kind TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, src, kind));
CREATE TABLE IF NOT EXISTS applied_patches (id TEXT PRIMARY KEY, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS probable_state (team_id TEXT PRIMARY KEY, sig TEXT NOT NULL, based_on TEXT);
CREATE TABLE IF NOT EXISTS card_events (match_id TEXT NOT NULL, player_id TEXT NOT NULL, kind TEXT NOT NULL, minute INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (match_id, player_id, kind, minute));
-- Predicciones por usuario y partido (no por liga): el voto a la comunidad cuenta una sola vez
CREATE TABLE IF NOT EXISTS result_picks (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  pick TEXT NOT NULL CHECK (pick IN ('1','X','2')), updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, match_id)
);
CREATE TABLE IF NOT EXISTS lineup_picks (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  team_id TEXT NOT NULL, players TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, match_id, team_id)
);
-- Capitán de cada participante en cada liga y jornada: su puntuación en ese partido cuenta doble (reglas v2)
CREATE TABLE IF NOT EXISTS captains (
  league_id INTEGER NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  round INTEGER NOT NULL, team_id TEXT NOT NULL,
  PRIMARY KEY (league_id, user_id, round)
);
CREATE INDEX IF NOT EXISTS idx_matches_round ON matches(round);
`);

// Migración: las ligas creadas antes de las reglas v2 se quedan en v1 (no cambian sus puntos)
if (!db.prepare('PRAGMA table_info(leagues)').all().some(c => c.name === 'rules')) {
  db.exec("ALTER TABLE leagues ADD COLUMN rules TEXT NOT NULL DEFAULT 'v1'");
}

if (!db.prepare('PRAGMA table_info(users)').all().some(c => c.name === 'avatar')) {
  db.exec('ALTER TABLE users ADD COLUMN avatar TEXT');
}

if (!db.prepare('PRAGMA table_info(users)').all().some(c => c.name === 'src')) {
  db.exec('ALTER TABLE users ADD COLUMN src TEXT');
}

if (!db.prepare('PRAGMA table_info(matches)').all().some(c => c.name === 'pass')) {
  db.exec('ALTER TABLE matches ADD COLUMN pass TEXT');
}
// Copa: a quién da el pase de ronda cada usuario en cada partido (se elige entre local y visitante)
db.exec(`CREATE TABLE IF NOT EXISTS qualify_picks (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, match_id TEXT NOT NULL,
  side TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (user_id, match_id)
)`);

// Resultados de Copa fijados desde el endpoint de admin: viven también en la base de datos para sobrevivir a reinicios
db.exec(`CREATE TABLE IF NOT EXISTS copa_results (match_id TEXT PRIMARY KEY, gh INTEGER NOT NULL, ga INTEGER NOT NULL, pass TEXT)`);

// Lo que se edita en el panel (plantillas, posiciones, once, calendario, novedades) también vive en la base de datos:
// así entra en la copia de seguridad y sobrevive a reinicios y despliegues. La versión del panel manda sobre la del repositorio.
db.exec(`CREATE TABLE IF NOT EXISTS panel_files (name TEXT PRIMARY KEY, content TEXT NOT NULL, updated_at TEXT NOT NULL)`);
export const PANEL_FILES = ['manual.json', 'alerts.json', 'overrides.json'];
export function mirrorPanelFile(name, text) {
  if (!PANEL_FILES.includes(name) || typeof text !== 'string' || !text.trim()) return;
  db.prepare(`INSERT INTO panel_files (name, content, updated_at) VALUES (?,?,?)
    ON CONFLICT(name) DO UPDATE SET content=excluded.content, updated_at=excluded.updated_at WHERE content != excluded.content`).run(name, text, new Date().toISOString());
}
if (file !== ':memory:') {
  for (const name of PANEL_FILES) {
    const target = path.join(DATA, name);
    const row = db.prepare('SELECT content FROM panel_files WHERE name=?').get(name);
    const disk = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null;
    if (row && process.env.PANEL_FROM_REPO !== '1') {
      // Hay una versión guardada desde el panel: se recupera si el disco (nuevo o reiniciado) tiene otra
      if (disk !== row.content) { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(target + '.tmp', row.content); fs.renameSync(target + '.tmp', target); console.log(`[panel] recuperado ${name} de la base de datos`); }
    } else if (disk) mirrorPanelFile(name, disk); // primera vez (o PANEL_FROM_REPO=1): se guarda la versión actual
  }
}

if (file !== ':memory:') startBackups(db);

export function tx(fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// Potenciadores comprados con monedas: uno por liga, usuario, partido, club y tipo. El saldo se calcula (monedas ganadas − coste).
db.exec(`CREATE TABLE IF NOT EXISTS boosts (
  league_id INTEGER NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id TEXT NOT NULL, team_id TEXT NOT NULL, kind TEXT NOT NULL, cost INTEGER NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (league_id, user_id, match_id, team_id, kind)
)`);

export const patchDone = id => !!db.prepare('SELECT 1 FROM applied_patches WHERE id=?').get(id);
export const markPatch = id => db.prepare('INSERT OR IGNORE INTO applied_patches (id, at) VALUES (?,?)').run(id, new Date().toISOString());
