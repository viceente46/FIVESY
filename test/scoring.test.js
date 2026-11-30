import test from 'node:test';
import assert from 'node:assert/strict';
import { actualResult, resultPoints, lineupErrors, lineupPoints, lineupPenalty, scoreClubMatch, maxForRound, coinsFromPoints } from '../src/scoring.js';

const ids = n => Array.from({ length: n }, (_, i) => String(i + 1));

test('resultado 1/X/2', () => {
  assert.equal(actualResult(2, 1), '1');
  assert.equal(actualResult(0, 0), 'X');
  assert.equal(actualResult(0, 3), '2');
  assert.equal(actualResult(null, null), null);
  assert.equal(resultPoints('1', '1'), 10);
  assert.equal(resultPoints('X', '1'), 0);
  assert.equal(resultPoints('1', null), 0);
});

test('tabla de alineación: 0→4, 1→2, 2→1, 3+→0', () => {
  assert.deepEqual([0, 1, 2, 3, 11].map(lineupPoints), [4, 2, 1, 0, 0]);
});

test('errores: se compara el conjunto, no el orden', () => {
  const off = ids(11);
  assert.equal(lineupErrors([...off].reverse(), off), 0);
  assert.equal(lineupErrors([...ids(10), '99'], off), 1);
  assert.equal(lineupErrors(ids(11).map(i => 'x' + i), off), 11);
});

test('penalización opcional', () => {
  assert.deepEqual([0, 5, 6, 7, 8, 9, 10, 11].map(lineupPenalty), [0, 0, -1, -1, -2, -2, -3, -3]);
});

test('club-partido: máximo 14 y sin penalización por defecto', () => {
  const off = ids(11);
  const perfect = scoreClubMatch({ pick: '1', lineup: off, official: off, gh: 2, ga: 0 });
  assert.equal(perfect.total, 14);
  const bad = scoreClubMatch({ pick: '2', lineup: ids(11).map(i => 'x' + i), official: off, gh: 2, ga: 0 });
  assert.equal(bad.total, 0);
  const badPen = scoreClubMatch({ pick: '2', lineup: ids(11).map(i => 'x' + i), official: off, gh: 2, ga: 0 }, { penalty: true });
  assert.equal(badPen.total, -3);
});

test('sin alineación oficial: puntúa el resultado y la alineación queda pendiente', () => {
  const s = scoreClubMatch({ pick: 'X', lineup: ids(11), official: null, gh: 1, ga: 1 });
  assert.equal(s.total, 10);
  assert.equal(s.pendingLineup, true);
});

test('sin predicción de alineación: cuenta como 11 errores', () => {
  const s = scoreClubMatch({ pick: '1', lineup: null, official: ids(11), gh: 1, ga: 0 });
  assert.equal(s.lineup.errors, 11);
  assert.equal(s.total, 10);
});

test('máximos por jornada (tabla 4.3)', () => {
  assert.deepEqual([5, 4, 3, 2, 1].map(maxForRound), [70, 56, 42, 28, 14]);
});

test('monedas: 17 puntos = 1 moneda y 7 de resto', () => {
  assert.deepEqual(coinsFromPoints(17), { earned: 1, spent: 0, balance: 1, carry: 7 });
  assert.equal(coinsFromPoints(9).balance, 0);
  assert.equal(coinsFromPoints(100, 3).balance, 7);
});

import { V2, lineupPointsV2, rarityPoints, maxForRoundV2 } from '../src/scoring.js';

test('v2: un punto por acierto y bonus por 10 y 11', () => {
  assert.deepEqual([0, 1, 2, 6, 11].map(e => lineupPointsV2(e)), [16, 13, 9, 5, 0]);
});
test('v2: rareza solo si se acierta, hay votantes suficientes y menos del 25% acertó', () => {
  assert.equal(rarityPoints(true, 0.1, 10), 5);
  assert.equal(rarityPoints(true, 0.3, 10), 0);
  assert.equal(rarityPoints(false, 0.1, 10), 0);
  assert.equal(rarityPoints(true, 0.1, 3), 0);
});
test('v2: capitán duplica, v1 no cambia, máximo 5 clubes = 156', () => {
  const off = ids(11);
  const base = { pick: '1', lineup: off, official: off, gh: 1, ga: 0 };
  assert.equal(scoreClubMatch(base, { rules: 'v1' }).total, 14);
  const n = scoreClubMatch(base, { rules: 'v2' }).total;
  assert.equal(scoreClubMatch(base, { rules: 'v2', captain: true }).total, n * 2);
  assert.equal(scoreClubMatch(base, { rules: 'v2', captain: true, rarity: { voters: 10, share: 0.1 } }).total, 62);
  assert.equal(maxForRoundV2(5), 156);
});
