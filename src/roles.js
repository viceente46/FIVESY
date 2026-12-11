// Posiciones finas dentro del campo. `pos` (POR/DEF/MED/DEL) sigue siendo la categoría; `role` dice dónde juega.
// y: 0 es el ataque (arriba) y 100 la portería propia. x: 0 izquierda, 100 derecha.
export const ROLES = {
  POR: { label: 'Portero', short: 'POR', pos: 'POR', y: 90, x: 50 },
  LTI: { label: 'Lateral izquierdo', short: 'LI', pos: 'DEF', y: 70, x: 12 },
  CEN: { label: 'Central', short: 'DFC', pos: 'DEF', y: 72, x: 50 },
  LTD: { label: 'Lateral derecho', short: 'LD', pos: 'DEF', y: 70, x: 88 },
  MCD: { label: 'Mediocentro defensivo', short: 'MCD', pos: 'MED', y: 55, x: 50 },
  MC: { label: 'Mediocentro', short: 'MC', pos: 'MED', y: 44, x: 50 },
  MCO: { label: 'Mediapunta', short: 'MCO', pos: 'MED', y: 31, x: 50 },
  EXI: { label: 'Extremo izquierdo', short: 'EI', pos: 'DEL', y: 19, x: 13 },
  EXD: { label: 'Extremo derecho', short: 'ED', pos: 'DEL', y: 19, x: 87 },
  DC: { label: 'Delantero centro', short: 'DC', pos: 'DEL', y: 12, x: 50 }
};
export const ROLE_KEYS = Object.keys(ROLES);
export const defaultRole = pos => ({ POR: 'POR', DEF: 'CEN', MED: 'MC', DEL: 'DC' }[pos] || 'MC');
export const roleOf = p => (ROLES[p?.role] ? p.role : defaultRole(p?.pos));
// Una posición sale del rol (un extremo puede venir marcado como MED en la plantilla)
export const posOfRole = r => ROLES[r]?.pos || 'MED';

// Rol a partir de dónde juega en un once (x, y) y su categoría
export function roleFromCoord(pos, x, y) {
  if (pos === 'POR') return 'POR';
  const left = x <= 27, right = x >= 73;
  if (y >= 50 && (left || right)) return left ? 'LTI' : 'LTD'; // laterales y carrileros
  if (pos === 'DEF' && y >= 60) return 'CEN';
  if (left || right) return left ? 'EXI' : 'EXD';
  // Por el centro manda dónde está colocado (un defensa adelantado juega de medio; un medio muy arriba, de delantero)
  if (y >= 50) return 'MCD';
  if (y >= 38) return 'MC';
  if (y >= 24) return 'MCO';
  return 'DC';
}

// Reparte n jugadores de una misma línea a lo ancho dentro de [a, b]
const spread = (n, a, b) => (n === 1 ? [(a + b) / 2] : Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1)));
const r1 = v => Math.round(v * 10) / 10;

// Evita solapes: un segundo lateral del mismo lado juega de central; un segundo extremo del mismo lado, de mediapunta
// (o de delantero centro si no hay ninguno). Devuelve copias con el rol ajustado.
export function normalizeRoles(players) {
  const out = players.map(p => ({ ...p, role: roleOf(p) }));
  for (const side of ['LTI', 'LTD']) out.filter(p => p.role === side).slice(1).forEach(p => { p.role = 'CEN'; });
  for (const side of ['EXI', 'EXD']) {
    out.filter(p => p.role === side).slice(1).forEach(p => { p.role = out.some(q => q.role === 'DC') ? 'MCO' : 'DC'; });
  }
  // sin delantero centro y con 2 extremos: el extremo "de dentro" no existe; se deja tal cual (falso 9)
  return out;
}

// Coloca un once según los roles. Devuelve [{ id, x, y, role }] y la formación (p. ej. '4-2-3-1').
// Las líneas son: portero, defensa (laterales + centrales), pivotes, medios, mediapuntas/extremos, delanteros.
export function placeXI(players) {
  players = normalizeRoles(players);
  const by = k => players.filter(p => roleOf(p) === k);
  const out = [];
  const put = (list, xs, y) => list.forEach((p, i) => out.push({ id: p.id, x: r1(xs[i]), y, role: roleOf(p) }));
  const gk = by('POR');
  put(gk, [50], 90);
  // Defensa: laterales en los costados, centrales repartidos entre medias
  const li = by('LTI'), ld = by('LTD'), cen = by('CEN');
  const nd = li.length + ld.length + cen.length;
  const cx = cen.length ? spread(cen.length, cen.length === 1 ? 50 : cen.length === 2 ? 38 : 28, cen.length === 1 ? 50 : cen.length === 2 ? 62 : 72) : [];
  const ly = cen.length === 3 && li.length + ld.length === 2 ? 56 : 70; // carrileros en línea de 5
  put(li, li.map(() => 12), ly); put(ld, ld.map(() => 88), ly); put(cen, cx, cen.length >= 3 && li.length + ld.length === 0 ? 74 : 72);
  // Medios: pivotes, interiores y mediapuntas
  const mcd = by('MCD'), mc = by('MC'), mco = by('MCO');
  const wide = [...by('EXI'), ...by('EXD')];
  const mxs = n => (n === 1 ? [50] : n === 2 ? [36, 64] : spread(n, 24, 76));
  put(mcd, mxs(mcd.length), 57);
  put(mc, mxs(mc.length), mcd.length ? 44 : 46);
  put(mco, mxs(mco.length), 31);
  // Extremos: si hay mediapuntas o 3 delanteros, a la altura de ataque; en 4-4-2 / 4-5-1 bajan a la línea de medios
  const dc = by('DC'), exi = by('EXI'), exd = by('EXD');
  const tres = dc.length + exi.length + exd.length >= 3 && dc.length >= 1;
  const wy = tres ? 19 : mco.length ? 24 : 38;
  put(exi, exi.map(() => 13), tres ? 19 : wy); put(exd, exd.map(() => 87), tres ? 19 : wy);
  put(dc, dc.length === 1 ? [50] : dc.length === 2 ? [38, 62] : spread(dc.length, 30, 70), dc.length > 1 || !tres ? 13 : 11);
  // La formación se lee de las líneas
  let nd2 = nd, mid = mcd.length + mc.length;
  const w = wide.length, c = mco.length, d = dc.length;
  // Tres centrales con dos carrileros y poco medio: es un 3-5-x, no un 5-x-x
  if (cen.length === 3 && li.length + ld.length === 2 && mid <= 2) { nd2 = 3; mid += 2; }
  let f;
  if (d >= 2) f = `${nd2}-${mid + w + c}-${d}`;
  else if (d === 1 && c + w >= 3 && mid <= 2) f = `${nd2}-${mid}-${c + w}-1`;
  else if (d === 1 && w >= 2 && c === 0) f = `${nd2}-${mid}-${w + 1}`;
  else if (d === 1 && c === 1 && w === 0) f = `${nd2}-${mid}-${c}-1`;
  else f = `${nd2}-${mid + w + c}-${d}`;
  return { players: out, formation: f };
}

// Plantillas de once por sistema (roles de los 10 jugadores de campo)
export const TEMPLATES = {
  '4-3-3': ['LTI', 'CEN', 'CEN', 'LTD', 'MCD', 'MC', 'MC', 'EXI', 'DC', 'EXD'],
  '4-4-2': ['LTI', 'CEN', 'CEN', 'LTD', 'MC', 'MC', 'EXI', 'EXD', 'DC', 'DC'],
  '4-2-3-1': ['LTI', 'CEN', 'CEN', 'LTD', 'MCD', 'MCD', 'EXI', 'MCO', 'EXD', 'DC'],
  '3-5-2': ['CEN', 'CEN', 'CEN', 'LTI', 'LTD', 'MCD', 'MC', 'MC', 'DC', 'DC'],
  '5-3-2': ['LTI', 'CEN', 'CEN', 'CEN', 'LTD', 'MCD', 'MC', 'MC', 'DC', 'DC'],
  '4-5-1': ['LTI', 'CEN', 'CEN', 'LTD', 'MC', 'MC', 'MC', 'EXI', 'EXD', 'DC'],
  '3-4-3': ['CEN', 'CEN', 'CEN', 'LTI', 'LTD', 'MC', 'MC', 'EXI', 'DC', 'EXD']
};
// Mejor once posible: por cada hueco, el de más titularidad con ese rol que no esté fuera; si no hay, uno de su línea; si no, cualquiera
export function bestXI(squad, formation, isOutFn = p => p.status === 'baja' || p.susp) {
  const tpl = TEMPLATES[formation] || TEMPLATES['4-3-3'];
  const used = new Set(), res = [];
  const avail = squad.filter(p => !isOutFn(p));
  const take = (cond) => { const c = avail.filter(p => !used.has(p.id) && cond(p)).sort((a, b) => (b.pct || 0) - (a.pct || 0))[0]; if (c) used.add(c.id); return c; };
  const gk = take(p => p.pos === 'POR'); if (gk) res.push(gk);
  for (const r of tpl) {
    const c = take(p => roleOf(p) === r) || take(p => p.pos === posOfRole(r)) || take(p => p.pos !== 'POR');
    if (c) res.push({ ...c, role: r }); // el hueco manda: un lateral derecho que juega de central cuenta como central
  }
  return res;
}
