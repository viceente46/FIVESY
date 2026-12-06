const { test } = await import('node:test');
const assert = (await import('node:assert/strict')).default;
const { applyHorarios } = await import('../src/horarios.js');

const mk = () => ({ matches: [
  { id: '1', round: 16, date: '2026-12-12T23:00:00.000Z', tbc: false, home: 'a', away: 'b', gh: null, ga: null },
  { id: '2', round: 16, date: '2026-12-12T15:00:00.000Z', tbc: false, home: 'c', away: 'd', gh: null, ga: null }
] });
test('pone la hora en partidos sin confirmar y no pisa una hora real', () => {
  const m = mk();
  const n = applyHorarios(m, [{ round: 16, home: 'a', away: 'b', at: '2026-12-11T21:00' }, { round: 16, home: 'c', away: 'd', at: '2026-12-13T18:30' }]);
  assert.equal(n, 1);
  assert.equal(m.matches[0].date, '2026-12-11T20:00:00.000Z'); // 21:00 en Madrid (invierno)
  assert.equal(m.matches[1].date, '2026-12-12T15:00:00.000Z');
});
test('es idempotente y admite hora por confirmar', () => {
  const m = mk();
  const l = [{ round: 16, home: 'a', away: 'b', at: '2026-12-13T00:00', tbc: true }];
  assert.equal(applyHorarios(m, l), 1); assert.equal(m.matches[0].tbc, true);
  assert.equal(applyHorarios(m, l), 0);
});
