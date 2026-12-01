import test from 'node:test';
import assert from 'node:assert/strict';
import { predict, quiniela } from '../src/quiniela.js';

const team = (id, rank) => ({ id, name: 'E' + id, rank });
const doc = () => ({
  teams: [team('1', 1), team('2', 20), team('3', 10), team('4', 11)],
  players: [{ id: '10', team: '1', status: 'baja' }],
  matches: [
    { id: 'a', round: 1, date: '2099-01-01T18:00:00Z', home: '1', away: '2', gh: null, ga: null },
    { id: 'b', round: 1, date: '2099-01-01T20:00:00Z', home: '3', away: '4', gh: null, ga: null },
    { id: 'c', round: 2, date: '2099-01-08T20:00:00Z', home: '2', away: '1', gh: null, ga: null }
  ]
});

test('las probabilidades suman 1 y el favorito en casa gana más veces', () => {
  const r = predict({ s: 1, avail: 1 }, { s: -1, avail: 1 });
  assert.ok(Math.abs(r.p.reduce((a, b) => a + b) - 1) < 1e-9);
  assert.ok(r.p[0] > 0.6 && r.p[0] > r.p[1] && r.p[1] > r.p[2]);
});

test('equipos iguales: gana más el local y el empate es relevante', () => {
  const r = predict({ s: 0, avail: 1 }, { s: 0, avail: 1 });
  assert.ok(r.p[0] > r.p[2]);
  assert.ok(r.p[1] > 0.22 && r.p[1] < 0.34);
});

test('quiniela de una jornada: ordena los signos y usa la jornada pedida', () => {
  const q = quiniela(doc(), 1);
  assert.equal(q.round, 1);
  assert.equal(q.matches.length, 2);
  assert.equal(q.matches[0].order[0], 0);
  assert.equal(quiniela(doc(), 2).matches[0].order[0], 2);
  assert.equal(quiniela(doc(), 99).round, 1); // jornada inexistente: la próxima
});

test('con resultado, indica el signo real', () => {
  const d = doc(); d.matches[0].gh = 0; d.matches[0].ga = 2;
  assert.equal(quiniela(d, 1).matches[0].real, 2);
});
