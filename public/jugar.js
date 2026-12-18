(() => {
'use strict';

const app = document.getElementById('app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} }
};

// Enlace de invitación (/jugar?liga=CODIGO): se recuerda el código hasta que la persona entre o cree su cuenta
try {
  const inv = (new URLSearchParams(location.search).get('liga') || '').trim().toUpperCase();
  const refId = (new URLSearchParams(location.search).get('ref') || '').trim();
  if (/^[A-Z0-9]{4,12}$/.test(inv)) { localStorage.setItem('fl_join', inv); if (/^\d{1,9}$/.test(refId)) localStorage.setItem('fl_ref', refId); history.replaceState(null, '', location.pathname + location.hash); }
} catch {}
let token = store.get('fl_token');
let me = null, leagues = [], meta = null, squads = null, codes = {}, avatarOpen = false;
const st = { tab: 'jornada', round: null, mode: 'crear', code: '' };
let roundCache = null; // { leagueId, round, data }

// ---------- Utilidades ----------
let toastTimer;
function toast(msg, bad = false) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
}

// Confeti ligero (solo CSS). No se muestra si la persona pidió menos animaciones.
function confetti(n = 26) {
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box = document.createElement('div'); box.className = 'confetti'; box.setAttribute('aria-hidden', 'true');
  const cols = ['#22fb9a', '#f5b301', '#ffffff', '#4cc9f0', '#ff6b6b'];
  for (let i = 0; i < n; i++) {
    const c = document.createElement('i');
    c.style.cssText = `left:${50 + (Math.random() - .5) * 30}%;background:${cols[i % cols.length]};--dx:${(Math.random() - .5) * 90}vw;--dy:${-30 - Math.random() * 40}vh;--r:${Math.random() * 720 - 360}deg;animation-delay:${Math.random() * .15}s`;
    box.appendChild(c);
  }
  document.body.appendChild(box); setTimeout(() => box.remove(), 2200);
}
const BOOST_ICON = { shield: '🛡️', turbo: '🚀' };
// Ventana de confirmación (devuelve true si se acepta). Sin botón «ok» solo informa.
function confirmBox({ icon, title, text, ok, cancel = 'Cancelar' }) {
  return new Promise(resolve => {
    const box = document.createElement('div');
    box.className = 'cfm';
    box.innerHTML = `<div class="cfm-card" role="alertdialog" aria-modal="true" aria-labelledby="cfm-t"><div class="cfm-ico" aria-hidden="true">${icon || ''}</div><h3 id="cfm-t">${esc(title)}</h3><p>${text}</p><div class="cfm-act">${ok ? `<button type="button" class="btn" data-r="0">${esc(cancel)}</button><button type="button" class="btn primary" data-r="1">${esc(ok)}</button>` : `<button type="button" class="btn primary" data-r="0">Vale</button>`}</div></div>`;
    const done = v => { box.remove(); document.removeEventListener('keydown', key); resolve(v); };
    const key = e => { if (e.key === 'Escape') done(false); };
    box.addEventListener('click', e => { const b = e.target.closest('button[data-r]'); if (b) done(b.dataset.r === '1'); else if (e.target === box) done(false); });
    document.addEventListener('keydown', key);
    document.body.appendChild(box);
    box.querySelector('.btn.primary').focus();
  });
}
const BOOST_HELP = { shield: 'Si fallas el 1/X/2 de este partido, ganas 4 puntos de consolación.', turbo: 'Suma un 50 % más a lo que puntúe este club en este partido. Solo uno por jornada.' };
// Cartera: monedas, lo que falta para la siguiente y a qué se puede dedicar
function walletBar(w) {
  if (!w) return '';
  const inv = w.invite ? `<small class="winv">Invita a un amigo: <b>+${w.invite.reward} Fives</b> cuando juegue su primera jornada${w.invite.played ? ` · ${w.invite.played}/${w.invite.max} amigos` : ''}</small>` : '';
  return `<div class="wallet" role="status"><span class="coinwrap" aria-hidden="true"><img class="coin" src="/fives.svg" alt="" width="44" height="44"></span><div><b>${w.balance} Fives</b><small>Te faltan ${w.toNext} pts para la siguiente · 🛡️ Escudo ${w.catalog.shield.cost} · 🚀 Turbo ${w.catalog.turbo.cost}</small>${inv}</div></div>`;
}
// Si ha subido el total de monedas ganadas desde la última vez, se celebra
function celebrate(leagueId, w) {
  if (!w) return;
  const key = 'fl_earned_' + leagueId, total = w.starter + w.earned, prev = Number(store.get(key));
  store.set(key, String(total));
  if (prev > 0 && total > prev) { toast(`🎉 ¡Has ganado ${total - prev} ${total - prev === 1 ? 'Five' : 'Fives'}!`); confetti(); }
}

// ---------- Instalar en el móvil ----------
let deferredInstall = null;
const isStandalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isMobile = () => /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent) || isIOS();
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; const el = document.getElementById('install'); if (el) el.innerHTML = installCard(true); });
window.addEventListener('appinstalled', () => { deferredInstall = null; store.set('fl_install_hide', '1'); const el = document.getElementById('install'); if (el) el.innerHTML = ''; toast('¡Fivesy instalada! Ya la tienes en tu pantalla de inicio'); });
function installCard(inner = false) {
  if (isStandalone() || store.get('fl_install_hide') === '1' || (!deferredInstall && !isMobile())) return inner ? '' : '<div id="install"></div>';
  const how = deferredInstall ? '<p class="sub">Se abre como una app, a pantalla completa y sin barra del navegador.</p>'
    : isIOS() ? '<p class="sub">En Safari pulsa <b>Compartir</b> (el cuadrado con la flecha ⬆️) y luego <b>«Añadir a pantalla de inicio»</b>.</p>'
    : '<p class="sub">Abre el menú <b>⋮</b> del navegador y pulsa <b>«Instalar aplicación»</b> o <b>«Añadir a pantalla de inicio»</b>.</p>';
  const html = `<div class="panel installcard"><div class="ic"><span aria-hidden="true">📲</span><div><b>Instala Fivesy en tu móvil</b>${how}</div></div>
<div class="actions">${deferredInstall ? '<button class="btn primary small" type="button" data-act="install">Instalar</button>' : ''}<button class="btn small" type="button" data-act="install-hide">Ahora no</button></div></div>`;
  return inner ? html : `<div id="install">${html}</div>`;
}
const appLink = () => location.origin + '/jugar';
const inviteText = (name, code) => `¡Te invito a mi liga «${name}» en Fivesy! ⚽ Elige 5 clubes, adivina los onces y gana Fives para potenciar tus resultados.\nCódigo: ${code}\n${location.origin}/jugar?liga=${code}${me ? '&ref=' + me.id : ''}`;
const appText = () => `Prueba Fivesy ⚽ Alineaciones de LaLiga y un juego para competir con tus amigos: ${appLink()}`;
const whatsapp = text => window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch('/api/game' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  let data = {};
  try { data = await res.json(); } catch {}
  if (!res.ok) { const e = new Error(data.error || 'Algo ha fallado. Inténtalo de nuevo.'); e.status = res.status; throw e; }
  return data;
}

const dayFmt = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', weekday: 'short', day: 'numeric', month: 'short' });
const timeFmt = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' });
function when(iso, played) {
  if (!iso) return 'Fecha por confirmar';
  const d = new Date(iso), t = timeFmt.format(d);
  if (played) return dayFmt.format(d);
  return `${dayFmt.format(d)} · ${t === '00:00' ? 'hora por confirmar' : t}`; // 00:00 = hora sin confirmar en el calendario
}
const teamName = id => meta?.teams.find(t => t.id === String(id))?.name || meta?.extraTeams?.find(t => t.id === String(id))?.name || 'Equipo';
// Liga y Copa comparten pantalla: las rondas de Copa son ≥100 y llevan nombre propio («Segunda ronda»…)
const isCopaRound = r => Number(r) >= 100;
const compNow = () => st.round != null ? (isCopaRound(st.round) ? 'copa' : 'liga') : (st.comp || meta.currentComp || 'liga');
const roundList = () => compNow() === 'copa' ? meta.copa.rounds.map(r => r.round) : meta.rounds;
const curRound = () => st.round ?? (compNow() === 'copa' ? meta.copa.currentRound : meta.currentRound);
const roundLabel = r => isCopaRound(r) ? `${meta.copa.name} · ${meta.copa.rounds.find(x => x.round === Number(r))?.label || 'ronda ' + (r - 100)}` : `Jornada ${r}`;
// Escudo y cara: la imagen va encima de las iniciales y, si no carga, se quita
// Escudo: si carga la imagen se ve ella; si no, un escudo con los colores del club y sus siglas
const stripesCss = (a, b) => `linear-gradient(90deg,${[0, 1, 2, 3, 4, 5].map(i => `${i % 2 ? b : a} ${(i * 16.67).toFixed(1)}% ${((i + 1) * 16.67).toFixed(1)}%`).join(',')})`;
const CLUB_LOOK = {
  BAR: [stripesCss('#004d98', '#a50044'), '#fff'], ATM: [stripesCss('#cb3524', '#ffffff'), '#fff'], REA: ['linear-gradient(180deg,#fff,#e9edf3)', '#14213d'],
  BET: [stripesCss('#0bb363', '#ffffff'), '#fff'], SEV: ['linear-gradient(180deg,#fff,#e8e8e8)', '#c8102e'], VIL: ['linear-gradient(180deg,#ffe114,#e8c800)', '#00468b'],
  VAL: ['linear-gradient(180deg,#fff,#e8e8e8)', '#1d1d1b'], BIL: [stripesCss('#ee2523', '#ffffff'), '#fff'], RSO: [stripesCss('#0067b1', '#ffffff'), '#fff'],
  OSA: ['linear-gradient(180deg,#d91a21,#a6121a)', '#fff'], GET: ['linear-gradient(180deg,#1a6fc4,#0b4a8c)', '#fff'], CEL: ['linear-gradient(180deg,#8ac3ee,#6aaee0)', '#13306a'],
  RAY: ['linear-gradient(180deg,#fff,#e8e8e8)', '#e53027'], ALA: [stripesCss('#0761af', '#ffffff'), '#fff'], ELC: ['linear-gradient(180deg,#fff,#e8e8e8)', '#0a7f3f'],
  LEV: [stripesCss('#1c58a8', '#a50044'), '#fff'], 'MÁL': ['linear-gradient(180deg,#4aa3df,#2f86c4)', '#fff'], DEP: [stripesCss('#ffffff', '#1e5bb8'), '#fff'],
  ESP: [stripesCss('#1e5bb8', '#ffffff'), '#fff'], RAC: ['linear-gradient(180deg,#0a8f4d,#077038)', '#fff']
};
const crest = (id, size = 'xs') => {
  const code = codes[id] || teamName(id).slice(0, 3).toUpperCase(), look = CLUB_LOOK[code];
  const st = look ? ` style="background:${look[0]};color:${look[1]}${look[1] === '#fff' ? ';text-shadow:0 0 3px rgba(0,0,0,.65)' : ''}"` : '';
  return `<span class="crest lg shield ${size}"${st}>${esc(code)}<img src="/img/t/${esc(id)}" alt="" loading="lazy" decoding="async" onload="this.parentNode.classList.add('hasimg')" onerror="this.remove()"></span>`;
};
const initials = n => String(n).trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
const CARD_TXT = { R: 'Expulsado: no juega el próximo partido', Y5: '5 amarillas: no juega el próximo partido', Y4: 'Apercibido: una amarilla más y se pierde el siguiente partido' };
const cardBadge = p => (p.card ? `<b class="cardb c-${p.card}" title="${CARD_TXT[p.card]}">${p.card === 'R' ? '' : p.card.slice(1)}</b>` : '');
const face = (p, cls = '') => `<span class="face${cls ? ' ' + cls : ''}${p.card ? ' hc' : ''}"><em>${esc(initials(p.name))}</em>${p.photo ? `<img src="/img/p/${esc(p.id)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ''}${cardBadge(p)}</span>`;
const surname = n => { const w = String(n).trim().split(/\s+/); return w.length > 1 ? (w[w.length - 1].length < 3 ? w.slice(-2).join(' ') : w[w.length - 1]) : w[0]; };
const POS = ['POR', 'DEF', 'MED', 'DEL'];
const POS_NAME = { POR: 'Porteros', DEF: 'Defensas', MED: 'Centrocampistas', DEL: 'Delanteros' };

function logout(silent) {
  if (token && !silent) api('/logout', { method: 'POST' }).catch(() => {});
  token = null; me = null; leagues = []; roundCache = null; store.del('fl_token');
  try { sessionStorage.removeItem('fl_acct'); } catch {} window.dispatchEvent(new Event('fl-account'));
  location.hash = '#/';
  route();
}

async function loadPublic() {
  if (!meta) meta = await api('/meta');
  if (!squads) {
    const liga = await (await fetch('/api/liga', { cache: 'no-store' })).json();
    squads = {};
    for (const t of meta.extraTeams || []) codes[t.id] = t.code;
    for (const t of liga.teams) {
      codes[t.id] = t.code;
      squads[t.id] = t.players.map(p => ({ name: p[0], pos: p[1], status: p[6], id: p[8], pct: p[9] ?? 0, photo: !!p[7], card: p[10] || null, alt: p[12] || null }));
    }
  }
}
async function loadMe() {
  const r = await api('/me');
  me = r.user; leagues = r.leagues;
}

// ---------- Acceso ----------
function viewAuth(mode = store.get('fl_join') ? 'registro' : 'entrar', error = '') {
  const reg = mode === 'registro';
  app.innerHTML = `
<h1>Jugar</h1>
${store.get('fl_join') ? `<div class="panel invite"><b>🎟️ Te han invitado a una liga</b><span class="sub">Código <b>${esc(store.get('fl_join'))}</b>. Entra o crea tu cuenta y te unes en un momento.</span></div>` : ''}
<p class="lead">Elige 5 clubes, predice el once y el resultado de cada jornada, gana Fives para potenciar tus resultados y compite con tus amigos en ligas privadas.</p>
<div class="seg" role="group" aria-label="Acceso">
  <button type="button" data-act="auth-mode" data-mode="entrar" aria-pressed="${!reg}">Entrar</button>
  <button type="button" data-act="auth-mode" data-mode="registro" aria-pressed="${reg}">Crear cuenta</button>
</div>
<form class="stack panel" data-form="auth" data-mode="${mode}" novalidate>
  ${error ? `<div class="err" role="alert">${esc(error)}</div>` : ''}
  ${reg ? '<label class="f">Nombre<input class="in" name="name" autocomplete="nickname" maxlength="30" required></label>' : ''}
  <label class="f">Email<input class="in" name="email" type="email" autocomplete="email" required></label>
  <label class="f">Contraseña<input class="in" name="password" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" minlength="8" required><span class="sub">${reg ? 'Mínimo 8 caracteres.' : ''}</span></label>
  <button class="btn primary" type="submit">${reg ? 'Crear cuenta' : 'Entrar'}</button>
</form>
${installCard()}`;
}

async function submitAuth(form) {
  const mode = form.dataset.mode;
  const d = Object.fromEntries(new FormData(form));
  try { d.src = localStorage.getItem('fl_src') || ''; } catch {}
  const btn = form.querySelector('button[type=submit]'); btn.disabled = true;
  try {
    const r = await api(mode === 'registro' ? '/register' : '/login', { method: 'POST', body: d });
    token = r.token; store.set('fl_token', token); me = null;
    if (mode === 'registro') store.set('fl_welcome', '1');
    try { sessionStorage.removeItem('fl_acct'); } catch {} window.dispatchEvent(new Event('fl-account'));
    location.hash = '#/'; route();
  } catch (e) { viewAuth(mode, e.message); }
}

// ---------- Inicio: mis ligas ----------
function viewHome() {
  if (store.get('fl_welcome')) { store.set('fl_welcome', ''); setTimeout(() => window.Bienvenida && window.Bienvenida.show(me.name), 250); }
  const first = leagues[0];
  const welcome = first ? `<section class="invcard"><span class="coinwrap" aria-hidden="true"><img class="coin" src="/fives.svg" alt="" width="64" height="64"></span><div><b>Invita a un amigo</b><p>Te regalamos <b>10 Fives</b> por cada amigo que se una a tu liga y juegue su primera jornada.</p><button class="btn primary small" type="button" data-act="whatsapp" data-code="${esc(first.code)}" data-name="${esc(first.name)}">Invitar por WhatsApp</button></div><span class="rain" aria-hidden="true"><i></i><i></i><i></i><i></i></span></section>` : '';
  const cards = leagues.map(l => `
<li><a class="lcard" href="#/liga/${l.id}"><b>${esc(l.name)}</b>
<span class="sub">${l.members} ${l.members === 1 ? 'participante' : 'participantes'} · código ${esc(l.code)}</span>
<span class="tags">${l.clubs.map(c => `<span class="tg">${crest(c)}${esc(teamName(c))}</span>`).join('')}</span></a></li>`).join('');
  app.innerHTML = `
<div class="mtop"><button type="button" class="myav" data-act="avatar-toggle" aria-expanded="${avatarOpen}" aria-label="Cambiar avatar">${me.avatar ? crest(me.avatar, 'md') : `<span class="myav-i">${esc(initials(me.name))}</span>`}<i aria-hidden="true">✎</i></button><h1>Hola, ${esc(me.name)}</h1><button class="btn small" data-act="logout" type="button">Salir</button></div>
${avatarOpen ? `<section class="avpick"><h2>Tu avatar</h2><p class="sub">Elige el escudo que te representa. Sale en la cabecera junto a tus Fives.</p><div class="avgrid">${meta.teams.map(t => `<button type="button" data-act="avatar-set" data-id="${esc(t.id)}" aria-pressed="${me.avatar === t.id}" aria-label="${esc(t.name)}">${crest(t.id, 'md')}</button>`).join('')}<button type="button" class="avnone" data-act="avatar-set" data-id="" aria-pressed="${!me.avatar}">Solo mi inicial</button></div></section>` : ''}
${welcome}
${leagues.length ? `<section><h2>Tus ligas</h2><ul class="lcards">${cards}</ul></section>` : `
<div class="panel intro"><h2>Cómo se juega</h2><ol>
<li>Crea una liga privada y pasa el código a tus amigos.</li>
<li>Elige <b>5 clubes de LaLiga</b>: se quedan toda la temporada.</li>
<li>Cada jornada predice el <b>once titular</b> y el <b>resultado 1/X/2</b> de tus clubes.</li>
<li>Resultado acertado: 10 puntos. Once: 1 punto por cada acierto (hasta 16). Un <b>capitán</b> por jornada vale doble.</li>
<li>Cada semana te enfrentas en un <b>duelo</b> a otro de tu liga.</li>
<li>Ganas <b>Fives</b> (la moneda de Fivesy) con tus puntos y los gastas en <b>potenciadores</b> (🛡️ Escudo, 🚀 Turbo) para sacar más partido a tus predicciones.</li></ol></div>`}
<div class="actions"><a class="btn primary" href="#/nueva" data-act="to-create">Crear liga</a><a class="btn" href="#/nueva" data-act="to-join">Unirme con código</a><button class="btn" type="button" data-act="share-app">Compartir la app 💬</button></div>
${installCard()}`;
}

// ---------- Crear o unirse ----------
let picked = new Set();
function viewNew(error = '') {
  const join = st.mode === 'unirse';
  app.innerHTML = `
<p class="crumbs"><a href="#/">‹ Mis ligas</a></p>
<h1>${join ? 'Unirme a una liga' : 'Crear una liga'}</h1>
<div class="seg" role="group" aria-label="Modo">
  <button type="button" data-act="new-mode" data-mode="crear" aria-pressed="${!join}">Crear</button>
  <button type="button" data-act="new-mode" data-mode="unirse" aria-pressed="${join}">Unirme con código</button>
</div>
<form class="stack panel" data-form="${join ? 'join' : 'create'}" style="max-width:none" novalidate>
  ${error ? `<div class="err" role="alert">${esc(error)}</div>` : ''}
  ${join ? '<label class="f" style="max-width:320px">Código de la liga<input class="in" name="code" value="' + esc(st.code || '') + '" autocomplete="off" autocapitalize="characters" maxlength="12" required></label>'
         : '<label class="f" style="max-width:320px">Nombre de la liga<input class="in" name="name" maxlength="40" required></label>'}
  <div><h2>Tus 5 clubes <span class="counter" id="count"></span></h2>
  <p class="sub">Se mantienen toda la temporada en esta liga: no se pueden cambiar jornada a jornada.</p></div>
  <div class="teams" id="teams"></div>
  <div><button class="btn primary" type="submit" id="submit">${join ? 'Unirme' : 'Crear liga'}</button></div>
</form>`;
  drawTeams();
}
function drawTeams() {
  $('#teams').innerHTML = meta.teams.map(t => `<button type="button" class="team" data-act="toggle-team" data-id="${esc(t.id)}" aria-pressed="${picked.has(t.id)}"><span class="tick"></span>${crest(t.id)}${esc(t.name)}</button>`).join('');
  const c = $('#count'); c.textContent = `${picked.size}/5`; c.className = 'counter' + (picked.size === 5 ? ' ok' : '');
  $('#submit').disabled = picked.size !== 5;
}
async function submitLeague(form) {
  const d = Object.fromEntries(new FormData(form));
  const join = form.dataset.form === 'join';
  $('#submit').disabled = true;
  try {
    const r = await api(join ? '/leagues/join' : '/leagues', { method: 'POST', body: { ...d, clubs: [...picked], ...(join && store.get('fl_ref') ? { ref: Number(store.get('fl_ref')) } : {}) } });
    picked = new Set(); st.code = ''; store.del('fl_join'); store.del('fl_ref'); await loadMe();
    toast(join ? `Te has unido a ${r.name}` : `Liga creada. Código: ${r.code}`);
    location.hash = '#/liga/' + r.id;
  } catch (e) { viewNew(e.message); }
}

// ---------- Liga ----------
const $ = (sel, el = app) => el.querySelector(sel);

async function viewLeague(id) {
  let league = leagues.find(l => l.id === id);
  if (!league) { await loadMe(); league = leagues.find(l => l.id === id); }
  if (!league) { location.hash = '#/'; return; }
  const tabs = [['jornada', 'Jornada'], ['duelos', 'Duelos'], ['onces', 'Onces'], ['ranking', 'Ranking'], ['puntos', 'Puntos']];
  const v2 = league.rules === 'v2';
  app.innerHTML = `
<p class="crumbs"><a href="#/">‹ Mis ligas</a></p>
<div class="lhead"><h1>${esc(league.name)}</h1>
<div class="actions" style="align-items:center"><span class="code" id="code">${esc(league.code)}</span><button class="btn primary small" type="button" data-act="whatsapp" data-code="${esc(league.code)}" data-name="${esc(league.name)}">Invitar por WhatsApp</button><button class="btn small" type="button" data-act="share" data-code="${esc(league.code)}" data-name="${esc(league.name)}">Más…</button></div></div>
${!v2 && league.owner ? `<div class="panel upgrade"><p class="sub" style="margin:0">Esta liga usa las <b>reglas antiguas</b>. Las nuevas puntúan cada acierto del once, añaden capitán y bonus por rareza.</p><button class="btn primary small" type="button" data-act="upgrade" data-id="${league.id}">Pasar a reglas nuevas</button></div>` : ''}
<details class="panel rules"><summary>Reglas de puntuación (${v2 ? 'nuevas' : 'antiguas'})</summary>${v2 ? RULES_V2 : RULES_V1}</details>
<div class="seg" role="group" aria-label="Secciones">${tabs.map(([k, l]) => `<button type="button" data-act="tab" data-tab="${k}" aria-pressed="${st.tab === k}">${l}</button>`).join('')}</div>
<div id="tab"><p class="sub">Cargando…</p></div>
<div class="panel" style="margin-top:28px"><p class="sub" style="margin:0 0 8px">${league.owner ? 'Eres el creador de esta liga. Si la eliminas, desaparece para todos los jugadores.' : 'Si sales, pierdes tus clubes, capitán y potenciadores de esta liga.'}</p><button class="btn small" type="button" data-act="${league.owner ? 'delete-league' : 'leave-league'}" data-id="${league.id}" data-name="${esc(league.name)}" style="color:#ff6b5e;border-color:#ff6b5e">${league.owner ? 'Eliminar liga' : 'Salir de la liga'}</button></div>`;
  if (st.tab === 'duelos') return tabDuelos(id);
  if (st.tab === 'onces') return tabOnces(id);
  if (st.tab === 'ranking') return tabRanking(id);
  if (st.tab === 'puntos') return tabPuntos(id);
  return tabJornada(id);
}

const RULES_V2 = `<ul><li><b>Resultado 1/X/2:</b> 10 puntos si aciertas (se cuenta por cada uno de tus clubes del partido).</li>
<li><b>Once:</b> 1 punto por cada jugador acertado. Con 10 aciertos, +3; con 11, +5 (16 en total).</li>
<li><b>Rareza:</b> +5 si aciertas un resultado que acertó menos del 25% de los votantes (mínimo 5 votantes).</li>
<li><b>Capitán:</b> eliges un club por jornada y todo lo que puntúa en su partido cuenta ×2. Se puede cambiar hasta que empiece su partido.</li>
<li><b>Duelos:</b> cada jornada te enfrentas a otro miembro de la liga. Gana quien sume más puntos: 3 por victoria, 1 por empate, 1 si descansas.</li>
<li><b>Copa del Rey:</b> competición aparte, con su ranking. Solo puntúan tus clubes que juegan esa ronda; los que aún no entran o han caído descansan. El 1/X/2 es el resultado a los <b>90 minutos</b>: si hay empate es «X». Además eliges <b>quién pasa de ronda</b> (+5 si aciertas, −10 si fallas; si no eliges, 0): cuenta lo que pase en la prórroga y los penaltis.</li>
<li><b>Fives:</b> la moneda de Fivesy. Empiezas con 0 en cada liga, ganas 1 por cada 10 puntos y 10 más por cada amigo que invitas y juega su primera jornada (máximo 5 amigos por liga). Son virtuales, sin valor real.</li>
<li><b>🛡️ Escudo (10 Fives):</b> si fallas el 1/X/2 de ese partido, te llevas 4 puntos de consolación.</li>
<li><b>🚀 Turbo (20 Fives):</b> +50 % sobre lo que puntúe ese club en ese partido (también sobre el capitán). Solo uno por jornada.</li>
<li>Los potenciadores se activan antes del inicio del partido y, mientras siga abierto, puedes quitarlos y recuperas los Fives.</li></ul>`;
const RULES_V1 = `<ul><li>Resultado acertado: 10 puntos por club. Once: hasta 4 puntos por club según los fallos.</li><li>Monedas: 1 por cada 10 puntos.</li></ul>`;

async function getRound(leagueId, round) {
  if (roundCache && roundCache.leagueId === leagueId && roundCache.round === round) return roundCache.data;
  const data = await api(`/leagues/${leagueId}/rounds/${round}`);
  roundCache = { leagueId, round, data };
  return data;
}

async function tabJornada(id) {
  const round = curRound(); cdRefresh = 0;
  roundCache = null; // siempre datos frescos al entrar
  renderJornada(await getRound(id, round), round);
}

// ---------- Cierre de equipos: cuenta atrás hasta que empieza la jornada ----------
let cdTimer = null, cdRefresh = 0;
const pad2 = n => String(n).padStart(2, '0');
const fmtLeft = ms => {
  const s = Math.max(0, Math.floor(ms / 1000)), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return d ? `${d} d ${pad2(h)} h ${pad2(m)} min` : `${pad2(h)}:${pad2(m)}:${pad2(s % 60)}`;
};
function closeBar(c) {
  if (!c || !c.at || !c.total) return '';
  const hora = new Date(c.at).toLocaleString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });
  if (c.closed) return `<div class="closebar shut" role="status"><span class="ico" aria-hidden="true">🔒</span><div><b>Equipos cerrados</b><small>Se cerraron el ${esc(hora)}, 2 horas antes del primer partido. Ya no se puede cambiar nada hasta la siguiente.</small></div></div>`;
  const all = c.done >= c.total;
  return `<div class="closebar ${all ? 'ready' : 'warn'}" role="status"><span class="ico" aria-hidden="true">${all ? '✅' : '⏳'}</span><div>
<b>Cierre de equipos en <time id="cd" data-at="${esc(c.at)}">…</time></b>
<small>${all ? 'Tus equipos están listos' : `Tienes <b>${c.done} de ${c.total}</b> equipos cerrados`}. ${c.byRound === false ? 'Cada partido se cierra al empezar' : `Todo se cierra el ${esc(hora)}, 2 horas antes de que empiece ${c.liga ? 'la jornada de LaLiga' : 'tu ronda'}`}${all ? '; hasta entonces puedes cambiarlos.' : '. Completa el 1/X/2 y el once de los que faltan.'}</small></div></div>`;
}
async function refreshRound() {
  if (!roundCache || cdRefresh >= 4) return;
  cdRefresh++;
  const { leagueId, round } = roundCache; roundCache = null;
  try { renderJornada(await getRound(leagueId, round), round); } catch { /* se reintenta al volver */ }
}
function startCountdown() {
  clearInterval(cdTimer); cdTimer = null;
  const el = document.getElementById('cd');
  if (!el) return;
  const end = new Date(el.dataset.at).getTime();
  const tick = () => {
    const box = document.getElementById('cd');
    if (!box) { clearInterval(cdTimer); cdTimer = null; return; }
    const left = end - Date.now();
    if (left <= 0) { clearInterval(cdTimer); cdTimer = null; box.textContent = '00:00:00'; setTimeout(refreshRound, 1500); return; }
    box.textContent = fmtLeft(left);
  };
  tick(); cdTimer = setInterval(tick, 1000);
}

function renderJornada(d, round) {
  if (d.wallet && roundCache) celebrate(roundCache.leagueId, d.wallet);
  const list = roundList(), idx = list.indexOf(round), copa = isCopaRound(round);
  const switcher = meta.copa.rounds.length ? `<div class="seg" role="group" aria-label="Competición"><button type="button" data-act="comp" data-comp="liga" aria-pressed="${!copa}">Liga</button><button type="button" data-act="comp" data-comp="copa" aria-pressed="${copa}">Copa del Rey</button></div>` : '';
  const resting = d.resting?.length ? `<p class="sub">${copa ? 'No juegan en esta ronda' : 'Sin partido esta jornada'}: ${d.resting.map(c => esc(c.name) + (c.status === 'eliminado' ? ' (eliminado)' : '')).join(', ')}.</p>` : '';
  const cards = d.matches.map(m => matchCard(m, d.rules)).join('');
  $('#tab').innerHTML = `
${switcher}
<div class="roundnav"><button class="btn" type="button" data-act="round" data-d="-1" aria-label="Jornada anterior" ${idx <= 0 ? 'disabled' : ''}>‹</button>
<b>${esc(roundLabel(round))}</b><button class="btn" type="button" data-act="round" data-d="1" aria-label="Jornada siguiente" ${idx >= list.length - 1 ? 'disabled' : ''}>›</button></div>
${walletBar(d.wallet)}
${closeBar(d.close)}
<p class="summary"><span>Juegan <b>${d.clubsPlaying}</b> de tus 5 clubes</span><span>Máximo <b>${d.maxPoints}</b> puntos${d.rules === 'v2' ? ' (sin rareza)' : ''}</span></p>
${d.rules === 'v2' && d.clubsPlaying ? `<p class="sub capnote">${d.captain ? `Capitán: <b>${esc(teamName(d.captain))}</b> (puntos ×2)` : 'Elige un capitán con el botón «C»: sus puntos valen doble.'}</p>` : ''}
${copa ? '<p class="sub capnote">Partido único. El 1/X/2 cuenta a los 90 minutos; si hay prórroga o penaltis, no cambia el 1/X/2 pero sí quién pasa (+5 si lo aciertas, −10 si fallas).</p>' : ''}
${cards || '<div class="panel"><p class="sub" style="margin:0">Ninguno de tus clubes juega en esta ronda.</p></div>'}
${cards ? resting : ''}`;
  startCountdown();
}

const breakdown = s => [s.live ? 'Resultado pendiente' : `Resultado ${s.result.points}`, s.bonus ? `Rareza +${s.bonus}` : '', s.shield ? `🛡️ Escudo +${s.shield}` : '', s.qualify ? `Pase de ronda ${s.qualify.points > 0 ? '+' : s.qualify.points < 0 ? '−' : ''}${Math.abs(s.qualify.points)}` : '', s.lineup ? `Once ${s.lineup.points} (${s.lineup.hits}/11)` : '', s.captain ? 'Capitán ×2' : '', s.turbo ? `🚀 Turbo +${s.turbo}` : ''].filter(Boolean).join(' · ');

// Once oficial publicado: campo con tus aciertos (verde) y fallos (rojo), cuántos has acertado y los puntos que da
const ofxClosed = new Set(), ofxMine = new Set(); // ofxMine: claves en las que se ve «Mi once» en vez del oficial
function officialBlock(c, m) {
  if (!c.official) return m.locked && c.lineup ? '<div class="ofx wait">⏳ Once oficial aún sin publicar</div>' : '';
  const key = `${m.matchId}|${c.teamId}`, tn = teamName(c.teamId);
  if (!c.lineup) return `<div class="ofx"><div class="ofxhead static"><span>Once oficial de ${esc(tn)}</span><b>Tú no hiciste once</b></div>${open0(c)}</div>`;
  const open = !ofxClosed.has(key), mine = ofxMine.has(key), L = c.lineupLive || { hits: 0, points: 0 };
  const squad = squads?.[c.teamId] || [], mineSet = new Set(c.lineup);
  const names = ids => ids.map(id => squad.find(p => p.id === id)).filter(Boolean).map(p => esc(surname(p.name))).join(', ');
  const offOnly = c.official.filter(id => !mineSet.has(id)), mineOnly = c.lineup.filter(id => !c.official.includes(id));
  let body = '';
  if (open) {
    const seg = `<div class="ofseg" role="group" aria-label="Qué once ver"><button type="button" data-act="ofx-view" data-key="${esc(key)}" data-v="off" aria-pressed="${!mine}">Once oficial</button><button type="button" data-act="ofx-view" data-key="${esc(key)}" data-v="mine" aria-pressed="${mine}">Mi once</button></div>`;
    const pitch = mine ? pitchRead(c.teamId, c) : pitchRead(c.teamId, { lineup: c.official, official: c.lineup });
    const legend = mine ? '<span class="lg h"></span>Acierto (fue titular)<span class="lg m"></span>Fallo (no fue titular)' : '<span class="lg h"></span>Lo elegiste<span class="lg m"></span>No lo elegiste';
    const note = mine ? (mineOnly.length ? `<b>Tus fallos:</b> ${names(mineOnly)}` : '<b>¡Acertaste los 11!</b>') : (offOnly.length ? `<b>Titulares que no elegiste:</b> ${names(offOnly)}` : '<b>¡Elegiste a los 11 titulares!</b>');
    body = `${seg}<h4 class="ofttl">${mine ? 'Tu once' : `Once oficial de ${esc(tn)}`}</h4>${pitch}<p class="oflegend">${legend}</p><p class="ofmiss">${note}</p>`;
  }
  return `<div class="ofx ${L.hits >= 9 ? 'good' : ''}"><button type="button" class="ofxhead" data-act="ofx" data-key="${esc(key)}" aria-expanded="${open}"><span>Ver once oficial</span><b>${L.hits}/11 aciertos</b><span class="pts ${L.points ? '' : 'zero'}">+${L.points} pts</span><i aria-hidden="true">${open ? '▴' : '▾'}</i></button>${body}</div>`;
}
// Sin once propio: se enseña directamente el oficial
function open0(c) { return pitchRead(c.teamId, { lineup: c.official, official: null }); }

function matchCard(m, rules) {
  const state = m.locked ? (m.played ? '' : '<span class="lock on">Cerrado</span>') : '<span class="lock">Abierto hasta el inicio</span>';
  const btn = (k, label) => {
    const sel = m.pick === k;
    let cls = 'pbtn';
    if (m.played) { if (m.actual === k) cls += ' right'; else if (sel) cls += ' wrong'; }
    return `<button type="button" class="${cls}" data-act="pick" data-match="${esc(m.matchId)}" data-pick="${k}" aria-pressed="${sel}" ${m.locked ? 'disabled' : ''}><b>${k}</b><small>${esc(label)}</small></button>`;
  };
  const clubs = m.clubs.map(c => {
    const n = c.lineup ? c.lineup.length : 0;
    let right = '', bd = '';
    if (c.scored) {
      const s = c.scored, pts = s.total;
      right = `<span class="pts ${pts ? '' : 'zero'}">${pts >= 0 ? '+' : ''}${pts} pts${s.pendingLineup ? ' · once pendiente' : ''}${s.live ? ' · provisional' : ''}</span>`;
      bd = breakdown(s);
    }
    const label = c.lineup ? `Once guardado (${n}/11)` : (m.locked ? 'Sin once' : 'Once sin hacer');
    const capBtn = rules === 'v2' && !m.locked ? `<button type="button" class="cap ${c.captain ? 'on' : ''}" data-act="captain" data-team="${esc(c.teamId)}" aria-pressed="${!!c.captain}" title="Capitán: puntos ×2">C</button>` : (c.captain ? '<span class="cap on" title="Capitán">C</span>' : '');
    const cat = roundCache?.data?.wallet?.catalog;
    const earnHint = rules === 'v2' && !m.played ? `<div class="earn"><img src="/fives.svg" alt="" width="18" height="18">Hasta +${m.copa ? 3 : 2} Fives con este club</div>` : '';
    const bs = c.boosts || [];
    let boostRow = '';
    if (cat && !m.locked) boostRow = `<div class="boosts" role="group" aria-label="Potenciadores de ${esc(teamName(c.teamId))}">${Object.keys(cat).map(k => `<button type="button" class="boost${bs.includes(k) ? ' on' : ''}" data-act="boost" data-kind="${k}" data-match="${esc(m.matchId)}" data-team="${esc(c.teamId)}" aria-pressed="${bs.includes(k)}" title="${esc(BOOST_HELP[k])}"><span aria-hidden="true">${BOOST_ICON[k]}</span> ${esc(cat[k].label)} <i>${bs.includes(k) ? 'Activo ✓' : cat[k].cost + ' 🪙'}</i></button>`).join('')}</div>`;
    else if (bs.length) boostRow = `<div class="boosts">${bs.map(k => `<span class="boost on static">${BOOST_ICON[k]} ${esc(k === 'shield' ? 'Escudo' : 'Turbo')}</span>`).join('')}</div>`;
    return `<div class="lrow"><span class="st ${c.lineup ? 'ok' : ''}">${esc(teamName(c.teamId))}: ${label}${bd ? `<small class="bd">${bd}</small>` : ''}</span>
<span style="display:flex;gap:8px;align-items:center">${right}${capBtn}<a class="btn small ${m.locked || c.lineup ? '' : 'primary'}" href="#/liga/${roundCache.leagueId}/alineacion/${encodeURIComponent(m.matchId)}/${esc(c.teamId)}">${m.locked ? 'Ver' : c.lineup ? 'Editar' : 'Hacer once'}</a></span></div>${earnHint}${boostRow}${officialBlock(c, m)}`;
  }).join('');
  // Copa: además del 1/X/2 a los 90 minutos, se elige quién pasa de ronda (cuenta la prórroga y los penaltis)
  let qrow = '';
  if (m.copa) {
    const qbtn = (side, team) => {
      const sel = m.qualifyPick === side;
      let cls = 'pbtn';
      if (m.pass) { if (m.pass === side) cls += ' right'; else if (sel) cls += ' wrong'; }
      const full = !m.qualifyPick && roundCache.data.qualifyUsed >= roundCache.data.qualifyMax;
      return `<button type="button" class="${cls}${sel ? ' bet' : ''}${full ? ' full' : ''}" data-act="qualify" data-match="${esc(m.matchId)}" data-side="${side}" aria-pressed="${sel}" ${m.locked ? 'disabled' : ''}><b>${esc(team.name)}</b><small>${full ? '🔒 sin apuestas libres' : sel ? '⚔️ apuesta hecha · toca para quitar' : 'pasa de ronda'}</small></button>`;
    };
    const note = m.pass ? `Pasa: <b>${esc((m.pass === 'home' ? m.home : m.away).name)}</b>` : (m.played ? 'Empate a los 90: pasará el que gane la prórroga o los penaltis' : '');
    const used = roundCache.data.qualifyUsed || 0, max = roundCache.data.qualifyMax || 2;
    const pips = Array.from({ length: max }, (_, i) => `<i class="pip${i < used ? ' on' : ''}"></i>`).join('');
    qrow = `<div class="qbet${used >= max ? ' spent' : ''}"><span class="qpips" aria-hidden="true">${pips}</span><span class="qtxt"><b>⚔️ Apuesta de pase</b> <span class="sub">${max - used > 0 ? `Te quedan ${max - used} de ${max} esta ronda` : `Has usado tus ${max} apuestas`} · +5 si aciertas · −10 si fallas</span></span></div><div class="qlabel">¿Quién pasa de ronda? <span class="sub">opcional</span></div><div class="picks two" role="group" aria-label="Quién pasa">${qbtn('home', m.home)}${qbtn('away', m.away)}</div>${note ? `<p class="sub qnote">${note}</p>` : ''}`;
  }
  return `<article class="mcard${m.copa ? ' copa' : ''}"><div class="mtop"><span class="mtitle mt">${crest(m.home.id)}${esc(m.home.name)} – ${crest(m.away.id)}${esc(m.away.name)}</span>${state}</div>
<div class="mwhen">${m.played ? `<span class="final">${m.score[0]}–${m.score[1]}</span> · ` : ''}${esc(when(m.kickoff, m.played))}</div>
<div class="picks" role="group" aria-label="Resultado">${btn('1', m.home.name)}${btn('X', m.copa ? 'Empate a los 90' : 'Empate')}${btn('2', m.away.name)}</div>${qrow}${clubs}</article>`;
}

async function tabRanking(id) {
  const comp = st.rank || 'all';
  const { ranking } = await api(`/leagues/${id}/ranking${comp === 'all' ? '' : '?comp=' + comp}`);
  const seg = `<div class="seg" role="group" aria-label="Clasificación">${[['all', 'Total'], ['liga', 'Liga'], ['copa', 'Copa del Rey']].map(([k, l]) => `<button type="button" data-act="rank-comp" data-comp="${k}" aria-pressed="${comp === k}">${l}</button>`).join('')}</div>`;
  $('#tab').innerHTML = `${seg}<table class="tbl"><thead><tr><th>#</th><th>Jugador</th><th>Puntos</th><th>Fives</th></tr></thead><tbody>
${ranking.map(r => `<tr class="${r.userId === me.id ? 'me' : ''}"><td>${r.pos}</td><td>${esc(r.name)}</td><td>${r.points}</td><td>${r.coins}</td></tr>`).join('')}</tbody></table>
<p class="sub">Los Fives son virtuales: 1 por cada 10 puntos. No tienen valor real.</p>`;
}

// Onces de todos los miembros: solo lo que ya está cerrado. Los demás partidos salen como «Aún abierto».
let oncCache = null; // { id, round, d, user, club:{matchId:teamId} }
const initialsOf = n => String(n).trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
// Reparte 11 ids en el sistema que mejor encaje con sus posiciones (solo lectura: no toca el editor)
function readSlots(teamId, ids) {
  const sq = squads?.[teamId] || [];
  const by = { POR: [], DEF: [], MED: [], DEL: [] };
  sq.forEach(p => { if (ids.includes(p.id) && by[p.pos]) by[p.pos].push(p); });
  const fits = Object.entries(FORMS).filter(([, [d, m, f]]) => d >= by.DEF.length && m >= by.MED.length && f >= by.DEL.length);
  const form = (fits.sort((x, y) => x[1].reduce((u, v) => u + v) - y[1].reduce((u, v) => u + v))[0] || ['4-3-3'])[0];
  const [d, m, f] = FORMS[form], size = { POR: 1, DEF: d, MED: m, DEL: f };
  const slots = {}; for (const pos of POS) slots[pos] = Array.from({ length: size[pos] }, (_, i) => by[pos][i] || null);
  return { form, slots };
}
function pitchRead(teamId, c) {
  if (!c.lineup) return '<div class="onone">Sin once guardado</div>';
  const { form, slots } = readSlots(teamId, c.lineup), off = c.official ? new Set(c.official) : null;
  const slot = (pos, i, n) => {
    const p = slots[pos][i], x = n === 1 ? 50 : 14 + (72 * i) / (n - 1);
    if (!p) return `<span class="fslot empty" style="left:${x}%;top:${ROW_Y[pos]}%"><span class="face plus"><em>·</em></span><span class="sn">${pos}</span></span>`;
    const cls = ['fslot', 'full', off ? (off.has(p.id) ? 'hit' : 'miss') : '', p.status === 'baja' ? 'baja' : p.status === 'duda' ? 'duda' : ''].filter(Boolean).join(' ');
    return `<span class="${cls}" style="left:${x}%;top:${ROW_Y[pos]}%">${face(p)}<span class="sn">${esc(surname(p.name))}</span></span>`;
  };
  return `<div class="fpitch onp"><span class="ln mid"></span><span class="ln circ"></span><span class="ln box t"></span><span class="ln box b"></span><span class="ln sbox t"></span><span class="ln sbox b"></span>
${POS.map(pos => slots[pos].map((_, i) => slot(pos, i, slots[pos].length)).join('')).join('')}<span class="oform">${form}</span></div>`;
}
function oncMatch(m) {
  const when = m.kickoff ? new Date(m.kickoff).toLocaleString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }) : '';
  const mid = m.score ? `<b class="osc">${m.score[0]} – ${m.score[1]}</b>` : `<span class="ovs">vs</span>`;
  const head = `<div class="ohead"><div class="oteam">${crest(m.home.id, 'md')}<span>${esc(m.home.name)}</span></div><div class="omid">${mid}<small>${esc(when)}</small></div><div class="oteam">${crest(m.away.id, 'md')}<span>${esc(m.away.name)}</span></div></div>`;
  if (m.hidden) return `<article class="ocard">${head}<div class="olock">🔒 Aún abierto · se verá cuando empiece</div></article>`;
  const actual = m.score ? (m.score[0] > m.score[1] ? '1' : m.score[0] < m.score[1] ? '2' : 'X') : null;
  const pk = k => `<span class="opk${m.pick === k ? ' sel' : ''}${actual && m.pick === k ? (actual === k ? ' right' : ' wrong') : ''}${actual === k ? ' real' : ''}"><b>${k}</b></span>`;
  const picks = `<div class="opicks" aria-label="Pronóstico">${pk('1')}${pk('X')}${pk('2')}${m.pick ? '' : '<small>Sin pronóstico</small>'}</div>`;
  const sel = oncCache.club[m.matchId] && m.clubs.some(c => c.teamId === oncCache.club[m.matchId]) ? oncCache.club[m.matchId] : m.clubs[0]?.teamId;
  const tabs = m.clubs.length > 1 ? `<div class="oclubs" role="group" aria-label="Club">${m.clubs.map(c => `<button type="button" data-act="onc-club" data-match="${esc(m.matchId)}" data-team="${esc(c.teamId)}" aria-pressed="${c.teamId === sel}">${crest(c.teamId, 'xs')}${esc(teamName(c.teamId))}</button>`).join('')}</div>` : '';
  const c = m.clubs.find(x => x.teamId === sel);
  const badges = c ? `<div class="obadges">${m.clubs.length === 1 ? `<span class="oname">${crest(c.teamId, 'xs')}${esc(teamName(c.teamId))}</span>` : ''}${c.captain ? '<span class="ob cap2">C ×2</span>' : ''}${(c.boosts || []).map(k => `<span class="ob">${BOOST_ICON[k] || ''} ${k === 'shield' ? 'Escudo' : 'Turbo'}</span>`).join('')}${c.points != null ? `<span class="pts ${c.points ? '' : 'zero'}">${c.points} pts</span>` : ''}</div>` : '';
  return `<article class="ocard">${head}${picks}${tabs}${badges}${c ? pitchRead(c.teamId, c) : ''}</article>`;
}
function renderOnces() {
  const { id, round, d } = oncCache, list = roundList(), idx = list.indexOf(round), copa = isCopaRound(round);
  const u = d.members.find(x => x.userId === oncCache.user) || d.members[0];
  const switcher = meta.copa.rounds.length ? `<div class="seg" role="group" aria-label="Competición"><button type="button" data-act="comp" data-comp="liga" aria-pressed="${!copa}">Liga</button><button type="button" data-act="comp" data-comp="copa" aria-pressed="${copa}">Copa del Rey</button></div>` : '';
  const nav = `${switcher}<div class="roundnav"><button class="btn" type="button" data-act="round" data-d="-1" aria-label="Jornada anterior" ${idx <= 0 ? 'disabled' : ''}>‹</button><b>${esc(roundLabel(round))}</b><button class="btn" type="button" data-act="round" data-d="1" aria-label="Jornada siguiente" ${idx >= list.length - 1 ? 'disabled' : ''}>›</button></div>`;
  const rank = [...d.members].sort((a, b) => b.points - a.points);
  const pills = `<div class="opills" role="group" aria-label="Jugadores">${d.members.map(m => `<button type="button" data-act="onc-user" data-user="${m.userId}" aria-pressed="${m.userId === u.userId}"><span class="oav">${esc(initialsOf(m.name))}</span><b>${esc(m.me ? 'Tú' : m.name.split(' ')[0])}</b><small>${m.points} pts</small></button>`).join('')}</div>`;
  $('#tab').innerHTML = `${nav}${pills}
${d.hidden ? `<p class="olockn">🔒 ${d.hidden} ${d.hidden === 1 ? 'partido sigue abierto' : 'partidos siguen abiertos'} · no se enseñan hasta que empiecen</p>` : ''}
<div class="ouser"><h3>${esc(u.name)}${u.me ? ' (tú)' : ''}</h3><span class="pts ${u.points ? '' : 'zero'}">${u.points} pts</span>${rank[0] && rank[0].points > 0 && rank[0].userId === u.userId ? '<span class="ob cap2">🏆 Líder de la jornada</span>' : ''}</div>
${u.captain ? `<p class="sub capnote" style="margin:0 0 10px">Capitán: ${crest(u.captain, 'xs')} <b>${esc(teamName(u.captain))}</b> (puntos ×2)</p>` : u.captainHidden ? '<p class="sub capnote" style="margin:0 0 10px">🔒 Capitán elegido · se verá cuando empiece su partido</p>' : ''}
${u.matches.length ? u.matches.map(oncMatch).join('') : '<div class="panel"><p class="sub" style="margin:0">Ninguno de sus clubes juega en esta ronda.</p></div>'}
<p class="sub">Verde: estaba en el once oficial · Rojo: no estaba.</p>`;
}
async function tabOnces(id) {
  const round = curRound();
  try {
    const d = await api(`/leagues/${id}/rounds/${round}/picks`);
    oncCache = { id, round, d, user: oncCache && oncCache.id === id ? oncCache.user : me.id, club: oncCache && oncCache.id === id ? oncCache.club : {} };
    renderOnces();
  } catch (e) { $('#tab').innerHTML = `<div class="panel"><p class="sub" style="margin:0">${esc(e.message || 'No se pudo cargar')}</p></div>`; }
}

async function tabDuelos(id) {
  const { table, rounds } = await api(`/leagues/${id}/duels`);
  if (!rounds.length) { $('#tab').innerHTML = '<div class="panel"><p class="sub" style="margin:0">Los duelos empiezan cuando arranca la primera jornada. Cada semana te enfrentas a otro miembro de la liga.</p></div>'; return; }
  const nm = x => x ? esc(x.name) : '—';
  $('#tab').innerHTML = `<table class="tbl"><thead><tr><th>#</th><th>Jugador</th><th>G-E-P</th><th>Duelos</th></tr></thead><tbody>
${table.map(r => `<tr class="${r.userId === me.id ? 'me' : ''}"><td>${r.pos}</td><td>${esc(r.name)}</td><td>${r.w}-${r.d}-${r.l}</td><td>${r.duelPts}</td></tr>`).join('')}</tbody></table>
<p class="sub">Victoria 3, empate 1, descanso 1. Solo cuentan las jornadas completas.</p>
${rounds.map(r => `<h3>${esc(roundLabel(r.round))}${r.final ? '' : ' · provisional'}</h3><ul class="hist">${r.duels.map(d => {
    const mine = (d.a.userId === me.id) || (d.b && d.b.userId === me.id);
    if (!d.b) return `<li class="${mine ? 'mine' : ''}"><span><b>${nm(d.a)}</b><small>Descansa esta jornada</small></span><span class="pts">${d.a.points} pts</span></li>`;
    const w = x => d.winner === x.userId ? ' class="win"' : '';
    return `<li class="${mine ? 'mine' : ''}"><span><b${w(d.a)}>${nm(d.a)}</b> <small style="display:inline">${d.a.points} pts</small></span><span class="vs">vs</span><span style="text-align:right"><b${w(d.b)}>${nm(d.b)}</b> <small style="display:inline">${d.b.points} pts</small></span></li>`;
  }).join('')}</ul>`).join('')}`;
}

async function tabPuntos(id) {
  const h = await api(`/leagues/${id}/history`);
  const byRound = {};
  for (const e of h.entries) (byRound[e.round] ??= []).push(e);
  const rounds = Object.keys(byRound).map(Number).sort((a, b) => b - a);
  const home = id => teamName(id);
  const list = rounds.map(r => {
    const es = byRound[r], total = es.reduce((a, e) => a + e.total, 0);
    return `<h3>${esc(roundLabel(r))} · ${total} pts</h3><ul class="hist">${es.map(e => {
      const hId = e.home ?? e.matchId.split('-')[0], aId = e.away ?? e.matchId.split('-')[1];
      const bits = [`Resultado ${e.result.points}`, e.bonus ? `Rareza +${e.bonus}` : '', e.shield ? `Escudo +${e.shield}` : '', e.lineup ? `Once ${e.lineup.points}${e.lineup.penalty ? ` (${e.lineup.penalty})` : ''} · ${e.lineup.errors} fallos` : 'Once pendiente', e.captain ? 'Capitán ×2' : '', e.turbo ? `Turbo +${e.turbo}` : ''].filter(Boolean);
      return `<li><span><b>${esc(home(e.teamId))}</b><small>${esc(home(hId))} – ${esc(home(aId))} · ${bits.join(' · ')}</small></span><span class="pts ${e.total ? '' : 'zero'}">${e.total} pts</span></li>`;
    }).join('')}</ul>`;
  }).join('');
  const w = await api(`/leagues/${id}/wallet`);
  $('#tab').innerHTML = `<div class="big"><div><b>${h.points}</b><span>Puntos</span></div><div><b>${w.balance} <img class="fv" src="/fives.svg" alt="" width="20" height="20"></b><span>Fives</span></div><div><b>${w.toNext}</b><span>Puntos para la siguiente</span></div></div>
${list || '<div class="panel"><p class="sub" style="margin:0">Todavía no hay partidos puntuados. Haz tus predicciones en la pestaña Jornada.</p></div>'}`;
}

// ---------- Editor de alineación ----------
const FORMS = { '4-3-3': [4, 3, 3], '4-4-2': [4, 4, 2], '3-5-2': [3, 5, 2], '5-3-2': [5, 3, 2], '4-5-1': [4, 5, 1], '3-4-3': [3, 4, 3] };
const ROW_Y = { POR: 88, DEF: 67, MED: 43, DEL: 17 };
let ed = null; // { leagueId, match, club, comm, squad, locked, form, slots:{POR:[id|null]...}, active:{pos,i}|null }
async function viewEditor(leagueId, matchId, teamId) {
  matchId = decodeURIComponent(matchId);
  const round = curRound();
  let d = await getRound(leagueId, round);
  let match = d.matches.find(m => m.matchId === matchId);
  if (!match) { location.hash = '#/liga/' + leagueId; return; }
  const club = match.clubs.find(c => c.teamId === teamId);
  if (!club) { location.hash = '#/liga/' + leagueId; return; }
  const comm = await api(`/community/${encodeURIComponent(matchId)}/${teamId}`);
  const squad = [...(squads[teamId] || [])].sort((a, b) => POS.indexOf(a.pos) - POS.indexOf(b.pos) || b.pct - a.pct);
  ed = { leagueId, match, club, comm, squad, locked: match.locked, active: null };
  layout(club.lineup || comm.lineup);
  drawEditor();
}
// Coloca una lista de ids en los huecos del sistema que mejor encaje con sus posiciones
function layout(ids, wanted) {
  const by = { POR: [], DEF: [], MED: [], DEL: [] };
  ed.squad.forEach(p => { if (ids.includes(p.id)) by[p.pos].push(p.id); });
  let form = wanted && FORMS[wanted] ? wanted : null;
  if (!form) {
    const fits = Object.entries(FORMS).filter(([, [d, m, f]]) => d >= by.DEF.length && m >= by.MED.length && f >= by.DEL.length);
    form = (fits.sort((a, b) => a[1].reduce((x, y) => x + y) - b[1].reduce((x, y) => x + y) || 0)[0] || ['4-3-3'])[0];
  }
  const [d, m, f] = FORMS[form];
  const size = { POR: 1, DEF: d, MED: m, DEL: f };
  // Un jugador con dos posiciones (p. ej. defensa y medio) pasa a la otra línea si en la suya ya no caben
  for (const pos of POS) {
    for (const id of [...by[pos]].reverse()) {
      const alt = byId(id)?.alt;
      if (by[pos].length > size[pos] && alt && by[alt].length < size[alt]) { by[pos].splice(by[pos].indexOf(id), 1); by[alt].push(id); }
    }
  }
  const slots = {}, dropped = [];
  for (const pos of POS) {
    slots[pos] = Array.from({ length: size[pos] }, (_, i) => by[pos][i] ?? null);
    dropped.push(...by[pos].slice(size[pos]));
  }
  ed.form = form; ed.slots = slots; ed.active = null;
  return dropped.length;
}
const placed = () => POS.flatMap(pos => ed.slots[pos]).filter(Boolean);
const byId = id => ed.squad.find(p => p.id === id);
function drawEditor() {
  const { match, club, comm, squad, locked } = ed;
  const ids = placed(), sel = new Set(ids);
  const off = club.official ? new Set(club.official) : null;
  const ready = ids.length === 11;
  const fslot = (pos, i, n) => {
    const id = ed.slots[pos][i], p = id && byId(id);
    const x = n === 1 ? 50 : 14 + (72 * i) / (n - 1), act = ed.active && ed.active.pos === pos && ed.active.i === i;
    const cls = ['fslot', p ? 'full' : 'empty', act ? 'active' : '', p && off ? (off.has(id) ? 'hit' : 'miss') : '', p && p.status === 'baja' ? 'baja' : p && p.status === 'duda' ? 'duda' : ''].filter(Boolean).join(' ');
    const inner = p
      ? `${face(p)}<span class="sn">${esc(surname(p.name))}</span>`
      : `<span class="face plus"><em>+</em></span><span class="sn">${pos}</span>`;
    return `<button type="button" class="${cls}" style="left:${x}%;top:${ROW_Y[pos]}%" data-act="slot" data-pos="${pos}" data-i="${i}" ${locked ? 'disabled' : ''} aria-label="${p ? esc(p.name) : 'Hueco de ' + pos}">${inner}</button>`;
  };
  const pitch = `<div class="fpitch"><span class="ln mid"></span><span class="ln circ"></span><span class="ln box t"></span><span class="ln box b"></span><span class="ln sbox t"></span><span class="ln sbox b"></span>
${POS.map(pos => ed.slots[pos].map((_, i) => fslot(pos, i, ed.slots[pos].length)).join('')).join('')}</div>`;

  const act = ed.active;
  const posList = act ? [act.pos] : POS;
  const groups = posList.map(pos => {
    const ps = squad.filter(p => p.pos === pos || (act && p.alt === pos));
    if (!ps.length) return '';
    return `<section class="pgroup"><h3>${POS_NAME[pos]}</h3><ul class="plist">${ps.map(p => {
      const on = sel.has(p.id);
      let mark = '';
      if (off) mark = off.has(p.id) ? '<span class="hit">Titular</span>' : on ? '<span class="miss">No fue titular</span>' : '';
      const note = [p.pos !== pos ? `Juega también de ${POS_NAME[p.pos].toLowerCase().replace(/s$/, '')}` : p.alt ? `También ${POS_NAME[p.alt].toLowerCase().replace(/s$/, '')}` : '', p.status === 'baja' ? 'Baja' : p.status === 'duda' ? 'Duda' : ''].filter(Boolean).join(' · ');
      return `<li><button type="button" class="pick ${p.status === 'baja' ? 'baja' : ''}" data-act="place" data-id="${esc(p.id)}" aria-pressed="${on}" ${locked ? 'disabled' : ''}>${face(p, 'sm')}<span>${esc(p.name)}<small>${esc(note)}</small></span>${mark}</button></li>`;
    }).join('')}</ul></section>`;
  }).join('');
  const diff = locked ? '' : ` · Diferencias con la comunidad: <b>${ids.filter(x => !comm.lineup.includes(x)).length}</b>`;
  app.innerHTML = `
<p class="crumbs"><a href="#/liga/${ed.leagueId}">‹ Volver a la jornada</a></p>
<h1 class="mt">${crest(club.teamId, 'xl')}Once del ${esc(teamName(club.teamId))}</h1>
<p class="lead">${esc(match.home.name)} – ${esc(match.away.name)} · ${esc(when(match.kickoff, match.played))}</p>
${locked ? '<p class="lock on" style="align-self:flex-start">Partido cerrado: solo lectura</p>' : `<p class="sub" style="margin:0">${comm.source === 'community' ? `Propuesta de la comunidad (${comm.voters} ${comm.voters === 1 ? 'voto' : 'votos'}).` : 'Aún no hay votos: partimos del once probable.'} Toca un hueco del campo y elige jugador, o toca a un jugador de la lista. Puedes cambiarlo hasta que empiece el partido.</p>`}
<div class="editor-bar"><span><b class="counter ${ready ? 'ok' : ''}">${ids.length}/11</b> <span class="sub">${ed.form}${diff}</span></span>
${locked ? '' : `<span class="actions"><button class="btn small" type="button" data-act="reset-comm">Usar la propuesta</button><button class="btn primary small" type="button" data-act="save" ${ready ? '' : 'disabled'}>Guardar once</button></span>`}</div>
${locked ? '' : `<div class="forms" role="group" aria-label="Sistema de juego">${Object.keys(FORMS).map(f => `<button type="button" data-act="form" data-form="${f}" aria-pressed="${ed.form === f}">${f}</button>`).join('')}</div>`}
${pitch}
${act ? `<div class="choose"><b>Elige un ${esc(POS_NAME[act.pos].toLowerCase().replace(/s$/, ''))} para este hueco</b>${ed.slots[act.pos][act.i] ? '<button class="btn small" type="button" data-act="clear">Quitar jugador</button>' : ''}<button class="btn small" type="button" data-act="cancel">Cancelar</button></div>` : ''}
${groups}`;
}
function place(id) {
  const p = byId(id); if (!p) return;
  const lines = [p.pos, ...(p.alt ? [p.alt] : [])];
  const cur = lines.find(k => ed.slots[k].includes(id));
  const target = ed.active && lines.includes(ed.active.pos) ? ed.active : null;
  // Quitar: ya está en el campo y no se está eligiendo otro hueco para él
  if (cur && !(ed.active && !(ed.active.pos === cur && ed.slots[cur][ed.active.i] === id) && target)) { ed.slots[cur][ed.slots[cur].indexOf(id)] = null; ed.active = null; return; }
  if (ed.active && !target) { toast(`Ese hueco es de ${ed.active.pos}`, true); return; }
  let pos, i;
  if (target) { pos = target.pos; i = target.i; }
  else {
    pos = lines.find(k => ed.slots[k].includes(null));
    if (!pos) return toast(`No quedan huecos de ${lines.join(' ni de ')}: quita a alguien o cambia de sistema`, true);
    i = ed.slots[pos].indexOf(null);
  }
  lines.forEach(k => { const at = ed.slots[k].indexOf(id); if (at >= 0) ed.slots[k][at] = null; });
  ed.slots[pos][i] = id;
  const next = ed.slots[pos].indexOf(null);
  ed.active = ed.active && next >= 0 ? { pos, i: next } : null;
}
function changeForm(f) {
  const ids = placed();
  const lost = layout(ids, f);
  if (lost) toast(`${lost} ${lost === 1 ? 'jugador no cabe' : 'jugadores no caben'} en el ${f} y ${lost === 1 ? 'se ha quitado' : 'se han quitado'}`, true);
}
async function saveLineup() {
  try {
    await api('/predictions', { method: 'PUT', body: { matchId: ed.match.matchId, teamId: ed.club.teamId, lineup: placed() } });
    roundCache = null; toast('Once guardado');
    location.hash = '#/liga/' + ed.leagueId;
  } catch (e) { toast(e.message, true); }
}

// ---------- Eventos ----------
app.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  try {
    if (act === 'auth-mode') return viewAuth(el.dataset.mode);
    if (act === 'ofx-view') { const k = el.dataset.key; el.dataset.v === 'mine' ? ofxMine.add(k) : ofxMine.delete(k); return route(); }
    if (act === 'ofx') { const k = el.dataset.key; ofxClosed.has(k) ? ofxClosed.delete(k) : ofxClosed.add(k); return route(); }
    if (act === 'avatar-toggle') { avatarOpen = !avatarOpen; return route(); }
    if (act === 'avatar-set') { try { const r = await api('/me/avatar', { method: 'PUT', body: { team: el.dataset.id || null } }); me.avatar = r.avatar; avatarOpen = false; try { sessionStorage.removeItem('fl_acct'); } catch {} window.dispatchEvent(new Event('fl-account')); } catch (e) { toast(e.message, true); } return route(); }
    if (act === 'welcome-ok') { store.set('fl_welcome', ''); return route(); }
    if (act === 'logout') return logout();
    if (act === 'to-join') { st.mode = 'unirse'; picked = new Set(); return; }
    if (act === 'to-create') { st.mode = 'crear'; picked = new Set(); return; }
    if (act === 'new-mode') { st.mode = el.dataset.mode; return viewNew(); }
    if (act === 'toggle-team') {
      const id = el.dataset.id;
      if (picked.has(id)) picked.delete(id); else if (picked.size < 5) picked.add(id); else toast('Ya has elegido 5 clubes', true);
      return drawTeams();
    }
    if (act === 'tab') { st.tab = el.dataset.tab; return route(); }
    if (act === 'round') {
      const list = roundList(), i = list.indexOf(curRound()) + Number(el.dataset.d);
      if (list[i] !== undefined) { st.round = list[i]; route(); }
      return;
    }
    if (act === 'comp') {
      st.comp = el.dataset.comp; st.round = null; return route();
    }
    if (act === 'qualify') {
      const mm = roundCache.data.matches.find(x => x.matchId === el.dataset.match);
      const had = !!(mm && mm.qualifyPick), remove = had && mm.qualifyPick === el.dataset.side; // tocar la apuesta hecha la quita
      if (el.classList.contains('full')) { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); toast('Solo 2 apuestas por ronda: quita una para cambiarla'); return; }
      try { await api('/predictions', { method: 'PUT', body: { matchId: el.dataset.match, qualify: remove ? null : el.dataset.side } }); }
      catch (e) { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); toast(e.message || 'No se pudo guardar'); return; }
      if (mm) mm.qualifyPick = remove ? null : el.dataset.side;
      const d = roundCache.data; d.qualifyUsed = Math.max(0, (d.qualifyUsed || 0) + (remove ? -1 : (had ? 0 : 1)));
      const y = window.scrollY; renderJornada(roundCache.data, roundCache.round); window.scrollTo(0, y);
      toast(remove ? 'Apuesta quitada' : 'Apuesta hecha ⚔️'); return;
    }
    if (act === 'onc-user') { oncCache.user = Number(el.dataset.user); const y = window.scrollY; renderOnces(); window.scrollTo(0, y); return; }
    if (act === 'onc-club') { oncCache.club[el.dataset.match] = el.dataset.team; const y = window.scrollY; renderOnces(); window.scrollTo(0, y); return; }
    if (act === 'rank-comp') { st.rank = el.dataset.comp; return route(); }
    if (act === 'pick') {
      await api('/predictions', { method: 'PUT', body: { matchId: el.dataset.match, pick: el.dataset.pick } });
      // Se actualiza en pantalla sin recargar, para no perder la posición del scroll
      const mm = roundCache.data.matches.find(x => x.matchId === el.dataset.match);
      if (mm) mm.pick = el.dataset.pick;
      const y = window.scrollY; renderJornada(roundCache.data, roundCache.round); window.scrollTo(0, y);
      toast('Resultado guardado');
      return;
    }
    if (act === 'captain') {
      const cur = roundCache.data;
      await api(`/leagues/${roundCache.leagueId}/captain`, { method: 'PUT', body: { round: roundCache.round, teamId: el.dataset.team } });
      roundCache = null; const y = window.scrollY; await tabJornada(Number(location.hash.split('/')[2])); window.scrollTo(0, y);
      toast('Capitán elegido'); return;
    }
    if (act === 'delete-league') {
      if (!confirm(`¿Eliminar «${el.dataset.name}» para siempre? Desaparece para todos los jugadores y no se puede deshacer.`)) return;
      await api(`/leagues/${el.dataset.id}`, { method: 'DELETE' });
      await loadMe(); location.hash = '#/'; toast('Liga eliminada'); return route();
    }
    if (act === 'leave-league') {
      if (!confirm(`¿Salir de «${el.dataset.name}»? Perderás tus clubes, capitán y potenciadores de esta liga.`)) return;
      await api(`/leagues/${el.dataset.id}/leave`, { method: 'POST' });
      await loadMe(); location.hash = '#/'; toast('Has salido de la liga'); return route();
    }
    if (act === 'upgrade') {
      if (!confirm('Los puntos de la liga se recalcularán con las reglas nuevas. ¿Continuar?')) return;
      await api(`/leagues/${el.dataset.id}/rules`, { method: 'POST', body: { rules: 'v2' } });
      await loadMe(); toast('Liga actualizada a las reglas nuevas'); return route();
    }
    if (act === 'whatsapp') return whatsapp(inviteText(el.dataset.name, el.dataset.code));
    if (act === 'share-app') {
      if (navigator.share) { try { await navigator.share({ title: 'Fivesy', text: appText() }); } catch {} return; }
      return whatsapp(appText());
    }
    if (act === 'share') {
      const text = inviteText(el.dataset.name, el.dataset.code);
      if (navigator.share) { try { await navigator.share({ title: 'Fivesy', text }); } catch {} return; }
      try { await navigator.clipboard.writeText(text); toast('Invitación copiada'); } catch { toast(text); }
      return;
    }
    if (act === 'install') {
      if (!deferredInstall) return;
      deferredInstall.prompt();
      const r = await deferredInstall.userChoice.catch(() => null);
      deferredInstall = null;
      if (r && r.outcome === 'accepted') confetti(); else { const box = document.getElementById('install'); if (box) box.innerHTML = installCard(true); }
      return;
    }
    if (act === 'install-hide') { store.set('fl_install_hide', '1'); const box = document.getElementById('install'); if (box) box.innerHTML = ''; return; }
    if (act === 'boost') {
      const on = el.getAttribute('aria-pressed') === 'true', kind = el.dataset.kind;
      if (!on) {
        // Antes de gastar monedas se pide confirmación
        const w = roundCache.data.wallet, item = w?.catalog?.[kind];
        if (item) {
          if (w.balance < item.cost) { await confirmBox({ icon: '🪙', title: 'Te faltan Fives', text: `Tienes <b>${w.balance}</b> y el ${esc(item.label)} cuesta <b>${item.cost}</b>. Consigues 1 Five por cada 10 puntos.` }); return; }
          const clubName = teamName(el.dataset.team);
          const okk = await confirmBox({ icon: BOOST_ICON[kind], title: `¿Activar ${item.label}?`, text: `Se te quitarán <b>${item.cost} Fives</b> ahora (te quedarán <b>${w.balance - item.cost}</b>) para ${esc(clubName)}. Mientras el partido siga abierto puedes quitarlo y recuperarlos.`, ok: `Activar por ${item.cost} 🪙` });
          if (!okk) return;
        }
      }
      const r = await api(`/leagues/${roundCache.leagueId}/boosts${on ? '/remove' : ''}`, { method: 'POST', body: { matchId: el.dataset.match, teamId: el.dataset.team, kind } });
      const club = roundCache.data.matches.find(x => x.matchId === el.dataset.match)?.clubs.find(c => c.teamId === el.dataset.team);
      if (club) club.boosts = on ? (club.boosts || []).filter(k => k !== kind) : [...(club.boosts || []), kind];
      roundCache.data.wallet = r.wallet;
      const y = window.scrollY; renderJornada(roundCache.data, roundCache.round); window.scrollTo(0, y);
      if (on) toast('Potenciador devuelto: recuperas tus Fives');
      else { toast(`${BOOST_ICON[kind]} ${r.wallet.catalog[kind].label} activado · −${r.wallet.catalog[kind].cost} Fives. ¡A por ello!`); confetti(14); }
      return;
    }
    if (ed && !ed.locked && ['slot', 'place', 'form', 'clear', 'cancel'].includes(act)) {
      if (act === 'slot') { const pos = el.dataset.pos, i = Number(el.dataset.i); ed.active = ed.active && ed.active.pos === pos && ed.active.i === i ? null : { pos, i }; }
      else if (act === 'place') place(el.dataset.id);
      else if (act === 'form') changeForm(el.dataset.form);
      else if (act === 'clear') { ed.slots[ed.active.pos][ed.active.i] = null; ed.active = null; }
      else ed.active = null;
      const y = window.scrollY; drawEditor(); window.scrollTo(0, y);
      return;
    }
    if (act === 'reset-comm') { layout(ed.comm.lineup); return drawEditor(); }
    if (act === 'save') return saveLineup();
  } catch (err) {
    if (err.status === 401) return logout(true);
    toast(err.message, true);
  }
});

app.addEventListener('submit', e => {
  const f = e.target.closest('form[data-form]');
  if (!f) return;
  e.preventDefault();
  if (f.dataset.form === 'auth') submitAuth(f);
  else submitLeague(f);
});

// ---------- Rutas ----------
async function route() {
  const h = location.hash.replace(/^#/, '') || '/';
  try {
    await loadPublic();
    if (!token) return viewAuth();
    if (!me) await loadMe();
    let m;
    const pend = store.get('fl_join');
    if (pend && h === '/') {
      if (leagues.some(l => l.code === pend)) store.del('fl_join');
      else { st.mode = 'unirse'; st.code = pend; picked = new Set(); location.hash = '#/nueva'; return; }
    }
    if (h === '/') return viewHome();
    if (h === '/nueva') { return viewNew(); }
    if ((m = h.match(/^\/liga\/(\d+)(?:\/(onces|ranking|duelos|puntos))?$/))) { if (m[2]) { st.tab = m[2]; history.replaceState(null, '', '#/liga/' + m[1]); } return await viewLeague(Number(m[1])); }
    if ((m = h.match(/^\/liga\/(\d+)\/alineacion\/([^/]+)\/(\d+)$/))) return await viewEditor(Number(m[1]), m[2], m[3]);
    location.hash = '#/';
  } catch (e) {
    if (e.status === 401) return logout(true);
    if (e.status === 403) { location.hash = '#/'; return; }
    app.innerHTML = `<div class="err" role="alert">${esc(e.message)}</div><div class="actions"><a class="btn" href="#/">Volver al inicio</a></div>`;
  }
}
window.addEventListener('hashchange', route);
route();
})();
