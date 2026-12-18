// Administración: carga el once oficial de cada equipo en un partido. Con él se puntúan los onces de los jugadores.
(() => {
  'use strict';
  const app = document.getElementById('oficial');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ORDER = { POR: 0, DEF: 1, MED: 2, DEL: 3 }, POSN = { POR: 'Porteros', DEF: 'Defensas', MED: 'Centrocampistas', DEL: 'Delanteros' };
  const when = (iso, o) => new Date(iso).toLocaleString('es-ES', { ...o, timeZone: 'Europe/Madrid' });
  let token = ''; try { token = sessionStorage.getItem('fl-admin-panel') || ''; } catch {}
  let D = null, T = {}, rounds = [], st = { res: {}, round: null, open: null, side: 0, sel: {}, done: {}, msg: '', err: false, busy: false };
  const say = (m, err) => { st.msg = m; st.err = !!err; };
  const mid = m => m[6] || `${m[0]}-${m[1]}`;
  const sel = (key, t) => st.sel[key] ??= new Set((t.lineup?.players || []).map(p => p.id));

  // «Confirmar probables»: guarda tal cual el once marcado (el probable) de los lados que faltan, sin abrir el partido
  async function quick(i) {
    const m = rounds.find(r => r.round === st.round).matches[i], id = mid(m);
    st.busy = true; say('Guardando…'); draw();
    const out = [];
    for (const tid of [m[0], m[1]]) {
      const t = T[tid], key = id + '|' + tid;
      if (!t?.players?.length || st.done[key]) continue;
      const ids = [...sel(key, t)];
      if (ids.length !== 11) { out.push(`${t.name}: no hay once probable completo, ábrelo y márcalo`); continue; }
      try {
        const r = await fetch(`/api/game/admin/official/${encodeURIComponent(id)}/${tid}`, { method: 'PUT', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ players: ids }) });
        const j = await r.json().catch(() => ({}));
        if (r.status === 401 || r.status === 403) { token = ''; try { sessionStorage.removeItem('fl-admin-panel'); } catch {} out.push('Clave incorrecta'); break; }
        if (!r.ok) out.push(`${t.name}: ${j.error || 'error ' + r.status}`); else st.done[key] = true;
      } catch { out.push('Sin conexión con el servidor'); break; }
    }
    st.busy = false; st.open = null;
    say(out.length ? out.join(' · ') : '✓ Onces confirmados. Si alguno no era el probable, ábrelo y corrígelo.', out.length > 0); draw(); document.querySelector('.of-msg')?.scrollIntoView({ block: 'center' });
  }
  async function save(matchId, t) {
    const key = matchId + '|' + t.id, ids = [...sel(key, t)];
    if (ids.length !== 11) { say(`Hay ${ids.length} marcados: tienen que ser 11.`, true); return draw(true); }
    st.busy = true; say('Guardando…'); draw(true);
    try {
      const r = await fetch(`/api/game/admin/official/${encodeURIComponent(matchId)}/${t.id}`, { method: 'PUT', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ players: ids }) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 401 || r.status === 403) { token = ''; try { sessionStorage.removeItem('fl-admin-panel'); } catch {} say('Clave de administración incorrecta (o ADMIN_TOKEN sin configurar en el servidor). Vuelve a entrar.', true); }
      else if (!r.ok) say(j.error || `No se ha podido guardar (error ${r.status}).`, true);
      else { st.done[key] = true; say(`✓ Once oficial de ${t.name} guardado.`); }
    } catch { say('Sin conexión con el servidor: no se ha guardado. Inténtalo otra vez.', true); }
    st.busy = false; draw(true);
  }
  function detail(m) {
    const t = T[m[st.side]]; if (!t) return '';
    if (!t.players.length) return `<div class="o-detail"><div class="o-sides">${[0, 1].map(i => `<button type="button" data-side="${i}" aria-pressed="${st.side === i}">${esc(T[m[i]]?.name)}</button>`).join('')}</div><p class="sub">${esc(t.name)} no es de LaLiga y no tiene plantilla en la app: no hay once que cargar.</p></div>`;
    const key = mid(m) + '|' + t.id, s = sel(key, t);
    const pl = t.players.map(a => ({ name: a[0], pos: a[1], id: a[8], status: a[6] })).sort((a, b) => ORDER[a.pos] - ORDER[b.pos] || a.name.localeCompare(b.name));
    return `<div class="o-detail"><div class="o-sides">${[0, 1].map(i => `<button type="button" data-side="${i}" aria-pressed="${st.side === i}">${esc(T[m[i]].name)}${st.done[mid(m) + '|' + m[i]] ? ' ✓' : ''}</button>`).join('')}</div>
<p class="sub">Marca los 11 que han salido de titular. Empieza marcado el once probable: corrígelo.</p>
${['POR', 'DEF', 'MED', 'DEL'].map(pos => `<h4>${POSN[pos]}</h4><div class="of-grid">${pl.filter(p => p.pos === pos).map(p => `<label class="of-p${s.has(p.id) ? ' on' : ''}"><input type="checkbox" data-pid="${esc(p.id)}" ${s.has(p.id) ? 'checked' : ''}><span>${esc(p.name)}${p.status === 'baja' ? ' 🚑' : p.status === 'duda' ? ' ⚠️' : ''}</span></label>`).join('')}</div>`).join('')}
${st.msg ? `<p class="of-msg${st.err ? ' err' : ''}" id="of-msg" role="status">${esc(st.msg)}</p>` : ''}
<div class="of-bar"><b class="${s.size === 11 ? 'ok' : 'bad'}">${s.size}/11</b><button type="button" class="gh-btn main dark" data-save="1" ${s.size === 11 && !st.busy ? '' : 'disabled'}>${st.busy ? 'Guardando…' : st.done[key] ? 'Guardar de nuevo' : 'Guardar once oficial'}</button></div></div>`;
  }
  // Resultado de un partido de Copa (a los 90 minutos). Si hay empate se indica quién pasa.
  const resOf = m => st.res[mid(m)] ??= { gh: m[4] ?? '', ga: m[5] ?? '', pass: m[7] || '' };
  function resBox(m, i) {
    const r = resOf(m), eq = r.gh !== '' && r.gh === r.ga, id = mid(m);
    return `<div class="o-quick o-res"><span class="o-st">Resultado a los 90 min</span><span class="o-resin"><input type="number" inputmode="numeric" min="0" max="30" value="${esc(r.gh)}" data-cs="${esc(id)}" data-k="gh" aria-label="Goles de ${esc(T[m[0]]?.name)}"> – <input type="number" inputmode="numeric" min="0" max="30" value="${esc(r.ga)}" data-cs="${esc(id)}" data-k="ga" aria-label="Goles de ${esc(T[m[1]]?.name)}"></span>
<select data-cs="${esc(id)}" data-k="pass" aria-label="Quién pasa" ${eq ? '' : 'hidden'}><option value="">¿Quién pasa?</option><option value="home"${r.pass === 'home' ? ' selected' : ''}>Pasa ${esc(T[m[0]]?.name)}</option><option value="away"${r.pass === 'away' ? ' selected' : ''}>Pasa ${esc(T[m[1]]?.name)}</option></select>
<button type="button" data-cres="${i}" ${st.busy ? 'disabled' : ''}>Guardar resultado</button>${st.resmsg?.[id] ? `<small class="of-msg${st.resmsg[id].err ? ' err' : ''}">${esc(st.resmsg[id].t)}</small>` : ''}</div>`;
  }
  async function saveRes(i) {
    const m = rounds.find(r => r.round === st.round).matches[i], id = mid(m), r = resOf(m);
    const clear = r.gh === '' && r.ga === '';
    const say2 = (t, err) => { (st.resmsg ??= {})[id] = { t, err: !!err }; };
    if (!clear && (r.gh === '' || r.ga === '')) { say2('Pon los goles de los dos equipos.', true); return draw(); }
    const gh = clear ? null : Number(r.gh), ga = clear ? null : Number(r.ga);
    if (!clear && gh === ga && !r.pass) { say2('Hay empate a los 90: elige quién pasa.', true); return draw(); }
    st.busy = true; say2('Guardando…'); draw();
    try {
      const x = await fetch(`/api/game/admin/copa/${encodeURIComponent(id)}`, { method: 'PUT', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ gh, ga, pass: !clear && gh === ga ? r.pass : null }) });
      const j = await x.json().catch(() => ({}));
      if (x.status === 401 || x.status === 403) { token = ''; try { sessionStorage.removeItem('fl-admin-panel'); } catch {} st.busy = false; say('Clave de administración incorrecta. Vuelve a entrar.', true); return draw(); }
      if (!x.ok) say2(j.error || `No se ha podido guardar (error ${x.status}).`, true);
      else { m[4] = gh; m[5] = ga; m[7] = gh === ga ? r.pass : null; say2(clear ? '✓ Resultado borrado.' : `✓ Guardado: ${gh}-${ga}${gh === ga ? ' · pasa ' + (r.pass === 'home' ? T[m[0]]?.name : T[m[1]]?.name) : ''}`); }
    } catch { say2('Sin conexión con el servidor: no se ha guardado.', true); }
    st.busy = false; const y = scrollY; draw(); scrollTo(0, y);
  }
  async function loadCopa() {
    if (!token) return;
    try {
      const r = await fetch('/api/game/admin/copa', { headers: { Authorization: 'Bearer ' + token } });
      if (!r.ok) return;
      const c = await r.json();
      (c.teams || []).forEach(t => { T[t.id] ??= { id: t.id, name: t.name, players: [] }; });
      rounds = [...D.calendar, ...c.rounds];
      const meta = await (await fetch('/api/game/meta')).json();
      const now = Date.now(), pend = [...c.rounds].reverse().find(x => x.matches.some(m => m[4] == null && new Date(m[2]) <= now));
      if (st.round === st.ligaRound) { if (pend) st.round = pend.round; else if (meta.currentComp === 'copa' && meta.copa?.currentRound) st.round = meta.copa.currentRound; }
      draw();
    } catch {}
  }
  // Estado de la lectura automática de onces (la hace el servidor desde ~75 min antes de cada partido)
  const hm = iso => iso ? new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }) : '–';
  function autoCard() {
    const a = st.auto;
    if (!a) return '<section class="of-auto"><b>Lectura automática de onces</b><p>Cargando estado…</p></section>';
    const problem = a.note || a.errors?.length;
    const lines = [a.note, a.apiNote, ...(a.errors || []), ...(a.detail || [])].filter(Boolean).map(x => `<li>${esc(x)}</li>`).join('');
    return `<section class="of-auto ${problem ? 'bad' : 'ok'}"><div class="of-auto-h"><b>Lectura automática de onces</b><button type="button" data-auto="1" ${st.autoBusy ? 'disabled' : ''}>${st.autoBusy ? 'Comprobando…' : 'Comprobar ahora'}</button></div>
<p>Última comprobación: <b>${hm(a.at)}</b> · Fuente: <b>${esc(a.source || '–')}</b>${a.callsLeft != null ? ` · Llamadas API hoy: <b>${a.callsLeft}</b>` : ''} · En ventana: <b>${a.due ?? 0}</b> · Cargados ahora: <b>${a.saved?.length || 0}</b>${a.pending?.length ? ` · Sin publicar aún: <b>${a.pending.length}</b>` : ''}</p>${lines ? `<ul>${lines}</ul>` : ''}</section>`;
  }
  async function loadAuto(run) {
    if (!token) return;
    st.autoBusy = !!run; draw(); const y = scrollY;
    try { const r = await fetch('/api/admin/lineups-sync', { method: run ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + token } }); st.auto = r.ok ? await r.json() : { note: r.status === 401 ? 'Clave de administración incorrecta' : `Error ${r.status}`, keyPresent: false }; }
    catch { st.auto = { note: 'Sin conexión con el servidor' }; }
    st.autoBusy = false; draw(); scrollTo(0, y);
  }
  function draw(toMsg) {
    if (!token) { app.innerHTML = `<h1>Onces oficiales</h1><div class="o-card" style="padding:16px"><form id="lg" class="of-login"><label>Clave de administración<input type="password" id="tk" autocomplete="current-password" required></label><button class="gh-btn main dark">Entrar</button></form>${st.msg ? `<p class="of-msg err">${esc(st.msg)}</p>` : ''}</div>`; return; }
    const cal = rounds.find(r => r.round === st.round), idx = rounds.findIndex(r => r.round === st.round), now = Date.now();
    const ms = (cal?.matches || []).map((m, i) => ({ m, i })).sort((a, b) => a.m[2].localeCompare(b.m[2]));
    app.innerHTML = `<h1>Onces oficiales</h1><p class="sub">Para que se puntúen los onces de los jugadores, carga aquí el once que ha salido de titular en cada equipo. El resultado de la Liga se mete en el panel de administración (Calendario); el de la Copa, aquí mismo en cada partido.</p>
${autoCard()}
${rounds.some(r => r.copa) ? `<div class="seg o-comp" role="group" aria-label="Competición"><button type="button" data-comp="liga" aria-pressed="${!cal?.copa}">Liga</button><button type="button" data-comp="copa" aria-pressed="${!!cal?.copa}">Copa del Rey</button></div>` : ''}
<div class="roundnav"><button class="btn" type="button" data-d="-1" ${idx <= 0 ? 'disabled' : ''}>‹</button><b>${esc(cal?.label || 'Jornada ' + st.round)}</b><button class="btn" type="button" data-d="1" ${idx >= rounds.length - 1 ? 'disabled' : ''}>›</button></div>
${st.msg && st.open == null ? `<p class="of-msg${st.err ? ' err' : ''}" role="status">${esc(st.msg)}</p>` : ''}
${ms.map(({ m, i }) => { const open = st.open === i, started = new Date(m[2]) <= now; const nd = [m[0], m[1]].filter(t => st.done[mid(m) + '|' + t]).length, need = [m[0], m[1]].filter(t => T[t]?.players?.length).length; return `<article class="o-card${open ? ' open' : ''}"><button type="button" class="o-head of-head" data-open="${i}"><span class="o-team"><b>${esc(T[m[0]]?.name)}</b></span><span class="o-mid">${m[4] != null ? `<b class="o-score">${m[4]} – ${m[5]}</b>` : '<b class="o-time">vs</b>'}<small>${esc(when(m[2], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}${started ? '' : ' · sin empezar'}</small></span><span class="o-team"><b>${esc(T[m[1]]?.name)}</b></span></button>${need ? `<div class="o-quick"><span class="o-st ${nd === need ? 'ok' : nd ? 'part' : ''}">${nd === need ? '✓ Onces cargados' : nd ? `${nd} de ${need} cargados` : 'Onces sin cargar'}</span>${nd < need ? `<button type="button" data-quick="${i}" ${st.busy ? 'disabled' : ''}>⚡ Confirmar probables</button>` : ''}</div>` : ''}${cal.copa ? resBox(m, i) : ''}${open ? detail(m) : ''}</article>`; }).join('')}`;
    if (toMsg) document.getElementById('of-msg')?.scrollIntoView({ block: 'center' });
  }
  app.addEventListener('submit', e => { if (e.target.id !== 'lg') return; e.preventDefault(); token = document.getElementById('tk').value.trim(); try { sessionStorage.setItem('fl-admin-panel', token); } catch {} say(''); draw(); loadCopa(); });
  app.addEventListener('input', e => {
    const f = e.target.closest('[data-cs]'); if (!f) return;
    const r = st.res[f.dataset.cs]; if (!r) return;
    r[f.dataset.k] = f.value;
    const sel2 = f.closest('.o-res')?.querySelector('select[data-k="pass"]');
    if (sel2) { const eq = r.gh !== '' && r.gh === r.ga; sel2.hidden = !eq; if (!eq) { r.pass = ''; sel2.value = ''; } }
  });
  app.addEventListener('change', e => { const c = e.target.closest('input[data-pid]'); if (!c) return; const cal = rounds.find(r => r.round === st.round).matches; const mm = cal[st.open]; const t = T[mm[st.side]], s = sel(mid(mm) + '|' + t.id, t); c.checked ? s.add(c.dataset.pid) : s.delete(c.dataset.pid); const y = scrollY; say(''); draw(); scrollTo(0, y); });
  app.addEventListener('click', e => {
    const el = e.target.closest('button'); if (!el) return; const y = scrollY;
    if (el.dataset.auto) return loadAuto(true);
    if (el.dataset.quick != null) return quick(Number(el.dataset.quick));
    if (el.dataset.cres != null) return saveRes(Number(el.dataset.cres));
    if (el.dataset.comp) {
      if (el.dataset.comp === 'copa') {
        const cr = rounds.filter(r => r.copa), now = Date.now();
        // La ronda de Copa más reciente con partidos ya jugados y sin resultado; si no hay, la más reciente que haya empezado; si no, la primera
        const r = [...cr].reverse().find(x => x.matches.some(m => m[4] == null && new Date(m[2]) <= now)) || [...cr].reverse().find(x => x.matches.some(m => new Date(m[2]) <= now)) || cr[0];
        if (r) { st.round = r.round; st.open = null; say(''); }
      } else { st.round = st.ligaRound ?? rounds[0]?.round; st.open = null; say(''); }
      draw(); scrollTo(0, y); return;
    }
    if (el.dataset.d) { const i = rounds.findIndex(r => r.round === st.round) + Number(el.dataset.d); if (rounds[i]) { st.round = rounds[i].round; st.open = null; } }
    else if (el.dataset.open != null) { st.open = st.open === Number(el.dataset.open) ? null : Number(el.dataset.open); st.side = 0; say(''); }
    else if (el.dataset.side) { st.side = Number(el.dataset.side); say(''); }
    else if (el.dataset.save) { const mm = rounds.find(r => r.round === st.round).matches[st.open]; return save(mid(mm), T[mm[st.side]]); }
    else return;
    draw(); scrollTo(0, y);
  });
  (async () => {
    try {
      D = await (await fetch('/api/liga', { cache: 'no-store' })).json(); T = Object.fromEntries(D.teams.map(t => [t.id, t])); rounds = D.calendar; setTimeout(async () => { try { const r = await fetch('/api/admin/official-loaded', { headers: { Authorization: 'Bearer ' + token } }); if (r.ok) (await r.json()).keys.forEach(k => { st.done[k] = true; }); } catch {} draw(); loadAuto(false); }, 0);
      const meta = await (await fetch('/api/game/meta')).json(); st.round = st.ligaRound = meta.ligaClose?.round || rounds[0]?.round; draw(); await loadCopa();
    } catch { app.innerHTML = '<p class="lead">No se han podido cargar los datos.</p>'; }
  })();
})();
