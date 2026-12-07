process.env.GAME_DB = ':memory:';
const { test } = await import('node:test');
const assert = (await import('node:assert/strict')).default;
const { parseScoreboard, parseSummary, espnCall } = await import('../src/lineups-espn.js');
const { syncLineups, resolveXIDetailed } = await import('../src/lineups.js');

const sb = { events: [{ id: '700', competitions: [{ competitors: [
  { homeAway: 'home', team: { id: '83', displayName: 'Barcelona' } }, { homeAway: 'away', team: { id: '85', displayName: 'Celta Vigo' } }] }] }] };
const names = ['Joan Garcia', 'Jules Kounde', 'Pau Cubarsi', 'Eric Garcia', 'Alejandro Balde', 'Pedri', 'Marc Casado', 'Frenkie de Jong', 'Lamine Yamal', 'Ferran Torres', 'Raphinha', 'Marcus Rashford'];
const ours = ['J. Garcia', 'J. Kounde', 'P. Cubarsi', 'E. Garcia', 'A. Balde', 'Pedri González', 'M. Casado', 'F. de Jong', 'Lamine Yamal', 'F. Torres', 'Raphinha', 'M. Rashford'];
const summary = (starters) => ({ rosters: [
  { homeAway: 'home', team: { id: '83', displayName: 'Barcelona' }, roster: names.map((n, i) => ({ starter: i < starters, athlete: { id: 'e' + i, displayName: n } })) },
  { homeAway: 'away', team: { id: '85', displayName: 'Celta Vigo' }, roster: names.map((n, i) => ({ starter: false, athlete: { id: 'x' + i, displayName: n } })) }] });

const manual = { teams: [{ id: '529', name: 'Barcelona' }, { id: '538', name: 'Celta Vigo' }, { id: '9005', name: 'RCD Espanyol de Barcelona' }],
  players: ours.map((n, i) => ({ id: `b${i}`, team: '529', name: n })),
  matches: [{ date: '2026-12-05T20:00:00.000Z', home: '529', away: '538' }] };
const KICK = new Date('2026-12-05T20:00:00Z').getTime();
const fetcherFor = (sum) => async url => ({ ok: true, json: async () => (String(url).includes('/scoreboard') ? sb : sum) });

test('parsea marcador y solo devuelve onces con 11 titulares marcados', () => {
  assert.equal(parseScoreboard(sb)[0].teams.home.name, 'Barcelona');
  assert.equal(parseSummary(summary(11)).length, 1); // el rival no tiene titulares marcados → fuera
  assert.equal(parseSummary(summary(9)).length, 0);   // aún sin publicar
});
test('reconoce jugadores aunque ESPN los escriba con nombre completo', () => {
  const r = resolveXIDetailed(parseSummary(summary(11))[0].startXI, manual.players);
  assert.equal(r.ids?.length, 11, JSON.stringify(r));
});
test('lee el once de ESPN con equipos y jugadores distintos ids y lo guarda', async () => {
  const saved = {};
  const rep = await syncLineups(manual, { call: espnCall(fetcherFor(summary(11))), have: (m, t) => !!saved[m + '|' + t], save: (m, t, ids) => { saved[m + '|' + t] = ids; }, now: KICK - 40 * 60000, backMin: 2880, source: 'ESPN (gratis)' });
  assert.deepEqual(rep.saved, [{ matchId: '529-538', teamId: '529' }], JSON.stringify(rep));
  assert.equal(saved['529-538|529'].length, 11);
});
test('ESPN sin once publicado: pendiente, sin error', async () => {
  const rep = await syncLineups(manual, { call: espnCall(fetcherFor(summary(0))), have: () => false, save: () => assert.fail(), now: KICK - 40 * 60000, source: 'ESPN (gratis)' });
  assert.deepEqual(rep.pending, ['529-538']); assert.deepEqual(rep.errors, []);
});
test('repasa partidos ya jugados hasta 2 días', async () => {
  const saved = {};
  const rep = await syncLineups(manual, { call: espnCall(fetcherFor(summary(11))), have: () => false, save: (m, t) => { saved[t] = 1; }, now: KICK + 20 * 3600000, backMin: 2880 });
  assert.equal(rep.saved.length, 1);
  const none = await syncLineups(manual, { call: espnCall(fetcherFor(summary(11))), have: () => false, save: () => assert.fail(), now: KICK + 20 * 3600000 });
  assert.equal(none.due, 0); // con la ventana normal (3 h) ya no se mira
});
