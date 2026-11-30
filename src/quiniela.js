import { standings } from './table.js';

// Quiniela: probabilidad de 1 / X / 2 de cada partido con un modelo de goles de Poisson.
// Fuerza de cada equipo = mezcla de su posición esperada (al principio) y de su rendimiento real
// (puntos y diferencia de goles por partido), que va pesando más con cada partido jugado.
// Ventaja de campo y bajas/dudas ajustan los goles esperados.
const AVG_GOALS = 1.35; // goles por equipo y partido
const HOME_BOOST = 1.12;
const K = 0.85; // cuánto pesa la diferencia de fuerza en los goles
const MAX_GOALS = 8;
const DRAW_BOOST = 1.08; // el Poisson independiente se queda corto con los empates

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fact = n => (n <= 1 ? 1 : n * fact(n - 1));
const pois = (l, k) => Math.exp(-l) * l ** k / fact(k);

export function teamStrengths(m) {
  const n = m.teams.length;
  const table = Object.fromEntries(standings(m.teams.map(t => t.id), m.matches.filter(x => x.gh !== null && x.gh !== undefined)).map(r => [r.team, r]));
  const out = {};
  for (const t of m.teams) {
    const prior = n > 1 ? 1 - 2 * ((t.rank || 10) - 1) / (n - 1) : 0;
    const r = table[t.id];
    const pj = r?.pj || 0;
    const perf = pj ? clamp(0.6 * ((r.pts / pj) - 1.37) / 1.37 + 0.4 * (r.dg / pj) / 2, -1, 1) : 0;
    const w = pj / (pj + 8);
    const squad = m.players.filter(p => p.team === t.id);
    const bajas = squad.filter(p => p.status === 'baja').length, dudas = squad.filter(p => p.status === 'duda').length;
    out[t.id] = { s: (1 - w) * prior + w * perf, avail: clamp(1 - 0.02 * bajas - 0.01 * dudas, 0.9, 1), bajas, dudas, pj };
  }
  return out;
}

export function predict(home, away) {
  const lh = AVG_GOALS * HOME_BOOST * Math.exp(K * (home.s - away.s) / 2) * home.avail;
  const la = AVG_GOALS / HOME_BOOST * Math.exp(-K * (home.s - away.s) / 2) * away.avail;
  let p1 = 0, px = 0, p2 = 0, best = { p: -1, h: 1, a: 1 };
  for (let h = 0; h <= MAX_GOALS; h++) for (let a = 0; a <= MAX_GOALS; a++) {
    let p = pois(lh, h) * pois(la, a);
    if (h === a) p *= DRAW_BOOST;
    if (h > a) p1 += p; else if (h === a) px += p; else p2 += p;
    if (p > best.p) best = { p, h, a };
  }
  const t = p1 + px + p2;
  return { p: [p1 / t, px / t, p2 / t], xg: [lh, la], score: [best.h, best.a] };
}

export function quiniela(m, round) {
  const S = teamStrengths(m);
  const rounds = [...new Set(m.matches.map(x => x.round))].sort((a, b) => a - b);
  const now = Date.now();
  const open = x => x.gh === null || x.gh === undefined;
  const upcoming = rounds.find(r => m.matches.some(x => x.round === r && open(x) && new Date(x.date).getTime() >= now - 3 * 36e5));
  const cur = rounds.includes(round) ? round : upcoming || rounds[rounds.length - 1];
  const name = Object.fromEntries(m.teams.map(t => [t.id, t.name]));
  const matches = m.matches.filter(x => x.round === cur).sort((a, b) => a.date.localeCompare(b.date)).map(x => {
    const pr = predict(S[x.home], S[x.away]);
    const pct = pr.p.map(v => Math.round(v * 100));
    const order = [0, 1, 2].sort((i, j) => pr.p[j] - pr.p[i]);
    const real = open(x) ? null : x.gh > x.ga ? 0 : x.gh === x.ga ? 1 : 2;
    return {
      id: x.id, home: x.home, away: x.away, homeName: name[x.home], awayName: name[x.away], date: x.date, tbc: x.tbc === true,
      gh: open(x) ? null : x.gh, ga: open(x) ? null : x.ga, real, pct, order,
      margin: Math.round((pr.p[order[0]] - pr.p[order[1]]) * 100), score: pr.score,
      notes: [S[x.home].bajas + S[x.home].dudas ? `${name[x.home]}: ${S[x.home].bajas} bajas, ${S[x.home].dudas} dudas` : '', S[x.away].bajas + S[x.away].dudas ? `${name[x.away]}: ${S[x.away].bajas} bajas, ${S[x.away].dudas} dudas` : ''].filter(Boolean)
    };
  });
  return { round: cur, rounds, matches };
}
