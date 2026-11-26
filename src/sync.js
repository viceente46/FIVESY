import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { cfg, CACHE } from './config.js';
import { api, BudgetError, callsLeft } from './api.js';
import { readJson, writeJson } from './store.js';
import { build, neededMatches } from './build.js';

const log = (...a) => console.log('[sync]', ...a);
const f = n => path.join(CACHE, n);
const ageHours = file => {
  try {
    return (Date.now() - fs.statSync(file).mtimeMs) / 36e5;
  } catch {
    return Infinity;
  }
};

let running = false;

// Descarga lo que falta de la API y reconstruye data/liga.json.
// Gasta pocas llamadas: lo que ya está en caché no se vuelve a pedir.
export async function sync() {
  if (running) return;
  running = true;
  const S = { league: cfg.leagueId, season: cfg.season };
  try {
    // 1. Equipos (una vez al mes)
    if (ageHours(f('teams.json')) > 720) {
      const r = await api('/teams', S);
      writeJson(f('teams.json'), r.map(x => ({ id: String(x.team.id), name: x.team.name, code: x.team.code })));
      log('equipos descargados:', r.length);
    }
    const teams = readJson(f('teams.json'), []);

    // 2. Calendario y resultados
    const fx = await api('/fixtures', S);
    const fixtures = fx.map(x => ({
      id: x.fixture.id,
      date: x.fixture.date,
      status: x.fixture.status.short,
      home: String(x.teams.home.id),
      away: String(x.teams.away.id),
      round: parseInt(((x.league?.round || '').match(/(\d+)\s*$/) || [])[1], 10) || null,
      gh: x.goals?.home ?? null,
      ga: x.goals?.away ?? null
    }));
    writeJson(f('fixtures.json'), fixtures);

    // 3. Clasificación, para calcular la dificultad de cada rival
    const st = await api('/standings', S);
    const table = st[0]?.league?.standings?.[0] || [];
    writeJson(f('standings.json'), table.map(x => ({ team: String(x.team.id), rank: x.rank })));

    // 4. Plantillas (una vez por semana)
    for (const t of teams) {
      const file = f(`squads/${t.id}.json`);
      if (ageHours(file) < 168) continue;
      const r = await api('/players/squads', { team: t.id });
      writeJson(file, (r[0]?.players || []).map(p => ({ id: String(p.id), name: p.name, position: p.position, photo: p.photo || null })));
    }

    // 5. Minutos y titularidades de los últimos 5 partidos de cada equipo (cada partido se baja una sola vez)
    for (const id of neededMatches(teams, fixtures)) {
      const file = f(`matches/${id}.json`);
      if (fs.existsSync(file)) continue;
      const r = await api('/fixtures/players', { fixture: id });
      const byTeam = {};
      for (const side of r) {
        byTeam[String(side.team.id)] = side.players.map(p => {
          const g = p.statistics?.[0]?.games || {};
          return { id: String(p.player.id), minutes: g.minutes || 0, started: g.substitute === false };
        });
      }
      writeJson(file, { id, byTeam });
    }

    // 6. Lesiones y sanciones
    const inj = await api('/injuries', S);
    writeJson(
      f('injuries.json'),
      inj.map(x => ({
        fixture: x.fixture.id,
        team: String(x.team.id),
        player: String(x.player.id),
        name: x.player.name,
        type: x.player.type,
        reason: x.player.reason
      }))
    );
  } catch (e) {
    if (e instanceof BudgetError) log('Límite diario alcanzado. Lo que falte se descargará en la próxima sincronización.');
    else log('Error:', e.message);
  } finally {
    running = false;
  }
  build();
  log('datos reconstruidos. Llamadas disponibles hoy:', callsLeft());
}

// Permite ejecutarlo con: npm run sync
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  sync();
}
