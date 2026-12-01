import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Lee el archivo .env sin necesidad de instalar nada
function loadEnv() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadEnv();

// DATA_DIR permite guardar los datos en un disco persistente (hosting). Los archivos iniciales de ./data
// se copian la primera vez, solo si faltan; la base de datos, las copias y la caché nunca se copian.
const SEED = path.join(ROOT, 'data');
export const DATA = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : SEED;
export const CACHE = path.join(DATA, 'cache');
if (DATA !== SEED && fs.existsSync(SEED)) {
  fs.mkdirSync(DATA, { recursive: true });
  for (const f of fs.readdirSync(SEED)) {
    const from = path.join(SEED, f), to = path.join(DATA, f);
    if (fs.statSync(from).isFile() && !/^game\.db/.test(f) && !fs.existsSync(to)) fs.copyFileSync(from, to);
  }
}

export const cfg = {
  apiKey: process.env.API_FOOTBALL_KEY || '',
  adminToken: process.env.ADMIN_TOKEN || '',
  season: process.env.SEASON || '2026',
  leagueId: process.env.LEAGUE_ID || '140',
  dailyLimit: Number(process.env.DAILY_LIMIT || 100),
  port: Number(process.env.PORT || 3000),
  syncEveryHours: Number(process.env.SYNC_EVERY_HOURS || 6)
};
