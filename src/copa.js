import path from 'node:path';
import { DATA } from './config.js';
import { readJson } from './store.js';

// Copa del Rey dentro del juego. Los partidos viven en data/copa.json (se edita a mano; no pasan por el panel
// de la Liga) y se guardan en la base de datos con la ronda desplazada +100 para no mezclarse con las jornadas de Liga.
export const COPA_BASE = 100;
export const copaFile = () => path.join(DATA, 'copa.json');
export const isCopaRound = r => Number(r) >= COPA_BASE;
export const copaMatchId = x => `copa${x.round}-${x.home}-${x.away}`;

const isInt = v => Number.isInteger(v);

// Comprueba el archivo y lo devuelve limpio. Si algo está mal, falla con un mensaje claro y no se usa nada.
export function validateCopa(d) {
  if (!d || typeof d !== 'object') throw new Error('copa.json no es un objeto');
  const rounds = {};
  for (const [k, v] of Object.entries(d.rounds || {})) {
    if (!/^\d{1,2}$/.test(k) || typeof v !== 'string' || !v.trim()) throw new Error(`Ronda «${k}» no válida: usa un número y un nombre`);
    rounds[k] = v.trim().slice(0, 40);
  }
  const teams = (d.teams || []).map(t => {
    if (!/^\d{1,9}$/.test(String(t.id)) || typeof t.name !== 'string' || !t.name.trim()) throw new Error('Cada rival necesita id numérico y nombre');
    return { id: String(t.id), name: t.name.trim().slice(0, 60), code: String(t.code || t.name.slice(0, 3)).toUpperCase().slice(0, 4) };
  });
  const seen = new Set();
  const matches = (d.matches || []).map(x => {
    if (!isInt(x.round) || x.round < 1 || x.round > 20) throw new Error('Cada partido necesita una ronda entre 1 y 20');
    if (!rounds[String(x.round)]) throw new Error(`La ronda ${x.round} no tiene nombre en «rounds»`);
    if (!x.home || !x.away || String(x.home) === String(x.away)) throw new Error('Cada partido necesita local y visitante distintos');
    if (!x.date || Number.isNaN(new Date(x.date).getTime())) throw new Error(`Partido ${x.home}-${x.away}: la fecha no es válida (usa 2026-12-01T20:00:00Z)`);
    const done = isInt(x.gh) && isInt(x.ga);
    const m = { round: x.round, home: String(x.home), away: String(x.away), date: new Date(x.date).toISOString(), gh: done ? x.gh : null, ga: done ? x.ga : null };
    const id = copaMatchId(m);
    if (seen.has(id)) throw new Error(`Partido repetido: ${id}`);
    seen.add(id);
    return m;
  });
  return { name: String(d.name || 'Copa del Rey').slice(0, 40), rounds, teams, matches };
}

export function loadCopa(file = copaFile()) {
  const raw = readJson(file, null);
  return raw ? validateCopa(raw) : null;
}
