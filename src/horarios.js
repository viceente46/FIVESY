import fs from 'node:fs';
import { madridToISO } from './calendar.js';

// Horarios confirmados que se cargan desde el código (src/horarios.json). En Render el calendario guardado desde el panel
// manda sobre el del repositorio, así que esto se aplica sobre él al arrancar. Solo toca partidos sin hora real.
const timeFmt = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const unconfirmed = m => !!m.tbc || timeFmt.format(new Date(m.date)) === '00:00';

export function loadHorarios(file = new URL('./horarios.json', import.meta.url)) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')).partidos || []; } catch { return []; }
}

// Devuelve cuántos partidos cambió (y modifica manual en el sitio)
export function applyHorarios(manual, list) {
  let n = 0;
  for (const h of list || []) {
    const m = (manual?.matches || []).find(x => x.round === h.round && String(x.home) === String(h.home) && String(x.away) === String(h.away));
    const mt = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)$/.exec(h.at || '');
    if (!m || !mt || !unconfirmed(m) || m.gh !== null && m.gh !== undefined) continue;
    const iso = madridToISO(+mt[1], +mt[2], +mt[3], +mt[4], +mt[5]);
    const tbc = !!h.tbc;
    if (m.date === iso && !!m.tbc === tbc) continue;
    m.date = iso; m.tbc = tbc; n++;
  }
  return n;
}
