import { cleanLineup, POS, FORMATIONS } from './manual.js';
import { isOut } from './forma.js';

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
    let xi = baseIds.map(id => ({ id, pos: byId[id]?.pos || 'MED' }));
    const used = new Set(baseIds);
    const replaced = [];
    xi = xi.map(s => {
      const p = byId[s.id];
      if (p && !isOut(p)) return s;
      const sub = squad.filter(q => q.pos === s.pos && !used.has(q.id) && !isOut(q)).sort((a, b) => b.pct - a.pct)[0];
      if (!sub) return s;
      used.add(sub.id); replaced.push({ out: p?.name || s.id, in: sub.name });
      return { id: sub.id, pos: s.pos };
    });
    const rows = Object.fromEntries(POS.map(k => [k, xi.filter(s => s.pos === k).map(s => s.id)]));
    const lineup = cleanLineup(rows, t.id, owner);
    if (!lineup || lineup.players.length !== 11) { skipped.push({ team: t.name, why: 'once no válido' }); continue; }
    const f = `${rows.DEF.length}-${rows.MED.length}-${rows.DEL.length}`;
    const formation = FORMATIONS.includes(f) ? f : t.formation;
    const ids = lineup.players.map(p => p.id);
    const same = sigOf(ids) === sigOf(cur) && formation === t.formation;
    const basedOn = off ? off.matchId : null;
    if (same && (st?.basedOn ?? null) === basedOn && st?.sig === sigOf(ids)) continue;
    changes.push({ teamId: t.id, team: t.name, lineup, formation, basedOn, sig: sigOf(ids), replaced, changed: !same });
  }
  return { changes, skipped };
}
