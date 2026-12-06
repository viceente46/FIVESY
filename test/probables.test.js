const { test } = await import('node:test');
const assert = (await import('node:assert/strict')).default;
const { buildProbables } = await import('../src/probables.js');

const mk = () => {
  const pos = ['POR', 'DEF', 'DEF', 'DEF', 'DEF', 'MED', 'MED', 'MED', 'DEL', 'DEL', 'DEL'];
  const players = pos.map((p, i) => ({ id: String(100 + i), team: 'T', name: 'J' + i, pos: p, pct: 80, status: 'ok' }));
  players.push({ id: '200', team: 'T', name: 'Suplente DEF', pos: 'DEF', pct: 40, status: 'ok' }, { id: '201', team: 'T', name: 'Mejor DEF', pos: 'DEF', pct: 55, status: 'ok' },
    { id: '202', team: 'T', name: 'DEF lesionado', pos: 'DEF', pct: 90, status: 'baja' });
  return { teams: [{ id: 'T', name: 'Club T', formation: '4-3-3', lineup: null }], players };
};
const ids = players => players.map(p => p.id);
const off = { matchId: 'T-X', ids: Array.from({ length: 11 }, (_, i) => String(100 + i)) };

test('parte del último once oficial y sustituye a un baja por el suplente de más titularidad', () => {
  const m = mk(); m.players[2].status = 'baja'; // J2 (DEF) de baja
  const { changes } = buildProbables({ manual: m, lastOfficial: () => off });
  const c = changes[0];
  assert.equal(c.lineup.players.length, 11);
  assert.ok(!ids(c.lineup.players).includes('102'));
  assert.ok(ids(c.lineup.players).includes('201')); // 55% > 40%, y el lesionado (90%) no cuenta
  assert.deepEqual(c.replaced, [{ out: 'J2', in: 'Mejor DEF' }]);
  assert.equal(c.formation, '4-3-3');
});
test('sin once oficial usa el probable actual y no cambia nada si no hay bajas', () => {
  const m = mk(); m.teams[0].lineup = { players: ids(m.players.slice(0, 11)).map((id, i) => ({ id, x: 50, y: i })) };
  const { changes } = buildProbables({ manual: m, lastOfficial: () => null });
  assert.equal(changes.filter(c => c.changed).length, 0);
});
test('respeta un once editado a mano hasta que haya un oficial más reciente', () => {
  const m = mk();
  const first = buildProbables({ manual: m, lastOfficial: () => off }).changes[0];
  m.teams[0].lineup = first.lineup;
  const state = { T: { sig: first.sig, basedOn: 'T-X' } };
  // el admin cambia a un jugador a mano
  const hand = ids(first.lineup.players); hand[1] = '200';
  m.teams[0].lineup = { players: hand.map((id, i) => ({ id, x: 50, y: i })) };
  const r = buildProbables({ manual: m, lastOfficial: () => off, state });
  assert.equal(r.changes.length, 0); assert.equal(r.skipped[0].why, 'once editado a mano');
  const r2 = buildProbables({ manual: m, lastOfficial: () => ({ ...off, matchId: 'T-Y' }), state });
  assert.equal(r2.changes.length, 1); // llega un oficial nuevo: se recalcula
});
