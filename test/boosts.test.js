process.env.GAME_DB = ':memory:';
const { test } = await import('node:test');
const assert = (await import('node:assert/strict')).default;
const game = await import('../src/game.js');
const { db } = await import('../src/db.js');
const { scoreClubMatch, BOOSTS } = await import('../src/scoring.js');

const teams = Array.from({ length: 6 }, (_, i) => ({ id: String(i + 1), name: 'Club ' + (i + 1), lineup: null }));
const players = teams.flatMap(t => Array.from({ length: 15 }, (_, j) => ({ id: `${t.id}0${String(j).padStart(2, '0')}`, team: t.id, name: 'J' + j, pos: 'MED', pct: 50 - j, status: 'ok' })));
const squad = t => players.filter(p => p.team === t).map(p => p.id);
const doc = {
  season: '2026-27', teams, players,
  matches: [
    { round: 1, home: '1', away: '2', date: '2026-08-15T17:00:00.000Z', gh: null, ga: null },
    { round: 1, home: '3', away: '4', date: '2026-08-15T19:00:00.000Z', gh: null, ga: null },
    { round: 2, home: '2', away: '1', date: '2026-08-22T19:00:00.000Z', gh: null, ga: null }
  ]
};
let clock = new Date('2026-08-10T10:00:00Z');
// Crédito de prueba: una compra con coste negativo suma saldo (las ligas empiezan en 0 Fives)
const fund = (lg, user, coins) => db.prepare('INSERT INTO boosts (league_id, user_id, match_id, team_id, kind, cost, created_at) VALUES (?,?,?,?,?,?,?)').run(lg, user, 'credito', 'credito', 'credito', -coins, 'x');
game.deps.manual = () => doc;
game.deps.now = () => clock;
game.syncMatches(doc);

test('puntuación: escudo y turbo', () => {
  const off = squad('1').slice(0, 11);
  const base = { pick: '2', lineup: off, official: off, gh: 2, ga: 0 }; // 1/X/2 fallado, once perfecto (16)
  assert.equal(scoreClubMatch(base, { rules: 'v2' }).total, 16);
  assert.equal(scoreClubMatch(base, { rules: 'v2', boosts: ['shield'] }).total, 16 + BOOSTS.shield.consolation);
  assert.equal(scoreClubMatch({ ...base, pick: '1' }, { rules: 'v2', boosts: ['shield'] }).shield, 0); // acertado: el escudo no se usa
  assert.equal(scoreClubMatch({ ...base, pick: null }, { rules: 'v2', boosts: ['shield'] }).shield, 0); // sin predicción no hay escudo
  const good = { ...base, pick: '1' }; // 10 + 16 = 26
  assert.equal(scoreClubMatch(good, { rules: 'v2', boosts: ['turbo'] }).total, 26 + 13);
  assert.equal(scoreClubMatch(good, { rules: 'v2', captain: true, boosts: ['turbo'] }).total, 52 + 26); // el turbo suma sobre el doble
  assert.equal(scoreClubMatch({ pick: '2', lineup: null, official: null, gh: 2, ga: 0 }, { rules: 'v2', boosts: ['turbo'] }).turbo, 0); // sin puntos no hay turbo
  assert.equal(scoreClubMatch(good, { rules: 'v1', boosts: ['turbo', 'shield'] }).total, 14); // v1: sin potenciadores
});

test('comprar, devolver y límites', () => {
  const ana = game.register({ email: 'ana@x.com', name: 'Ana', password: 'secreto123' }).user.id;
  const lg = game.createLeague(ana, { name: 'Amigos', clubs: ['1', '2', '3', '4', '5'] }); // v2 por defecto
  assert.equal(game.wallet(ana, lg.id).balance, 0); // una liga nueva empieza en 0 Fives
  assert.throws(() => game.buyBoost(ana, lg.id, { matchId: '1-2', teamId: '1', kind: 'shield' }), { status: 402 });
  fund(lg.id, ana, 10);
  const buy = (kind, matchId = '1-2', teamId = '1') => game.buyBoost(ana, lg.id, { matchId, teamId, kind });

  const sc = BOOSTS.shield.cost;
  assert.equal(buy('shield').wallet.balance, 10 - sc);
  assert.throws(() => buy('shield'), { status: 409 }); // repetido
  assert.equal(game.wallet(ana, lg.id).balance, 0); // el escudo se lleva los 10 Fives
  assert.throws(() => buy('turbo'), { status: 402 });
  assert.throws(() => buy('shield', '3-4', '3'), { status: 402 });
  assert.throws(() => buy('shield', '1-2', '2'), { status: 402 }); // sin saldo
  assert.throws(() => buy('turbo', '1-2', '6'), { status: 400 }); // club que no es suyo
  assert.throws(() => buy('mago'), { status: 400 });
  assert.equal(game.roundView(ana, lg.id, 1).matches[0].clubs.find(c => c.teamId === '1').boosts[0], 'shield');
  assert.equal(game.roundView(ana, lg.id, 1).wallet.balance, 0);

  const back = game.refundBoost(ana, lg.id, { matchId: '1-2', teamId: '1', kind: 'shield' });
  assert.equal(back.wallet.balance, sc); // reembolso completo del escudo
  assert.throws(() => game.refundBoost(ana, lg.id, { matchId: '1-2', teamId: '1', kind: 'shield' }), { status: 404 });

});

test('el saldo suma lo ganado, el escudo puntúa y tras el inicio no se toca', () => {
  const bea = game.register({ email: 'bea@x.com', name: 'Bea', password: 'secreto123' }).user.id;
  const lg = game.createLeague(bea, { name: 'Bea liga', clubs: ['1', '2', '3', '4', '5'] });
  game.setOfficialLineup('1-2', '1', squad('1').slice(0, 11));
  game.setOfficialLineup('1-2', '2', squad('2').slice(0, 11));
  game.savePrediction(bea, { matchId: '1-2', pick: '2' }); // fallará: gana el 1
  game.savePrediction(bea, { matchId: '3-4', pick: '1' }); // acertará con los dos clubes (3 y 4)
  game.savePrediction(bea, { matchId: '1-2', teamId: '1', lineup: squad('1').slice(0, 11) });
  fund(lg.id, bea, 10);
  game.buyBoost(bea, lg.id, { matchId: '1-2', teamId: '1', kind: 'shield' });
  clock = new Date('2026-08-15T18:00:00Z'); // el 1-2 ha empezado
  assert.throws(() => game.refundBoost(bea, lg.id, { matchId: '1-2', teamId: '1', kind: 'shield' }), { status: 423 });
  assert.throws(() => game.buyBoost(bea, lg.id, { matchId: '1-2', teamId: '2', kind: 'shield' }), { status: 423 });
  Object.assign(doc.matches[0], { gh: 2, ga: 0 }); Object.assign(doc.matches[1], { gh: 3, ga: 0 }); game.syncMatches(doc);
  const s = game.scoreUserInLeague(bea, lg.id);
  // 1-2: club 1 = resultado 0 + once 16 + escudo 4 = 20 · club 2 = 0 · 3-4: 10 + 10 = 20
  assert.equal(s.points, 40);
  const w = game.wallet(bea, lg.id);
  assert.equal(w.earned, 4); assert.equal(w.spent, BOOSTS.shield.cost - 10); assert.equal(w.balance, 4);
  // El turbo cuesta 20: con 4 Fives no llega; hay que ganarlo
  assert.throws(() => game.buyBoost(bea, lg.id, { matchId: '2-1', teamId: '1', kind: 'turbo' }), { status: 402 });
});

test('las ligas antiguas no tienen potenciadores', () => {
  const cris = game.register({ email: 'cris@x.com', name: 'Cris', password: 'secreto123' }).user.id;
  const lg = game.createLeague(cris, { name: 'Vieja', clubs: ['1', '2', '3', '4', '5'] }, { rules: 'v1' });
  assert.throws(() => game.buyBoost(cris, lg.id, { matchId: '2-1', teamId: '1', kind: 'shield' }), { status: 400 });
  assert.equal(game.wallet(cris, lg.id).starter, 0);
});

test('eliminar liga: solo el creador; salir: solo los demás; se limpian sus datos', () => {
  const own = game.register({ email: 'own@x.com', name: 'Own', password: 'secreto123' }).user.id;
  const fri = game.register({ email: 'fri@x.com', name: 'Fri', password: 'secreto123' }).user.id;
  const lg = game.createLeague(own, { name: 'Borrar', clubs: ['1', '2', '3', '4', '5'] });
  game.joinLeague(fri, { code: lg.code, clubs: ['1', '2', '3', '4', '5'] });
  assert.throws(() => game.deleteLeague(fri, lg.id), { status: 403 });
  assert.throws(() => game.leaveLeague(own, lg.id), { status: 409 });
  game.leaveLeague(fri, lg.id);
  assert.throws(() => game.wallet(fri, lg.id), { status: 403 });
  assert.equal(game.myLeagues(fri).length, 0);
  assert.throws(() => game.leaveLeague(fri, lg.id), { status: 403 });
  game.deleteLeague(own, lg.id);
  assert.equal(game.myLeagues(own).some(l => l.id === lg.id), false);
  assert.throws(() => game.deleteLeague(own, lg.id), { status: 404 });
});

test('una liga nueva empieza de cero: no hereda puntos ni Fives de partidos anteriores', () => {
  clock = new Date('2026-08-10T10:00:00Z');
  const eva = game.register({ email: 'eva@x.com', name: 'Eva', password: 'secreto123' }).user.id;
  const l1 = game.createLeague(eva, { name: 'Primera', clubs: ['1', '2', '3', '4', '5'] });
  db.prepare("INSERT INTO result_picks (user_id, match_id, pick, updated_at) VALUES (?,?,?,?)").run(eva, '3-4', '1', 'x'); // pronóstico ya guardado
  clock = new Date('2026-08-20T00:00:00Z'); // el 3-4 ya se jugó (3-0, ya cargado)
  assert.ok(game.scoreUserInLeague(eva, l1.id).points > 0);
  const l2 = game.createLeague(eva, { name: 'Segunda', clubs: ['1', '2', '3', '4', '5'] });
  assert.equal(game.scoreUserInLeague(eva, l2.id).points, 0);
  assert.equal(game.wallet(eva, l2.id).balance, 0);
});
