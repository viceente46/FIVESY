// Motor de puntuación del juego. Todo son funciones puras: sin base de datos ni reloj.
// Reglas según el documento de diseño (apartado 4).

export const RESULT_POINTS = 10;
export const LINEUP_TABLE = [4, 2, 1]; // 0, 1 y 2 errores; 3 o más = 0
export const POINTS_PER_COIN = 10;

// Resultado real 1/X/2 a partir de los goles. null si el partido no ha acabado.
export function actualResult(gh, ga) {
  if (!Number.isInteger(gh) || !Number.isInteger(ga)) return null;
  return gh > ga ? '1' : gh < ga ? '2' : 'X';
}

export function resultPoints(pick, actual) {
  return pick && actual && pick === actual ? RESULT_POINTS : 0;
}

// Errores = jugadores de tu once que no están en el oficial. Se compara el conjunto, no la posición.
export function lineupErrors(predicted, official) {
  const off = new Set(official.map(String));
  const mine = new Set(predicted.map(String));
  let hits = 0;
  for (const id of mine) if (off.has(id)) hits++;
  return Math.max(0, 11 - hits);
}

export const lineupPoints = errors => LINEUP_TABLE[errors] ?? 0;

// Penalización opcional (apartado 4.4). Desactivada por defecto: se recomienda empezar sin ella.
export function lineupPenalty(errors) {
  if (errors >= 10) return -3;
  if (errors >= 8) return -2;
  if (errors >= 6) return -1;
  return 0;
}

// ---------- Reglas v2 ----------
// Más divertidas: el once puntúa por jugador acertado (casi siempre ganas algo), hay bonus por acertar lo que
// pocos aciertan y un capitán por jornada que puntúa doble. Las ligas antiguas siguen con las reglas v1.
export const V2 = {
  perHit: 1,            // puntos por cada titular acertado
  bonus10: 3,           // extra si aciertas 10 de 11
  bonus11: 5,           // extra si aciertas los 11 (sustituye al de 10)
  rarityBonus: 5,       // extra por acertar un resultado que pocos acertaron
  rarityShare: 0.25,    // «pocos» = menos del 25 % de los participantes eligió ese resultado
  rarityMinVoters: 5,   // con menos votos no hay bonus: no sería fiable
  captainMultiplier: 2
};

export function lineupPointsV2(errors) {
  const hits = Math.max(0, 11 - errors);
  return hits * V2.perHit + (hits === 11 ? V2.bonus11 : hits === 10 ? V2.bonus10 : 0);
}

// share = parte de los votantes que eligió el resultado correcto (0..1); voters = nº de votantes del partido
export function rarityPoints(correct, share, voters) {
  return correct && voters >= V2.rarityMinVoters && share < V2.rarityShare ? V2.rarityBonus : 0;
}

// ---------- Monedas y potenciadores (solo reglas v2) ----------
// Se compran con monedas antes de que empiece el partido y se pueden devolver (reembolso completo) mientras siga abierto.
//  · Escudo: si fallas el 1/X/2 de ese partido, te llevas 4 puntos de consolación (cuentan para el capitán).
//  · Turbo: suma un 50 % más a lo que puntúe ese club en ese partido (capitán incluido). Máximo uno por jornada.
// Invitar a un amigo: +10 Fives cuando el amigo juega su primera jornada, con un máximo de amigos por liga
export const REFERRAL_COINS = 10;
export const REFERRAL_MAX = 5;
export const STARTER_COINS = 0;  // Cada liga empieza con 0 Fives: se ganan con los puntos de esa liga
export const BOOSTS = {
  shield: { cost: 10, label: 'Escudo', consolation: 4 },
  turbo: { cost: 20, label: 'Turbo', share: 0.5, perRound: 1 }
};

// Puntos de un club en un partido para un usuario.
// pick: '1'|'X'|'2'|null · lineup: ids|null · official: ids|null (aún sin publicar)
// opts: { rules: 'v1'|'v2', penalty, captain: boolean, rarity: { share, voters } }
// Copa: acertar quién pasa de ronda (también con prórroga o penaltis)
export const QUALIFY_POINTS = 5;
// Fallar quién pasa resta puntos (solo si se había elegido a alguien; sin elección no suma ni resta)
export const QUALIFY_PENALTY = 10;
// Solo se puede apostar por quién pasa en este número de partidos por ronda de Copa
export const QUALIFY_MAX = 2;

export function scoreClubMatch({ pick, lineup, official, gh, ga }, { rules = 'v1', penalty = false, captain = false, rarity = null, qualify = null, boosts = [] } = {}) {
  const actual = actualResult(gh, ga);
  const result = { pick: pick || null, actual, points: resultPoints(pick, actual) };
  const v2 = rules === 'v2';
  const bonus = v2 && rarity ? rarityPoints(result.points > 0, rarity.share, rarity.voters) : 0;
  let lineupPart = null;
  if (official) {
    const errors = lineup && lineup.length === 11 ? lineupErrors(lineup, official) : 11;
    const pen = !v2 && penalty ? lineupPenalty(errors) : 0;
    lineupPart = { errors, hits: 11 - errors, points: v2 ? lineupPointsV2(errors) : lineupPoints(errors), penalty: pen };
  }
  const qual = v2 && qualify && qualify.actual ? { pick: qualify.pick || null, actual: qualify.actual, points: qualify.pick === qualify.actual ? QUALIFY_POINTS : qualify.pick ? -QUALIFY_PENALTY : 0 } : null;
  const shield = v2 && boosts.includes('shield') && pick && actual && result.points === 0 ? BOOSTS.shield.consolation : 0;
  const base = result.points + bonus + shield + (qual ? qual.points : 0) + (lineupPart ? lineupPart.points + lineupPart.penalty : 0);
  const mult = v2 && captain ? V2.captainMultiplier : 1;
  const turbo = v2 && boosts.includes('turbo') && base > 0 ? Math.round(base * mult * BOOSTS.turbo.share) : 0;
  return { result, bonus, shield, turbo, boosts: v2 ? boosts : [], qualify: qual, lineup: lineupPart, captain: v2 && captain, base, total: base * mult + turbo, pendingLineup: !official, live: !Number.isInteger(gh) };
}

// Máximo de puntos de una jornada según cuántos de tus clubes juegan (apartado 4.3): 14 por club.
export const maxForRound = clubsPlaying => clubsPlaying * (RESULT_POINTS + LINEUP_TABLE[0]);

// Máximo v2 de una jornada (sin contar el bonus por rareza): 10 + 16 por club y un capitán que duplica uno.
// Copa: como la Liga más 5 por acertar quién pasa
export const maxForRoundCopa = clubsPlaying => (clubsPlaying ? (RESULT_POINTS + 11 + V2.bonus11) * (clubsPlaying + 1) + QUALIFY_POINTS * (Math.min(QUALIFY_MAX, clubsPlaying) + 1) : 0);
export const maxForRoundV2 = clubsPlaying => (clubsPlaying ? (RESULT_POINTS + 11 + V2.bonus11) * (clubsPlaying + 1) : 0);

// Monedas virtuales (apartado 5.1): 1 moneda por cada 10 puntos; el resto se conserva.
export function coinsFromPoints(totalPoints, spent = 0) {
  const earned = Math.floor(Math.max(0, totalPoints) / POINTS_PER_COIN);
  return { earned, spent, balance: Math.max(0, earned - spent), carry: Math.max(0, totalPoints) % POINTS_PER_COIN };
}
