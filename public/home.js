// Cabecera de juego del Inicio: cuenta atrás al cierre de equipos, tu posición en la liga y acceso rápido a Jugar
(() => {
  'use strict';
  const el = document.getElementById('gamehero'); if (!el) return;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  let token = null; try { token = localStorage.getItem('fl_token'); } catch {}
  const api = async path => { const r = await fetch('/api/game' + path, { headers: token ? { Authorization: 'Bearer ' + token } : {} }); if (!r.ok) throw new Error(r.status); return r.json(); };
  const left = ms => { const s = Math.max(0, Math.floor(ms / 1000)), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return d ? `${d} d ${pad(h)} h ${pad(m)} min` : `${pad(h)}:${pad(m)}:${pad(s % 60)}`; };
  let meta = null, rows = [], timer = null;

  function clock() {
    const c = meta?.ligaClose; if (!c?.at) return '';
    const at = new Date(c.at), when = at.toLocaleString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });
    if (Date.now() >= at.getTime()) return `<div class="gh-live"><i></i>Jornada ${c.round} en juego</div><p class="gh-sub">Equipos cerrados desde el ${esc(when)}.${rows.length ? ' Mira los onces de tus amigos en tu liga.' : ''}</p>`;
    return `<div class="gh-clock" id="gh-cd" data-at="${esc(c.at)}">…</div><p class="gh-sub">para el cierre de equipos · empieza el ${esc(when)}</p>`;
  }
  function draw() {
    const c = meta?.ligaClose;
    const eyebrow = c ? `Jugar · Jornada ${c.round}` : 'Jugar';
    const lg = rows.length ? `<div class="gh-leagues">${rows.map(r => `<a class="gh-lg" href="/jugar#/liga/${r.id}"><span class="gh-pos">${r.pos ? '#' + r.pos : '–'}</span><div><b>${esc(r.name)}</b><small>${r.points ?? 0} pts · ${r.members} ${r.members === 1 ? 'jugador' : 'jugadores'}</small></div><span class="gh-coin">🪙 ${r.coins ?? 0}</span></a>`).join('')}</div>` : '';
    const intro = !token || !rows.length ? `<ul class="gh-steps"><li><b>5</b>clubes elegidos</li><li><b>1</b>once por club</li><li><b>🪙</b>monedas para potenciar</li></ul>` : '';
    const cta = token && rows.length ? `<div class="gh-actions"><a class="gh-btn main" href="/jugar">Ir a mi jornada</a></div>` : `<div class="gh-actions"><a class="gh-btn main" href="/jugar">${token ? 'Crear o unirme a una liga' : 'Jugar con mis amigos'}</a></div>`;
    el.innerHTML = `<div class="ghero"><span class="gh-eyebrow">${esc(eyebrow)}</span>${c ? '' : '<h2 class="gh-title">Tu liga de amigos de LaLiga</h2>'}${clock()}${lg}${intro}${cta}</div>`;
    clearInterval(timer);
    const cd = document.getElementById('gh-cd');
    if (cd) { const tick = () => { const ms = new Date(cd.dataset.at) - Date.now(); if (ms <= 0) { clearInterval(timer); draw(); } else cd.textContent = left(ms); }; tick(); timer = setInterval(tick, 1000); }
  }
  async function load() {
    try { meta = await api('/meta'); } catch { return; }
    draw();
    if (!token) return;
    try {
      const { user, leagues } = await api('/me');
      rows = await Promise.all(leagues.slice(0, 3).map(async l => {
        try { const { ranking } = await api(`/leagues/${l.id}/ranking`); const mine = ranking.find(r => r.userId === user.id) || {}; return { id: l.id, name: l.name, members: l.members, pos: mine.pos, points: mine.points, coins: mine.coins }; }
        catch { return { id: l.id, name: l.name, members: l.members }; }
      }));
      draw();
    } catch { /* sesión caducada: se enseña la versión sin cuenta */ }
  }
  load();
})();
