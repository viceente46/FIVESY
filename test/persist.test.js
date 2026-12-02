process.env.GAME_DB = ':memory:';
const { test } = await import('node:test');
const assert = (await import('node:assert/strict')).default;
const http = await import('node:http');
const fs = await import('node:fs');
const os = await import('node:os');
const path = await import('node:path');
const { DatabaseSync } = await import('node:sqlite');
const persist = await import('../src/persist.js');

// GitHub simulado: solo lo que usa persist.js
function fakeGithub({ privateRepo = true, repoStatus = 200 } = {}) {
  const st = { content: null, sha: null, puts: 0, n: 0 };
  const server = http.createServer((req, res) => {
    let body = ''; req.on('data', d => (body += d));
    req.on('end', () => {
      const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
      if (req.headers.authorization !== 'Bearer tok') return send(401, { message: 'Bad credentials' });
      const u = req.url.split('?')[0];
      if (u === '/repos/o/r') return repoStatus === 200 ? send(200, { private: privateRepo }) : send(repoStatus, { message: 'Not Found' });
      if (u === '/repos/o/r/contents/game.db.enc' && req.method === 'GET') return st.content ? send(200, { sha: st.sha }) : send(404, { message: 'Not Found' });
      if (u.startsWith('/repos/o/r/git/blobs/')) return send(200, { content: st.content.toString('base64'), encoding: 'base64' });
      if (u === '/repos/o/r/contents/game.db.enc' && req.method === 'PUT') {
        const b = JSON.parse(body);
        if (st.sha && b.sha !== st.sha) return send(409, { message: 'sha mismatch' });
        st.content = Buffer.from(b.content, 'base64'); st.sha = 'sha' + ++st.n; st.puts++;
        return send(200, { content: { sha: st.sha } });
      }
      send(404, { message: 'no' });
    });
  });
  return new Promise(r => server.listen(0, () => r({ server, st, url: `http://127.0.0.1:${server.address().port}` })));
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'fv-'));
function config(url, extra = {}) {
  Object.assign(process.env, { BACKUP_REPO: 'o/r', BACKUP_TOKEN: 'tok', BACKUP_SECRET: 's3creta', BACKUP_API: url, ...extra });
}
const newDb = file => { const d = new DatabaseSync(file); d.exec('PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT)'); return d; };

test('cifrado: ida y vuelta, y no se descifra con otra clave', () => {
  const c = persist.encrypt(Buffer.from('hola'), 'a');
  assert.equal(persist.decrypt(c, 'a').toString(), 'hola');
  assert.throws(() => persist.decrypt(c, 'b'), /descifrar/);
  assert.ok(!c.includes('hola'));
});

test('sin configurar no hace nada', async () => {
  for (const k of ['BACKUP_REPO', 'BACKUP_TOKEN']) delete process.env[k];
  assert.equal(await persist.restore(path.join(tmp(), 'x.db')), 'desactivada');
});

test('copia y restauración: sobreviven los usuarios tras perder el disco', async () => {
  const gh = await fakeGithub(); config(gh.url);
  const d1 = path.join(tmp(), 'game.db');
  assert.equal(await persist.restore(d1), 'ninguna'); // primera vez: no hay copia
  const db1 = newDb(d1);
  db1.prepare('INSERT INTO users (name) VALUES (?)').run('Ana');
  assert.equal(await persist.backupNow(db1), 'subida');
  assert.equal(await persist.backupNow(db1), 'sin cambios'); // no hay cambios: no sube
  db1.prepare('INSERT INTO users (name) VALUES (?)').run('Bea');
  assert.equal(await persist.backupNow(db1), 'subida');
  assert.equal(gh.st.puts, 2);
  assert.ok(!gh.st.content.includes('Ana'), 'la copia en GitHub va cifrada');
  db1.close();
  // «Render reinicia»: disco nuevo y vacío
  const d2 = path.join(tmp(), 'game.db');
  assert.equal(await persist.restore(d2), 'github');
  const db2 = new DatabaseSync(d2);
  assert.deepEqual(db2.prepare('SELECT name FROM users ORDER BY id').all().map(r => r.name), ['Ana', 'Bea']);
  db2.close(); gh.server.close();
});

test('si hay base de datos local no la pisa', async () => {
  const gh = await fakeGithub(); config(gh.url);
  gh.st.content = persist.encrypt(Buffer.from('otra cosa'), 's3creta'); gh.st.sha = 'x';
  const d = path.join(tmp(), 'game.db'); newDb(d).close();
  assert.equal(await persist.restore(d), 'local');
  gh.server.close();
});

test('falla cerrado: sin acceso, clave distinta o falta clave → no arranca y no crea base vacía', async () => {
  let gh = await fakeGithub({ repoStatus: 404 }); config(gh.url);
  let d = path.join(tmp(), 'game.db');
  await assert.rejects(() => persist.restore(d), /repositorio/);
  assert.ok(!fs.existsSync(d)); gh.server.close();

  gh = await fakeGithub(); config(gh.url);
  gh.st.content = persist.encrypt(Buffer.from('datos'), 'otra'); gh.st.sha = 's';
  d = path.join(tmp(), 'game.db');
  await assert.rejects(() => persist.restore(d), /descifrar/);
  assert.ok(!fs.existsSync(d));

  config(gh.url, { BACKUP_SECRET: '' });
  await assert.rejects(() => persist.restore(path.join(tmp(), 'game.db')), /BACKUP_SECRET/);
  gh.server.close();
});

test('si GitHub falla al guardar, no rompe y deja el error visible', async () => {
  const gh = await fakeGithub(); config(gh.url, { BACKUP_TOKEN: 'mal' });
  const db = newDb(path.join(tmp(), 'g.db')); db.prepare('INSERT INTO users (name) VALUES (?)').run('Ana');
  assert.equal(await persist.backupNow(db), 'error');
  assert.match(persist.status().lastError, /repositorio|401/);
  gh.server.close();
});
