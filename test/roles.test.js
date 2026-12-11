import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { placeXI, bestXI, roleOf, normalizeRoles, ROLES } from '../src/roles.js';
import { applyRoles, relayoutLineups, loadRoles } from '../src/estados.js';
import { renderPage } from '../src/pages.js';

const mk = r => r.map((x, i) => ({ id: String(i), role: x }));
const man = JSON.parse(fs.readFileSync(new URL('../data/manual.json', import.meta.url), 'utf8'));

test('placeXI: lee la formación de las líneas', () => {
  assert.equal(placeXI(mk(['POR', 'LTI', 'CEN', 'CEN', 'LTD', 'MCD', 'MC', 'MC', 'EXI', 'DC', 'EXD'])).formation, '4-3-3');
  assert.equal(placeXI(mk(['POR', 'LTI', 'CEN', 'CEN', 'LTD', 'MCD', 'MCD', 'MCO', 'EXI', 'DC', 'EXD'])).formation, '4-2-3-1');
  assert.equal(placeXI(mk(['POR', 'LTI', 'CEN', 'CEN', 'LTD', 'MC', 'MC', 'EXI', 'EXD', 'DC', 'DC'])).formation, '4-4-2');
  assert.equal(placeXI(mk(['POR', 'CEN', 'CEN', 'CEN', 'LTI', 'LTD', 'MCD', 'MC', 'MC', 'DC', 'DC'])).formation, '5-3-2');
  assert.equal(placeXI(mk(['POR', 'CEN', 'CEN', 'CEN', 'LTI', 'LTD', 'MC', 'MC', 'MCO', 'DC', 'DC'])).formation, '3-5-2');
});
test('placeXI: laterales a los lados, centrales en medio, extremos arriba y portero abajo', () => {
  const r = placeXI(mk(['POR', 'LTI', 'CEN', 'CEN', 'LTD', 'MCD', 'MC', 'MC', 'EXI', 'DC', 'EXD'])).players;
  const at = i => r.find(p => p.id === String(i));
  assert.ok(at(1).x < 20 && at(4).x > 80 && at(2).x > 30 && at(3).x < 70);
  assert.ok(at(0).y > at(1).y && at(1).y > at(5).y && at(5).y > at(6).y && at(6).y > at(8).y);
  assert.ok(at(8).x < 20 && at(10).x > 80 && at(9).y < at(8).y + 8);
  assert.equal(new Set(r.map(p => p.x + ',' + p.y)).size, 11, 'ninguno se pisa');
});
test('normalizeRoles: un segundo lateral o extremo del mismo lado no se pisa', () => {
  const n = normalizeRoles(mk(['POR', 'LTD', 'LTD', 'CEN', 'LTI', 'MC', 'MC', 'MC', 'EXI', 'EXI', 'EXD']));
  assert.equal(n.filter(p => p.role === 'LTD').length, 1);
  assert.equal(n.filter(p => p.role === 'EXI').length, 1);
  assert.equal(new Set(placeXI(mk(['POR', 'LTD', 'LTD', 'CEN', 'LTI', 'MC', 'MC', 'MC', 'EXI', 'EXI', 'EXD'])).players.map(p => p.x + ',' + p.y)).size, 11);
});
test('bestXI: elige por rol, deja fuera a bajas y sancionados', () => {
  const squad = [
    { id: 'g', pos: 'POR', role: 'POR', pct: 90 }, { id: 'l1', pos: 'DEF', role: 'LTI', pct: 90 }, { id: 'l2', pos: 'DEF', role: 'LTI', pct: 60 },
    { id: 'c1', pos: 'DEF', role: 'CEN', pct: 80 }, { id: 'c2', pos: 'DEF', role: 'CEN', pct: 70 }, { id: 'd1', pos: 'DEF', role: 'LTD', pct: 70 },
    { id: 'm1', pos: 'MED', role: 'MCD', pct: 80 }, { id: 'm2', pos: 'MED', role: 'MC', pct: 80 }, { id: 'm3', pos: 'MED', role: 'MC', pct: 70 },
    { id: 'e1', pos: 'DEL', role: 'EXI', pct: 80 }, { id: 'e2', pos: 'DEL', role: 'EXD', pct: 80 }, { id: 'f1', pos: 'DEL', role: 'DC', pct: 90 }
  ];
  squad[1].status = 'baja';
  const ids = bestXI(squad, '4-3-3').map(p => p.id);
  assert.equal(ids.length, 11);
  assert.ok(!ids.includes('l1') && ids.includes('l2'), 'el lateral de baja lo cubre el otro lateral');
});
test('roles.json: todos los jugadores tienen rol, existe en la liga y es coherente con su línea', () => {
  const patch = loadRoles(), ids = new Map(man.players.map(p => [p.id, p]));
  assert.equal(Object.keys(patch.roles).length, man.players.length);
  let bad = 0;
  for (const [id, r] of Object.entries(patch.roles)) {
    assert.ok(ROLES[r], `rol ${r}`); assert.ok(ids.has(id), `id ${id}`);
    if (ROLES[r].pos !== ids.get(id).pos) bad++;
  }
  assert.ok(bad < man.players.length * 0.2, `demasiados roles fuera de su línea: ${bad}`);
  for (const p of man.players) if (p.pos === 'POR') assert.equal(patch.roles[p.id], 'POR');
});
test('applyRoles + relayoutLineups dejan 11 en cada once y sin solapes', () => {
  const m = structuredClone(man);
  assert.ok(applyRoles(m, loadRoles()) > 500);
  assert.equal(relayoutLineups(m), 20);
  for (const t of m.teams) {
    assert.equal(t.lineup.players.length, 11);
    assert.equal(new Set(t.lineup.players.map(p => p.x + ',' + p.y)).size, 11, t.name);
  }
});
test('/equipos lleva los datos de los 20 equipos y /equipos.js no lo captura la ruta', () => {
  const m = structuredClone(man); applyRoles(m, loadRoles());
  const r = renderPage('/equipos', m);
  assert.equal(r.status, 200);
  const json = JSON.parse(r.body.match(/id="eq-data">([\s\S]*?)<\/script>/)[1]);
  assert.equal(json.teams.length, 20);
  assert.ok(json.teams.every(t => t.xi.length === 11 && /^\d(-\d){1,3}$/.test(t.formation)));
  assert.equal(renderPage('/equipos.js', m), null);
  assert.equal(renderPage('/equipo/barcelona', m).status, 200);
});
test('la web respeta el once colocado a mano y etiqueta el rol según el sitio', () => {
  const m = structuredClone(man); applyRoles(m, loadRoles());
  const t = m.teams[0], first = t.lineup.players[1];
  first.x = 50; first.y = 33; // lo arrastran a la mediapunta desde el panel
  const r = renderPage('/equipos', m);
  const json = JSON.parse(r.body.match(/id="eq-data">([\s\S]*?)<\/script>/)[1]);
  const mov = json.teams[0].xi.find(p => p.id === first.id);
  assert.equal(mov.x, 50); assert.equal(mov.y, 33); assert.equal(mov.role, 'MCO');
});
