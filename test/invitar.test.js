process.env.GAME_DB = ':memory:';
const { test } = await import('node:test');
const assert = (await import('node:assert/strict')).default;
const game = await import('../src/game.js');

const teams = Array.from({ length: 6 }, (_, i) => ({ id: String(i + 1), name: 'Club ' + (i + 1), lineup: null }));
const players = teams.flatMap(t => Array.from({ length: 12 }, (_, j) => ({ id: `${t.id}0${String(j).padStart(2, '0')}`, team: t.id, name: 'J' + j, pos: 'MED', pct: 50 - j, status: 'ok' })));
const doc = { season: '2026-27', teams, players, matches: [{ round: 1, home: '1', away: '2', date: '2026-08-15T17:00:00.000Z', gh: null, ga: null }] };
let clock = new Date('2026-08-10T10:00:00Z');
game.deps.manual = () => doc; game.deps.now = () => clock;
game.syncMatches(doc);

test('invitar a un amigo: +10 Fives cuando el amigo juega su primera jornada, con tope', () => {
  const a = game.register({ email: 'a@x.com', name: 'Ana', password: 'secreto123' }).user.id;
  const lg = game.createLeague(a, { name: 'Liga', clubs: ['1', '2', '3', '4', '5'] });
  const b = game.register({ email: 'b@x.com', name: 'Beto', password: 'secreto123' }).user.id;
  game.joinLeague(b, { code: lg.code, clubs: ['1', '2', '3', '4', '6'], ref: a });
  assert.equal(game.wallet(a, lg.id).invite.invited, 1);
  assert.equal(game.wallet(a, lg.id).referral, 0); // aún no ha jugado
  game.savePrediction(b, { matchId: '1-2', pick: '1' });
  doc.matches[0].gh = 1; doc.matches[0].ga = 0; clock = new Date('2026-08-16T10:00:00Z'); game.syncMatches(doc);
  assert.equal(game.wallet(a, lg.id).referral, 10);
  assert.equal(game.wallet(a, lg.id).balance - game.wallet(a, lg.id).earned, 10);
  assert.equal(game.wallet(b, lg.id).referral, 0); // el invitado no cobra por ser invitado
  // no vale invitarse a uno mismo, ni que invite alguien que no está en la liga
  const c = game.register({ email: 'c@x.com', name: 'Cris', password: 'secreto123' }).user.id;
  game.joinLeague(c, { code: lg.code, clubs: ['1', '2', '3', '4', '5'], ref: c });
  const d = game.register({ email: 'd@x.com', name: 'Dani', password: 'secreto123' }).user.id;
  game.joinLeague(d, { code: lg.code, clubs: ['1', '2', '3', '4', '5'], ref: 9999 });
  assert.equal(game.wallet(a, lg.id).invite.invited, 1);
});
