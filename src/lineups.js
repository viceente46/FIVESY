// Once titular oficial automático: unos 60 min antes de cada partido se pide a API-Football (/fixtures/lineups) y se guarda
// con setOfficialLineup. Solo escribe si se identifican los 11 jugadores del equipo y nunca pisa un once ya cargado a mano.
// Necesita API_FOOTBALL_KEY. LINEUPS_SYNC=0 lo desactiva.
const STOP = new Set(['fc', 'cf', 'cd', 'ud', 'rcd', 'sd', 'ca', 'rc', 'club', 'de', 'del', 'la', 'el', 'balompie', 'futbol', 'sad']);
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ');
const words = s => norm(s).split(/\s+/).filter(w => w && !STOP.has(w));

// Puntuación de parecido entre dos nombres de equipo (0..1)
function nameScore(a, b) {
  const A = new Set(words(a)), B = new Set(words(b)); if (!A.size || !B.size) return 0;
  const n = [...A].filter(w => B.has(w)).length;
  return n / Math.max(A.size, B.size);
}

// Equipo de la API → id de nuestro equipo (por id; si no, por nombre, solo si hay un ganador claro)
export function teamId(apiTeam, teams) {
  if (teams.some(t => t.id === String(apiTeam.id))) return String(apiTeam.id);
  const sc = teams.map(t => ({ id: t.id, s: Math.max(nameScore(apiTeam.name, t.name), norm(t.name).includes(norm(apiTeam.name).trim()) ? 0.6 : 0) })).filter(x => x.s >= 0.5).sort((a, b) => b.s - a.s);
  return sc.length && (sc.length === 1 || sc[0].s > sc[1].s) ? sc[0].id : null;
}

// startXI de la API → ids de nuestra plantilla (por id; si no, por nombre exacto o apellido único). null si no salen los 11.
export function resolveXI(startXI, squad) {
  const byId = new Map(squad.map(p => [String(p.id), p.id]));
  const out = [];
  for (const { player } of startXI || []) {
    let id = byId.get(String(player.id));
    if (!id) {
      const n = norm(player.name).trim(), last = n.split(/\s+/).pop();
      const exact = squad.filter(p => norm(p.name).trim() === n);
      const sur = squad.filter(p => norm(p.name).trim().split(/\s+/).pop() === last);
      id = (exact.length === 1 ? exact[0] : sur.length === 1 ? sur[0] : null)?.id;
    }
    if (id) out.push(String(id));
  }
  return out.length === 11 && new Set(out).size === 11 ? out : null;
}

const MIN = 60000;
// Partidos en ventana: desde 75 min antes hasta 3 h después del inicio
export function dueMatches(matches, have, now) {
  return matches.filter(m => {
    const dt = new Date(m.date).getTime() - now;
    return Number.isFinite(dt) && dt <= 75 * MIN && dt >= -180 * MIN && !(have(m.id, m.home) && have(m.id, m.away));
  });
}

// `call(endpoint, params)` devuelve el `response` de la API. Devuelve { at, saved:[], pending:[], errors:[] }
export async function syncLineups(manual, { call, have, save, now = Date.now(), season, leagueId = '140' }) {
  const rep = { at: new Date(now).toISOString(), saved: [], pending: [], errors: [], detail: [], due: 0 };
  if (process.env.LINEUPS_SYNC === '0') return rep;
  const due = dueMatches(manual.matches.map(m => ({ ...m, id: `${m.home}-${m.away}` })), have, now);
  rep.due = due.length;
  const days = new Map();
  for (const m of due) {
    const day = new Date(m.date).toISOString().slice(0, 10);
    try {
      if (!days.has(day)) days.set(day, await call('/fixtures', { league: leagueId, season, date: day }));
      const fx = days.get(day).find(f => teamId(f.teams.home, manual.teams) === m.home && teamId(f.teams.away, manual.teams) === m.away);
      if (!fx) { rep.errors.push(`${m.home}-${m.away}: partido no encontrado en la API`); continue; }
      const lu = await call('/fixtures/lineups', { fixture: fx.fixture.id });
      rep.detail.push(`${m.id}: la API devolvió ${lu?.length || 0} onces (partido ${fx.fixture.id})`);
      let any = false;
      for (const side of lu || []) {
        const tid = teamId(side.team, manual.teams);
        if (![m.home, m.away].includes(tid) || have(m.id, tid)) continue;
        const ids = resolveXI(side.startXI, manual.players.filter(p => p.team === tid));
        if (!ids) { rep.errors.push(`${m.id}/${tid}: once recibido pero no se identifican los 11 jugadores`); continue; }
        save(m.id, tid, ids); rep.saved.push({ matchId: m.id, teamId: tid }); any = true;
      }
      if (!any && !(have(m.id, m.home) && have(m.id, m.away))) rep.pending.push(m.id);
    } catch (e) { rep.errors.push(`${m.home}-${m.away}: ${e.message}`); if (/L[ií]mite/.test(e.message)) break; }
  }
  return rep;
}
