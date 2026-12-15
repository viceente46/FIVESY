import test from 'node:test';
import assert from 'node:assert/strict';
import { applyEstados, activeSanciones, loadEstados } from '../src/estados.js';
import { liveManual } from '../src/forma.js';

const mk = () => ({
  players: [{ id: '1', team: 'A', status: 'ok', pct: 80 }, { id: '2', team: 'A', status: 'baja', pct: 80 }, { id: '3', team: 'B', status: 'duda', pct: 80 }, { id: '4', team: 'B', status: 'ok', pct: 80 }],
  matches: [{ id: 'm', round: 16, home: 'A', away: 'B', date: '2026-12-13T15:15:00.000Z' }],
});
test('applyEstados: baja, duda y ok (ok solo recupera)', () => {
  const m = mk();
  const n = applyEstados(m, { baja: [{ id: '1' }], duda: [{ id: '4' }], ok: [{ id: '2' }, { id: '3' }] });
  assert.equal(n, 4);
  assert.deepEqual(m.players.map(p => p.status), ['baja', 'ok', 'ok', 'duda']);
  const m2 = mk(); applyEstados(m2, { ok: [{ id: '1' }] });
  assert.equal(m2.players[0].status, 'ok');
});
test('sanciones: visibles hasta que su equipo juega la ronda y salen con tarjeta y 0 %', () => {
  const m = mk(), patch = { ronda: 16, sanciones: [{ id: '1', code: 'R' }, { id: '4', code: 'Y5' }, { id: '99', code: 'R' }] };
  const t0 = new Date('2026-12-12T10:00:00Z').getTime();
  const s = activeSanciones(m, patch, t0);
  assert.deepEqual(Object.keys(s).sort(), ['1', '4']);
  const live = liveManual(m, { cards: s });
  assert.equal(live.players[0].card, 'R'); assert.equal(live.players[0].susp, true); assert.equal(live.players[0].pct, 0);
  assert.equal(live.players[3].card, 'Y5');
  assert.deepEqual(activeSanciones(m, patch, new Date('2026-12-13T19:00:00Z').getTime()), {});
});
test('el parche real carga y sus ids existen en la liga', async () => {
  const fs = await import('node:fs');
  const p = loadEstados(), man = JSON.parse(fs.readFileSync(new URL('../data/manual.json', import.meta.url), 'utf8'));
  const ids = new Set(man.players.map(x => x.id));
  for (const k of ['baja', 'duda', 'ok', 'sanciones']) for (const x of p[k]) assert.ok(ids.has(x.id), `${k}: ${x.name}`);
  const all = [...p.baja, ...p.duda, ...p.ok].map(x => x.id);
  assert.equal(new Set(all).size, all.length, 'sin duplicados entre listas');
});
import { applyPosiciones } from '../src/estados.js';
test('applyPosiciones cambia la posición y ignora valores raros', () => {
  const m = { players: [{ id: '1', pos: 'MED' }, { id: '2', pos: 'DEF' }] };
  assert.equal(applyPosiciones(m, { pos: [{ id: '1', pos: 'DEL' }, { id: '2', pos: 'XX' }, { id: '9', pos: 'DEL' }] }), 1);
  assert.deepEqual(m.players.map(p => p.pos), ['DEL', 'DEF']);
});

import { validateManual, manualToLiga } from '../src/manual.js';
test('posición alternativa: el parche la aplica y llega a la página pública', async () => {
  const m = { players: [{ id: '1', pos: 'DEF' }, { id: '2', pos: 'MED' }] };
  assert.equal(applyPosiciones(m, { alt: [{ id: '1', alt: 'MED' }, { id: '2', alt: 'MED' }, { id: '1', alt: 'XX' }, { id: '9', alt: 'DEF' }] }), 1);
  assert.equal(m.players[0].alt, 'MED');
  assert.equal(m.players[1].alt, undefined, 'la misma posición no cuenta como alternativa');
  const fs = await import('node:fs');
  const man = JSON.parse(fs.readFileSync(new URL('../data/manual.json', import.meta.url), 'utf8'));
  const v = validateManual(man);
  assert.equal(v.players.find(p => p.id === '283').alt, 'MED');
  const liga = manualToLiga(v);
  const row = liga.teams.flatMap(t => t.players).find(p => p[8] === '283');
  assert.equal(row[12], 'MED');
});
