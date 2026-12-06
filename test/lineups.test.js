process.env.GAME_DB = ':memory:';
const { test } = await import('node:test');
const assert = (await import('node:assert/strict')).default;
const { syncLineups, resolveXI, teamId, dueMatches } = await import('../src/lineups.js');

const teams = [{ id: '529', name: 'Barcelona' }, { id: '538', name: 'Celta Vigo' }, { id: '9005', name: 'RCD Espanyol de Barcelona' }];
const mk = (t, n) => Array.from({ length: n }, (_, i) => ({ id: `${t}${i}`, team: t, name: `Jugador ${t}${i}` }));
const players = [...mk('529', 15), ...mk('538', 15)];
const manual = { teams, players, matches: [{ id: 146, round: 15, date: '2026-12-05T20:00:00.000Z', home: '529', away: '538' }] };
const xi = (t, ids) => ({ team: { id: Number(t), name: t === '529' ? 'FC Barcelona' : 'RC Celta de Vigo' }, startXI: ids.map(id => ({ player: { id, name: 'x' } })) });
const KICK = new Date('2026-12-05T20:00:00Z').getTime();

test('equipos por id o por nombre; el Barça no se confunde con el Espanyol', () => {
  assert.equal(teamId({ id: 9005, name: 'Espanyol' }, teams), '9005');
  assert.equal(teamId({ id: 1, name: 'Barcelona' }, teams), '529');
  assert.equal(teamId({ id: 1, name: 'RCD Espanyol' }, teams), '9005');
});
test('resuelve el once por id y por apellido; exige 11 distintos', () => {
  const squad = players.filter(p => p.team === '529');
  assert.equal(resolveXI(Array.from({ length: 11 }, (_, i) => ({ player: { id: `529${i}`, name: '' } })), squad).length, 11);
  assert.equal(resolveXI(Array.from({ length: 10 }, (_, i) => ({ player: { id: `529${i}`, name: '' } })), squad), null);
  assert.equal(resolveXI([{ player: { id: 999, name: 'J. Jugador 5290' } }], squad), null);
});
test('solo mira partidos en ventana y sin once', () => {
  const ms = [{ id: 'a-b', date: new Date(KICK).toISOString(), home: 'a', away: 'b' }];
  assert.equal(dueMatches(ms, () => false, KICK - 90 * 60000).length, 0);
  assert.equal(dueMatches(ms, () => false, KICK - 60 * 60000).length, 1);
  assert.equal(dueMatches(ms, () => true, KICK - 60 * 60000).length, 0);
});
test('guarda los dos onces cuando la API los publica y no pisa los ya cargados', async () => {
  const saved = {}, calls = [];
  const call = async (ep, p) => { calls.push(ep); return ep === '/fixtures' ? [{ fixture: { id: 77 }, teams: { home: { id: 529, name: 'Barcelona' }, away: { id: 538, name: 'Celta' } } }] : [xi('529', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(i => `529${i}`)), xi('538', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(i => `538${i}`))]; };
  const have = (m, t) => !!saved[m + '|' + t];
  const rep = await syncLineups(manual, { call, have, save: (m, t, ids) => { saved[m + '|' + t] = ids; }, now: KICK - 55 * 60000, season: '2026' });
  assert.deepEqual(rep.saved.map(x => x.teamId), ['529', '538']); assert.equal(saved['529-538|529'].length, 11);
  const n = calls.length; await syncLineups(manual, { call, have, save: () => assert.fail('no debe pisar'), now: KICK - 50 * 60000, season: '2026' });
  assert.equal(calls.length, n); // ya están: ni una llamada más
});
test('si la API aún no tiene el once, queda pendiente sin error', async () => {
  const call = async ep => ep === '/fixtures' ? [{ fixture: { id: 77 }, teams: { home: { id: 529, name: 'Barcelona' }, away: { id: 538, name: 'Celta' } } }] : [];
  const rep = await syncLineups(manual, { call, have: () => false, save: () => assert.fail(), now: KICK - 70 * 60000, season: '2026' });
  assert.deepEqual(rep.pending, ['529-538']); assert.deepEqual(rep.errors, []);
});
