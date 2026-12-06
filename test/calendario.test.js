const { test } = await import('node:test');
const assert = (await import('node:assert/strict')).default;
const { planFromEspn, looksPlaceholder, syncCalendar } = await import('../src/calendar.js');

const teams = [['1', 'Real Madrid'], ['2', 'Osasuna'], ['3', 'Málaga CF'], ['4', 'Barcelona'], ['5', 'RC Deportivo La Coruña'], ['6', 'Athletic Club']].map(([id, name]) => ({ id, name }));
const mkManual = () => ({ season: '2026-27', teams, matches: [
  { id: '10', round: 16, date: '2026-12-12T23:00:00.000Z', tbc: false, home: '1', away: '2', gh: null, ga: null },
  { id: '11', round: 16, date: '2026-12-12T23:00:00.000Z', tbc: false, home: '3', away: '4', gh: null, ga: null },
  { id: '12', round: 16, date: '2026-12-12T23:00:00.000Z', tbc: false, home: '5', away: '6', gh: null, ga: null }
] });
const ev = (date, h, a, st = 'STATUS_SCHEDULED') => ({ date, status: { type: { name: st } }, competitions: [{ competitors: [{ homeAway: 'home', team: { displayName: h } }, { homeAway: 'away', team: { displayName: a } }] }] });

test('ESPN pone la hora real y reconoce los nombres', () => {
  const p = planFromEspn(mkManual(), [ev('2026-12-13T20:00Z', 'Real Madrid', 'Osasuna'), ev('2026-12-12T17:30Z', 'Málaga', 'FC Barcelona')]);
  assert.deepEqual(p.changes.map(c => [c.id, c.date]), [['10', '2026-12-13T20:00:00.000Z'], ['11', '2026-12-12T17:30:00.000Z']]);
});
test('ESPN: sin hora real (00:00), aplazado o partido jugado no se tocan', () => {
  const m = mkManual(); m.matches[2].gh = 1; m.matches[2].ga = 0;
  const p = planFromEspn(m, [ev('2026-12-13T23:00Z', 'Real Madrid', 'Osasuna'), ev('2026-12-12T17:30Z', 'Málaga', 'Barcelona', 'STATUS_POSTPONED'), ev('2026-12-13T15:15Z', 'Deportivo La Coruña', 'Athletic Club')]);
  assert.equal(p.changes.length, 0);
});
test('una jornada con la misma hora en todos los partidos es relleno', () => {
  const r = i => ({ y: 2026, mo: 12, d: 13, hh: 17, mm: 0 });
  assert.equal(looksPlaceholder(Array.from({ length: 10 }, r)), true);
  assert.equal(looksPlaceholder([r(), r(), { ...r(), hh: 21 }, r(), r(), r()]), false);
});
test('syncCalendar usa ESPN aunque futbolweb falle', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async url => String(url).includes('espn') || String(url).includes('scoreboard')
    ? { ok: true, json: async () => ({ events: [ev('2026-12-13T20:00Z', 'Real Madrid', 'Osasuna')] }) }
    : Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }));
  try {
    const m = mkManual();
    const { report, changed } = await syncCalendar(m, { apply: true });
    assert.equal(changed, true);
    assert.equal(m.matches[0].date, '2026-12-13T20:00:00.000Z');
    assert.match(JSON.stringify(report.rounds), /ENOTFOUND/); // el error de futbolweb ya dice la causa
  } finally { globalThis.fetch = real; }
});
