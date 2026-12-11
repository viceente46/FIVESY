import fs from 'node:fs';

// Parche de estados de jugadores que se aplica UNA sola vez por id, para actualizar lesionados sin pisar luego el panel.
// Lleva listas baja / duda / ok y, aparte, "sanciones" (tarjeta roja / quinta amarilla) que se enseñan al servir.
export function loadEstados(file = new URL('./estados.json', import.meta.url)) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}
// Aplica baja / duda / ok. 'ok' solo quita una baja o duda. Devuelve cuántos cambió (y modifica manual en el sitio).
export function applyEstados(manual, patch) {
  let n = 0;
  const set = (list, status, only) => {
    for (const b of list || []) {
      const p = manual?.players?.find(x => x.id === String(b.id));
      if (p && p.status !== status && (!only || only.includes(p.status))) { p.status = status; n++; }
    }
  };
  set(patch?.baja, 'baja'); set(patch?.duda, 'duda'); set(patch?.ok, 'ok', ['baja', 'duda']);
  return n;
}
// Sanciones vigentes { [idJugador]: { code: 'R'|'Y5', note } }: valen hasta 3 h después de que su equipo juegue la ronda del parche.
export function activeSanciones(manual, patch, now = Date.now()) {
  const out = {};
  for (const s of patch?.sanciones || []) {
    const p = manual?.players?.find(x => x.id === String(s.id)); if (!p) continue;
    const m = manual.matches.find(x => x.round === patch.ronda && (x.home === p.team || x.away === p.team));
    if (m && now > new Date(m.date).getTime() + 3 * 3600e3) continue;
    out[p.id] = { code: s.code === 'R' ? 'R' : 'Y5', note: s.note || '' };
  }
  return out;
}

// Parche de posiciones (una sola vez por id): { id, pos: [{ id, pos: 'POR'|'DEF'|'MED'|'DEL' }] }
export function loadPosiciones(file = new URL('./posiciones.json', import.meta.url)) { return loadEstados(file); }
export function applyPosiciones(manual, patch) {
  let n = 0;
  for (const b of patch?.pos || []) {
    const p = manual?.players?.find(x => x.id === String(b.id));
    if (p && ['POR', 'DEF', 'MED', 'DEL'].includes(b.pos) && p.pos !== b.pos) { p.pos = b.pos; n++; }
  }
  return n;
}
