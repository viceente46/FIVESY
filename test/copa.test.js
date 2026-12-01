process.env.GAME_DB = ':memory:';
const { test } = await import('node:test');
const assert = (await import('node:assert/strict')).default;
const game = await import('../src/game.js');
const { validateCopa } = await import('../src/copa.js');

// Cinco clubes de la liga de juguete: 1 = Betis, 2 = Sevilla, 3 = Madrid, 4 = Barça, 5 = Atleti
const teams = ['1', '2', '3', '4', '5'].map(id => ({ id, name: 'Club ' + id, code: 'C' + id, lineup: null }));
const players = teams.flatMap(t => Array.from({ length: 15 }, (_, j) => ({ id: `${t.id}0${String(j).padStart(2, '0')}`, team: t.id, name: 'J' + j, pos: 'MED', pct: 50 - j, status: 'ok' })));
const squad = t => players.filter(p => p.team === t).map(p => p.id);
const doc = { season: '2026-27', teams, players, matches: [{ round: 14, home: '3', away: '4', date: '2026-12-06T20:00:00Z', gh: null, ga: null }] };

const copaDoc = {
  rounds: { 2: 'Segunda ronda', 3: 'Dieciseisavos' },
  teams: [{ id: '9101', name: 'CE Extremadura' }, { id: '9102', name: 'CD Atlético Paso' }],
  matches: [
    { round: 2, home: '9101', away: '1', date: '2026-12-01T20:00:00Z' },
    { round: 2, home: '9102', away: '2', date: '2026-12-03T18:00:00Z' },
    { round: 3, home: '3', away: '4', date: '2026-12-16T20:00:00Z' } // mismo cruce que en Liga: no debe chocar
  ]
};
let clock = new Date('2026-12-01T09:00:00Z');
game.deps.manual = () => doc;
game.deps.copa = () => validateCopa(copaDoc);
game.deps.now = () => clock;
game.syncMatches(doc);

test('validateCopa rechaza datos mal puestos', () => {
  assert.throws(() => validateCopa({ rounds: { 2: 'X' }, matches: [{ round: 3, home: '1', away: '2', date: '2026-12-01T20:00:00Z' }] }), /no tiene nombre/);
  assert.throws(() => validateCopa({ rounds: { 2: 'X' }, matches: [{ round: 2, home: '1', away: '2', date: 'mañana' }] }), /fecha/);
  assert.throws(() => validateCopa({ rounds: { 2: 'X' }, matches: [{ round: 2, home: '1', away: '1', date: '2026-12-01T20:00:00Z' }] }), /distintos/);
});

test('meta separa Liga y Copa y abre la competición del próximo partido', () => {
  const m = game.meta();
  assert.deepEqual(m.rounds, [14]);
  assert.deepEqual(m.copa.rounds.map(r => [r.round, r.label]), [[102, 'Segunda ronda'], [103, 'Dieciseisavos']]);
  assert.equal(m.copa.currentRound, 102);
  assert.equal(m.currentComp, 'copa');
  assert.ok(m.extraTeams.some(t => t.name === 'CE Extremadura'));
  assert.ok(!m.teams.some(t => t.id === '9101')); // los rivales no se pueden elegir como club
});

test('la ronda de Copa solo trae los clubes que juegan y avisa de los que descansan', () => {
  const ana = game.register({ email: 'ana@x.com', name: 'Ana', password: 'secreto123' }).user.id;
  const lg = game.createLeague(ana, { name: 'Copa', clubs: ['1', '2', '3', '4', '5'] });
  const r = game.roundView(ana, lg.id, 102);
  assert.equal(r.clubsPlaying, 2);
  assert.deepEqual(r.resting.map(c => c.id), ['3', '4', '5']);
  assert.equal(r.matches.length, 2);
  assert.equal(r.matches[0].away.name, 'Club 1');
  assert.equal(r.matches[0].home.name, 'CE Extremadura');
  // En la Liga esos clubes sí juegan y no se mezcla
  assert.equal(game.roundView(ana, lg.id, 14).matches.length, 1);
  // Dieciseisavos: Madrid-Barça en Copa es otro partido que Madrid-Barça en Liga
  assert.equal(game.roundView(ana, lg.id, 103).matches[0].matchId, 'copa3-3-4');
});

test('predicción, once oficial y puntos en un partido de Copa', () => {
  const ana = game.login({ email: 'ana@x.com', password: 'secreto123' }).user.id;
  const lg = game.myLeagues(ana)[0];
  const off = squad('1').slice(0, 11);
  game.savePrediction(ana, { matchId: 'copa2-9101-1', pick: '2', teamId: '1', lineup: off });
  game.setOfficialLineup('copa2-9101-1', '1', off);
  clock = new Date('2026-12-02T09:00:00Z');
  game.deps.copa = () => validateCopa({ ...copaDoc, matches: [{ ...copaDoc.matches[0], gh: 0, ga: 2 }, ...copaDoc.matches.slice(1)] });
  game.syncMatches(doc);
  const r = game.roundView(ana, lg.id, 102).matches[0];
  assert.equal(r.actual, '2');
  assert.equal(r.clubs[0].scored.total, 10 + 11 + 5); // resultado + 11 titulares + bonus de los 11
});
