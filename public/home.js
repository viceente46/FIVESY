// Inicio: tu panel de juego. Con cuenta enseña tu jornada, tu duelo, la clasificación y alertas de tus jugadores; sin cuenta, una invitación a jugar.
(() => {
  'use strict';
  const app = document.getElementById('home');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  let token = null; try { token = localStorage.getItem('fl_token'); } catch {}
  const api = async path => { const r = await fetch('/api/game' + path, { headers: token ? { Authorization: 'Bearer ' + token } : {} }); if (!r.ok) throw Object.assign(new Error('x'), { status: r.status }); return r.json(); };
  const left = ms => { const s = Math.max(0, Math.floor(ms / 1000)), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return d ? `${d} d ${pad(h)} h ${pad(m)} min` : `${pad(h)}:${pad(m)}:${pad(s % 60)}`; };
  const when = (iso, o = { weekday: 'short', hour: '2-digit', minute: '2-digit' }) => new Date(iso).toLocaleString('es-ES', { ...o, timeZone: 'Europe/Madrid' });
  let meta = null, data = null, timer = null, liga = null;
  const codes = {};
  const crest = (id, size = 'xs') => `<span class="crest lg ${size}">${esc(codes[id] || '')}<img src="/img/t/${esc(id)}" alt="" loading="lazy" decoding="async" onerror="this.remove()"></span>`;
  const tname = id => meta.teams.find(t => t.id === String(id))?.name || meta.extraTeams?.find(t => t.id === String(id))?.name || 'Equipo';
  const surname = n => { const w = String(n).trim().split(/\s+/); return w.length > 1 ? (w[w.length - 1].length < 3 ? w.slice(-2).join(' ') : w[w.length - 1]) : w[0]; };
  const initials = n => String(n).trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();

  function hero() {
    const c = data?.close || meta?.ligaClose, round = data?.round || meta?.ligaClose?.round;
    const at = c?.at, closed = at ? Date.now() >= new Date(at).getTime() : false;
    let body = '';
    if (at && !closed) body = `<div class="gh-clock" id="gh-cd" data-at="${esc(at)}">…</div><p class="gh-sub">para el cierre de equipos · cierra ${esc(when(at, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }))}</p>`;
    else if (at) body = `<div class="gh-live"><i></i>Jornada ${round} en juego</div><p class="gh-sub">${data?.league ? 'Equipos cerrados. Mira cómo van los onces de tus amigos.' : 'Los equipos de esta jornada ya están cerrados. Crea tu liga y juega la siguiente con tus amigos.'}</p>`;
    else body = '<h2 class="gh-title">Tu liga de amigos de LaLiga</h2>';
    const w = data?.wallet ? `<span class="gh-coinchip"><img class="fv" src="/fives.svg" alt="" width="18" height="18"> ${data.wallet.balance} Fives</span>` : '';
    const cta = data?.league
      ? `<div class="gh-actions"><a class="gh-btn main" href="/jugar#/liga/${data.league.id}">${closed ? 'Ver la liga' : 'Completar mi jornada'}</a>${closed ? `<a class="gh-btn" href="/jugar#/liga/${data.league.id}/onces">Ver onces</a>` : ''}</div>`
      : `<div class="gh-actions"><a class="gh-btn main" href="/jugar">${token ? 'Crear o unirme a una liga' : 'Jugar con mis amigos'}</a></div>`;
    return `<div class="ghero"><div class="gh-top"><span class="gh-eyebrow">Jugar${round ? ' · Jornada ' + round : ''}</span>${w}</div>${body}${cta}</div>`;
  }
  const leaguePills = () => data.leagues.length > 1 ? `<div class="h-pills" role="group" aria-label="Liga">${data.leagues.map(l => `<button type="button" data-liga="${l.id}" aria-pressed="${l.id === data.league.id}">${esc(l.name)}</button>`).join('')}</div>` : '';

  function jornada() {
    if (!data.clubs.length && !data.resting.length) return '';
    const ready = data.clubs.filter(c => c.ready).length, total = data.clubs.length, pct = total ? Math.round(ready / total * 100) : 0;
    const closed = data.close?.closed;
    const row = c => {
      const state = c.score ? `<b class="hs">${c.score[0]}–${c.score[1]}</b>` : '';
      const pill = closed ? (c.points != null ? `<span class="pts ${c.points ? '' : 'zero'}">${c.points} pts</span>` : '<span class="h-pill ok">Cerrado</span>')
        : c.ready ? '<span class="h-pill ok">Listo ✓</span>' : `<span class="h-pill bad">${!c.pick && !c.hasXI ? 'Falta todo' : !c.pick ? 'Falta 1/X/2' : 'Falta el once'}</span>`;
      return `<a class="h-club" href="/jugar#/liga/${data.league.id}">${crest(c.teamId)}<span class="h-cn"><b>${esc(tname(c.teamId))}${c.captain ? ' <i class="h-c">C</i>' : ''}</b><small>${c.home ? 'vs' : '@'} ${esc(c.rival.name)} · ${esc(when(c.kickoff))}</small></span>${state}${pill}</a>`;
    };
    const rest = data.resting.length ? `<p class="sub h-rest">Descansan: ${data.resting.map(r => esc(r.name)).join(', ')}</p>` : '';
    return `<section class="h-card"><div class="h-head"><h3>Mi jornada</h3>${closed ? '' : `<span class="h-ring" style="--p:${pct}"><b>${ready}/${total}</b></span>`}</div>${data.clubs.map(row).join('')}${rest}</section>`;
  }
  function duel() {
    const d = data.duel; if (!d) return '';
    if (!d.rival) return `<section class="h-card"><div class="h-head"><h3>Tu duelo</h3></div><p class="sub" style="margin:0">Esta jornada descansas: +1 punto de duelo. 😎</p></section>`;
    const a = d.me.points, b = d.rival.points, tot = a + b || 1, lead = a === b ? 'Empate' : a > b ? 'Vas ganando' : 'Vas perdiendo';
    return `<section class="h-card"><div class="h-head"><h3>Tu duelo · J${d.round}</h3><span class="h-pill ${a > b ? 'ok' : a < b ? 'bad' : ''}">${d.final ? (a > b ? 'Ganado' : a < b ? 'Perdido' : 'Empate') : lead}</span></div>
<div class="h-duel"><div><span class="h-av me">${esc(initials(d.me.name))}</span><b>Tú</b><span class="h-big">${a}</span></div><span class="h-vs">VS</span><div><span class="h-av">${esc(initials(d.rival.name))}</span><b>${esc(d.rival.name.split(' ')[0])}</b><span class="h-big">${b}</span></div></div>
<div class="h-bar" aria-hidden="true"><i style="width:${Math.round(a / tot * 100)}%"></i></div></section>`;
  }
  function ranking() {
    if (!data.ranking.length) return '';
    const medal = p => p === 1 ? '🥇' : p === 2 ? '🥈' : p === 3 ? '🥉' : p;
    return `<section class="h-card"><div class="h-head"><h3>Clasificación</h3><a class="h-more" href="/jugar#/liga/${data.league.id}">Ver todo</a></div>${data.ranking.map(r => `<div class="h-rank${r.userId === data.me?.userId || (data.me && r.pos === data.me.pos) ? ' me' : ''}"><span class="h-pos">${medal(r.pos)}</span><span class="h-av sm">${esc(initials(r.name))}</span><b>${esc(r.name)}</b><span class="h-pts">${r.points} pts</span><span class="h-coin">🪙 ${r.coins}</span></div>`).join('')}</section>`;
  }
  function alerts() {
    if (!data.alerts.length || data.close?.closed) return '';
    const shown = data.alerts.slice(0, 4), extra = data.alerts.length - shown.length;
    return `<section class="h-card warn"><div class="h-head"><h3>Ojo con tus onces</h3><span class="h-pill bad">${data.alerts.length}</span></div>${shown.map(a => `<div class="h-alert"><span class="h-ico">${a.status === 'baja' ? '🚑' : '⚠️'}</span><span><b>${esc(surname(a.player))}</b> <small>${esc(tname(a.team))} · ${a.status === 'baja' ? 'es baja' : 'es duda'}</small></span></div>`).join('')}<p class="sub" style="margin:4px 0 0">${extra > 0 ? `y ${extra} más. ` : ''}Están en tus onces: cámbialos antes del cierre.</p></section>`;
  }
  // Actualidad: titulares de la prensa deportiva (RSS). Enlace al medio; filtro «Mis equipos» / «Todas»
  let news = null, newsAll = false, newsMax = 5, rumors = null, rumMax = 4;
  // Posibles fichajes: titulares de la prensa sobre fichajes, traspasos y cláusulas. Son rumores, no fichajes confirmados
  function fichajes() {
    if (!rumors) return '';
    const list = rumors.items, shown = list.slice(0, rumMax);
    const body = shown.length ? shown.map(i => { const t = i.teams[0]; return `<a class="h-new" href="${esc(i.link)}" target="_blank" rel="noopener noreferrer">${t ? crest(t, 'md') : '<span class="h-new-ico" aria-hidden="true">🔁</span>'}<span class="h-new-t"><b>${esc(i.title)}</b><small>${esc(i.source)} · ${ago(i.at)}${t ? ' · ' + esc(tname(t)) : ''}</small></span></a>`; }).join('') : '<p class="h-empty">Ahora mismo no hay rumores de fichajes en la prensa.</p>';
    return `<section class="h-card"><div class="h-head"><h3>Posibles fichajes</h3><span class="h-pill">rumores</span></div>${body}${list.length > rumMax ? '<button type="button" class="h-more" data-rum="more">Ver más rumores</button>' : ''}<p class="sub" style="margin:8px 0 0">Titulares de la prensa deportiva. Son rumores, no fichajes confirmados: pulsa para leerlos en el medio.</p></section>`;
  }
  const ago = iso => { const m = Math.max(1, Math.round((Date.now() - new Date(iso)) / 60000)); return m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} d`; };
  function noticias() {
    if (!news) return '';
    const mine = new Set([...(data?.clubs || []).map(c => String(c.teamId)), ...((data?.resting || []).map(c => String(c.teamId ?? c)))]);
    const useMine = !newsAll && mine.size > 0;
    const list = (useMine ? news.items.filter(i => i.teams.some(t => mine.has(t))) : news.items);
    const shown = list.slice(0, newsMax);
    const seg = mine.size ? `<div class="h-seg" role="group" aria-label="Filtrar noticias"><button type="button" data-news="mine" aria-pressed="${useMine}">Mis equipos</button><button type="button" data-news="all" aria-pressed="${!useMine}">Todas</button></div>` : '';
    const body = shown.length ? shown.map(i => { const t = (useMine ? i.teams.find(x => mine.has(x)) : i.teams[0]); return `<a class="h-new" href="${esc(i.link)}" target="_blank" rel="noopener noreferrer">${t ? crest(t, 'md') : '<span class="h-new-ico" aria-hidden="true">📰</span>'}<span class="h-new-t"><b>${esc(i.title)}</b><small>${esc(i.source)} · ${ago(i.at)}${t ? ' · ' + esc(tname(t)) : ''}</small></span></a>`; }).join('') : `<p class="h-empty">${useMine ? 'Aún no hay noticias de tus equipos.' : 'Aún no hay noticias.'}</p>`;
    return `<section class="h-card"><div class="h-head"><h3>Actualidad</h3>${seg}</div>${body}${list.length > newsMax ? '<button type="button" class="h-more" data-news="more">Ver más noticias</button>' : ''}</section>`;
  }
  function today() {
    const ms = data?.today || []; if (!ms.length) return '';
    const days = {};
    ms.forEach(m => (days[new Date(m.kickoff).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Madrid' })] ??= []).push(m));
    return `<section class="h-card"><div class="h-head"><h3>Hoy y mañana</h3></div>${Object.entries(days).map(([d, list]) => `<h4 class="h-day">${esc(d)}</h4>${list.map(m => `<div class="h-match${m.mine ? ' mine' : ''}"><span class="h-t r">${esc(m.home.name)}${crest(m.home.id)}</span><span class="h-sc">${m.score ? `${m.score[0]}–${m.score[1]}` : esc(when(m.kickoff, { hour: '2-digit', minute: '2-digit' }))}</span><span class="h-t">${crest(m.away.id)}${esc(m.away.name)}</span>${m.mine ? '<i class="h-star" title="Juega uno de tus clubes">★</i>' : ''}</div>`).join('')}`).join('')}</section>`;
  }
  function last() {
    const l = data.last; if (!l?.best) return '';
    const mineBest = l.best.userId === data.me?.userId;
    return `<section class="h-card"><div class="h-head"><h3>Jornada ${l.round}</h3></div><div class="h-last"><span class="h-trophy">🏆</span><div><b>${mineBest ? '¡Fuiste el mejor de la jornada!' : esc(l.best.name) + ' fue el mejor'}</b><small>${l.best.points} pts${l.mine != null && !mineBest ? ` · tú ${l.mine} pts` : ''}</small></div></div></section>`;
  }
  const guide = () => `<section class="h-card"><div class="h-head"><h3>Cómo se juega</h3></div><ol class="h-how"><li><b>1</b><span>Elige <b>5 clubes</b> y crea tu liga con amigos.</span></li><li><b>2</b><span>Cada jornada, el <b>1/X/2</b> y el <b>once</b> de cada club, antes de que empiece.</span></li><li><b>3</b><span>Suma puntos, gana <b>monedas</b> y úsalas en <b>escudo</b> y <b>turbo</b>.</span></li></ol><a class="gh-btn main dark" href="/jugar">Crear mi liga</a></section>`;
  const more = () => `<section class="h-links"><a href="/onces"><b>Onces probables</b><small>Bajas, dudas y novedades</small></a><a href="/equipos"><b>Equipos</b><small>Plantillas de LaLiga</small></a></section>`;

  function draw() {
    app.innerHTML = `${hero()}${data?.league ? leaguePills() + jornada() + alerts() + duel() + ranking() + last() : guide()}${noticias()}${fichajes()}${today()}${more()}`;
    clearInterval(timer);
    const cd = document.getElementById('gh-cd');
    if (cd) { const tick = () => { const ms = new Date(cd.dataset.at) - Date.now(); if (ms <= 0) { clearInterval(timer); load(true); } else cd.textContent = left(ms); }; tick(); timer = setInterval(tick, 1000); }
  }
  async function load(refresh) {
    try {
      if (!meta) { meta = await api('/meta'); for (const t of [...meta.teams, ...(meta.extraTeams || [])]) codes[t.id] = t.code; }
      data = null;
      if (token) { try { data = await api('/home' + (liga ? '?liga=' + liga : '')); if (!data.leagues.length) { data = { ...data, league: null }; } } catch (e) { if (e.status === 401) { token = null; } } }
      if (!data) data = { today: (await api('/today')).matches };
      else if (!data.league) data.today = data.today || [];
      draw();
    } catch { app.innerHTML = '<p class="lead">No se ha podido cargar el panel. <a href="/jugar">Ir a Jugar</a></p>'; }
  }
  async function loadNews() { try { news = await (await fetch('/api/news?limit=40')).json(); } catch {} try { rumors = await (await fetch('/api/news?rumores=1&limit=30')).json(); } catch {} draw(); }
  app.addEventListener('click', e => {
    const r = e.target.closest('[data-rum]'); if (r) { const y = scrollY; rumMax += 10; draw(); scrollTo(0, y); return; }
    const n = e.target.closest('[data-news]'); if (n) { const y = scrollY; if (n.dataset.news === 'more') newsMax += 10; else { newsAll = n.dataset.news === 'all'; newsMax = 5; } draw(); scrollTo(0, y); return; }
    const b = e.target.closest('[data-liga]'); if (b) { liga = b.dataset.liga; load(); }
  });
  load().then(loadNews);
})();
