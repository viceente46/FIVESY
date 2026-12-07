// Analítica propia, gratuita y sin datos personales: solo contadores por día, origen y tipo (sin cookies, IP ni identificadores).
// Tipos: click (entra por /r/<origen>), visit (1 por navegador y día), open_app (abre la app instalada, 1 por día), install (appinstalled), signup.
export const KINDS = ['click', 'visit', 'open_app', 'install', 'signup'];
const CLIENT_KINDS = new Set(['visit', 'open_app', 'install']);
export const cleanSrc = s => { s = String(s ?? '').toLowerCase().trim(); return /^[a-z0-9_-]{1,24}$/.test(s) ? s : 'directo'; };
const today = () => new Date().toISOString().slice(0, 10);

export function track(db, kind, src, day = today()) {
  if (!KINDS.includes(kind)) return false;
  db.prepare('INSERT INTO visits (day, src, kind, n) VALUES (?,?,?,1) ON CONFLICT(day, src, kind) DO UPDATE SET n = n + 1').run(day, cleanSrc(src), kind);
  return true;
}
export const trackFromClient = (db, kind, src) => CLIENT_KINDS.has(kind) && track(db, kind, src);

export function stats(db, days = 30) {
  days = Math.min(365, Math.max(1, Number(days) || 30));
  const since = new Date(Date.now() - (days - 1) * 86400000).toISOString().slice(0, 10);
  const rows = db.prepare('SELECT day, src, kind, n FROM visits WHERE day >= ? ORDER BY day').all(since);
  const total = {}, bySrc = {}, byDay = {};
  for (const r of rows) {
    total[r.kind] = (total[r.kind] || 0) + r.n;
    (bySrc[r.src] ||= {})[r.kind] = ((bySrc[r.src] ||= {})[r.kind] || 0) + r.n;
    (byDay[r.day] ||= {})[r.kind] = (byDay[r.day][r.kind] || 0) + r.n;
  }
  const one = sql => db.prepare(sql).get();
  const game = {
    users: one('SELECT COUNT(*) n FROM users').n,
    leagues: one('SELECT COUNT(*) n FROM leagues').n,
    // jugadores que han guardado al menos un once o un pronóstico
    withPicks: one('SELECT COUNT(*) n FROM (SELECT user_id FROM lineup_picks UNION SELECT user_id FROM result_picks)').n,
    active7d: one(`SELECT COUNT(*) n FROM (SELECT user_id FROM lineup_picks WHERE updated_at >= datetime('now','-7 days') UNION SELECT user_id FROM result_picks WHERE updated_at >= datetime('now','-7 days'))`).n,
    signupsBySrc: Object.fromEntries(db.prepare("SELECT COALESCE(src,'directo') s, COUNT(*) n FROM users GROUP BY s").all().map(r => [r.s, r.n])),
  };
  const conv = {};
  for (const [s, v] of Object.entries(bySrc)) conv[s] = v.visit ? Math.round(100 * (v.signup || 0) / v.visit) + '%' : null;
  return { days, since, total, bySrc, byDay, game, signupPerVisit: conv };
}
