import { fetchEspnEvents, guessTeam } from './calendar.js';

// Tarjetas: se leen de ESPN (detalles de cada partido) y se guardan en card_events. De ahí salen el ciclo de amarillas
// (5 amarillas = 1 partido de sanción) y las rojas. Una sanción cuenta para el primer partido de su equipo tras el de la tarjeta.
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').trim().replace(/\s+/g, ' ');

// Nombre de ESPN ("Robert Lewandowski") → jugador de la plantilla ("R. Lewandowski"): nombre exacto, inicial + apellido o apellido único
export function matchPlayer(name, squad) {
  const n = norm(name); if (!n) return null;
  const parts = n.split(' '), last = parts[parts.length - 1], ini = parts[0][0];
  const pick = l => (l.length === 1 ? l[0] : null);
  return pick(squad.filter(p => norm(p.name) === n))
    || pick(squad.filter(p => { const q = norm(p.name).split(' '); return q[q.length - 1] === last && q[0][0] === ini; }))
    || pick(squad.filter(p => { const q = norm(p.name).split(' '); return q[q.length - 1] === last; }))
    || null;
}

// Eventos de ESPN → filas { matchId, playerId, kind: 'Y'|'R', minute }
export function parseCardEvents(events, manual) {
  const rows = [], unmatched = new Set();
  for (const ev of events || []) {
    const comp = ev.competitions?.[0];
    const cs = comp?.competitors || [];
    const map = {};
    for (const c of cs) { const id = guessTeam(c.team?.displayName || c.team?.name, manual.teams); if (id) map[String(c.team?.id)] = id; }
    const h = cs.find(c => c.homeAway === 'home'), a = cs.find(c => c.homeAway === 'away');
    const hid = h && map[String(h.team?.id)], aid = a && map[String(a.team?.id)];
    if (!hid || !aid || !manual.matches.some(m => m.home === hid && m.away === aid)) continue;
    for (const d of comp.details || []) {
      if (!d.yellowCard && !d.redCard) continue;
      const team = map[String(d.team?.id)];
      const who = d.athletesInvolved?.[0]?.displayName || d.athletesInvolved?.[0]?.fullName;
      const p = team && who ? matchPlayer(who, manual.players.filter(x => x.team === team)) : null;
      if (!p) { if (who) unmatched.add(who); continue; }
      rows.push({ matchId: `${hid}-${aid}`, playerId: p.id, kind: d.redCard ? 'R' : 'Y', minute: parseInt(d.clock?.displayValue, 10) || 0 });
    }
  }
  return { rows, unmatched: [...unmatched] };
}

// Estado de tarjetas por jugador: { code: 'R' | 'Y5' | 'Y4' | null, yellows }
//  R  = expulsado, no juega el próximo partido · Y5 = completa el ciclo de 5 amarillas, no juega el próximo
//  Y4 = apercibido: la próxima amarilla le deja sin jugar
export function computeCards(manual, rows) {
  const byId = Object.fromEntries(manual.players.map(p => [p.id, p]));
  const matchBy = new Map(manual.matches.map(m => [`${m.home}-${m.away}`, m]));
  const per = {};
  for (const r of rows) (per[r.playerId] ??= []).push(r);
  const out = {};
  for (const [pid, evs] of Object.entries(per)) {
    const p = byId[pid]; if (!p) continue;
    const mine = manual.matches.filter(m => m.home === p.team || m.away === p.team).sort((a, b) => a.date.localeCompare(b.date));
    const groups = [...new Set(evs.map(e => e.matchId))].map(id => ({ m: matchBy.get(id), evs: evs.filter(e => e.matchId === id) })).filter(g => g.m).sort((a, b) => a.m.date.localeCompare(b.m.date));
    let y = 0, trig = null;
    for (const g of groups) {
      const before = y; y += g.evs.filter(e => e.kind === 'Y').length;
      const why = g.evs.some(e => e.kind === 'R') ? 'R' : Math.floor(y / 5) > Math.floor(before / 5) ? 'Y5' : null;
      if (why) trig = { why, next: mine.find(x => x.date > g.m.date) };
    }
    const pending = trig && trig.next && (trig.next.gh === null || trig.next.gh === undefined);
    const code = pending ? trig.why : y % 5 === 4 ? 'Y4' : null;
    if (code) out[pid] = { code, yellows: y };
  }
  return out;
}

// Descarga de ESPN por tramos de un mes. Devuelve las filas y los nombres que no se pudieron asociar a un jugador.
export async function fetchCardRows(manual, from, to) {
  const rows = [], unmatched = new Set();
  for (let a = new Date(from); a <= to; a = new Date(a.getTime() + 31 * 864e5)) {
    const b = new Date(Math.min(a.getTime() + 30 * 864e5, to.getTime()));
    const r = parseCardEvents(await fetchEspnEvents(a, b), manual);
    rows.push(...r.rows); r.unmatched.forEach(u => unmatched.add(u));
  }
  return { rows, unmatched: [...unmatched] };
}
