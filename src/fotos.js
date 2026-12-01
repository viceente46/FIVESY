// Busca en API-Football los equipos creados a mano (identificador 9000 en adelante) y rellena el escudo
// (apiId del equipo) y la foto de cada jugador, casando los nombres con la plantilla real.
// Uso:  npm run fotos               -> solo muestra qué encontraría (no cambia nada)
//       npm run fotos -- --aplicar  -> guarda los cambios en data/manual.json (con copia de seguridad)
//       npm run fotos -- --equipo 9001=797   -> fuerza el identificador de API-Football de un equipo
// Gasta unas 2 llamadas por equipo (el plan gratuito da 100 al día).
import { pathToFileURL } from 'node:url';

const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const STOP = new Set(['rc', 'rcd', 'cf', 'ud', 'cd', 'fc', 'sd', 'real', 'club', 'de', 'la', 'el', 'del', 'deportivo', 'atletico']);
const BAD = /\b(women|w|b|ii|juvenil|u\d\d|castilla|reserves?)\b/;

// Términos de búsqueda para un equipo: la frase sin siglas y después cada palabra, la más larga primero
export function searchTerms(name) {
  const toks = norm(name).split(' ').filter(t => t.length >= 3);
  const key = toks.filter(t => !STOP.has(t));
  // Con varias palabras, las ciudades grandes van al final: buscar «barcelona» devolvería antes al FC Barcelona que al Espanyol
  const CITY = new Set(['barcelona', 'madrid', 'sevilla', 'valencia']);
  const byLen = [...key].sort((a, b) => b.length - a.length);
  const ordered = key.length > 1 ? [...byLen.filter(t => !CITY.has(t)), ...byLen.filter(t => CITY.has(t))] : byLen;
  const all = [key.join(' '), ...ordered, ...toks].filter(Boolean);
  return [...new Set(all)];
}

// Elige entre los resultados de la búsqueda el equipo español masculino que más se parece al nombre
export function pickTeam(name, results) {
  const want = new Set(norm(name).split(' ').filter(t => t.length >= 3 && !STOP.has(t)));
  let best = null;
  for (const r of results) {
    const t = r.team;
    if (!t || t.national || r.team.country !== 'Spain' || BAD.test(norm(t.name))) continue;
    const toks = norm(t.name).split(' ').filter(x => x.length >= 3 && !STOP.has(x));
    const hit = toks.filter(x => want.has(x)).length;
    if (!hit) continue;
    const score = hit * 10 - (toks.length - hit);
    if (!best || score > best.score) best = { id: String(t.id), name: t.name, score };
  }
  return best;
}

// Casa jugadores del panel con la plantilla de la API: nombre completo y, si no, apellido + inicial
export function matchSquad(panel, api) {
  const A = api.map(p => ({ ...p, n: norm(p.name).split(' ') }));
  const out = new Map();
  const used = new Set();
  for (const p of panel) {
    const n = norm(p.name).split(' ');
    const full = A.filter(a => !used.has(a.id) && a.n.join(' ') === n.join(' '));
    let c = full;
    if (c.length !== 1) {
      const sur = n[n.length - 1];
      c = A.filter(a => !used.has(a.id) && a.n[a.n.length - 1] === sur);
      if (c.length > 1 && n.length > 1) c = c.filter(a => a.n[0][0] === n[0][0]);
      if (c.length !== 1 && n.length === 1) c = A.filter(a => !used.has(a.id) && a.n.includes(n[0]));
    }
    if (c.length === 1) { out.set(p.id, c[0]); used.add(c[0].id); }
  }
  return out;
}

async function main() {
  const { api } = await import('./api.js');
  const { loadManual, saveManual, validateManual, makeBackup } = await import('./manual.js');
  const args = process.argv.slice(2);
  const apply = args.includes('--aplicar');
  const force = Object.fromEntries(args.flatMap((a, i) => (args[i - 1] === '--equipo' ? [a.split('=')] : [])));
  const manual = loadManual();
  if (!manual) { console.error('Todavía no hay data/manual.json.'); process.exit(1); }
  const teams = manual.teams.filter(t => Number(t.id) >= 9000 || force[t.id]);
  let total = 0;
  for (const t of teams) {
    let apiId = force[t.id] || t.apiId;
    if (!apiId) {
      for (const term of searchTerms(t.name)) {
        const found = pickTeam(t.name, await api('/teams', { search: term }));
        if (found) { apiId = found.id; console.log(`${t.name} -> ${found.name} (id ${apiId}, búsqueda «${term}»)`); break; }
      }
    }
    if (!apiId) { console.log(`${t.name}: no he encontrado el equipo; usa  --equipo ${t.id}=<id de API-Football>`); continue; }
    const squad = (await api('/players/squads', { team: apiId }))[0]?.players || [];
    const mine = manual.players.filter(p => p.team === t.id && !p.photo);
    const found = matchSquad(mine, squad);
    const missing = mine.filter(p => !found.has(p.id)).map(p => p.name);
    console.log(`  ${found.size} de ${mine.length} jugadores con foto${missing.length ? '; sin foto: ' + missing.join(', ') : ''}`);
    total += found.size;
    t.apiId = String(apiId);
    for (const p of mine) if (found.has(p.id)) p.photo = `https://media.api-sports.io/football/players/${found.get(p.id).id}.png`;
  }
  if (!apply) { console.log('\nNo se ha guardado nada. Si te parece bien, repite con  npm run fotos -- --aplicar'); return; }
  const doc = validateManual(manual);
  const bk = makeBackup(true);
  saveManual(doc);
  console.log(`\nGuardado: ${total} fotos nuevas${bk ? ` (copia anterior: ${bk})` : ''}. Reinicia el servidor.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(e => { console.error(e.message); process.exit(1); });
