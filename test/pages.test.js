import test from 'node:test';
import assert from 'node:assert/strict';
import { renderPage } from '../src/pages.js';

const teams = [
  { id: '1', name: 'Alfa <b>FC</b>', code: 'ALF', lineup: null },
  { id: '2', name: 'Beta', code: 'BET', lineup: null }
];
const players = ['1', '2'].flatMap(t => Array.from({ length: 14 }, (_, i) => ({ id: `${t}${i}`, team: t, name: `Jugador ${t}-${i}`, pos: i === 0 ? 'POR' : i < 5 ? 'DEF' : i < 9 ? 'MED' : 'DEL', pct: 90 - i, status: i === 13 ? 'baja' : 'ok' })));
const future = new Date(Date.now() + 5 * 864e5).toISOString();
const doc = { updatedAt: new Date().toISOString(), teams, players, matches: [
  { round: 1, home: '1', away: '2', date: '2026-08-15T17:00:00.000Z', gh: 2, ga: 1 },
  { round: 2, home: '2', away: '1', date: future, gh: null, ga: null }
] };

test('páginas principales responden con HTML y metadatos', () => {
  const t = renderPage('/equipo/alfa-b-fc-b', doc);
  assert.equal(t.status, 200);
  assert.match(t.body, /<title>Alineación probable del Alfa &lt;b&gt;FC&lt;\/b&gt;/);
  assert.match(t.body, /application\/ld\+json/);
  assert.ok(!t.body.includes('<b>FC</b>'), 'el nombre se escapa');
  assert.equal(renderPage('/jornada/2', doc).status, 200);
  assert.equal(renderPage('/equipos', doc).status, 200);
  assert.equal(renderPage('/partido/beta-vs-alfa-b-fc-b', doc).status, 200);
});

test('404 para rutas desconocidas y redirección de /jornada a la próxima', () => {
  assert.equal(renderPage('/equipo/nada', doc).status, 404);
  assert.equal(renderPage('/jornada/99', doc).status, 404);
  const r = renderPage('/jornada', doc);
  assert.equal(r.status, 302);
  assert.equal(r.location, '/jornada/2');
});

test('sitemap incluye equipos, jornadas y partidos; robots bloquea admin y api', () => {
  const s = renderPage('/sitemap.xml', doc).body;
  assert.equal((s.match(/<loc>/g) || []).length, 2 + 2 + 2 + 2);
  const r = renderPage('/robots.txt', null).body;
  assert.match(r, /Disallow: \/admin\.html/);
  assert.match(r, /Disallow: \/api\//);
});

test('rutas ajenas no se tocan', () => {
  assert.equal(renderPage('/index.html', doc), null);
  assert.equal(renderPage('/api/liga', doc), null);
});

test('un equipo sin jugadores enseña un aviso, no un campo vacío', () => {
  const vacio = { ...doc, teams: [...doc.teams, { id: '3', name: 'Gamma', code: 'GAM', lineup: null }], matches: [...doc.matches, { round: 2, home: '3', away: '1', date: future, gh: null, ga: null }] };
  const r = renderPage('/equipo/gamma', vacio);
  assert.equal(r.status, 200);
  assert.match(r.body, /todavía no está cargada/);
  assert.ok(!r.body.includes('class="pitch"'));
});
