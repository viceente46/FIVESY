import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = path.join(ROOT, 'data');
export const CACHE = path.join(DATA, 'cache');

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

export const cfg = {
  apiKey: process.env.API_FOOTBALL_KEY || '',
  adminToken: process.env.ADMIN_TOKEN || '',
  season: process.env.SEASON || '2026',
  leagueId: process.env.LEAGUE_ID || '140',
  dailyLimit: Number(process.env.DAILY_LIMIT || 100),
  port: Number(process.env.PORT || 3000),
  syncEveryHours: Number(process.env.SYNC_EVERY_HOURS || 6)
};
