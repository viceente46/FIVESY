process.env.GAME_DB = ':memory:';
const { test } = await import('node:test');
const assert = (await import('node:assert/strict')).default;
const { db } = await import('../src/db.js');
const { track, trackFromClient, stats, cleanSrc } = await import('../src/analytics.js');
const game = await import('../src/game.js');

test('cleanSrc solo admite etiquetas seguras', () => {
  assert.equal(cleanSrc('X'), 'x'); assert.equal(cleanSrc('promo_1'), 'promo_1');
  assert.equal(cleanSrc('<script>'), 'directo'); assert.equal(cleanSrc(''), 'directo'); assert.equal(cleanSrc('a'.repeat(30)), 'directo');
});
test('cuenta por día, origen y tipo; el cliente no puede inventar clics ni altas', () => {
  track(db, 'click', 'x'); track(db, 'click', 'x');
  assert.equal(trackFromClient(db, 'visit', 'x'), true);
  assert.equal(trackFromClient(db, 'install', 'x'), true);
  assert.equal(trackFromClient(db, 'signup', 'x'), false);
  assert.equal(trackFromClient(db, 'click', 'x'), false);
  assert.equal(track(db, 'otra', 'x'), false);
  const s = stats(db, 7);
  assert.deepEqual(s.total, { click: 2, visit: 1, install: 1 });
  assert.equal(s.bySrc.x.install, 1);
});
test('el registro guarda el origen y suma un alta', () => {
  game.register({ email: 'a@b.es', name: 'Ana', password: '12345678', src: 'x' });
  game.register({ email: 'c@d.es', name: 'Beto', password: '12345678' });
  const s = stats(db, 7);
  assert.equal(s.game.users, 2); assert.deepEqual(s.game.signupsBySrc, { x: 1, directo: 1 });
  assert.equal(s.total.signup, 2); assert.equal(s.signupPerVisit.x, '100%');
});
