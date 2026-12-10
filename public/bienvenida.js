// Bienvenida al registrarse: serpentinas y confeti (canvas, sin librerías) y el mensaje «¡Bienvenido, nombre!».
// Todo es función del tiempo t (en segundos): en la app lo mueve requestAnimationFrame y se puede filmar fotograma a fotograma.
(function () {
  var COLORS = ['#22fb9a', '#f5b301', '#ffffff', '#4cc9f0', '#ff6b6b', '#b388ff'];
  var DUR = 6; // segundos de lluvia de serpentinas
  function rng(seed) { return function () { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; }

  // Partículas fijas (semilla fija): dos cañones arriba en las esquinas + lluvia suave
  function makeParticles() {
    var r = rng(20261210), list = [], i;
    for (i = 0; i < 70; i++) { // serpentinas
      var side = i % 2 ? 1 : -1, burst = i < 40;
      list.push({ kind: 's', t0: burst ? (i % 4) * 0.28 + r() * 0.15 : 0.8 + r() * 3.4, fromX: burst ? (side > 0 ? 1.02 : -0.02) : r(), fromY: burst ? 0.52 : -0.05,
        vx: burst ? -side * (300 + r() * 560) : (r() - 0.5) * 80, vy: burst ? -(800 + r() * 900) : 60 + r() * 100, k: burst ? 1.1 + r() * 0.5 : 0.4, vt: 230 + r() * 150,
        len: 26 + (r() * 22 | 0), w: 4 + r() * 3, c: COLORS[i % COLORS.length], ph: r() * 6.28, amp: 7 + r() * 10, fr: 5 + r() * 4 });
    }
    for (i = 0; i < 190; i++) { // confeti
      var sd = i % 2 ? 1 : -1, b = i < 110;
      list.push({ kind: 'c', t0: b ? (i % 5) * 0.22 + r() * 0.12 : 0.6 + r() * 4.2, fromX: b ? (sd > 0 ? 1.02 : -0.02) : r(), fromY: b ? 0.52 : -0.05,
        vx: b ? -sd * (200 + r() * 640) : (r() - 0.5) * 90, vy: b ? -(600 + r() * 1000) : 50 + r() * 110, k: b ? 1.2 + r() * 0.8 : 0.5, vt: 250 + r() * 230,
        w: 7 + r() * 6, h: 11 + r() * 8, c: COLORS[(i * 7) % COLORS.length], ph: r() * 6.28, sp: 3 + r() * 6, rot: r() * 6.28 });
    }
    return list;
  }
  // Posición de la cabeza en el instante s (desde su salida): arrastre exponencial hasta la velocidad de caída
  function pos(p, s, W, H) {
    var e = Math.exp(-p.k * s), a = (1 - e) / p.k;
    return [p.fromX * W + p.vx * a + Math.sin(s * 2 + p.ph) * 12 * Math.min(1, s), p.fromY * H + p.vy * a + p.vt * (s - a)];
  }
  function draw(ctx, W, H, t, parts) {
    ctx.clearRect(0, 0, W, H);
    var u = W / 390; // se escala con el ancho de pantalla
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i], s = t - p.t0;
      if (s < 0) continue;
      var fade = Math.min(1, Math.max(0, (DUR + 1.2 - t) / 1.2)); if (fade <= 0) continue;
      var h = pos(p, s, W, H);
      if (h[1] > H + 40) continue;
      ctx.globalAlpha = fade * Math.min(1, s * 8);
      if (p.kind === 's') { // serpentina: cinta que sigue la trayectoria y ondula
        ctx.strokeStyle = p.c; ctx.lineWidth = p.w * u; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath();
        for (var j = 0; j < p.len; j++) {
          var q = pos(p, Math.max(0, s - j * 0.018), W, H), wob = Math.sin(j * 0.55 - t * p.fr + p.ph) * p.amp * u * Math.min(1, j / 6);
          if (j === 0) ctx.moveTo(q[0] + wob, q[1]); else ctx.lineTo(q[0] + wob, q[1]);
        }
        ctx.stroke();
      } else { // confeti: rectángulo que gira y se «voltea»
        ctx.save(); ctx.translate(h[0], h[1]); ctx.rotate(p.rot + s * p.sp * 0.6); ctx.scale(1, Math.cos(s * p.sp + p.ph));
        ctx.fillStyle = p.c; ctx.fillRect(-p.w * u / 2, -p.h * u / 2, p.w * u, p.h * u); ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  }

  // mount: crea el aviso. Devuelve { at(t), close() }. Con opts.auto el movimiento lo lleva requestAnimationFrame.
  function mount(name, opts) {
    opts = opts || {};
    var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    var box = document.createElement('div'); box.className = 'bv'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Bienvenida');
    var canvas = document.createElement('canvas'); canvas.className = 'bv-cv'; canvas.setAttribute('aria-hidden', 'true');
    var card = document.createElement('div'); card.className = 'bv-card';
    var logo = document.createElement('img'); logo.src = '/icon.svg'; logo.alt = ''; logo.width = 76; logo.height = 76; logo.className = 'bv-logo';
    var h = document.createElement('h2'); var shown = String(name || '').trim().slice(0, 24);
    h.appendChild(document.createTextNode('¡Bienvenido')); if (shown) { h.appendChild(document.createTextNode(', ')); var b = document.createElement('span'); b.textContent = shown; h.appendChild(b); } h.appendChild(document.createTextNode('!'));
    var pgh = document.createElement('p'); pgh.textContent = 'Crea tu liga con tus amigos y demuestra quién sabe más de LaLiga. Cada liga empieza en 0 Fives: los ganas con tus puntos.';
    var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn primary'; btn.textContent = '¡Vamos!';
    card.appendChild(logo); card.appendChild(h); card.appendChild(pgh); card.appendChild(btn); box.appendChild(canvas); box.appendChild(card);
    (opts.parent || document.body).appendChild(box);
    var parts = makeParticles(), ctx = canvas.getContext('2d'), dpr = opts.dpr || Math.min(2, window.devicePixelRatio || 1), W = 0, H = 0, raf = 0, done = false;
    function size() { W = box.clientWidth; H = box.clientHeight; canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
    size();
    function at(t) {
      var k = Math.min(1, Math.max(0, (t - 0.15) / 0.55)), bounce = k < 1 ? 1 + Math.sin(k * Math.PI) * 0.08 : 1; // entra con un pequeño rebote
      card.style.opacity = String(Math.min(1, k * 1.6)); card.style.transform = 'translateY(' + ((1 - k) * 40).toFixed(1) + 'px) scale(' + ((0.82 + 0.18 * k) * bounce).toFixed(3) + ')';
      box.style.setProperty('--bvo', String(Math.min(1, t / 0.25)));
      if (!reduce) draw(ctx, W, H, t, parts);
    }
    function close() { if (done) return; done = true; cancelAnimationFrame(raf); document.removeEventListener('keydown', onKey); box.remove(); if (opts.onClose) opts.onClose(); }
    function onKey(e) { if (e.key === 'Escape') close(); }
    btn.addEventListener('click', close); document.addEventListener('keydown', onKey);
    if (opts.auto) {
      var t0 = performance.now();
      (function loop(now) { if (done) return; var t = (now - t0) / 1000; at(t); if (t < DUR + 1.3 || true) raf = requestAnimationFrame(loop); })(t0);
      try { btn.focus({ preventScroll: true }); } catch (e) {}
    } else at(0);
    window.addEventListener('resize', size);
    return { at: at, close: close, el: box };
  }
  window.Bienvenida = { mount: mount, show: function (name) { return mount(name, { auto: true }); } };
})();
