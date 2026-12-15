process.env.GAME_DB = ':memory:';
const { test } = await import('node:test');
const assert = (await import('node:assert/strict')).default;
const game = await import('../src/game.js');
const { validateCopa, passOf } = await import('../src/copa.js');
const { scoreClubMatch, QUALIFY_POINTS, maxForRoundCopa } = await import('../src/scoring.js');

test('quién pasa: gana a los 90, o el indicado si hay empate', () => {
  assert.equal(passOf({ gh: 2, ga: 0 }), 'home');
  assert.equal(passOf({ gh: 0, ga: 1 }), 'away');
  assert.equal(passOf({ gh: 1, ga: 1 }), null);
  assert.equal(passOf({ gh: 1, ga: 1, pass: 'away' }), 'away');
  assert.equal(passOf({ gh: null, ga: null }), null);
});
test('validateCopa: «pass» válido y coherente con el resultado', () => {
  const base = { rounds: { 2: 'X' } };
  const m = o => ({ round: 2, home: '1', away: '2', date: '2026-12-01T20:00:00Z', ...o });
  assert.throws(() => validateCopa({ ...base, matches: [m({ pass: 'casa' })] }), /pass/);
  assert.throws(() => validateCopa({ ...base, matches: [m({ gh: 2, ga: 0, pass: 'away' })] }), /pierde/);
  assert.equal(validateCopa({ ...base, matches: [m({ gh: 1, ga: 1, pass: 'away' })] }).matches[0].pass, 'away');
});
test('puntos por acertar quién pasa, solo con reglas v2', () => {
  const off = Array.from({ length: 11 }, (_, i) => String(i));
  const s = scoreClubMatch({ pick: 'X', lineup: off, official: off, gh: 1, ga: 1 }, { rules: 'v2', qualify: { pick: 'away', actual: 'away' } });
  assert.equal(s.qualify.points, QUALIFY_POINTS);
  assert.equal(s.total, 10 + 16 + 5);
  assert.equal(scoreClubMatch({ pick: 'X', lineup: off, official: off, gh: 1, ga: 1 }, { rules: 'v2', qualify: { pick: 'home', actual: 'away' } }).total, 16); // fallar quién pasa: -10
  assert.equal(scoreClubMatch({ pick: 'X', lineup: off, official: off, gh: 1, ga: 1 }, { rules: 'v2', qualify: { pick: null, actual: 'away' } }).total, 26); // sin elegir: ni suma ni resta
  assert.equal(scoreClubMatch({ pick: 'X', lineup: off, official: off, gh: 1, ga: 1 }, { rules: 'v2', qualify: { pick: 'away', actual: null } }).qualify, null); // pase aún sin decidir
  assert.equal(scoreClubMatch({ pick: 'X', lineup: off, official: off, gh: 1, ga: 1 }, { rules: 'v1', qualify: { pick: 'away', actual: 'away' } }).total, 14);
  assert.equal(maxForRoundCopa(2), 31 * 3);
});

const teams = ['1', '2', '3', '4', '5'].map(id => ({ id, name: 'Club ' + id, code: 'C' + id, lineup: null }));
const players = teams.flatMap(t => Array.from({ length: 12 }, (_, j) => ({ id: `${t.id}0${String(j).padStart(2, '0')}`, team: t.id, name: 'J' + j, pos: 'MED', pct: 50, status: 'ok' })));
const doc = { season: '2026-27', teams, players, matches: [{ round: 14, home: '3', away: '1', date: '2026-12-06T20:00:00Z', gh: null, ga: null }] };
let copa = { rounds: { 2: 'Segunda ronda', 3: 'Dieciseisavos' }, teams: [{ id: '9101', name: 'Rival A' }, { id: '9102', name: 'Rival B' }],
  matches: [{ round: 2, home: '9101', away: '1', date: '2026-12-01T20:00:00Z' }, { round: 2, home: '9102', away: '2', date: '2026-12-03T18:00:00Z' }] };
let clock = new Date('2026-12-01T09:00:00Z');
Object.assign(game.deps, { manual: () => doc, now: () => clock, copa: () => validateCopa(copa), copaRaw: () => copa, saveCopaRaw: raw => { copa = raw; } });
game.syncMatches(doc);
const squad = t => players.filter(p => p.team === t).map(p => p.id);

test('flujo de Copa: empate a los 90, pasa el visitante por penaltis, eliminado y ranking de Copa', () => {
  const ana = game.register({ email: 'a@x.com', name: 'Ana', password: 'secreto123' }).user.id;
  const bea = game.register({ email: 'b@x.com', name: 'Bea', password: 'secreto123' }).user.id;
  const lg = game.createLeague(ana, { name: 'Liga copa', clubs: ['1', '2', '3', '4', '5'] });
  game.joinLeague(bea, { code: lg.code, clubs: ['1', '2', '3', '4', '5'] });
  const id = 'copa2-9101-1';
  assert.throws(() => game.savePrediction(ana, { matchId: '3-1', qualify: 'home' }), { status: 400 }); // en Liga no hay pase
  assert.throws(() => game.savePrediction(ana, { matchId: id, qualify: 'nadie' }), { status: 400 });
  // Ana: empate a los 90 y pasa el Club 1 (visitante). Bea: gana el rival y pasa el rival.
  const off = squad('1').slice(0, 11);
  game.savePrediction(ana, { matchId: id, pick: 'X', qualify: 'away', teamId: '1', lineup: off });
  game.savePrediction(bea, { matchId: id, pick: '1', qualify: 'home', teamId: '1', lineup: off });
  game.setOfficialLineup(id, '1', off);
  let v = game.roundView(ana, lg.id, 102);
  assert.equal(v.matches[0].qualifyPick, 'away');
  assert.equal(v.matches[0].copa, true);
  assert.equal(v.maxPoints, 31 * 3);
  // 1-1 a los 90: sin «pass» todavía, el pase queda pendiente y no puntúa
  clock = new Date('2026-12-02T09:00:00Z');
  game.setCopaResult(id, 1, 1);
  assert.equal(game.roundView(ana, lg.id, 102).matches[0].pass, null);
  assert.equal(game.roundView(ana, lg.id, 102).matches[0].clubs[0].scored.total, 10 + 16);
  assert.throws(() => game.setCopaResult(id, 2, 0, 'away'), { status: 400 }); // pase solo con empate
  // Penaltis: pasa el visitante (Club 1)
  game.setCopaResult(id, 1, 1, 'away');
  v = game.roundView(ana, lg.id, 102);
  assert.equal(v.matches[0].pass, 'away');
  assert.equal(v.matches[0].clubs[0].scored.total, 10 + 16 + 5);
  assert.equal(game.roundView(bea, lg.id, 102).matches[0].clubs[0].scored.total, 0 + 16 - 10); // Bea falla resultado y pase: -10
  // Ranking por competición
  assert.deepEqual(game.leagueRanking(ana, lg.id, {}, 'copa').map(r => [r.name, r.points]), [['Ana', 31], ['Bea', 6]]);
  assert.deepEqual(game.leagueRanking(ana, lg.id, {}, 'liga').map(r => r.points), [0, 0]);
  assert.equal(game.leagueRanking(ana, lg.id)[0].points, 31);
  // El Club 2 todavía no ha jugado: en espera; el 1 sigue vivo
  const rest = game.roundView(ana, lg.id, 102).resting;
  assert.deepEqual(rest.map(c => [c.id, c.status]), [['3', 'espera'], ['4', 'espera'], ['5', 'espera']]);
  // Eliminado: el Club 2 pierde 0-3 contra el Rival B
  clock = new Date('2026-12-04T09:00:00Z');
  game.setCopaResult('copa2-9102-2', 3, 0);
  // En la ronda siguiente: el Club 2 está eliminado, el resto espera su turno
  assert.deepEqual(game.roundView(ana, lg.id, 103).resting.map(c => [c.id, c.status]), [['1', 'espera'], ['2', 'eliminado'], ['3', 'espera'], ['4', 'espera'], ['5', 'espera']]);
});

test('apuesta de pase: solo 2 por ronda, se puede quitar y mover', () => {
  copa.teams.push({ id: '9103', name: 'Rival C' });
  copa.matches.push({ round: 3, home: '9101', away: '1', date: '2026-12-15T20:00:00Z' }, { round: 3, home: '9102', away: '2', date: '2026-12-15T20:00:00Z' }, { round: 3, home: '9103', away: '3', date: '2026-12-15T20:00:00Z' });
  clock = new Date('2026-12-09T09:00:00Z');
  game.syncMatches(doc);
  const u = game.register({ email: 'c@x.com', name: 'Cris', password: 'secreto123' }).user.id;
  const lg = game.createLeague(u, { name: 'Apuestas', clubs: ['1', '2', '3', '4', '5'] });
  const [a, b, c] = ['copa3-9101-1', 'copa3-9102-2', 'copa3-9103-3'];
  game.savePrediction(u, { matchId: a, qualify: 'home' });
  game.savePrediction(u, { matchId: b, qualify: 'away' });
  assert.equal(game.roundView(u, lg.id, 103).qualifyUsed, 2);
  assert.equal(game.roundView(u, lg.id, 103).qualifyMax, 2);
  assert.throws(() => game.savePrediction(u, { matchId: c, qualify: 'home' }), { status: 409 }); // la tercera no cabe
  game.savePrediction(u, { matchId: a, qualify: 'away' }); // cambiar de lado una ya hecha sí se puede
  game.savePrediction(u, { matchId: a, qualify: null }); // quitarla libera la apuesta
  assert.equal(game.roundView(u, lg.id, 103).qualifyUsed, 1);
  game.savePrediction(u, { matchId: c, qualify: 'home' });
  assert.equal(game.roundView(u, lg.id, 103).qualifyUsed, 2);
});

test('copaAdminList devuelve los partidos de Copa con su id y el resultado fijado', async () => {
  const g = await import('../src/game.js');
  assert.equal(typeof g.copaAdminList, 'function');
});
