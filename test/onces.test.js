process.env.GAME_DB = ':memory:';
const { test } = await import('node:test');
const assert = (await import('node:assert/strict')).default;
const game = await import('../src/game.js');

const teams = Array.from({ length: 6 }, (_, i) => ({ id: String(i + 1), name: 'Club ' + (i + 1), lineup: null }));
const players = teams.flatMap(t => Array.from({ length: 12 }, (_, j) => ({ id: `${t.id}0${String(j).padStart(2, '0')}`, team: t.id, name: 'J' + j, pos: 'MED', pct: 50 - j, status: 'ok' })));
const squad = t => players.filter(p => p.team === t).map(p => p.id).slice(0, 11);
const doc = { season: '2026-27', teams, players, matches: [
  { round: 1, home: '1', away: '2', date: '2026-08-15T17:00:00.000Z', gh: null, ga: null },
  { round: 1, home: '3', away: '4', date: '2026-08-16T19:00:00.000Z', gh: null, ga: null }
] };
let clock = new Date('2026-08-10T10:00:00Z');
game.deps.manual = () => doc; game.deps.now = () => clock;
game.syncMatches(doc);

test('los onces de los demás solo se ven cuando la jornada se ha cerrado', () => {
  const a = game.register({ email: 'a@x.com', name: 'Ana', password: 'secreto123' }).user.id;
  const lg = game.createLeague(a, { name: 'Liga', clubs: ['1', '2', '3', '4', '5'] });
  const b = game.register({ email: 'b@x.com', name: 'Beto', password: 'secreto123' }).user.id;
  game.joinLeague(b, { code: lg.code, clubs: ['1', '2', '3', '4', '6'] });
  game.savePrediction(b, { matchId: '1-2', pick: '2' });
  game.savePrediction(b, { matchId: '1-2', teamId: '1', lineup: squad('1') });
  game.setCaptain(b, lg.id, 1, '1');

  let d = game.leagueRoundPicks(a, lg.id, 1); // abierta: no se ve nada de Beto
  const beto = () => d.members.find(m => m.name === 'Beto');
  assert.equal(d.members[0].userId, a);
  assert.ok(beto().matches.every(m => m.hidden && m.pick === undefined && !m.clubs.some(c => c.lineup)));
  assert.equal(JSON.stringify(d).includes(squad('1')[0]), false);
  assert.equal(beto().captain, null); // el capitán no se filtra antes de empezar
  assert.equal(beto().captainHidden, true);

  clock = new Date('2026-08-15T17:30:00Z'); // empieza la jornada: todo cerrado
  d = game.leagueRoundPicks(a, lg.id, 1);
  const m = beto().matches.find(x => x.matchId === '1-2');
  assert.equal(m.hidden, undefined);
  assert.equal(m.pick, '2');
  assert.deepEqual(m.clubs.find(c => c.teamId === '1').lineup, squad('1'));
  assert.equal(d.hidden, 0);
  assert.equal(beto().captain, '1'); // ya empezó: se ve
  assert.equal(beto().captainHidden, false);

  const x = game.register({ email: 'x@x.com', name: 'Extra', password: 'secreto123' }).user.id;
  assert.throws(() => game.leagueRoundPicks(x, lg.id, 1), { status: 403 });
});
