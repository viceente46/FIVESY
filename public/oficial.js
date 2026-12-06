// Administración: carga el once oficial de cada equipo en un partido. Con él se puntúan los onces de los jugadores.
(() => {
  'use strict';
  const app = document.getElementById('oficial');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ORDER = { POR: 0, DEF: 1, MED: 2, DEL: 3 }, POSN = { POR: 'Porteros', DEF: 'Defensas', MED: 'Centrocampistas', DEL: 'Delanteros' };
  const when = (iso, o) => new Date(iso).toLocaleString('es-ES', { ...o, timeZone: 'Europe/Madrid' });
  let token = ''; try { token = sessionStorage.getItem('fl-admin-panel') || ''; } catch {}
  let D = null, T = {}, rounds = [], st = { round: null, open: null, side: 0, sel: {}, done: {}, msg: '' };
  const mid = m => `${m[0]}-${m[1]}`;
  const sel = (key, t) => st.sel[key] ??= new Set((t.lineup?.players || []).map(p => p.id));

  async function save(matchId, t) {
    const key = matchId + '|' + t.id, ids = [...sel(key, t)];
    if (ids.length !== 11) { st.msg = `Hay ${ids.length} marcados: tienen que ser 11.`; return draw(); }
    const r = await fetch(`/api/game/admin/official/${encodeURIComponent(matchId)}/${t.id}`, { method: 'PUT', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ players: ids }) });
    if (r.status === 401) { token = ''; try { sessionStorage.removeItem('fl-admin-panel'); } catch {} st.msg = 'Clave de administración incorrecta.'; return draw(); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { st.msg = j.error || 'No se ha podido guardar.'; return draw(); }
    st.done[key] = true; st.msg = `✓ Once oficial de ${t.name} guardado.`; draw();
  }
  function detail(m) {
    const t = T[m[st.side]]; if (!t) return '';
    const key = mid(m) + '|' + t.id, s = sel(key, t);
    const pl = t.players.map(a => ({ name: a[0], pos: a[1], id: a[8], status: a[6] })).sort((a, b) => ORDER[a.pos] - ORDER[b.pos] || a.name.localeCompare(b.name));
    return `<div class="o-detail"><div class="o-sides">${[0, 1].map(i => `<button type="button" data-side="${i}" aria-pressed="${st.side === i}">${esc(T[m[i]].name)}${st.done[mid(m) + '|' + m[i]] ? ' ✓' : ''}</button>`).join('')}</div>
<p class="sub">Marca los 11 que han salido de titular. Empieza marcado el once probable: corrígelo.</p>
${['POR', 'DEF', 'MED', 'DEL'].map(pos => `<h4>${POSN[pos]}</h4><div class="of-grid">${pl.filter(p => p.pos === pos).map(p => `<label class="of-p${s.has(p.id) ? ' on' : ''}"><input type="checkbox" data-pid="${esc(p.id)}" ${s.has(p.id) ? 'checked' : ''}><span>${esc(p.name)}${p.status === 'baja' ? ' 🚑' : p.status === 'duda' ? ' ⚠️' : ''}</span></label>`).join('')}</div>`).join('')}
<div class="of-bar"><b class="${s.size === 11 ? 'ok' : 'bad'}">${s.size}/11</b><button type="button" class="gh-btn main dark" data-save="1" ${s.size === 11 ? '' : 'disabled'}>Guardar once oficial</button></div></div>`;
  }
  function draw() {
    if (!token) { app.innerHTML = `<h1>Onces oficiales</h1><div class="o-card" style="padding:16px"><form id="lg" class="of-login"><label>Clave de administración<input type="password" id="tk" autocomplete="current-password" required></label><button class="gh-btn main dark">Entrar</button></form>${st.msg ? `<p class="sub">${esc(st.msg)}</p>` : ''}</div>`; return; }
    const cal = rounds.find(r => r.round === st.round), idx = rounds.findIndex(r => r.round === st.round), now = Date.now();
    const ms = (cal?.matches || []).map((m, i) => ({ m, i })).sort((a, b) => a.m[2].localeCompare(b.m[2]));
    app.innerHTML = `<h1>Onces oficiales</h1><p class="sub">Para que se puntúen los onces de los jugadores, carga aquí el once que ha salido de titular en cada equipo. El resultado (goles) se mete en el panel de administración, en Calendario.</p>
<div class="roundnav"><button class="btn" type="button" data-d="-1" ${idx <= 0 ? 'disabled' : ''}>‹</button><b>Jornada ${st.round}</b><button class="btn" type="button" data-d="1" ${idx >= rounds.length - 1 ? 'disabled' : ''}>›</button></div>
${st.msg ? `<p class="of-msg">${esc(st.msg)}</p>` : ''}
${ms.map(({ m, i }) => { const open = st.open === i, started = new Date(m[2]) <= now; return `<article class="o-card${open ? ' open' : ''}"><button type="button" class="o-head of-head" data-open="${i}"><span class="o-team"><b>${esc(T[m[0]]?.name)}</b></span><span class="o-mid">${m[4] != null ? `<b class="o-score">${m[4]} – ${m[5]}</b>` : '<b class="o-time">vs</b>'}<small>${esc(when(m[2], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}${started ? '' : ' · sin empezar'}</small></span><span class="o-team"><b>${esc(T[m[1]]?.name)}</b></span></button>${open ? detail(m) : ''}</article>`; }).join('')}`;
  }
  app.addEventListener('submit', e => { if (e.target.id !== 'lg') return; e.preventDefault(); token = document.getElementById('tk').value.trim(); try { sessionStorage.setItem('fl-admin-panel', token); } catch {} st.msg = ''; draw(); });
  app.addEventListener('change', e => { const c = e.target.closest('input[data-pid]'); if (!c) return; const cal = rounds.find(r => r.round === st.round).matches; const mm = cal[st.open]; const t = T[mm[st.side]], s = sel(mid(mm) + '|' + t.id, t); c.checked ? s.add(c.dataset.pid) : s.delete(c.dataset.pid); const y = scrollY; st.msg = ''; draw(); scrollTo(0, y); });
  app.addEventListener('click', e => {
    const el = e.target.closest('button'); if (!el) return; const y = scrollY;
    if (el.dataset.d) { const i = rounds.findIndex(r => r.round === st.round) + Number(el.dataset.d); if (rounds[i]) { st.round = rounds[i].round; st.open = null; } }
    else if (el.dataset.open != null) { st.open = st.open === Number(el.dataset.open) ? null : Number(el.dataset.open); st.side = 0; st.msg = ''; }
    else if (el.dataset.side) { st.side = Number(el.dataset.side); st.msg = ''; }
    else if (el.dataset.save) { const mm = rounds.find(r => r.round === st.round).matches[st.open]; return save(mid(mm), T[mm[st.side]]); }
    else return;
    draw(); scrollTo(0, y);
  });
  (async () => {
    try {
      D = await (await fetch('/api/liga', { cache: 'no-store' })).json(); T = Object.fromEntries(D.teams.map(t => [t.id, t])); rounds = D.calendar;
      const meta = await (await fetch('/api/game/meta')).json(); st.round = meta.ligaClose?.round || rounds[0]?.round; draw();
    } catch { app.innerHTML = '<p class="lead">No se han podido cargar los datos.</p>'; }
  })();
})();
