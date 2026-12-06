process.env.CLOSE_LEAD_MIN = '0'; // estos tests miden el cierre «al empezar»; el margen de 2 h se prueba en cierre-2h.test.js
process.env.GAME_DB = ':memory:';
const { test } = await import('node:test');
const assert = (await import('node:assert/strict')).default;
const game = await import('../src/game.js');

const teams = Array.from({ length: 8 }, (_, i) => ({ id: String(i + 1), name: 'Club ' + (i + 1), lineup: null }));
const players = teams.flatMap(t => Array.from({ length: 12 }, (_, j) => ({ id: `${t.id}0${String(j).padStart(2, '0')}`, team: t.id, name: 'J' + j, pos: 'MED', pct: 50 - j, status: 'ok' })));
const squad = t => players.filter(p => p.team === t).map(p => p.id).slice(0, 11);
const doc = { season: '2026-27', teams, players, matches: [
  { round: 1, home: '1', away: '2', date: '2026-08-15T17:00:00.000Z', gh: null, ga: null },
  { round: 1, home: '3', away: '4', date: '2026-08-16T19:00:00.000Z', gh: null, ga: null },
  { round: 1, home: '7', away: '8', date: '2026-08-16T21:00:00.000Z', gh: null, ga: null }
] };
let clock = new Date('2026-08-10T10:00:00Z');
game.deps.manual = () => doc; game.deps.now = () => clock;
game.syncMatches(doc);

test('los equipos se cierran cuando empieza el primer partido de la jornada', () => {
  const u = game.register({ email: 'a@x.com', name: 'Ana', password: 'secreto123' }).user.id;
  const lg = game.createLeague(u, { name: 'Liga uno', clubs: ['1', '2', '3', '4', '5'] });
  let v = game.roundView(u, lg.id, 1);
  assert.equal(v.close.at, '2026-08-15T17:00:00.000Z');
  assert.equal(v.close.closed, false); assert.equal(v.close.total, 4); assert.equal(v.close.done, 0);
  game.savePrediction(u, { matchId: '1-2', pick: '1' });
  game.savePrediction(u, { matchId: '1-2', teamId: '1', lineup: squad('1') });
  v = game.roundView(u, lg.id, 1);
  assert.equal(v.close.done, 1);

  clock = new Date('2026-08-15T17:30:00Z'); // el primero ha empezado; el del domingo aún no
  v = game.roundView(u, lg.id, 1);
  assert.equal(v.close.closed, true);
  assert.equal(v.matches.find(m => m.matchId === '3-4').locked, true);
  assert.throws(() => game.savePrediction(u, { matchId: '3-4', pick: 'X' }), { status: 423, message: /equipos están cerrados/ });
  assert.throws(() => game.buyBoost(u, lg.id, { matchId: '3-4', teamId: '3', kind: 'shield' }), { status: 423 });
  assert.throws(() => game.setCaptain(u, lg.id, 1, '3'), { status: 423 });

  process.env.CIERRE_POR_PARTIDO = '1'; // cierre antiguo: cada partido al empezar
  assert.equal(game.roundView(u, lg.id, 1).matches.find(m => m.matchId === '3-4').locked, false);
  game.savePrediction(u, { matchId: '3-4', pick: 'X' });
  delete process.env.CIERRE_POR_PARTIDO;
});

test('en Liga cierra la jornada para todos a la vez, aunque sus clubes jueguen más tarde', () => {
  clock = new Date('2026-08-10T10:00:00Z');
  const u = game.register({ email: 'b@x.com', name: 'Beto', password: 'secreto123' }).user.id;
  const lg = game.createLeague(u, { name: 'Liga dos', clubs: ['3', '4', '5', '6', '7'] }); // ninguno juega el sábado
  assert.equal(game.roundView(u, lg.id, 1).close.at, '2026-08-15T17:00:00.000Z'); // cierra con el primer partido de la jornada
  clock = new Date('2026-08-15T17:01:00Z');
  assert.equal(game.roundView(u, lg.id, 1).close.closed, true);
  assert.throws(() => game.savePrediction(u, { matchId: '7-8', pick: '1' }), { status: 423, message: /equipos están cerrados/ });
});
