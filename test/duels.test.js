import test from 'node:test';
import assert from 'node:assert/strict';
import { pairings, duelOutcome } from '../src/duels.js';

test('round-robin: todos contra todos una vez en n-1 jornadas', () => {
  const ids = [1, 2, 3, 4, 5, 6];
  const seen = new Set();
  for (let r = 1; r <= 5; r++) {
    const ps = pairings(ids, r);
    assert.equal(ps.length, 3);
    assert.equal(new Set(ps.flat()).size, 6);
    for (const [a, b] of ps) seen.add([a, b].sort().join('-'));
  }
  assert.equal(seen.size, 15);
});
test('número impar: uno descansa por jornada y todos descansan una vez', () => {
  const byes = [];
  for (let r = 1; r <= 5; r++) { const ps = pairings([1, 2, 3, 4, 5], r); assert.equal(ps.filter(p => p[1] === null).length, 1); byes.push(ps.find(p => p[1] === null)[0]); }
  assert.equal(new Set(byes).size, 5);
});
test('resultado del duelo 3/1/0', () => {
  assert.deepEqual(duelOutcome(10, 5), { winner: 'a', a: 3, b: 0 });
  assert.deepEqual(duelOutcome(5, 5), { winner: null, a: 1, b: 1 });
  assert.equal(duelOutcome(1, 5).winner, 'b');
  assert.deepEqual(pairings([1], 1), []);
});
