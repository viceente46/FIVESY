import path from 'node:path';
import { cfg, DATA } from './config.js';
import { readJson, writeJson } from './store.js';

const BASE = 'https://v3.football.api-sports.io';
const budgetFile = path.join(DATA, 'budget.json');

export class BudgetError extends Error {}

// El plan gratuito admite unas 10 llamadas por minuto: dejamos 7 segundos entre una y otra
let last = 0;
async function pause() {
  const wait = last + 7000 - Date.now();
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  last = Date.now();
}

const today = () => new Date().toISOString().slice(0, 10);

// Llamadas que quedan hoy, dejando 5 de margen
export function callsLeft() {
  const b = readJson(budgetFile, {});
  const used = b.date === today() ? b.used : 0;
  return cfg.dailyLimit - 5 - used;
}

function countCall() {
  const b = readJson(budgetFile, {});
  const used = (b.date === today() ? b.used : 0) + 1;
  writeJson(budgetFile, { date: today(), used });
}

export async function api(endpoint, params = {}) {
  if (!cfg.apiKey) throw new Error('Falta API_FOOTBALL_KEY en el archivo .env');
  if (callsLeft() <= 0) throw new BudgetError('Límite diario de llamadas alcanzado');
  const url = new URL(BASE + endpoint);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  let res;
  for (let intento = 0; intento < 4; intento++) {
    await pause();
    res = await fetch(url, { headers: { 'x-apisports-key': cfg.apiKey } });
    if (res.status !== 429) break;
    console.log('[sync] La API pide esperar (límite por minuto). Reintento en 65 segundos...');
    await new Promise(r => setTimeout(r, 65_000));
  }
  if (res.status !== 429) countCall();
  if (!res.ok) throw new Error(`La API respondió ${res.status} en ${endpoint}`);
  const json = await res.json();
  const errs = json.errors;
  if (errs && (Array.isArray(errs) ? errs.length : Object.keys(errs).length)) {
    throw new Error(`Error de la API en ${endpoint}: ${JSON.stringify(errs)}`);
  }
  return json.response;
}
