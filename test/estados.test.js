const { test } = await import('node:test');
const assert = (await import('node:assert/strict')).default;
const { applyEstados, loadEstados } = await import('../src/estados.js');
test('pone baja solo a los del parche y es idempotente', () => {
  const m = { players: [{ id: '1', status: 'ok' }, { id: '2', status: 'duda' }, { id: '3', status: 'ok' }] };
  const p = { baja: [{ id: '1' }, { id: '2' }, { id: '99' }] };
  assert.equal(applyEstados(m, p), 2);
  assert.deepEqual(m.players.map(x => x.status), ['baja', 'baja', 'ok']);
  assert.equal(applyEstados(m, p), 0);
});
test('el parche del repositorio es válido', () => {
  const p = loadEstados(); assert.ok(p.id && p.baja.length > 30);
});
