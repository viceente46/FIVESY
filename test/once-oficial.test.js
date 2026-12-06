process.env.GAME_DB = ':memory:';
const { test } = await import('node:test');
const assert = (await import('node:assert/strict')).default;
const game = await import('../src/game.js');

const teams = Array.from({ length: 6 }, (_, i) => ({ id: String(i + 1), name: 'Club ' + (i + 1), lineup: null }));
const players = teams.flatMap(t => Array.from({ length: 14 }, (_, j) => ({ id: `${t.id}0${String(j).padStart(2, '0')}`, team: t.id, name: 'J' + j, pos: 'MED', pct: 50 - j, status: 'ok' })));
const ids = (t, a, b) => players.filter(p => p.team === t).map(p => p.id).slice(a, b);
const doc = { season: '2026-27', teams, players, matches: [
  { round: 1, home: '1', away: '2', date: '2026-08-15T17:00:00.000Z', gh: null, ga: null },
  { round: 1, home: '3', away: '4', date: '2026-08-16T19:00:00.000Z', gh: null, ga: null }
] };
let clock = new Date('2026-08-10T10:00:00Z');
game.deps.manual = () => doc; game.deps.now = () => clock;
game.syncMatches(doc);

test('el once oficial se ve en cuanto tus equipos están cerrados, con aciertos y puntos', () => {
  const u = game.register({ email: 'o@x.com', name: 'Olga', password: 'secreto123' }).user.id;
  const lg = game.createLeague(u, { name: 'Liga once', clubs: ['1', '2', '3', '4', '5'] });
  game.savePrediction(u, { matchId: '1-2', pick: '1' });
  game.savePrediction(u, { matchId: '1-2', teamId: '1', lineup: ids('1', 0, 11) });
  game.setOfficialLineup('1-2', '1', [...ids('1', 0, 10), ids('1', 11, 12)[0]]); // acierto 10 de 11
  const club = () => game.roundView(u, lg.id, 1).matches.find(m => m.matchId === '1-2').clubs.find(c => c.teamId === '1');

  clock = new Date('2026-08-15T14:00:00Z'); // abierto (cierra a las 15:00): nada de once oficial
  assert.equal(club().official, null); assert.equal(club().lineupLive, null);

  clock = new Date('2026-08-15T15:30:00Z'); // cerrado, el partido aún no ha empezado
  assert.equal(club().official.length, 11);
  assert.equal(club().lineupLive.hits, 10);
  assert.ok(club().lineupLive.points > 0);
  assert.equal(club().scored, null); // sin resultado todavía
});
