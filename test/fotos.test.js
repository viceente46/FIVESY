import test from 'node:test';
import assert from 'node:assert/strict';
import { matchSquad, pickTeam, searchTerms } from '../src/fotos.js';

test('casa nombres completos, apellido con inicial y apodos de un solo nombre', () => {
  const api = [{ id: 1, name: 'I. Romero' }, { id: 2, name: 'Pablo García' }, { id: 3, name: 'Manu García' }, { id: 4, name: 'Dotor' }, { id: 5, name: 'Víctor Chust' }];
  const m = matchSquad([
    { id: 'a', name: 'Iván Romero' }, { id: 'b', name: 'Pablo García' }, { id: 'c', name: 'Manu García' }, { id: 'd', name: 'Dotor' }, { id: 'e', name: 'Victor Chust' }, { id: 'f', name: 'Nadie Conocido' }
  ], api);
  assert.deepEqual([...m].map(([k, v]) => [k, v.id]), [['a', 1], ['b', 2], ['c', 3], ['d', 4], ['e', 5]]);
});

test('si hay dos apellidos iguales y no se distingue, no adivina', () => {
  const m = matchSquad([{ id: 'x', name: 'Carlos López' }], [{ id: 1, name: 'A. López' }, { id: 2, name: 'B. López' }]);
  assert.equal(m.size, 0);
});

test('elige el equipo español masculino y descarta filiales y femenino', () => {
  const r = [
    { team: { id: 1, name: 'Levante Las Planas', country: 'Spain' } },
    { team: { id: 2, name: 'Levante W', country: 'Spain' } },
    { team: { id: 3, name: 'Levante', country: 'Spain' } },
    { team: { id: 4, name: 'Levante', country: 'Chile' } }
  ];
  assert.equal(pickTeam('Levante UD', r).id, '3');
  assert.ok(searchTerms('Real Racing Club de Santander').includes('santander'));
  assert.equal(searchTerms('RCD Espanyol de Barcelona')[1], 'espanyol');
});
