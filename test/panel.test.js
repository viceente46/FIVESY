import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Arranca src/db.js en un proceso aparte, con su propia carpeta de datos, para simular reinicios del servidor
function run(dir, code, extra = {}) {
  const r = spawnSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', code], {
    cwd: ROOT, encoding: 'utf8', env: { ...process.env, DATA_DIR: dir, GAME_DB: path.join(dir, 'game.db'), BACKUP_REPO: '', BACKUP_TOKEN: '', ...extra }
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}
const manualIn = dir => JSON.parse(fs.readFileSync(path.join(dir, 'manual.json'), 'utf8'));

test('lo guardado en el panel sobrevive a un reinicio con el disco vacío', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fv-panel-'));
  fs.writeFileSync(path.join(dir, 'manual.json'), JSON.stringify({ season: 's', teams: [], players: [{ id: '1', pos: 'MED' }], matches: [] }));
  // Primer arranque: guarda la versión actual y el panel cambia la posición de un jugador
  run(dir, `const { mirrorPanelFile } = await import('./src/db.js');
    const fs = await import('node:fs'); const f = '${dir}/manual.json';
    const m = JSON.parse(fs.readFileSync(f, 'utf8')); m.players[0].pos = 'DEF';
    fs.writeFileSync(f, JSON.stringify(m)); mirrorPanelFile('manual.json', fs.readFileSync(f, 'utf8'));`);
  // Render reinicia o despliega: el disco vuelve a la versión del repositorio, pero la base de datos se conserva
  fs.writeFileSync(path.join(dir, 'manual.json'), JSON.stringify({ season: 's', teams: [], players: [{ id: '1', pos: 'MED' }], matches: [] }));
  run(dir, `await import('./src/db.js');`);
  assert.equal(manualIn(dir).players[0].pos, 'DEF');
});

test('sin cambios en el panel no se toca nada, y PANEL_FROM_REPO=1 fuerza la versión del repositorio', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fv-panel-'));
  const repo = JSON.stringify({ season: 's', teams: [], players: [{ id: '1', pos: 'MED' }], matches: [] });
  fs.writeFileSync(path.join(dir, 'manual.json'), repo);
  run(dir, `await import('./src/db.js');`); // primera vez: guarda lo que hay
  assert.equal(fs.readFileSync(path.join(dir, 'manual.json'), 'utf8'), repo);
  run(dir, `const { mirrorPanelFile } = await import('./src/db.js'); mirrorPanelFile('manual.json', JSON.stringify({ season: 'panel', teams: [], players: [], matches: [] }));`);
  run(dir, `await import('./src/db.js');`, { PANEL_FROM_REPO: '1' });
  assert.equal(manualIn(dir).season, 's'); // con la bandera manda el repositorio
  assert.equal(manualIn(dir).players.length, 1);
});
