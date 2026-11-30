// Simulación: ¿gana el que sabe más (habilidad) o el que tiene suerte? Compara reglas v1 y v2.
// Uso: node src/simulate.js [usuarios=300] [temporadas=20]
import { scoreClubMatch } from './scoring.js';
import { pairings, duelOutcome } from './duels.js';

function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const corr = (x, y) => { const n = x.length, mx = x.reduce((a, b) => a + b) / n, my = y.reduce((a, b) => a + b) / n; let sxy = 0, sxx = 0, syy = 0; for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; } return sxy / Math.sqrt(sxx * syy); };

function season(seed, N, rules) {
  const R = rng(seed), CLUBS = 20, ROUNDS = 38;
  const users = Array.from({ length: N }, (_, i) => ({ i, skill: R(), clubs: [], total: 0, byRound: Array(ROUNDS).fill(0), zeros: 0, entries: 0 }));
  for (const u of users) { const pool = [...Array(CLUBS).keys()]; while (u.clubs.length < 5) u.clubs.push(pool.splice(Math.floor(R() * pool.length), 1)[0]); }
  const pred = Array.from({ length: CLUBS }, () => R()); // lo predecible que es la alineación de cada club
  for (let r = 0; r < ROUNDS; r++) {
    const order = [...Array(CLUBS).keys()].sort(() => R() - 0.5);
    const matches = []; for (let k = 0; k < CLUBS; k += 2) matches.push([order[k], order[k + 1]]);
    // resultado real: local 45%, empate 27%, visitante 28%
    const res = matches.map(() => { const x = R(); return x < 0.45 ? '1' : x < 0.72 ? 'X' : '2'; });
    // votos de resultado por partido (para rareza)
    const picks = users.map(u => matches.map(([h, a], m) => {
      if (!u.clubs.includes(h) && !u.clubs.includes(a)) return null;
      const acc = 0.36 + 0.14 * u.skill; // probabilidad de acertar
      if (R() < acc) return res[m];
      const others = ['1', 'X', '2'].filter(x => x !== res[m]); return others[Math.floor(R() * 2)];
    }));
    const stats = matches.map((_, m) => { const v = picks.map(p => p[m]).filter(Boolean); return { voters: v.length, share: v.length ? v.filter(x => x === res[m]).length / v.length : 0 }; });
    users.forEach((u, ui) => {
      const playing = u.clubs.filter(c => matches.some(([h, a]) => h === c || a === c));
      // capitán: elige el club con mejor predictibilidad observada con ruido; la habilidad reduce el ruido
      const cap = rules === 'v2' && playing.length ? playing.map(c => ({ c, s: pred[c] + (R() - 0.5) * (1.2 - u.skill) })).sort((a, b) => b.s - a.s)[0].c : null;
      let pts = 0;
      matches.forEach(([h, a], m) => {
        for (const c of [h, a].filter(x => u.clubs.includes(x))) {
          const pHit = Math.min(0.95, 0.5 + 0.3 * u.skill + 0.2 * (pred[c] - 0.5));
          let hits = 0; for (let k = 0; k < 11; k++) if (R() < pHit) hits++;
          const official = Array.from({ length: 11 }, (_, k) => 'p' + k);
          const lineup = official.map((p, k) => (k < hits ? p : 'x' + k));
          const gh = res[m] === '1' ? 1 : res[m] === '2' ? 0 : 1, ga = res[m] === '1' ? 0 : res[m] === '2' ? 1 : 1;
          const s = scoreClubMatch({ pick: picks[ui][m], lineup, official, gh, ga }, { rules, captain: cap === c, rarity: stats[m] });
          pts += s.total; u.entries++; if (s.lineup && s.lineup.points === 0 && rules === 'v1') u.zeros++; if (rules === 'v2' && hits === 0) u.zeros++;
        }
      });
      u.byRound[r] = pts; u.total += pts;
    });
  }
  return users;
}

function metrics(rules, N, seasons) {
  let r = 0, win5 = 0, trials = 0, duelSkill = 0, duelN = 0, zeros = 0, entries = 0;
  for (let s = 0; s < seasons; s++) {
    const us = season(1000 + s, N, rules);
    r += corr(us.map(u => u.skill), us.map(u => u.total));
    for (let g = 0; g + 5 <= us.length; g += 5) { const grp = us.slice(g, g + 5); const best = grp.reduce((a, b) => (b.skill > a.skill ? b : a)); const top = grp.reduce((a, b) => (b.total > a.total ? b : a)); trials++; if (best === top) win5++; }
    for (let g = 0; g + 6 <= us.length; g += 6) { const grp = us.slice(g, g + 6).map(u => ({ ...u, id: u.i })); for (let ro = 1; ro <= 38; ro++) for (const [a, b] of pairings(grp.map(u => u.id), ro)) { if (b === null) continue; const A = grp.find(u => u.id === a), B = grp.find(u => u.id === b); if (A.skill === B.skill) continue; const o = duelOutcome(A.byRound[ro - 1], B.byRound[ro - 1]); const better = A.skill > B.skill ? 'a' : 'b'; duelN++; if (o.winner === better) duelSkill++; } }
    zeros += us.reduce((a, u) => a + u.zeros, 0); entries += us.reduce((a, u) => a + u.entries, 0);
  }
  return { corr: r / seasons, r2: (r / seasons) ** 2, bestWinsLeague: win5 / trials, betterWinsDuel: duelSkill / duelN, zeroLineupShare: zeros / entries };
}

const N = Number(process.argv[2]) || 300, S = Number(process.argv[3]) || 20;
const out = {};
for (const rules of ['v1', 'v2']) out[rules] = metrics(rules, N, S);
console.log(JSON.stringify({ usuarios: N, temporadas: S, ...out }, null, 2));
