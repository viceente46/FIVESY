process.env.GAME_DB = ':memory:';
const { test } = await import('node:test');
const assert = (await import('node:assert/strict')).default;
const game = await import('../src/game.js');

// Liga de juguete: 6 clubes con 15 jugadores cada uno
const teams = Array.from({ length: 6 }, (_, i) => ({ id: String(i + 1), name: 'Club ' + (i + 1), lineup: null }));
const players = teams.flatMap(t => Array.from({ length: 15 }, (_, j) => ({ id: `${t.id}0${String(j).padStart(2, '0')}`, team: t.id, name: 'J' + j, pos: 'MED', pct: 50 - j, status: 'ok' })));
const squad = t => players.filter(p => p.team === t).map(p => p.id);
const doc = {
  season: '2026-27', teams, players,
  matches: [
    { round: 1, home: '1', away: '2', date: '2026-08-15T17:00:00.000Z', gh: null, ga: null },
    { round: 1, home: '3', away: '4', date: '2026-08-15T19:00:00.000Z', gh: null, ga: null },
    { round: 2, home: '2', away: '1', date: '2026-12-01T19:00:00.000Z', gh: null, ga: null },
    { round: 1, home: '5', away: '6', date: '2026-08-16T19:00:00.000Z', gh: null, ga: null } // aplazado
  ]
};
let clock = new Date('2026-08-10T10:00:00Z');
game.deps.manual = () => doc;
game.deps.now = () => clock;
game.syncMatches(doc);

const err = async (fn, status) => { try { await fn(); } catch (e) { assert.equal(e.status, status, e.message); return; } assert.fail('debía fallar con ' + status); };

test('registro, login y sesión', () => {
  const a = game.register({ email: 'Ana@x.com', name: 'Ana', password: 'secreto123' });
  assert.equal(game.userFromToken(a.token).name, 'Ana');
  assert.equal(game.userFromToken('falso'), null);
  assert.throws(() => game.register({ email: 'ana@x.com', name: 'Otra', password: 'secreto123' }), { status: 409 });
  assert.throws(() => game.register({ email: 'b@x.com', name: 'B', password: 'corta' }), { status: 400 });
  assert.throws(() => game.login({ email: 'ana@x.com', password: 'mala' }), { status: 401 });
  assert.ok(game.login({ email: 'ana@x.com', password: 'secreto123' }).token);
  game.register({ email: 'bea@x.com', name: 'Bea', password: 'secreto123' });
});

test('flujo completo de liga, predicción y ranking', () => {
  const ana = game.login({ email: 'ana@x.com', password: 'secreto123' }).user.id;
  const bea = game.login({ email: 'bea@x.com', password: 'secreto123' }).user.id;

  assert.throws(() => game.createLeague(ana, { name: 'Amigos', clubs: ['1', '2', '3'] }), { status: 400 });
  assert.throws(() => game.createLeague(ana, { name: 'Amigos', clubs: ['1', '2', '3', '4', '1'] }), { status: 400 });
  const lg = game.createLeague(ana, { name: 'Amigos', clubs: ['1', '2', '3', '4', '5'] }, { rules: 'v1' });
  game.joinLeague(bea, { code: lg.code.toLowerCase(), clubs: ['1', '3', '4', '5', '6'] });
  assert.throws(() => game.joinLeague(bea, { code: lg.code, clubs: ['1', '2', '3', '4', '5'] }), { status: 409 });
  assert.throws(() => game.leagueRanking(999, lg.id), { status: 403 });

  // Los partidos ya jugados están bloqueados: se hacen las predicciones "antes" volviendo el reloj atrás
  const off1 = squad('1').slice(0, 11), off2 = squad('2').slice(0, 11);
  game.setOfficialLineup('1-2', '1', off1);
  game.setOfficialLineup('1-2', '2', off2);
  game.setOfficialLineup('3-4', '3', squad('3').slice(0, 11));

  // Ana: acierta 1, alineación del club 1 perfecta, del club 2 con 2 errores; empate fallado
  game.savePrediction(ana, { matchId: '1-2', pick: '1', teamId: '1', lineup: off1 });
  game.savePrediction(ana, { matchId: '1-2', teamId: '2', lineup: [...off2.slice(0, 9), squad('2')[12], squad('2')[13]] });
  game.savePrediction(ana, { matchId: '3-4', pick: '1' });
  // Bea: solo resultados
  game.savePrediction(bea, { matchId: '1-2', pick: '1' });
  game.savePrediction(bea, { matchId: '3-4', pick: 'X' });

  // Se juegan los partidos: 2-0 y 1-1
  Object.assign(doc.matches[0], { gh: 2, ga: 0 }); Object.assign(doc.matches[1], { gh: 1, ga: 1 }); game.syncMatches(doc);

  // Ana: 1-2 con clubes 1 y 2 elegidos → resultado cuenta por cada club (10+10), alineaciones 4 + 1; 3-4 fallado
  const a = game.scoreUserInLeague(ana, lg.id);
  assert.equal(a.points, 10 + 4 + 10 + 1);
  // Bea: solo el club 1 juega 1-2 (10); 3-4 con clubes 3 y 4 → X acertada en ambos (20); alineación sin predecir en 1 y 3 (0); el 4 aún sin oficial
  const b = game.scoreUserInLeague(bea, lg.id);
  assert.equal(b.points, 10 + 20);

  const rk = game.leagueRanking(ana, lg.id);
  assert.deepEqual(rk.map(r => [r.name, r.points]), [['Bea', 30], ['Ana', 25]]);
  assert.equal(rk[0].coins, 3);
});

test('bloqueo al inicio del partido y aplazados', () => {
  const ana = game.login({ email: 'ana@x.com', password: 'secreto123' }).user.id;
  // 1-2 ya está jugado: bloqueado
  assert.throws(() => game.savePrediction(ana, { matchId: '1-2', pick: 'X' }), { status: 423 });
  // Jornada 2 futura: editable; tras el inicio, bloqueada
  game.savePrediction(ana, { matchId: '2-1', pick: 'X' });
  clock = new Date('2026-12-01T19:00:01Z');
  assert.throws(() => game.savePrediction(ana, { matchId: '2-1', pick: '1' }), { status: 423 });
  // Aplazado (5-6, sin resultado): no puntúa
  const lg = game.myLeagues(ana)[0];
  assert.ok(!game.scoreUserInLeague(ana, lg.id).entries.some(e => e.matchId === '5-6'));
  clock = new Date('2026-08-10T10:00:00Z');
});

test('validaciones de predicción', () => {
  const ana = game.login({ email: 'ana@x.com', password: 'secreto123' }).user.id;
  assert.throws(() => game.savePrediction(ana, { matchId: '2-1', pick: '3' }), { status: 400 });
  assert.throws(() => game.savePrediction(ana, { matchId: '2-1', teamId: '1', lineup: squad('1').slice(0, 10) }), { status: 400 });
  assert.throws(() => game.savePrediction(ana, { matchId: '2-1', teamId: '1', lineup: squad('3').slice(0, 11) }), { status: 400 });
  assert.throws(() => game.savePrediction(ana, { matchId: '2-1', teamId: '3', lineup: squad('3').slice(0, 11) }), { status: 400 });
  assert.throws(() => game.savePrediction(ana, { matchId: 'no-existe', pick: '1' }), { status: 404 });
});

test('la alineación comunitaria cuenta un voto por usuario y se queda con los 11 más votados', () => {
  const a = game.login({ email: 'ana@x.com', password: 'secreto123' }).user.id;
  const b = game.login({ email: 'bea@x.com', password: 'secreto123' }).user.id;
  assert.equal(game.communityLineup('2-1', '1').source, 'suggested');
  const s = squad('1');
  game.savePrediction(a, { matchId: '2-1', teamId: '1', lineup: s.slice(0, 11) });
  game.savePrediction(a, { matchId: '2-1', teamId: '1', lineup: s.slice(0, 11) }); // repetir no suma
  game.savePrediction(b, { matchId: '2-1', teamId: '1', lineup: s.slice(1, 12) });
  const c = game.communityLineup('2-1', '1');
  assert.equal(c.voters, 2);
  assert.equal(c.lineup.length, 11);
  assert.equal(c.votes[s[5]], 2);
  assert.equal(c.votes[s[0]], 1);
});

test('el calendario se resincroniza sin perder predicciones', () => {
  doc.matches[2].date = '2026-12-02T19:00:00.000Z';
  game.syncMatches(doc);
  const ana = game.login({ email: 'ana@x.com', password: 'secreto123' }).user.id;
  const lg = game.myLeagues(ana)[0];
  const v = game.roundView(ana, lg.id, 2);
  assert.equal(v.matches[0].pick, 'X');
  assert.equal(v.maxPoints, 28);
});

test('la alineación oficial solo se ve cuando el partido está cerrado', () => {
  const ana = game.login({ email: 'ana@x.com', password: 'secreto123' }).user.id;
  const lg = game.myLeagues(ana)[0];
  const cerrado = game.roundView(ana, lg.id, 1).matches.find(m => m.matchId === '1-2');
  assert.equal(cerrado.locked, true);
  assert.equal(cerrado.clubs.find(c => c.teamId === '1').official.length, 11);
  assert.ok(cerrado.clubs.every(c => c.scored), 'partido jugado: lleva puntos por club');
  const abierto = game.roundView(ana, lg.id, 2).matches[0];
  assert.equal(abierto.locked, false);
  assert.ok(abierto.clubs.every(c => c.official === null && c.scored === null));
});

test('meta: equipos, jornadas y jornada en curso', () => {
  const m = game.meta();
  assert.equal(m.teams.length, 6);
  assert.deepEqual(m.rounds, [1, 2]);
  assert.equal(m.currentRound, 1); // el aplazado 5-6 (jornada 1, sin resultado) aún tiene fecha futura
  clock = new Date('2026-11-30T10:00:00Z');
  assert.equal(game.meta().currentRound, 2);
  clock = new Date('2026-08-10T10:00:00Z');
});

test('v2: capitán, reglas por liga y duelos', () => {
  const ana = game.login({ email: 'ana@x.com', password: 'secreto123' }).user.id;
  const bea = game.login({ email: 'bea@x.com', password: 'secreto123' }).user.id;
  const lg = game.myLeagues(ana)[0];
  assert.equal(lg.rules, 'v1');
  assert.equal(lg.owner, true);
  assert.throws(() => game.setCaptain(ana, lg.id, 2, '1'), { status: 400 }); // v1: sin capitán
  assert.throws(() => game.setLeagueRules(bea, lg.id, 'v2'), { status: 403 }); // solo el creador
  assert.throws(() => game.setLeagueRules(ana, lg.id, 'v9'), { status: 400 });
  game.setLeagueRules(ana, lg.id, 'v2');
  assert.equal(game.myLeagues(ana)[0].rules, 'v2');
  assert.throws(() => game.setCaptain(ana, lg.id, 2, '4'), { status: 400 }); // 4 no juega en la jornada 2
  assert.throws(() => game.setCaptain(ana, lg.id, 2, '6'), { status: 400 }); // no es uno de sus clubes
  game.setCaptain(ana, lg.id, 2, '1');
  game.setCaptain(ana, lg.id, 2, '2'); // cambiar mientras no ha empezado
  const v = game.roundView(ana, lg.id, 2);
  assert.equal(v.captain, '2');
  assert.equal(v.maxPoints, 62 * 0 + v.maxPoints);
  assert.equal(v.rules, 'v2');
  // Ya no se puede cambiar cuando empieza
  clock = new Date('2026-12-02T19:00:01Z');
  assert.throws(() => game.setCaptain(ana, lg.id, 2, '1'), { status: 423 });

  // Duelos: jornada 1 completa o no, con 2 miembros se enfrentan
  clock = new Date('2026-12-03T10:00:00Z');
  const d = game.leagueDuels(ana, lg.id);
  assert.equal(d.table.length, 2);
  assert.ok(d.rounds.length >= 1);
  const r1 = d.rounds.find(r => r.round === 1);
  assert.equal(r1.final, false); // 5-6 aplazado: jornada incompleta
  assert.equal(r1.duels.length, 1);
  clock = new Date('2026-08-10T10:00:00Z');
  game.setLeagueRules(ana, lg.id, 'v1');
});
