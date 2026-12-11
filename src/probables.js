import { cleanLineup, FORMATIONS } from './manual.js';
import { isOut } from './forma.js';
import { roleOf, placeXI } from './roles.js';

// Once probable automático: parte del último once oficial de cada equipo (o del probable actual si aún no hay)
// y cambia a los jugadores de baja por el mejor suplente de su misma posición (el de mayor titularidad que no esté ya en el once).
const sigOf = ids => [...ids].map(String).sort().join(',');

export function buildProbables({ manual, lastOfficial, state = {} }) {
  const owner = Object.fromEntries(manual.players.map(p => [p.id, p.team]));
  const byId = Object.fromEntries(manual.players.map(p => [p.id, p]));
  const changes = [], skipped = [];
  for (const t of manual.teams) {
    const squad = manual.players.filter(p => p.team === t.id);
    const off = lastOfficial(t.id); // { matchId, ids } | null
    const cur = t.lineup?.players?.map(p => p.id) || [];
    const st = state[t.id];
    // Si alguien tocó el once a mano después del último cálculo automático, se respeta hasta que haya un oficial más reciente
    if (off && st && st.basedOn === off.matchId && cur.length && sigOf(cur) !== st.sig) { skipped.push({ team: t.name, why: 'once editado a mano' }); continue; }
    const baseIds = off && off.ids.length === 11 && off.ids.every(id => owner[id] === t.id) ? off.ids.map(String) : cur;
    if (baseIds.length !== 11) { skipped.push({ team: t.name, why: 'sin once de partida' }); continue; }
    let xi = baseIds.map(id => ({ id, pos: byId[id]?.pos || 'MED', role: byId[id] ? roleOf(byId[id]) : 'MC' }));
    const used = new Set(baseIds);
    const replaced = [];
    xi = xi.map(s => {
      const p = byId[s.id];
      if (p && !isOut(p)) return s;
      // El suplente es, por este orden: mismo rol, misma línea (lateral por lateral, medio por medio…), misma posición
      const pool = squad.filter(q => !used.has(q.id) && !isOut(q)).sort((a, b) => b.pct - a.pct);
      const lateral = r => r === 'LTI' || r === 'LTD';
      const sub = pool.find(q => roleOf(q) === s.role) || pool.find(q => q.pos === s.pos && lateral(roleOf(q)) === lateral(s.role)) || pool.find(q => q.pos === s.pos);
      if (!sub) return s;
      used.add(sub.id); replaced.push({ out: p?.name || s.id, in: sub.name });
      return { id: sub.id, pos: s.pos, role: s.role };
    });
    // Se coloca según el rol del hueco (el suplente ocupa el sitio del que sale)
    const placed = placeXI(xi.map(s => ({ id: s.id, pos: s.pos, role: s.role })));
    const lineup = cleanLineup({ players: placed.players }, t.id, owner);
    if (!lineup || lineup.players.length !== 11) { skipped.push({ team: t.name, why: 'once no válido' }); continue; }
    const formation = FORMATIONS.includes(placed.formation) ? placed.formation : t.formation;
    const ids = lineup.players.map(p => p.id);
    const same = sigOf(ids) === sigOf(cur) && formation === t.formation;
    const basedOn = off ? off.matchId : null;
    if (same && (st?.basedOn ?? null) === basedOn && st?.sig === sigOf(ids)) continue;
    changes.push({ teamId: t.id, team: t.name, lineup, formation, basedOn, sig: sigOf(ids), replaced, changed: !same });
  }
  return { changes, skipped };
}
