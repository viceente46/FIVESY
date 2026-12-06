// Datos "en vivo" para mostrar: porcentajes de titularidad recalculados y tarjetas. No se guardan en manual.json (así no se
// acumulan ni pisan lo que se edita en el panel): se calculan al servir. Es una copia; el original no cambia.
// pct = mezcla de la titularidad guardada y de cuántos de los últimos onces oficiales (hasta 6) ha sido titular.
// Con más onces oficiales pesa más lo observado (n/(n+3)). Baja o sancionado = 0 %; duda = ×0,6.
export function liveManual(manual, { cards = {}, recent = {} } = {}) {
  const players = manual.players.map(p => {
    const hist = recent[p.team] || [];
    let pct = p.pct;
    if (hist.length) {
      const n = hist.length, s = hist.filter(ids => ids.includes(p.id)).length, w = n / (n + 3);
      pct = Math.round(w * 100 * (s / n) + (1 - w) * p.pct);
    }
    const code = cards[p.id]?.code || null;
    const susp = code === 'R' || code === 'Y5';
    if (p.status === 'baja' || susp) pct = 0; else if (p.status === 'duda') pct = Math.round(pct * 0.6);
    return { ...p, pct, card: code, ...(susp ? { susp: true } : {}) };
  });
  return { ...manual, players };
}
export const isOut = p => p.status === 'baja' || p.susp === true;
