process.env.GAME_DB = ':memory:';
const { test } = await import('node:test');
const assert = (await import('node:assert/strict')).default;
const game = await import('../src/game.js');

const teams = Array.from({ length: 6 }, (_, i) => ({ id: String(i + 1), name: 'Club ' + (i + 1), lineup: null }));
const players = teams.flatMap(t => Array.from({ length: 12 }, (_, j) => ({ id: `${t.id}0${String(j).padStart(2, '0')}`, team: t.id, name: 'J' + j, pos: 'MED', pct: 50 - j, status: 'ok' })));
const doc = { season: '2026-27', teams, players, matches: [
  { round: 1, home: '1', away: '2', date: '2026-08-15T17:00:00.000Z', gh: null, ga: null },
  { round: 1, home: '3', away: '4', date: '2026-08-16T19:00:00.000Z', gh: null, ga: null }
] };
let clock = new Date('2026-08-10T10:00:00Z');
game.deps.manual = () => doc; game.deps.now = () => clock;
game.syncMatches(doc);

test('la jornada de Liga se cierra 2 horas antes del primer partido', () => {
  const u = game.register({ email: 'a@x.com', name: 'Ana', password: 'secreto123' }).user.id;
  assert.equal(game.closeAt(u, 1), '2026-08-15T15:00:00.000Z');
  clock = new Date('2026-08-15T14:59:00Z'); game.savePrediction(u, { matchId: '1-2', pick: '1' });
  clock = new Date('2026-08-15T15:00:00Z');
  assert.throws(() => game.savePrediction(u, { matchId: '1-2', pick: 'X' }), { status: 423, message: /2 horas antes/ });
  assert.throws(() => game.savePrediction(u, { matchId: '3-4', pick: 'X' }), { status: 423 });
});
test('CLOSE_LEAD_MIN cambia el margen', () => {
  process.env.CLOSE_LEAD_MIN = '60'; assert.equal(game.closeAt(1, 1), '2026-08-15T16:00:00.000Z'); delete process.env.CLOSE_LEAD_MIN;
});
