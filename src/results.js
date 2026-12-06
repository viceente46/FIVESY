import { htmlToLines, fetchRound } from './calendar.js';

// Lee los marcadores de partidos TERMINADOS de la misma web de calendario (una página por jornada) y los guarda en el partido.
// Seguridad: solo rellena partidos sin resultado, solo si la web dice «Final», y nunca pisa un resultado que ya esté puesto a mano.
// RESULTS_SYNC=0 lo desactiva.
const STOP = new Set(['fc', 'cf', 'cd', 'ud', 'rcd', 'sd', 'ca', 'rc', 'club', 'de', 'del', 'la', 'el', 'balompie', 'futbol', 'sad', 'escudo', 'final']);
const ALIAS = { atl: 'atletico', depor: 'deportivo', deportivo: 'deportivo' };
const norm = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[–—−]/g, '-');
const wordsOf = s => norm(s).replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w && !STOP.has(w)).map(w => ALIAS[w] || w);

// Devuelve [{ home, away, gh, ga }] con los equipos resueltos por id
export function parseResults(html, teams) {
  const text = norm(htmlToLines(html).join(' ')).replace(/\b(\d{1,2})\s*-\s*(\d{1,2})\b/g, ' @$1:$2@ ').replace(/[^a-z0-9@: ]/g, ' ');
  const tokens = text.split(/\s+/).filter(Boolean);
  const bag = teams.map(t => ({ id: t.id, words: new Set(wordsOf(t.name)) }));
  const side = ws => {
    const words = ws.filter(w => !STOP.has(w)).map(w => ALIAS[w] || w);
    // Gana el equipo cuyo nombre queda más cubierto («Barcelona» = Barça entero, pero solo la mitad del «Espanyol de Barcelona»)
    const scored = bag.map(t => { const n = words.filter(w => t.words.has(w)).length; return { id: t.id, n, r: n / (t.words.size || 1) }; }).filter(x => x.n > 0).sort((a, b) => b.r - a.r || b.n - a.n);
    return scored.length && (scored.length === 1 || scored[0].r > scored[1].r || scored[0].n > scored[1].n) ? scored[0].id : null;
  };
  const out = [];
  tokens.forEach((tk, i) => {
    const m = tk.match(/^@(\d+):(\d+)@$/); if (!m) return;
    const before = tokens.slice(Math.max(0, i - 5), i), after = tokens.slice(i + 1, i + 6);
    // «Final» tiene que estar en la ficha de ese partido (entre el día anterior y el siguiente): si no, está en juego
    const DAY = ['lun', 'mar', 'mie', 'jue', 'vie', 'sab', 'dom'];
    let a = i - 1; while (a >= 0 && i - a < 16 && !DAY.includes(tokens[a])) a--;
    let b = i + 1; while (b < tokens.length && b - i < 16 && !DAY.includes(tokens[b])) b++;
    if (!tokens.slice(Math.max(0, a), b).includes('final')) return;
    // El equipo local son las últimas palabras antes del marcador; el visitante, las primeras después (hasta la siguiente fecha/hora/marcador)
    const cut = a => { const k = a.findIndex(w => /^@|^\d/.test(w) || ['lun', 'mar', 'mie', 'jue', 'vie', 'sab', 'dom'].includes(w)); return k < 0 ? a : a.slice(0, k); };
    const home = side(cut([...before].reverse()).reverse()), away = side(cut(after));
    if (home && away && home !== away) out.push({ home, away, gh: Number(m[1]), ga: Number(m[2]) });
  });
  return out;
}

// Jornadas con algún partido ya jugado y sin resultado
export function pendingRounds(manual, now = Date.now()) {
  const done = m => m.gh !== null && m.gh !== undefined;
  const late = m => !done(m) && now - new Date(m.date).getTime() > 100 * 60000 && now - new Date(m.date).getTime() < 14 * 864e5;
  return [...new Set(manual.matches.filter(late).map(m => m.round))].sort((a, b) => a - b);
}

// Rellena gh/ga en `manual` (sin guardar). Devuelve { rounds, applied: [...], errors: [...] }
export async function syncResults(manual, { apply = true, fetcher = fetchRound, now = Date.now() } = {}) {
  const rep = { at: new Date(now).toISOString(), rounds: [], applied: [], errors: [] };
  if (process.env.RESULTS_SYNC === '0') return rep;
  for (const r of pendingRounds(manual, now)) {
    let html;
    try { html = await fetcher(r); } catch (e) { rep.errors.push(`Jornada ${r}: ${e.message}`); continue; }
    const found = parseResults(html, manual.teams); rep.rounds.push(r);
    for (const x of found) {
      const m = manual.matches.find(y => y.round === r && y.home === x.home && y.away === x.away);
      if (!m || (m.gh !== null && m.gh !== undefined)) continue; // desconocido o ya puesto a mano
      if (now - new Date(m.date).getTime() < 100 * 60000) continue; // no puede haber acabado
      if (apply) { m.gh = x.gh; m.ga = x.ga; }
      rep.applied.push({ round: r, home: x.home, away: x.away, gh: x.gh, ga: x.ga });
    }
  }
  return rep;
}
