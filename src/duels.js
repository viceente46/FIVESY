// Duelos semanales: cada jornada cada participante se enfrenta a otro de su liga.
// Emparejamiento por «rotación de círculo» (round-robin): es determinista, no hace falta guardarlo,
// y en n-1 jornadas todos se enfrentan a todos exactamente una vez. Con número impar, uno descansa.
export const DUEL_WIN = 3, DUEL_DRAW = 1, DUEL_BYE = 1;

// ids: participantes (cualquier orden). Devuelve [[a, b], ...]; b es null si a descansa.
export function pairings(ids, round) {
  const list = [...ids].sort((x, y) => x - y);
  if (list.length < 2) return [];
  if (list.length % 2) list.push(null);
  const n = list.length;
  const rest = list.slice(1);
  const k = (Math.max(1, round) - 1) % (n - 1);
  const arr = [list[0], ...rest.slice(k), ...rest.slice(0, k)];
  const out = [];
  for (let i = 0; i < n / 2; i++) {
    const a = arr[i], b = arr[n - 1 - i];
    out.push(a === null ? [b, null] : [a, b]);
  }
  return out;
}

// Resultado de un duelo a partir de los puntos de la jornada de cada uno
export function duelOutcome(pa, pb) {
  if (pa === pb) return { winner: null, a: DUEL_DRAW, b: DUEL_DRAW };
  return pa > pb ? { winner: 'a', a: DUEL_WIN, b: 0 } : { winner: 'b', a: 0, b: DUEL_WIN };
}
