import fs from 'node:fs';

// Parche de estados de jugadores (baja) que se aplica UNA sola vez por id, para actualizar lesionados sin pisar luego el panel.
export function loadEstados(file = new URL('./estados.json', import.meta.url)) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}
// Pone status 'baja' a los jugadores del parche. Devuelve cuántos cambió (y modifica manual en el sitio).
export function applyEstados(manual, patch) {
  let n = 0;
  for (const b of patch?.baja || []) {
    const p = manual?.players?.find(x => x.id === String(b.id));
    if (p && p.status !== 'baja') { p.status = 'baja'; n++; }
  }
  return n;
}
