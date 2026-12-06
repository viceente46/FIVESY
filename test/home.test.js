process.env.CLOSE_LEAD_MIN = '0'; // estos tests miden el cierre «al empezar»; el margen de 2 h se prueba en cierre-2h.test.js
process.env.GAME_DB = ':memory:';
const { test } = await import('node:test');
const assert = (await import('node:assert/strict')).default;
const game = await import('../src/game.js');

const teams = Array.from({ length: 6 }, (_, i) => ({ id: String(i + 1), name: 'Club ' + (i + 1), lineup: null }));
const players = teams.flatMap(t => Array.from({ length: 12 }, (_, j) => ({ id: `${t.id}0${String(j).padStart(2, '0')}`, team: t.id, name: 'J' + j, pos: 'MED', pct: 50 - j, status: t.id === '1' && j === 3 ? 'duda' : 'ok' })));
const squad = t => players.filter(p => p.team === t).map(p => p.id).slice(0, 11);
const doc = { season: '2026-27', teams, players, matches: [
  { round: 1, home: '1', away: '2', date: '2026-08-15T17:00:00.000Z', gh: null, ga: null },
  { round: 1, home: '3', away: '4', date: '2026-08-16T19:00:00.000Z', gh: null, ga: null }
] };
let clock = new Date('2026-08-14T10:00:00Z');
game.deps.manual = () => doc; game.deps.now = () => clock;
game.syncMatches(doc);

test('el panel de inicio junta jornada, ranking, alertas y partidos próximos', () => {
  assert.deepEqual(game.homeView(999).leagues, []);
  const a = game.register({ email: 'a@x.com', name: 'Ana', password: 'secreto123' }).user.id;
  const lg = game.createLeague(a, { name: 'Liga', clubs: ['1', '2', '3', '4', '5'] });
  game.savePrediction(a, { matchId: '1-2', pick: '1' });
  game.savePrediction(a, { matchId: '1-2', teamId: '1', lineup: squad('1') }); // incluye un jugador en duda
  const h = game.homeView(a, lg.id);
  assert.equal(h.league.id, lg.id); assert.equal(h.round, 1);
  assert.equal(h.clubs.length, 4);
  const c1 = h.clubs.find(c => c.teamId === '1');
  assert.equal(c1.ready, true); assert.equal(c1.rival.id, '2');
  assert.equal(h.clubs.find(c => c.teamId === '3').ready, false);
  assert.deepEqual(h.alerts.map(x => x.status), ['duda']);
  assert.equal(h.ranking[0].userId, a); assert.equal(h.me.pos, 1);
  assert.ok(h.today.some(m => m.matchId === '1-2' && m.mine)); // mañana juega uno de sus clubes
  assert.equal(game.meta().ligaClose.at, '2026-08-15T17:00:00.000Z');

  clock = new Date('2026-08-15T18:00:00Z'); // cerrado: ya no hay alertas que accionar en el cliente, pero los datos siguen
  assert.equal(game.homeView(a, lg.id).close.closed, true);
});

test('avatar: escudo de un club o volver a la inicial; no admite clubes inventados', () => {
  const u = game.register({ email: 'av@x.com', name: 'Avi', password: 'secreto123' });
  assert.equal(u.user.avatar, null);
  assert.deepEqual(game.setAvatar(u.user.id, '1'), { ok: true, avatar: '1' });
  assert.equal(game.userFromToken(u.token).avatar, '1');
  assert.throws(() => game.setAvatar(u.user.id, '999'), { status: 400 });
  assert.equal(game.setAvatar(u.user.id, '').avatar, null);
});
