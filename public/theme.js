// Tema claro/oscuro. Por defecto claro; la elección se recuerda en este navegador.
(function () {
  var KEY = 'fivesy_theme', root = document.documentElement;
  function read() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function apply(t) {
    root.setAttribute('data-theme', t);
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', t === 'dark' ? '#121314' : '#f3f6f4');
    var b = document.querySelectorAll('[data-theme-toggle]');
    for (var i = 0; i < b.length; i++) b[i].setAttribute('aria-pressed', t === 'dark' ? 'true' : 'false');
  }
  var saved = read();
  apply(saved === 'dark' ? 'dark' : 'light');
  document.addEventListener('DOMContentLoaded', function () {
    apply(root.getAttribute('data-theme'));
    document.addEventListener('click', function (e) {
      var t = e.target.closest && e.target.closest('[data-theme-toggle]');
      if (!t) return;
      var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      apply(next);
      try { localStorage.setItem(KEY, next); } catch (err) {}
    });
  });
})();

// Contador anónimo (sin cookies): origen del enlace (?src=), 1 visita por día y la instalación de la app
(function () {
  try {
    var q = new URLSearchParams(location.search), s = (q.get('src') || q.get('utm_source') || '').toLowerCase();
    if (/^[a-z0-9_-]{1,24}$/.test(s) && !localStorage.getItem('fl_src')) localStorage.setItem('fl_src', s);
    var src = localStorage.getItem('fl_src') || 'directo', day = new Date().toISOString().slice(0, 10);
    var send = function (kind) { try { fetch('/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: kind, src: src }), keepalive: true }).catch(function () {}); } catch (e) {} };
    if (localStorage.getItem('fl_v') !== day) { localStorage.setItem('fl_v', day); send('visit'); }
    var standalone = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone;
    if (standalone && localStorage.getItem('fl_o') !== day) { localStorage.setItem('fl_o', day); send('open_app'); }
    window.addEventListener('appinstalled', function () { send('install'); });
  } catch (e) {}
})();
