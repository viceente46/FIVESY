import path from 'node:path';
import { DATA, cfg } from './config.js';
import { readJson, writeJson } from './store.js';

// Actualización automática de horarios y partidos desde una web pública con una página por jornada.
// Por defecto usa futbolweb.net (cambia CALENDAR_SOURCE en .env si prefieres otra; {n} es el número de jornada).
// Seguridad: solo se aplican cambios cuando la página se ha podido leer entera y todos los equipos se reconocen.
export const STATUS_FILE = path.join(DATA, 'calsync.json');

const MONTHS = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, sept: 9, oct: 10, nov: 11, dic: 12, jan: 1, apr: 4, aug: 8, dec: 12 };
const STOP = new Set(['fc', 'cf', 'cd', 'ud', 'rcd', 'sd', 'ca', 'rc', 'club', 'de', 'del', 'la', 'el', 'balompie', 'futbol', 'sad']);
const words = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w && !STOP.has(w));

export function guessTeam(name, teams) {
  const w = words(name);
  if (!w.length) return null;
  const sets = teams.map(t => [t.id, words(t.name)]);
  const exact = sets.find(([, x]) => x.length === w.length && x.every(z => w.includes(z)));
  if (exact) return exact[0];
  const sub = sets.filter(([, x]) => x.length && (x.every(z => w.includes(z)) || w.every(z => x.includes(z))));
  return sub.length === 1 ? sub[0][0] : null;
}

function madridOffset(utcMs) {
  const p = {};
  new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Madrid', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(utcMs)).forEach(x => { p[x.type] = x.value; });
  return (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - utcMs) / 60000;
}
export function madridToISO(y, mo, d, hh = 0, mm = 0) {
  const guess = Date.UTC(y, mo - 1, d, hh, mm);
  const first = guess - madridOffset(guess) * 60000;
  return new Date(guess - madridOffset(first) * 60000).toISOString();
}

const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ', '&aacute;': 'á', '&eacute;': 'é', '&iacute;': 'í', '&oacute;': 'ó', '&uacute;': 'ú', '&ntilde;': 'ñ', '&Aacute;': 'Á', '&Eacute;': 'É', '&Iacute;': 'Í', '&Oacute;': 'Ó', '&Uacute;': 'Ú' };
export function htmlToLines(html) {
  return String(html)
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(td|th|tr|li|div|p|h\d|section|article|a|span)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&[a-zA-Z#0-9]+;/g, e => ENT[e] ?? ' ')
    .split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

const DATE_RE = /(?:lun|mar|mi[eé]|jue|vie|s[aá]b|dom|mon|tue|wed|thu|fri|sat|sun)[a-zé.]*,?\s+(?:de\s+)?(\d{1,2})\s+(?:de\s+)?([a-zé]{3,5})/i;
const TIME_RE = /^(\d{1,2}):(\d{2})$/;
const TBC_RE = /^(por confirmar|tbc|tbd|-|—|\?)$/i;

function startYear(season) { const m = String(season || '').match(/(\d{4})/); return m ? Number(m[1]) : new Date().getFullYear(); }

// Lee una página de jornada. Devuelve { rows: [{ y, mo, d, hh, mm, tbc, home, away }], dates }
export function parseRoundHtml(html, season) {
  const lines = htmlToLines(html);
  const y0 = startYear(season);
  const rows = [];
  let date = null, time = undefined, names = [];
  const flush = () => {
    if (date && names.length >= 2 && time !== undefined) {
      rows.push({ y: date.y, mo: date.mo, d: date.d, hh: time ? time[0] : 0, mm: time ? time[1] : 0, tbc: !time, home: names[0], away: names[1] });
    }
    names = []; time = undefined;
  };
  for (const raw of lines) {
    const dm = raw.match(DATE_RE);
    const mo = dm && MONTHS[dm[2].toLowerCase().slice(0, 4)] || (dm && MONTHS[dm[2].toLowerCase().slice(0, 3)]);
    if (dm && mo && raw.length < 60) { flush(); date = { d: Number(dm[1]), mo, y: mo >= 7 ? y0 : y0 + 1 }; continue; }
    if (!date) continue;
    const tm = raw.match(TIME_RE);
    if (tm) { flush(); time = [Number(tm[1]), Number(tm[2])]; continue; }
    if (TBC_RE.test(raw)) { flush(); time = null; continue; }
    if (time === undefined) continue;
    const pair = raw.split(/\s+(?:vs\.?|v|-|–|—)\s+/i);
    if (pair.length === 2 && pair[0] && pair[1]) { names = [pair[0], pair[1]]; flush(); continue; }
    if (raw.length > 40 || /^\d+$/.test(raw)) continue;
    names.push(raw);
    if (names.length === 2) flush();
  }
  return { rows, lines: lines.length };
}

// Compara lo leído con el calendario guardado. No toca nada; devuelve los cambios.
export function planUpdate(manual, round, parsed) {
  const teams = manual.teams;
  const plan = { round, found: parsed.rows.length, changes: [], unmatched: [] };
  const seen = new Set();
  for (const r of parsed.rows) {
    const h = guessTeam(r.home, teams), a = guessTeam(r.away, teams);
    if (!h || !a || h === a) { [!h && r.home, !a && r.away].filter(Boolean).forEach(n => seen.has(n) || (seen.add(n), plan.unmatched.push(n))); continue; }
    const iso = madridToISO(r.y, r.mo, r.d, r.hh, r.mm);
    const ex = manual.matches.find(m => m.round === round && m.home === h && m.away === a);
    const label = `${teams.find(t => t.id === h).name} - ${teams.find(t => t.id === a).name}`;
    if (!ex) { plan.changes.push({ kind: 'add', label, round, home: h, away: a, date: iso, tbc: r.tbc }); continue; }
    if (r.tbc) {
      // Hora aún sin confirmar: solo se mueve el día si cambió y la hora de ese partido tampoco estaba confirmada
      const sameDay = new Date(ex.date).toISOString().slice(0, 10) === iso.slice(0, 10);
      if (ex.tbc && !sameDay) plan.changes.push({ kind: 'update', label, id: ex.id, date: iso, tbc: true, from: ex.date });
      continue;
    }
    if (ex.date !== iso || ex.tbc) plan.changes.push({ kind: 'update', label, id: ex.id, date: iso, tbc: false, from: ex.date, wasTbc: !!ex.tbc });
  }
  return plan;
}

export function applyPlans(manual, plans) {
  let add = 0, upd = 0;
  for (const p of plans) for (const c of p.changes) {
    if (c.kind === 'add') {
      const id = String(Math.max(0, ...manual.matches.map(m => Number(m.id) || 0)) + 1);
      manual.matches.push({ id, round: c.round, date: c.date, tbc: c.tbc, home: c.home, away: c.away, gh: null, ga: null }); add++;
    } else {
      const m = manual.matches.find(x => x.id === c.id);
      if (m) { m.date = c.date; m.tbc = c.tbc; upd++; }
    }
  }
  return { add, upd };
}

// Qué jornadas mirar: la primera con partidos sin jugar y las dos siguientes
export function roundsToCheck(manual, count = 3) {
  const rounds = [...new Set(manual.matches.map(m => m.round))].sort((a, b) => a - b);
  const open = rounds.find(r => manual.matches.some(m => m.round === r && m.gh === null && new Date(m.date).getTime() > Date.now() - 36e5 * 3));
  const first = open || (rounds.length ? rounds[rounds.length - 1] : 1);
  return Array.from({ length: count }, (_, i) => first + i).filter(r => r <= 38);
}

export async function fetchRound(n) {
  const tpl = process.env.CALENDAR_SOURCE || 'https://futbolweb.net/calendario-laliga-2026-2027/jornada/{n}';
  const url = tpl.replace('{n}', String(n));
  if (!/^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1))/.test(url)) throw new Error('CALENDAR_SOURCE debe empezar por https://');
  const res = await fetch(url, { headers: { 'User-Agent': 'FantasyLiga/1.0 (calendar sync)', 'Accept-Language': 'es' }, signal: AbortSignal.timeout(20000) }).catch(e => { throw new Error(`No se pudo abrir la web del calendario (${e.cause?.code || e.cause?.message || e.name}: ${e.message})`); });
  if (!res.ok) throw new Error(`La web del calendario respondió ${res.status} en la jornada ${n}`);
  return res.text();
}


// ESPN publica la hora real (en UTC) de cada partido. Es la fuente principal; futbolweb queda de respaldo.
const ymd = d => d.toISOString().slice(0, 10).replace(/-/g, '');
export async function fetchEspnEvents(from, to) {
  const url = process.env.ESPN_SCOREBOARD || 'https://site.api.espn.com/apis/site/v2/sports/soccer/esp.1/scoreboard';
  const res = await fetch(`${url}?dates=${ymd(from)}-${ymd(to)}&limit=100`, { headers: { 'User-Agent': 'Mozilla/5.0 (FantasyLiga)' }, signal: AbortSignal.timeout(20000) })
    .catch(e => { throw new Error(`No se pudo abrir ESPN (${e.cause?.code || e.cause?.message || e.name})`); });
  if (!res.ok) throw new Error(`ESPN respondió ${res.status}`);
  return (await res.json()).events || [];
}
const madridHM = iso => new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
// Cambios de hora a partir de los eventos de ESPN: solo partidos que ya existen y no se han jugado.
export function planFromEspn(manual, events) {
  const changes = [], unmatched = [];
  for (const ev of events || []) {
    const comp = ev.competitions?.[0];
    const h = comp?.competitors?.find(c => c.homeAway === 'home')?.team, a = comp?.competitors?.find(c => c.homeAway === 'away')?.team;
    const iso = ev.date && !isNaN(new Date(ev.date)) ? new Date(ev.date).toISOString() : null;
    if (!h || !a || !iso) continue;
    const hid = guessTeam(h.displayName || h.name, manual.teams), aid = guessTeam(a.displayName || a.name, manual.teams);
    if (!hid || !aid) { unmatched.push(`${h.displayName} - ${a.displayName}`); continue; }
    const ex = manual.matches.find(m => String(m.home) === hid && String(m.away) === aid && (m.gh === null || m.gh === undefined));
    if (!ex) continue;
    const st = ev.status?.type?.name || '';
    if (/POSTPONED|CANCELED|SUSPENDED/.test(st) || madridHM(iso) === '00:00') continue; // sin hora real: no se toca
    const sameRound = ex.round != null;
    if (sameRound && (ex.date !== iso || ex.tbc)) {
      const label = `${manual.teams.find(t => String(t.id) === hid).name} - ${manual.teams.find(t => String(t.id) === aid).name}`;
      changes.push({ kind: 'update', label, id: ex.id, date: iso, tbc: false, from: ex.date, wasTbc: !!ex.tbc, round: ex.round, source: 'espn' });
    }
  }
  return { changes, unmatched: [...new Set(unmatched)] };
}
// Una jornada donde todos los partidos tienen el mismo día y hora es una hora de relleno, no la real
export function looksPlaceholder(rows) {
  return rows.length >= 5 && new Set(rows.map(r => `${r.y}-${r.mo}-${r.d} ${r.hh}:${r.mm}`)).size === 1;
}

// Revisa varias jornadas. Si apply es true y todo se leyó bien, guarda los cambios.
export async function syncCalendar(manual, { apply = false, onlySafe = false, count = 3 } = {}) {
  const report = { at: new Date().toISOString(), ok: true, rounds: [], message: '', applied: null };
  const plans = [];
  const covered = new Set();
  const rounds = roundsToCheck(manual, count);
  // 1) ESPN: horas reales
  try {
    const dates = manual.matches.filter(m => rounds.includes(m.round) && m.date).map(m => new Date(m.date).getTime());
    if (dates.length) {
      const ev = await fetchEspnEvents(new Date(Math.min(...dates) - 2 * 864e5), new Date(Math.max(...dates) + 2 * 864e5));
      const plan = planFromEspn(manual, ev);
      plan.changes.forEach(c => covered.add(c.id));
      report.rounds.push({ round: 'ESPN', found: ev.length, changes: plan.changes, ...(plan.unmatched.length ? { note: `Equipos sin reconocer en ESPN: ${plan.unmatched.join(', ')}` } : {}) });
      plans.push({ round: 'ESPN', changes: plan.changes });
    }
  } catch (e) { report.rounds.push({ round: 'ESPN', error: e.message }); }
  // 2) futbolweb: respaldo (y partidos nuevos)
  for (const r of rounds) {
    let html;
    try { html = await fetchRound(r); } catch (e) { report.rounds.push({ round: r, error: e.message }); report.ok = false; continue; }
    const parsed = parseRoundHtml(html, manual.season);
    if (looksPlaceholder(parsed.rows)) { report.rounds.push({ round: r, error: 'La web da la misma hora a todos los partidos: es una hora de relleno, se ignora.' }); continue; }
    const plan = planUpdate(manual, r, parsed);
    plan.changes = plan.changes.filter(c => c.kind !== 'update' || !covered.has(c.id));
    const expected = manual.matches.filter(m => m.round === r).length || 10;
    if (parsed.rows.length < expected) { report.rounds.push({ round: r, error: `Solo se leyeron ${parsed.rows.length} partidos (se esperaban ${expected}). La web puede haber cambiado de formato.` }); report.ok = false; continue; }
    if (plan.unmatched.length) { report.rounds.push({ round: r, error: `Equipos sin reconocer: ${plan.unmatched.join(', ')}. Créalos o renómbralos en la pestaña Equipos.`, unmatched: plan.unmatched }); report.ok = false; continue; }
    report.rounds.push({ round: r, found: parsed.rows.length, changes: plan.changes });
    plans.push(onlySafe ? { ...plan, changes: plan.changes.filter(c => c.kind === 'update') } : plan);
  }
  const total = plans.reduce((n, p) => n + p.changes.length, 0);
  if (apply && total) report.applied = applyPlans(manual, plans);
  report.message = !report.ok ? 'Algunas jornadas no se pudieron leer; solo se usan las que sí.' : total ? `${total} cambios encontrados.` : 'Todo al día.';
  return { report, changed: !!report.applied };
}

export const readStatus = () => readJson(STATUS_FILE, null);
export const writeStatus = r => writeJson(STATUS_FILE, r, true);
export const autoHours = () => Number(process.env.CALENDAR_SYNC_HOURS ?? 6);
void cfg;
