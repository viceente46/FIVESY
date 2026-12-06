import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseResults, pendingRounds, syncResults } from '../src/results.js';

const teams = [['529', 'Barcelona'], ['530', 'Atletico Madrid'], ['541', 'Real Madrid'], ['542', 'Alaves'], ['543', 'Real Betis'], ['531', 'Athletic Club'], ['9004', 'RC Deportivo La Coruña'], ['9005', 'RCD Espanyol de Barcelona'], ['9006', 'Real Racing Club de Santander'], ['728', 'Rayo Vallecano'], ['9002', 'Levante UD']].map(([id, name]) => ({ id, name }));

// Como lo publica futbolweb.net: ficha con día y estado, y los dos equipos con el marcador o «vs»
const card = (day, st, a, mid, b) => `<div class="m"><div>${day}</div><div>${st}</div><span><img alt="Escudo ${a}">${a}</span><span>${mid}</span><span><img alt="Escudo ${b}">${b}</span><a>+</a></div>`;
const page = [
  card('vie, 4 de diciembre', 'Final', 'Alavés', '2–2', 'Espanyol'),
  card('sáb, 5 de diciembre', 'Final', 'Racing', '1–2', 'Dépor'),
  card('sáb, 5 de diciembre', 'Final', 'Rayo', '2 – 1', 'Levante'),
  card('sáb, 5 de diciembre', 'En juego', 'Barcelona', '1-0', 'Betis'),
  card('dom, 6 de diciembre', '16:15', 'Athletic', 'vs', 'Real Madrid'),
  card('dom, 6 de diciembre', '21:00', 'Atl. Madrid', 'vs', 'Betis')
].join('\n');

test('lee solo marcadores finales y resuelve los equipos por su nombre corto', () => {
  const r = parseResults(page, teams);
  assert.deepEqual(r.map(x => `${x.home}-${x.away} ${x.gh}-${x.ga}`).sort(), ['542-9005 2-2', '728-9002 2-1', '9006-9004 1-2'].sort());
});
test('acepta el marcador partido en varios trozos (2 – 2) y con «Real Madrid» frente a «Atl. Madrid»', () => {
  const html = card('dom, 6 de diciembre', 'Final', 'Atl. Madrid', '<b>3</b><i>–</i><b>1</b>', 'Real Madrid');
  assert.deepEqual(parseResults(html, teams), [{ home: '530', away: '541', gh: 3, ga: 1 }]);
});
test('un partido en juego o sin empezar no se guarda', () => {
  assert.deepEqual(parseResults(card('sáb, 5 de diciembre', 'En juego', 'Barcelona', '1-0', 'Betis') + card('dom, 6 de diciembre', '16:15', 'Athletic', 'vs', 'Real Madrid'), teams), []);
});

const doc = () => ({ teams, matches: [
  { id: '1', round: 15, date: '2026-12-04T20:00:00.000Z', home: '542', away: '9005', gh: null, ga: null },
  { id: '2', round: 15, date: '2026-12-05T13:00:00.000Z', home: '9006', away: '9004', gh: 0, ga: 0 }, // puesto a mano: no se pisa
  { id: '3', round: 15, date: '2026-12-05T15:15:00.000Z', home: '728', away: '9002', gh: null, ga: null },
  { id: '4', round: 15, date: '2026-12-06T21:00:00.000Z', home: '530', away: '543', gh: null, ga: null }
] });
const NOW = new Date('2026-12-06T11:00:00Z').getTime();

test('rellena los partidos jugados sin resultado y respeta los puestos a mano', async () => {
  const d = doc(); assert.deepEqual(pendingRounds(d, NOW), [15]);
  const rep = await syncResults(d, { fetcher: async () => page, now: NOW });
  assert.equal(rep.applied.length, 2);
  assert.deepEqual([d.matches[0].gh, d.matches[0].ga], [2, 2]);
  assert.deepEqual([d.matches[1].gh, d.matches[1].ga], [0, 0]); // la web dice 1-2, pero ya lo habías puesto tú
  assert.deepEqual([d.matches[2].gh, d.matches[2].ga], [2, 1]);
  assert.equal(d.matches[3].gh, null); // todavía no se ha jugado
});
test('si la web falla no cambia nada y lo cuenta', async () => {
  const d = doc(); const rep = await syncResults(d, { fetcher: async () => { throw new Error('502'); }, now: NOW });
  assert.equal(rep.applied.length, 0); assert.match(rep.errors[0], /502/); assert.equal(d.matches[0].gh, null);
});

test('«Barcelona» es el Barça aunque el Espanyol también lleve esa palabra', () => {
  const teams2 = [...teams, { id: '538', name: 'Celta Vigo' }];
  const html = card('sáb, 5 de diciembre', 'Final', 'Barcelona', '3–1', 'Celta');
  assert.deepEqual(parseResults(html, teams2), [{ home: '529', away: '538', gh: 3, ga: 1 }]);
});
