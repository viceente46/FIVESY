const { test } = await import('node:test');
const assert = (await import('node:assert/strict')).default;
const { matchPlayer, parseCardEvents, computeCards } = await import('../src/cards.js');
const { liveManual } = await import('../src/forma.js');

const teams = [{ id: '1', name: 'Real Madrid' }, { id: '2', name: 'Osasuna' }];
const players = [{ id: 'p1', team: '1', name: 'R. Lewandowski', pos: 'DEL', pct: 80, status: 'ok' }, { id: 'p2', team: '1', name: 'A. Tchouaméni', pos: 'MED', pct: 70, status: 'ok' }, { id: 'p3', team: '2', name: 'Pepe', pos: 'DEF', pct: 60, status: 'ok' }];
const d = (n, h = '1', a = '2', over = {}) => ({ id: 'm' + n, home: h, away: a, round: n, date: `2026-1${n < 7 ? 0 : 1}-${String(n % 28 + 1).padStart(2, '0')}T20:00:00.000Z`, gh: n < 7 ? 1 : null, ga: n < 7 ? 0 : null, ...over });
const opp = n => String(n + 1); // un rival distinto cada jornada
const mk = () => ({ teams, players, matches: Array.from({ length: 9 }, (_, i) => d(i + 1, i % 2 ? opp(i + 1) : '1', i % 2 ? '1' : opp(i + 1))) });
const row = (n, kind, pid = 'p1') => ({ matchId: (n - 1) % 2 ? `${opp(n)}-1` : `1-${opp(n)}`, playerId: pid, kind, minute: 10 });

test('matchPlayer: inicial+apellido y apellido único', () => {
  assert.equal(matchPlayer('Robert Lewandowski', players.filter(p => p.team === '1')).id, 'p1');
  assert.equal(matchPlayer('Aurélien Tchouaméni', players.filter(p => p.team === '1')).id, 'p2');
  assert.equal(matchPlayer('Desconocido', players), null);
});
test('parseCardEvents lee tarjetas de los detalles de ESPN', () => {
  const ev = { competitions: [{ competitors: [{ homeAway: 'home', team: { id: '86', displayName: 'Real Madrid' } }, { homeAway: 'away', team: { id: '97', displayName: 'Osasuna' } }],
    details: [{ yellowCard: true, redCard: false, team: { id: '86' }, athletesInvolved: [{ displayName: 'Robert Lewandowski' }], clock: { displayValue: "34'" } }, { yellowCard: false, redCard: true, team: { id: '97' }, athletesInvolved: [{ displayName: 'Pepe' }], clock: { displayValue: "80'" } }, { yellowCard: false, redCard: false, team: { id: '86' } }] }] };
  const r = parseCardEvents([ev], { teams, players, matches: [{ home: '1', away: '2' }] });
  assert.deepEqual(r.rows, [{ matchId: '1-2', playerId: 'p1', kind: 'Y', minute: 34 }, { matchId: '1-2', playerId: 'p3', kind: 'R', minute: 80 }]);
});
test('5ª amarilla: sancionado solo si su próximo partido aún no se ha jugado', () => {
  const m = mk();
  const rows = [1, 2, 3, 4, 5].map(n => row(n, 'Y')); // 5 amarillas, la última en el partido 5 (jugado)
  assert.equal(computeCards(m, rows).p1, undefined); // partido 6 ya jugado → cumplida
  m.matches[5].gh = null; m.matches[5].ga = null; // el 6 sin jugar
  assert.equal(computeCards(m, rows).p1.code, 'Y5');
});
test('4 amarillas = apercibido; roja = sancionado el siguiente', () => {
  const m = mk();
  assert.equal(computeCards(m, [1, 2, 3, 4].map(n => row(n, 'Y'))).p1.code, 'Y4');
  m.matches[6].gh = null;
  assert.equal(computeCards(m, [{ ...row(6, 'R'), playerId: 'p2' }]).p2.code, 'R');
});
test('liveManual: sancionado y baja = 0 %, y el pct se acerca a lo visto en los onces oficiales', () => {
  const m = { teams, players: [...players, { id: 'p4', team: '1', name: 'X', pos: 'DEF', pct: 50, status: 'ok' }], matches: [] };
  const live = liveManual(m, { cards: { p1: { code: 'R' }, p2: { code: 'Y4' } }, recent: { '1': [['p4'], ['p4'], ['p4']] } });
  const by = Object.fromEntries(live.players.map(p => [p.id, p]));
  assert.equal(by.p1.pct, 0); assert.equal(by.p1.susp, true);
  assert.equal(by.p2.card, 'Y4'); assert.ok(by.p2.pct < 70); // titular 0 de 3 veces
  assert.ok(by.p4.pct > 50);
  assert.equal(m.players[0].pct, 80); // el original no cambia
});
