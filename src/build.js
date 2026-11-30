import path from 'node:path';
import { CACHE, DATA } from './config.js';
import { readJson, writeJson } from './store.js';
import { standings } from './table.js';

export const FINISHED = new Set(['FT', 'AET', 'PEN']);
const POS = { Goalkeeper: 'POR', Defender: 'DEF', Midfielder: 'MED', Attacker: 'DEL' };
const c = n => path.join(CACHE, n);
const involves = (f, teamId) => f.home === teamId || f.away === teamId;

// Últimos partidos jugados de un equipo, del más reciente al más antiguo
export function lastFinished(teamId, fixtures, n = 5) {
  return fixtures
    .filter(f => FINISHED.has(f.status) && involves(f, teamId))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, n);
}

// Partidos de los que hace falta bajar minutos y titularidades (los más recientes primero)
export function neededMatches(teams, fixtures) {
  const ids = new Map();
  for (const t of teams) for (const f of lastFinished(t.id, fixtures)) ids.set(f.id, f.date);
  return [...ids.entries()].sort((a, b) => b[1].localeCompare(a[1])).map(([id]) => id);
}

// Dificultad del rival según su puesto en la clasificación
function difficulty(rank) {
  if (!rank) return 3;
  if (rank <= 4) return 5;
  if (rank <= 8) return 4;
  if (rank <= 14) return 3;
  if (rank <= 17) return 2;
  return 1;
}

export function build() {
  const teams = readJson(c('teams.json'), []);
  const fixtures = readJson(c('fixtures.json'), []);
  const rank = Object.fromEntries(readJson(c('standings.json'), []).map(x => [x.team, x.rank]));
  const injuries = readJson(c('injuries.json'), []);
  const names = Object.fromEntries(teams.map(t => [t.id, t.name]));
  const upcoming = fixtures
    .filter(f => f.status === 'NS' || f.status === 'TBD')
    .sort((a, b) => a.date.localeCompare(b.date));

  const ligaFile = path.join(DATA, 'liga.json');
  const previous = readJson(ligaFile, { autoAlerts: [] });
  const knownAt = new Map(previous.autoAlerts.map(a => [a.key, a.at]));
  const now = new Date().toISOString();
  const autoAlerts = [];

  const out = teams.map(t => {
    const next = upcoming.filter(f => involves(f, t.id));
    const nextFx = next[0];
    const last = lastFinished(t.id, fixtures);
    const played = last.map(f => readJson(c(`matches/${f.id}.json`), null)?.byTeam?.[t.id] || null);
    const usable = played.filter(Boolean);
    const n = usable.length;

    // Si el siguiente partido llega con menos de 3 días y medio de descanso, sube el riesgo de rotación
    const gapDays = nextFx && last[0] ? (new Date(nextFx.date) - new Date(last[0].date)) / 864e5 : 7;
    const teamRot = gapDays <= 3.5 ? 0.6 : 0.2;

    const squad = readJson(c(`squads/${t.id}.json`), []);
    const injured = new Map(
      injuries.filter(i => nextFx && i.fixture === nextFx.id && i.team === t.id).map(i => [i.player, i])
    );

    const players = squad
      .filter(p => POS[p.position])
      .map(p => {
        let starts = 0;
        let minutes = 0;
        for (const m of usable) {
          const e = m.find(x => x.id === p.id);
          if (e) {
            minutes += e.minutes;
            if (e.started) starts++;
          }
        }
        const startsOf5 = n ? Math.round((starts / n) * 5) : 0;
        const avgMin = n ? Math.round(minutes / n) : 0;
        const lastStarted = played[0]?.find(x => x.id === p.id)?.started ? 1 : 0;
        const adjust = startsOf5 >= 4 ? -0.1 : startsOf5 <= 1 ? 0.2 : 0;
        const rot = Math.min(1, Math.max(0, teamRot + adjust));
        const inj = injured.get(p.id);
        const status = inj ? (inj.type === 'Questionable' ? 'duda' : 'baja') : 'ok';
        if (inj) {
          const key = `${nextFx.id}-${p.id}-${inj.type}`;
          const sanction = /card|suspen/i.test(inj.reason || '');
          autoAlerts.push({
            key,
            team: t.id,
            pid: p.id,
            who: p.name,
            kind: sanction ? 'Sanción' : 'Parte médico',
            src: 'Datos',
            at: knownAt.get(key) || now,
            text: `${inj.reason || 'Sin motivo indicado'}. ${inj.type === 'Questionable' ? 'Es duda' : 'No estará disponible'} para el próximo partido.`
          });
        }
        return [p.name, POS[p.position], startsOf5, avgMin, lastStarted, Number(rot.toFixed(2)), status, p.photo, p.id];
      });

    return {
      id: t.id,
      name: t.name,
      code: t.code,
      next: next.slice(0, 3).map(f => {
        const home = f.home === t.id;
        const rival = home ? f.away : f.home;
        return [f.date, names[rival] || 'Rival por confirmar', home ? 'Casa' : 'Fuera', difficulty(rank[rival]), rival];
      }),
      players
    };
  });

  const rounds = {};
  for (const f of fixtures) {
    if (!f.round) continue;
    (rounds[f.round] ??= []).push([f.home, f.away, f.date, f.status, f.gh ?? null, f.ga ?? null]);
  }
  const calendar = Object.keys(rounds).map(Number).sort((a, b) => a - b)
    .map(r => ({ round: r, matches: rounds[r].sort((a, b) => a[2].localeCompare(b[2])) }));

  const results = fixtures.filter(f => FINISHED.has(f.status) && Number.isInteger(f.gh) && Number.isInteger(f.ga));
  const liga = { updatedAt: now, teams: out, calendar, standings: standings(teams.map(t => t.id), results), autoAlerts };
  writeJson(ligaFile, liga);
  return liga;
}
