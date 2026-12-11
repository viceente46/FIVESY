import { roleOf, placeXI, bestXI, roleFromCoord, ROLES } from './roles.js';
// Páginas públicas renderizadas en el servidor: cada equipo, jornada y partido tiene su URL,
// su título, su descripción y su HTML con contenido, para que buscadores y redes sociales lo lean.

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const slugify = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const site = () => (process.env.SITE_URL || '').replace(/\/$/, '');

const dayFmt = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', weekday: 'short', day: 'numeric', month: 'short' });
const timeFmt = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' });
// Las 00:00 de Madrid son el marcador de «hora sin confirmar» del calendario: ningún partido se juega a esa hora
const fmtWhen = x => {
  if (!x.date) return 'Fecha por confirmar';
  if (x.st === 'FT') return dayFmt.format(new Date(x.date));
  const t = timeFmt.format(new Date(x.date));
  return `${dayFmt.format(new Date(x.date))}${x.tbc || t === '00:00' ? ' · hora por confirmar' : ' · ' + t}`;
};
const fmtUpdated = iso => (iso ? `${dayFmt.format(new Date(iso))} ${timeFmt.format(new Date(iso))}` : '');

// ---------- Escudos y fotos ----------
// La imagen va encima de las iniciales: si no carga (o no existe) se quita y quedan las iniciales.
const GONE = `onerror="this.remove()"`;
const initials = n => String(n).trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
const crest = (t, size = '') => `<span class="crest lg${size ? ' ' + size : ''}">${esc(t.code || t.name.slice(0, 3).toUpperCase())}<img src="/img/t/${esc(t.id)}" alt="" loading="lazy" decoding="async" ${GONE}></span>`;
const CARD_TXT = { R: 'Expulsado: no juega el próximo partido', Y5: '5 amarillas: no juega el próximo partido', Y4: 'Apercibido: una amarilla más y se pierde el siguiente partido' };
const cardBadge = p => (p.card ? `<b class="cardb c-${esc(p.card)}" title="${esc(CARD_TXT[p.card])}">${p.card === 'R' ? '' : p.card.slice(1)}</b>` : '');
const face = (p, cls = '') => `<span class="face${cls ? ' ' + cls : ''}${p.card ? ' hc' : ''}"><em>${esc(initials(p.name))}</em>${p.photo ? `<img src="/img/p/${esc(p.id)}" alt="" loading="lazy" decoding="async" ${GONE}>` : ''}${cardBadge(p)}</span>`;

// ---------- Modelo ----------
function buildModel(m) {
  const now = Date.now();
  const used = new Set();
  const teams = m.teams.map(t => {
    let slug = slugify(t.name) || `equipo-${t.id}`;
    if (used.has(slug)) slug += '-' + t.id;
    used.add(slug);
    return { ...t, slug };
  });
  const byId = Object.fromEntries(teams.map(t => [t.id, t]));
  const bySlug = Object.fromEntries(teams.map(t => [t.slug, t]));
  const status = x => (x.gh !== null && x.gh !== undefined ? 'FT' : new Date(x.date).getTime() >= now - 3 * 36e5 ? 'NS' : 'NR');
  const matches = m.matches.map(x => ({ ...x, st: status(x), slug: `${byId[x.home]?.slug}-vs-${byId[x.away]?.slug}` })).filter(x => byId[x.home] && byId[x.away]);
  const matchBySlug = Object.fromEntries(matches.map(x => [x.slug, x]));
  const rounds = [...new Set(matches.map(x => x.round))].filter(Boolean).sort((a, b) => a - b);
  // Jornada en curso: la del próximo partido por jugar (un aplazado antiguo no la retrasa)
  const upcoming = matches.filter(x => x.st === 'NS').sort((a, b) => a.date.localeCompare(b.date))[0];
  const current = upcoming?.round || rounds[rounds.length - 1] || 1;
  return { m, teams, byId, bySlug, matches, matchBySlug, rounds, current, updatedAt: m.updatedAt };
}

const nextOf = (M, t, n = 3) => M.matches.filter(x => (x.home === t.id || x.away === t.id) && x.st === 'NS').sort((a, b) => a.date.localeCompare(b.date)).slice(0, n);
const squadOf = (M, t) => M.m.players.filter(p => p.team === t.id);

// Once que se muestra: el once guardado (o, si no hay, el mejor por roles). Siempre se coloca según el rol de cada uno.
function xi(M, t) {
  const squad = squadOf(M, t);
  const byId = new Map(squad.map(p => [p.id, p]));
  let list;
  if (t.lineup?.players?.length === 11 && t.lineup.players.every(s => byId.has(s.id))) {
    // Once guardado (a mano en el panel o calculado): se respeta donde está colocado cada jugador y su rol sale de ese sitio
    list = t.lineup.players.map(s => ({ p: byId.get(s.id), x: s.x, y: s.y, role: roleFromCoord(byId.get(s.id).pos, s.x, s.y) }));
    list.formation = placeXI(list.map(o => ({ id: o.p.id, pos: o.p.pos, role: o.role }))).formation;
    return list;
  }
  const placed = placeXI(bestXI(squad, t.formation));
  list = placed.players.map(s => ({ p: byId.get(s.id), x: s.x, y: s.y, role: s.role })).filter(o => o.p);
  list.formation = placed.formation;
  return list;
}

const shortName = n => { const w = String(n).trim().split(/\s+/); return w.length > 1 ? w.slice(-1)[0].length < 3 ? w.slice(-2).join(' ') : w.slice(-1)[0] : w[0]; };
const avgPct = list => (list.length ? Math.round(list.reduce((a, o) => a + (o.p.pct || 0), 0) / list.length) : 0);
const statusLabel = { ok: 'Disponible', duda: 'Duda', baja: 'Baja' };

// ---------- Piezas HTML ----------
const eyebrow = M => `LaLiga${M.m.season ? ' · ' + M.m.season : ''}`;

const PITCH_SVG = '<svg class="lines" viewBox="0 0 68 105" preserveAspectRatio="none" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width=".45"><rect x=".6" y=".6" width="66.8" height="103.8"/><line x1=".6" y1="52.5" x2="67.4" y2="52.5"/><circle cx="34" cy="52.5" r="9.15"/><rect x="13.8" y=".6" width="40.4" height="16.5"/><rect x="24.8" y=".6" width="18.4" height="5.5"/><rect x="13.8" y="87.9" width="40.4" height="16.5"/><rect x="24.8" y="98.9" width="18.4" height="5.5"/><path d="M26.7 17.1a9.15 9.15 0 0 0 14.6 0"/><path d="M26.7 87.9a9.15 9.15 0 0 1 14.6 0"/></g><g fill="currentColor"><circle cx="34" cy="52.5" r=".7"/><circle cx="34" cy="11.6" r=".6"/><circle cx="34" cy="93.4" r=".6"/></g></svg>';
function pitch(list, label) {
  if (!list.length) return '<div class="empty">La plantilla de este equipo todavía no está cargada.</div>';
  const chips = list.map(({ p, x, y, role }) =>
    `<div class="jug s-${esc(p.status)}" style="left:${x}%;top:${y}%">${face(p)}<em class="rol" title="${esc(ROLES[role]?.label || '')}">${esc(ROLES[role]?.short || '')}</em><b>${esc(shortName(p.name))}</b><i>${Math.round(p.pct || 0)}%</i></div>`).join('');
  return `<div class="campo" role="img" aria-label="${esc(label)}">${PITCH_SVG}${chips}</div>`;
}

function fixtureRow(M, x) {
  const h = M.byId[x.home], a = M.byId[x.away];
  const mid = x.st === 'FT' ? `<b class="score">${x.gh}–${x.ga}</b>` : '<span class="vs">vs</span>';
  return `<li><a class="row" href="/partido/${x.slug}"><span class="teams">${crest(h, 'xs')}${esc(h.name)} ${mid} ${crest(a, 'xs')}${esc(a.name)}</span><small>${esc(fmtWhen(x))}</small></a></li>`;
}

function bench(M, t, list) {
  const inXi = new Set(list.map(o => o.p.id));
  const rest = squadOf(M, t).filter(p => !inXi.has(p.id)).sort((a, b) => b.pct - a.pct);
  return `<ul class="players">${rest.map(p => `<li><span class="pn">${face(p, 'sm')}<span>${esc(p.name)}<small>${esc(p.pos)}${p.status !== 'ok' ? ' · ' + statusLabel[p.status] : ''}</small></span></span><span class="bar s-${esc(p.status)}"><span style="width:${Math.round(p.pct || 0)}%"></span></span><b>${Math.round(p.pct || 0)}%</b></li>`).join('')}</ul>`;
}

// ---------- Maquetación común ----------
function layout({ title, desc, path, body, jsonld, active = '', head = '', foot = '' }, M) {
  const url = site() ? site() + path : '';
  const nav = [['/', 'Inicio', 'inicio'], ['/equipos', 'Equipos', 'equipos'], [`/jornada/${M.current}`, 'Jornada', 'jornada'], ['/jugar', 'Jugar', 'jugar']];
  const links = nav.map(([h, l, k]) => `<a href="${h}"${k === active ? ' aria-current="page"' : ''}>${l}</a>`).join('');
  return `<!doctype html>
<html lang="es"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark"><meta name="theme-color" content="#f3f6f4">
<script src="/theme.js"></script><script src="/account.js" defer></script>
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
${url ? `<link rel="canonical" href="${esc(url)}">` : ''}
<meta property="og:type" content="website"><meta property="og:locale" content="es_ES"><meta property="og:site_name" content="Fivesy">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">${url ? `<meta property="og:url" content="${esc(url)}">` : ''}
<meta name="twitter:card" content="summary">
<link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/icon-192.png">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Space+Grotesk:wght@500;700&display=swap">
<link rel="stylesheet" href="/site.css"><link rel="stylesheet" href="/nav.css"><link rel="stylesheet" href="/brand.css"><link rel="stylesheet" href="/campo.css">${head}
${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, '\\u003c')}</script>` : ''}
</head><body>
<header class="top"><a class="brand" href="/"><img class="logo" src="/fivesy-mark.svg" alt=""><span class="wordmark">Fivesy</span></a><div class="top-actions"><nav class="sitenav" aria-label="Principal">${links}</nav><button type="button" class="themebtn" data-theme-toggle aria-label="Cambiar entre tema claro y oscuro" aria-pressed="false"><svg class="i-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg><svg class="i-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg></button></div></header>
<main class="page">${body}</main>
<footer class="foot"><img class="logo" src="/fivesy-mark.svg" alt=""><span>Datos orientativos de alineaciones probables. Actualizado ${esc(fmtUpdated(M.updatedAt))}.</span></footer>
<nav class="bn" aria-label="Principal">${links}</nav>
${foot}<script>var o=document.querySelector('.rc.on');if(o&&o.scrollIntoView)o.scrollIntoView({inline:'center',block:'nearest'});if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(function(){});</script>
</body></html>`;
}

// ---------- Páginas ----------
function teamPage(M, t) {
  const list = xi(M, t);
  const avg = avgPct(list);
  const squad = squadOf(M, t);
  const out = squad.filter(p => p.status === 'baja'), doubt = squad.filter(p => p.status === 'duda');
  const next = nextOf(M, t);
  const nx = next[0];
  const rival = nx ? M.byId[nx.home === t.id ? nx.away : nx.home] : null;
  const names = list.map(o => o.p.name).join(', ');
  const title = `Alineación probable del ${t.name}${nx ? ` ante ${rival.name}` : ''} | Fivesy`;
  const desc = `Once probable del ${t.name}${nx ? ` para la jornada ${nx.round} ante ${rival.name} (${nx.home === t.id ? 'en casa' : 'fuera'})` : ''}. Titularidad media ${avg}%. ${out.length} bajas y ${doubt.length} dudas.`;
  const body = `
<nav class="crumbs"><a href="/equipos">Equipos</a> › ${esc(t.name)}</nav>
<p class="eyebrow">${esc(eyebrow(M))}</p>
<div class="hero">${crest(t, 'xl')}<h1>Alineación probable del ${esc(t.name)}</h1></div>
<p class="lead">${nx ? `Próximo partido: <a href="/partido/${nx.slug}">${esc(M.byId[nx.home].name)} – ${esc(M.byId[nx.away].name)}</a>, jornada ${nx.round} (${esc(fmtWhen(nx))}). ` : ''}El once más probable tiene una titularidad media del <b>${avg}%</b>.</p>
<div class="stats"><div><b>${avg}%</b><span>Titularidad media</span></div><div><b>${out.length}</b><span>Bajas</span></div><div><b>${doubt.length}</b><span>Dudas</span></div></div>
<section><h2>Once probable</h2>${pitch(list, `Once probable del ${t.name}: ${names}`)}
<p class="prose">El once probable del ${esc(t.name)} lo forman ${esc(names)}. El porcentaje de cada jugador indica la probabilidad de que sea titular.</p></section>
${out.length || doubt.length ? `<section><h2>Bajas y dudas</h2><ul class="plain">${[...out.map(p => `<li><b>${esc(p.name)}</b> · Baja</li>`), ...doubt.map(p => `<li><b>${esc(p.name)}</b> · Duda</li>`)].join('')}</ul></section>` : ''}
<section><h2>Próximos partidos</h2>${next.length ? `<ul class="list">${next.map(x => fixtureRow(M, x)).join('')}</ul>` : '<p class="prose">Sin partidos programados.</p>'}</section>
<section><h2>Banquillo y resto de la plantilla</h2>${bench(M, t, list)}</section>`;
  const jsonld = { '@context': 'https://schema.org', '@type': 'SportsTeam', name: t.name, sport: 'Football', memberOf: { '@type': 'SportsOrganization', name: 'LaLiga' }, athlete: list.map(o => ({ '@type': 'Person', name: o.p.name })) };
  return layout({ title, desc, path: `/equipo/${t.slug}`, body, jsonld, active: 'equipos' }, M);
}

function matchPage(M, x) {
  const h = M.byId[x.home], a = M.byId[x.away];
  const lh = xi(M, h), la = xi(M, a);
  const title = `Alineaciones probables ${h.name} vs ${a.name} | Jornada ${x.round} | Fivesy`;
  const desc = `Alineaciones probables del ${h.name} – ${a.name} (jornada ${x.round}, ${fmtWhen(x)}). Titularidad media: ${h.name} ${avgPct(lh)}%, ${a.name} ${avgPct(la)}%.`;
  const body = `
<nav class="crumbs"><a href="/jornada/${x.round}">Jornada ${x.round}</a> › ${esc(h.name)} – ${esc(a.name)}</nav>
<p class="eyebrow">${esc(eyebrow(M))}</p>
<div class="hero vs">${crest(h, 'xl')}<h1>${esc(h.name)} – ${esc(a.name)}: alineaciones probables</h1>${crest(a, 'xl')}</div>
<p class="lead">Jornada ${x.round} · ${esc(fmtWhen(x))}${x.st === 'FT' ? ` · Resultado final <b>${x.gh}–${x.ga}</b>` : ''}</p>
<section><h2 class="with-crest">${crest(h, 'xs')}${esc(h.name)} <small class="pct">${avgPct(lh)}% de titularidad media</small></h2>${pitch(lh, `Once probable del ${h.name}`)}<p class="more"><a href="/equipo/${h.slug}">Ver plantilla completa del ${esc(h.name)}</a></p></section>
<section><h2 class="with-crest">${crest(a, 'xs')}${esc(a.name)} <small class="pct">${avgPct(la)}% de titularidad media</small></h2>${pitch(la, `Once probable del ${a.name}`)}<p class="more"><a href="/equipo/${a.slug}">Ver plantilla completa del ${esc(a.name)}</a></p></section>`;
  const jsonld = { '@context': 'https://schema.org', '@type': 'SportsEvent', name: `${h.name} - ${a.name}`, startDate: x.date, sport: 'Football', homeTeam: { '@type': 'SportsTeam', name: h.name }, awayTeam: { '@type': 'SportsTeam', name: a.name } };
  return layout({ title, desc, path: `/partido/${x.slug}`, body, jsonld, active: 'jornada' }, M);
}

function roundPage(M, n) {
  const ms = M.matches.filter(x => x.round === n).sort((a, b) => a.date.localeCompare(b.date));
  const prev = M.rounds.includes(n - 1), next = M.rounds.includes(n + 1);
  const chips = M.rounds.map(r => `<a class="rc${r === n ? ' on' : ''}" href="/jornada/${r}">${r}</a>`).join('');
  let day = '', rows = '';
  for (const x of ms) {
    const d = x.date ? dayFmt.format(new Date(x.date)) : 'Fecha por confirmar';
    if (d !== day) { rows += `${day ? '</ul>' : ''}<h3>${esc(d)}</h3><ul class="list">`; day = d; }
    rows += fixtureRow(M, x);
  }
  const title = `Jornada ${n} de LaLiga: partidos, horarios y alineaciones probables | Fivesy`;
  const desc = `Calendario de la jornada ${n} de LaLiga con horarios y las alineaciones probables de los ${ms.length} partidos.`;
  const body = `<p class="eyebrow">${esc(eyebrow(M))}</p>
<h1>Jornada ${n} de LaLiga</h1>
<p class="lead">Partidos, horarios y alineaciones probables de la jornada ${n}.</p>
<div class="rounds" aria-label="Elegir jornada">${prev ? `<a class="rc" href="/jornada/${n - 1}" aria-label="Jornada anterior">‹</a>` : ''}<div class="rscroll">${chips}</div>${next ? `<a class="rc" href="/jornada/${n + 1}" aria-label="Jornada siguiente">›</a>` : ''}</div>
${rows}${ms.length ? '</ul>' : '<p class="prose">No hay partidos en esta jornada.</p>'}`;
  return layout({ title, desc, path: `/jornada/${n}`, body, active: 'jornada' }, M);
}

const POS_ORDER = ['POR', 'DEF', 'MED', 'DEL'];
function teamData(M, t) {
  const list = xi(M, t), squad = squadOf(M, t);
  const inXi = new Set(list.map(o => o.p.id));
  const one = (p, extra = {}) => ({ id: p.id, n: shortName(p.name), full: p.name, role: extra.role || roleOf(p), pct: Math.round(p.pct || 0), st: p.status, card: p.card || null, ph: p.photo ? 1 : 0, susp: p.susp ? 1 : 0, ...extra });
  const bench = {};
  for (const k of POS_ORDER) bench[k] = squad.filter(p => p.pos === k).sort((a, b) => b.pct - a.pct).map(p => ({ ...one(p), xi: inXi.has(p.id) ? 1 : 0 }));
  return {
    id: t.id, slug: t.slug, name: t.name, code: t.code, formation: list.formation,
    avg: avgPct(list), outs: squad.filter(p => p.status === 'baja' || p.susp).length, doubts: squad.filter(p => p.status === 'duda').length,
    xi: list.map(o => one(o.p, { role: o.role, x: o.x, y: o.y })), bench,
    next: nextOf(M, t, 3).map(x => { const r = M.byId[x.home === t.id ? x.away : x.home]; return { url: `/partido/${x.slug}`, rival: r.name, rid: r.id, home: x.home === t.id ? 1 : 0, round: x.round, when: fmtWhen(x) }; })
  };
}
function teamsPage(M) {
  const data = { roles: Object.fromEntries(Object.entries(ROLES).map(([k, v]) => [k, [v.short, v.label]])), teams: M.teams.map(t => teamData(M, t)) };
  const cards = M.teams.map(t => `<li><a class="card" href="/equipo/${t.slug}">${crest(t)}<span><b>${esc(t.name)}</b></span></a></li>`).join('');
  const first = M.teams[0];
  const body = `<p class="eyebrow">${esc(eyebrow(M))}</p><h1>Equipos de LaLiga</h1>
<p class="lead">Elige un equipo y mira su once probable sobre el campo, con cada jugador en su posición. <a href="/onces">Ver los onces probables de la jornada</a>.</p>
<div id="eq" class="eq" data-first="${esc(first?.slug || '')}">
  <nav class="eq-nav" id="eq-nav" aria-label="Elegir equipo">${M.teams.map(t => `<a class="eq-t" href="/equipo/${t.slug}" data-slug="${t.slug}" title="${esc(t.name)}">${crest(t, 'md')}<span>${esc(t.name.replace(/^(Real |RCD |RC |CF )/, '').replace(/ (CF|UD|de Barcelona|La Coruña|de Santander)$/, ''))}</span></a>`).join('')}</nav>
  <div id="eq-view" class="eq-view"><noscript><ul class="grid">${cards}</ul></noscript></div>
</div>
<script type="application/json" id="eq-data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
  return layout({
    title: 'Alineaciones probables de los 20 equipos de LaLiga | Fivesy',
    desc: 'Once probable sobre el campo, bajas, dudas y sancionados de todos los equipos de Primera División, actualizado cada jornada.',
    path: '/equipos', active: 'equipos', body, foot: '<script src="/equipos.js" defer></script>'
  }, M);
}

function notFound(M) {
  return layout({ title: 'Página no encontrada | Fivesy', desc: 'Página no encontrada', path: '/404', body: '<h1>Página no encontrada</h1><p class="lead"><a href="/equipos">Ver todos los equipos</a></p>' }, M);
}

export function sitemap(M) {
  const base = site();
  const urls = ['/', '/equipos', ...M.rounds.map(r => `/jornada/${r}`), ...M.teams.map(t => `/equipo/${t.slug}`), ...M.matches.map(x => `/partido/${x.slug}`)];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `<url><loc>${esc(base + u)}</loc></url>`).join('\n')}\n</urlset>`;
}

// Devuelve { status, type, body } o null si la ruta no es de estas páginas
export function renderPage(pathname, manual) {
  if (!/^\/(equipos$|equipo\/|jornada(\/|$)|partido\/|sitemap\.xml$|robots\.txt$)/.test(pathname)) return null;
  const txt = 'text/plain; charset=utf-8';
  if (pathname === '/robots.txt') {
    return { status: 200, type: txt, body: `User-agent: *\nAllow: /\nDisallow: /admin.html\nDisallow: /api/\n${site() ? `Sitemap: ${site()}/sitemap.xml\n` : ''}` };
  }
  if (!manual) return { status: 503, type: txt, body: 'Todavía no hay datos' };
  const M = buildModel(manual);
  if (pathname === '/jornada') return { status: 302, location: `/jornada/${M.current}`, type: txt, body: '' };
  const html = 'text/html; charset=utf-8';
  let r;
  if (pathname === '/sitemap.xml') return { status: 200, type: 'application/xml; charset=utf-8', body: sitemap(M) };
  if (pathname === '/equipos') return { status: 200, type: html, body: teamsPage(M) };
  if ((r = pathname.match(/^\/equipo\/([a-z0-9-]+)$/)) && M.bySlug[r[1]]) return { status: 200, type: html, body: teamPage(M, M.bySlug[r[1]]) };
  if ((r = pathname.match(/^\/partido\/([a-z0-9-]+)$/)) && M.matchBySlug[r[1]]) return { status: 200, type: html, body: matchPage(M, M.matchBySlug[r[1]]) };
  if ((r = pathname.match(/^\/jornada\/(\d+)$/)) && M.rounds.includes(Number(r[1]))) return { status: 200, type: html, body: roundPage(M, Number(r[1])) };
  return { status: 404, type: html, body: notFound(M) };
}
