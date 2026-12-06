// Cuenta en la cabecera de todas las páginas: inicial del usuario + saldo de Fives. Sin sesión, botón «Entrar».
(() => {
  'use strict';
  const bar = document.querySelector('.top-actions'); if (!bar) return;
  const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const el = document.createElement('a'); el.className = 'acct'; el.href = '/jugar';
  bar.insertBefore(el, bar.querySelector('.themebtn'));
  const out = () => { el.className = 'acct out'; el.innerHTML = '<span class="av" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg></span><span class="lbl">Entrar</span>'; el.setAttribute('aria-label', 'Entrar o crear cuenta'); };
  const show = d => {
    const ini = (d.name || '?').trim().charAt(0).toUpperCase();
    el.className = 'acct';
    el.innerHTML = `<span class="av${d.avatar ? ' crest' : ''}" aria-hidden="true">${esc(ini)}${d.avatar ? `<img src="/img/t/${esc(d.avatar)}" alt="" onerror="this.parentNode.classList.remove('crest');this.remove()">` : ''}</span><span class="bal"><img src="/fives.svg" alt="" width="18" height="18"><b>${d.balance == null ? '–' : d.balance}</b></span>`;
    el.setAttribute('aria-label', `${d.name}: ${d.balance ?? 0} Fives`); el.title = d.league ? `${d.name} · ${d.balance} Fives en ${d.league}` : d.name;
  };
  let cached = null; try { cached = JSON.parse(sessionStorage.getItem('fl_acct') || 'null'); } catch {}
  if (cached && get('fl_token')) show(cached);
  const api = async p => { const r = await fetch('/api/game' + p, { headers: { Authorization: 'Bearer ' + get('fl_token') } }); if (!r.ok) throw Object.assign(new Error('x'), { status: r.status }); return r.json(); };
  const load = async () => {
    if (!get('fl_token')) return out();
    try {
      const me = await api('/me'), lg = me.leagues?.[0];
      const w = lg ? await api(`/leagues/${lg.id}/wallet`) : null;
      const d = { name: me.user.name, avatar: me.user.avatar || '', balance: w ? w.balance : null, league: lg?.name || '' };
      try { sessionStorage.setItem('fl_acct', JSON.stringify(d)); } catch {}
      show(d);
    } catch (e) { if (e.status === 401) { try { sessionStorage.removeItem('fl_acct'); } catch {} out(); } }
  };
  window.addEventListener('fl-account', load); load();
})();
