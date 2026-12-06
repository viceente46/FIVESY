// Onces probables: jornada a jornada, partido a partido. Un equipo cada vez sobre el campo, con la confianza de cada titular.
(() => {
  'use strict';
  const app = document.getElementById('onces');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const POSN = { POR: 'Portero', DEF: 'Defensa', MED: 'Centrocampista', DEL: 'Delantero' };
  const surname = n => { const w = String(n).trim().split(/\s+/); return w.length > 1 ? (w[w.length - 1].length < 3 ? w.slice(-2).join(' ') : w[w.length - 1]) : w[0]; };
  const initials = n => String(n).trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  const when = (iso, o) => new Date(iso).toLocaleString('es-ES', { ...o, timeZone: 'Europe/Madrid' });
  const level = pct => pct >= 80 ? 'hi' : pct >= 60 ? 'mid' : 'lo';
  const LEVEL = { hi: 'Seguro', mid: 'Probable', lo: 'Dudoso' };
  let D = null, T = {}, rounds = [], st = { round: null, open: null, side: 'home', mode: 'jornada' };

  const P = a => ({ name: a[0], pos: a[1], status: a[6], photo: !!a[7], id: a[8], pct: a[9] ?? 0, card: a[10] || null });
  const crest = (t, size = 'xs') => `<span class="crest lg ${size}">${esc(t?.code || '')}<img src="/img/t/${esc(t?.id)}" alt="" loading="lazy" decoding="async" onerror="this.remove()"></span>`;
  const CARD_TXT = { R: 'Expulsado: no juega el próximo partido', Y5: '5 amarillas: no juega el próximo partido', Y4: 'Apercibido: una amarilla más y se pierde el siguiente partido' };
  const cardBadge = p => (p.card ? `<b class="cardb c-${p.card}" title="${CARD_TXT[p.card]}">${p.card === 'R' ? '' : p.card.slice(1)}</b>` : '');
  const face = p => `<span class="face${p.card ? ' hc' : ''}"><em>${esc(initials(p.name))}</em>${p.photo ? `<img src="/img/p/${esc(p.id)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ''}${cardBadge(p)}</span>`;

  function xiOf(t) {
    const byId = Object.fromEntries(t.players.map(a => [a[8], P(a)]));
    return (t.lineup?.players || []).map(s => ({ ...byId[s.id], x: s.x, y: s.y })).filter(p => p.id);
  }
  const avg = t => { const xi = xiOf(t); return xi.length ? Math.round(xi.reduce((a, p) => a + p.pct, 0) / xi.length) : 0; };
  const out = t => t.players.map(P).filter(p => p.status === 'baja'), doubt = t => t.players.map(P).filter(p => p.status === 'duda');
  const form = id => { const s = D.standings.find(x => x.team === id); return s ? { pos: s.pos, form: (s.form || []).slice(-5) } : null; };
  const formDots = f => f ? `<span class="o-form" title="Últimos 5">${f.form.map(r => `<i class="${r === 'G' ? 'w' : r === 'E' ? 'd' : 'l'}"></i>`).join('')}</span>` : '';

  function pitch(t) {
    const xi = xiOf(t); if (xi.length < 11) return '<div class="o-empty">Todavía no hay once probable de este equipo.</div>';
    return `<div class="fpitch o-pitch"><span class="ln mid"></span><span class="ln circ"></span><span class="ln box t"></span><span class="ln box b"></span><span class="ln sbox t"></span><span class="ln sbox b"></span>
${xi.map(p => `<span class="fslot full o-slot ${p.status === 'baja' ? 'baja' : p.status === 'duda' ? 'duda' : ''}" style="left:${p.x}%;top:${p.y}%">${face(p)}${p.status !== 'ok' ? `<i class="o-flag">${p.status === 'baja' ? '🚑' : '⚠️'}</i>` : ''}<span class="sn">${esc(surname(p.name))}</span><span class="cf ${level(p.pct)}">${Math.round(p.pct)}%</span></span>`).join('')}<span class="oform">${esc(t.lineup.formation || '')}</span></div>`;
  }
  function detail(m) {
    const t = T[m[st.side === 'home' ? 0 : 1]]; if (!t) return '';
    const xi = new Set(xiOf(t).map(p => p.id));
    const bad = [...out(t), ...doubt(t)].sort((a, b) => (a.status === 'baja' ? 0 : 1) - (b.status === 'baja' ? 0 : 1));
    const bench = t.players.map(P).filter(p => !xi.has(p.id) && p.status === 'ok' && p.pct >= 25).sort((a, b) => b.pct - a.pct).slice(0, 6);
    const news = D.alerts.filter(a => a.team === t.id).slice(0, 3);
    return `<div class="o-detail">
<div class="o-sides" role="group" aria-label="Equipo">${[0, 1].map(i => { const x = T[m[i]]; return `<button type="button" data-side="${i ? 'away' : 'home'}" aria-pressed="${(st.side === 'home') === !i}">${crest(x)}${esc(x.name)}</button>`; }).join('')}</div>
<div class="o-meta"><span class="o-avg ${level(avg(t))}">Confianza media ${avg(t)}%</span><span>${out(t).length} bajas · ${doubt(t).length} dudas</span></div>
${pitch(t)}
<div class="o-legend"><span><i class="hi"></i>Seguro ≥ 80%</span><span><i class="mid"></i>Probable 60–79%</span><span><i class="lo"></i>Dudoso &lt; 60%</span></div>
${bad.length ? `<h4>Bajas y dudas</h4><ul class="o-list">${bad.map(p => `<li class="s-${p.status}">${face(p)}<span><b>${esc(p.name)}</b><small>${POSN[p.pos] || p.pos}</small></span><span class="o-pill ${p.status === 'baja' ? 'bad' : 'warn'}">${p.status === 'baja' ? '🚑 Baja' : '⚠️ Duda'}</span></li>`).join('')}</ul>` : '<p class="sub">Sin bajas ni dudas registradas. 👌</p>'}
${bench.length ? `<h4>Podrían entrar</h4><div class="o-bench">${bench.map(p => `<span class="o-b">${face(p)}<b>${esc(surname(p.name))}</b><small class="${level(p.pct)}">${Math.round(p.pct)}%</small></span>`).join('')}</div>` : ''}
${news.length ? `<h4>Última hora</h4>${news.map(newsCard).join('')}` : ''}</div>`;
  }
  const ago = iso => { const m = Math.max(1, Math.round((Date.now() - new Date(iso)) / 6e4)); return m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} d`; };
  const newsCard = a => `<article class="o-news"><div class="o-nh"><span class="o-pill ${a.src === 'Oficial' ? 'ok' : ''}">${esc(a.src)}</span><small>${esc(T[a.team]?.name || '')} · ${a.at ? ago(a.at) : ''}</small></div><b>${esc(a.kind)}</b><p>${esc(a.text)}</p></article>`;

  function matchCard(m, i) {
    const h = T[m[0]], a = T[m[1]]; if (!h || !a) return '';
    const open = st.open === i, done = m[3] === 'FT' || m[4] != null;
    const mid = done ? `<b class="o-score">${m[4]} – ${m[5]}</b>` : `<b class="o-time">${esc(when(m[2], { hour: '2-digit', minute: '2-digit' }))}</b>`;
    const pill = t => `<span class="o-avg sm ${level(avg(t))}">${avg(t)}%</span>${out(t).length + doubt(t).length ? `<span class="o-bd">${out(t).length ? '🚑' + out(t).length : ''}${doubt(t).length ? ' ⚠️' + doubt(t).length : ''}</span>` : ''}`;
    return `<article class="o-card${open ? ' open' : ''}"><button type="button" class="o-head" data-open="${i}" aria-expanded="${open}">
<span class="o-team">${crest(h, 'md')}<b>${esc(h.name)}</b>${formDots(form(h.id))}${pill(h)}</span>
<span class="o-mid">${mid}<small>${esc(when(m[2], { weekday: 'short', day: 'numeric', month: 'short' }))}</small></span>
<span class="o-team">${crest(a, 'md')}<b>${esc(a.name)}</b>${formDots(form(a.id))}${pill(a)}</span></button>${open ? detail(m) : ''}</article>`;
  }
  const newsStrip = () => D.alerts.length ? `<section class="o-strip"><h3>Última hora</h3><div class="o-scroll">${D.alerts.slice(0, 6).map(newsCard).join('')}</div></section>` : '';

  function draw() {
    const cal = rounds.find(r => r.round === st.round), ms = cal ? cal.matches : [];
    const idx = rounds.findIndex(r => r.round === st.round);
    const upd = D.updatedAt ? `<span class="o-upd">Actualizado ${esc(when(D.updatedAt, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}</span>` : '';
    const body = st.mode === 'equipos'
      ? `<div class="o-teams">${Object.values(T).filter(t => t.lineup).sort((a, b) => a.name.localeCompare(b.name)).map(t => `<button type="button" data-team="${esc(t.id)}">${crest(t, 'md')}<b>${esc(t.name)}</b><small class="${level(avg(t))}">${avg(t)}%</small></button>`).join('')}</div>`
      : `<div class="roundnav"><button class="btn" type="button" data-d="-1" aria-label="Jornada anterior" ${idx <= 0 ? 'disabled' : ''}>‹</button><b>Jornada ${st.round}</b><button class="btn" type="button" data-d="1" aria-label="Jornada siguiente" ${idx >= rounds.length - 1 ? 'disabled' : ''}>›</button></div>
${ms.map((m, i) => matchCard(m, i)).join('') || '<p class="sub">No hay partidos en esta jornada.</p>'}`;
    app.innerHTML = `<div class="o-top"><div><p class="eyebrow">LaLiga · onces probables</p><h1>Onces probables</h1></div>${upd}</div>
<div class="seg" role="group" aria-label="Vista"><button type="button" data-mode="jornada" aria-pressed="${st.mode === 'jornada'}">Por jornada</button><button type="button" data-mode="equipos" aria-pressed="${st.mode === 'equipos'}">Por equipo</button></div>
${st.mode === 'jornada' ? newsStrip() : ''}${body}
<p class="sub o-note">El porcentaje es la probabilidad de que sea titular, según la información disponible: es orientativo. Los puntitos de cada equipo son sus últimos 5 partidos (<span class="o-lg w"></span> ganó, <span class="o-lg d"></span> empató, <span class="o-lg l"></span> perdió).</p>`;
  }
  function currentRound() {
    const now = Date.now() - 3 * 36e5;
    const r = rounds.find(r => r.matches.some(m => !(m[3] === 'FT' || m[4] != null) && new Date(m[2]) >= now));
    return (r || rounds[rounds.length - 1] || {}).round;
  }
  app.addEventListener('click', e => {
    const el = e.target.closest('button'); if (!el) return;
    const y = window.scrollY;
    if (el.dataset.mode) { st.mode = el.dataset.mode; st.open = null; }
    else if (el.dataset.d) { const i = rounds.findIndex(r => r.round === st.round) + Number(el.dataset.d); if (rounds[i]) { st.round = rounds[i].round; st.open = null; } }
    else if (el.dataset.open != null) { st.open = st.open === Number(el.dataset.open) ? null : Number(el.dataset.open); st.side = 'home'; }
    else if (el.dataset.side) st.side = el.dataset.side;
    else if (el.dataset.team) {
      const id = el.dataset.team, now = Date.now() - 3 * 36e5;
      for (const r of rounds) { const i = r.matches.findIndex(m => (m[0] === id || m[1] === id) && new Date(m[2]) >= now); if (i >= 0) { st.round = r.round; st.open = i; st.side = r.matches[i][0] === id ? 'home' : 'away'; st.mode = 'jornada'; break; } }
    } else return;
    draw(); if (!el.dataset.team && !el.dataset.mode) window.scrollTo(0, y); else window.scrollTo(0, 0);
  });
  (async () => {
    try {
      D = await (await fetch('/api/liga', { cache: 'no-store' })).json();
      T = Object.fromEntries(D.teams.map(t => [t.id, t])); rounds = D.calendar;
      const q = new URLSearchParams(location.search);
      st.round = Number(q.get('jornada')) || currentRound();
      draw();
    } catch { app.innerHTML = '<p class="lead">No se han podido cargar los onces. <a href="/equipos">Ver equipos</a></p>'; }
  })();
})();
