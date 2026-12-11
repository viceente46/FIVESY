// Pestaña Equipos: elige un club y mira su once sobre el campo, su plantilla por líneas y sus próximos partidos.
(function () {
  var dataEl = document.getElementById('eq-data'), view = document.getElementById('eq-view'), nav = document.getElementById('eq-nav');
  if (!dataEl || !view || !nav) return;
  var D; try { D = JSON.parse(dataEl.textContent); } catch (e) { return; }
  var teams = D.teams, bySlug = {}; teams.forEach(function (t) { bySlug[t.slug] = t; });
  var ROLES = D.roles, LINE = { POR: 'Porteros', DEF: 'Defensas', MED: 'Centrocampistas', DEL: 'Delanteros' };
  var STATUS = { ok: 'Disponible', duda: 'Duda', baja: 'Baja' };
  var CARD = { R: 'Expulsado: no juega el próximo partido', Y5: '5 amarillas: no juega el próximo partido', Y4: 'Apercibido: una amarilla más y se pierde el siguiente partido' };
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var cur = null, tab = 'once';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function ini(n) { return n.trim().split(/\s+/).map(function (w) { return w[0]; }).join('').slice(0, 2).toUpperCase(); }
  function face(p, cls) {
    var badge = p.card ? '<b class="cardb c-' + esc(p.card) + '" title="' + esc(CARD[p.card] || '') + '">' + (p.card === 'R' ? '' : esc(p.card.slice(1))) + '</b>' : '';
    return '<span class="face' + (cls ? ' ' + cls : '') + (p.card ? ' hc' : '') + '"><em>' + esc(ini(p.full)) + '</em>' + (p.ph ? '<img src="/img/p/' + esc(p.id) + '" alt="" loading="lazy" decoding="async" onerror="this.remove()">' : '') + badge + '</span>';
  }
  function rolTxt(r) { return ROLES[r] ? ROLES[r][0] : ''; }
  function rolLong(r) { return ROLES[r] ? ROLES[r][1] : ''; }
  function infoFor(p) {
    var st = p.susp ? 'Sancionado' : STATUS[p.st] || '';
    return '<b>' + esc(p.full) + '</b> · ' + esc(rolLong(p.role)) + ' · titular el <b>' + p.pct + '%</b> de las veces · ' + esc(st) + (p.card && !p.susp ? ' · apercibido' : '');
  }
  function pitch(t) {
    var chips = t.xi.map(function (p, i) {
      return '<button type="button" class="jug s-' + esc(p.st) + '" data-i="' + i + '" style="left:' + p.x + '%;top:' + p.y + '%;--i:' + i + '" aria-label="' + esc(p.full + ', ' + rolLong(p.role) + ', ' + p.pct + '%') + '">' + face(p) + '<em class="rol">' + esc(rolTxt(p.role)) + '</em><b>' + esc(p.n) + '</b><i>' + p.pct + '%</i></button>';
    }).join('');
    var svg = document.querySelector('.campo .lines'); // reutiliza el dibujo del campo si ya existe en la página
    var lines = svg ? svg.outerHTML : '<svg class="lines" viewBox="0 0 68 105" preserveAspectRatio="none" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width=".45"><rect x=".6" y=".6" width="66.8" height="103.8"/><line x1=".6" y1="52.5" x2="67.4" y2="52.5"/><circle cx="34" cy="52.5" r="9.15"/><rect x="13.8" y=".6" width="40.4" height="16.5"/><rect x="24.8" y=".6" width="18.4" height="5.5"/><rect x="13.8" y="87.9" width="40.4" height="16.5"/><rect x="24.8" y="98.9" width="18.4" height="5.5"/><path d="M26.7 17.1a9.15 9.15 0 0 0 14.6 0"/><path d="M26.7 87.9a9.15 9.15 0 0 1 14.6 0"/></g></svg>';
    return '<div class="campo' + (reduce ? '' : ' anim') + '" id="eq-campo">' + lines + chips + '</div>';
  }
  function squad(t) {
    return '<div class="eq-sq">' + ['POR', 'DEF', 'MED', 'DEL'].map(function (k) {
      var rows = t.bench[k].map(function (p) {
        var out = p.st === 'baja' || p.susp;
        return '<li class="' + (out ? 'out' : '') + '"><span class="nm">' + face(p) + '<span>' + esc(p.full) + '</span></span><span class="rl" title="' + esc(rolLong(p.role)) + '">' + esc(rolTxt(p.role)) + '</span><span class="titu">' + (p.xi ? 'Once' : p.susp ? 'Sanc.' : p.st === 'baja' ? 'Baja' : p.st === 'duda' ? 'Duda' : '') + '</span><span class="pc">' + p.pct + '%</span></li>';
      }).join('');
      return '<h4>' + LINE[k] + '</h4><ul>' + rows + '</ul>';
    }).join('') + '</div>';
  }
  function crestHtml(id, code) { return '<span class="crest lg md">' + esc(code) + '<img src="/img/t/' + esc(id) + '" alt="" loading="lazy" decoding="async" onerror="this.remove()"></span>'; }
  function next(t) {
    if (!t.next.length) return '';
    return '<div class="eq-next"><h4>Próximos partidos</h4>' + t.next.map(function (x) {
      return '<a href="' + esc(x.url) + '"><span>' + (x.home ? '' : '@ ') + esc(x.rival) + '</span><small>J' + x.round + ' · ' + esc(x.when) + '</small></a>';
    }).join('') + '</div>';
  }
  function count(el, to) {
    if (reduce || !el) { if (el) el.textContent = to; return; }
    var t0 = performance.now();
    (function step(now) { var k = Math.min(1, (now - t0) / 600); el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); })(t0);
  }
  function render(t) {
    cur = t;
    var main = '<div>' + '<div class="eq-head">' + crestHtml(t.id, t.code).replace('crest lg md', 'crest lg xl') + '<div><h2>' + esc(t.name) + '</h2><span class="eq-form">' + esc(t.formation) + '</span></div></div>' +
      '<div class="eq-tabs" role="tablist"><button type="button" role="tab" data-tab="once" class="' + (tab === 'once' ? 'on' : '') + '">Once en el campo</button><button type="button" role="tab" data-tab="plantilla" class="' + (tab === 'plantilla' ? 'on' : '') + '">Plantilla</button></div>' +
      (tab === 'once' ? pitch(t) : squad(t)) + '</div>';
    var side = '<div><div class="eq-tiles"><div><b data-c="' + t.avg + '">0</b><span>Titularidad media</span></div><div class="bad"><b data-c="' + t.outs + '">0</b><span>Bajas y sancionados</span></div><div class="warn"><b data-c="' + t.doubts + '">0</b><span>Dudas</span></div></div>' +
      '<p class="eq-info" id="eq-info">' + (tab === 'once' ? 'Toca un jugador del campo para ver su posición, su titularidad y su estado.' : 'Porcentaje = probabilidad de ser titular. Las tarjetas junto a la cara marcan sancionados y apercibidos.') + '</p>' +
      next(t) + '<a class="eq-more" href="/equipo/' + esc(t.slug) + '">Ver ficha completa de ' + esc(t.name) + ' →</a></div>';
    view.innerHTML = main + side;
    view.classList.remove('swap'); void view.offsetWidth; if (!reduce) view.classList.add('swap');
    Array.prototype.forEach.call(view.querySelectorAll('[data-c]'), function (el) { count(el, +el.getAttribute('data-c')); });
    Array.prototype.forEach.call(nav.querySelectorAll('.eq-t'), function (a) { var on = a.getAttribute('data-slug') === t.slug; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
    var on = nav.querySelector('.eq-t.on'); if (on && on.scrollIntoView) { try { on.scrollIntoView({ inline: 'center', block: 'nearest', behavior: reduce ? 'auto' : 'smooth' }); } catch (e) { on.scrollIntoView(); } }
    document.title = 'Once probable del ' + t.name + ' | Fivesy';
  }
  function go(slug, push) {
    var t = bySlug[slug] || teams[0]; if (!t) return;
    render(t);
    try { localStorage.setItem('fl_eq', t.slug); } catch (e) {}
    if (push !== false) { try { history.replaceState(null, '', '#' + t.slug); } catch (e) { location.hash = t.slug; } }
  }
  nav.addEventListener('click', function (e) {
    var a = e.target.closest ? e.target.closest('.eq-t') : null; if (!a) return;
    e.preventDefault(); tab = tab; go(a.getAttribute('data-slug'));
  });
  nav.addEventListener('keydown', function (e) {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    var i = teams.indexOf(cur) + (e.key === 'ArrowRight' ? 1 : -1); if (i < 0 || i >= teams.length) return;
    e.preventDefault(); go(teams[i].slug); var a = nav.querySelector('.eq-t.on'); if (a) a.focus();
  });
  view.addEventListener('click', function (e) {
    var tb = e.target.closest ? e.target.closest('[data-tab]') : null;
    if (tb) { tab = tb.getAttribute('data-tab'); render(cur); return; }
    var j = e.target.closest ? e.target.closest('.jug') : null;
    if (j) {
      var p = cur.xi[+j.getAttribute('data-i')];
      Array.prototype.forEach.call(view.querySelectorAll('.jug'), function (x) { x.classList.toggle('sel', x === j); });
      var info = document.getElementById('eq-info'); if (info && p) info.innerHTML = infoFor(p);
    }
  });
  window.addEventListener('hashchange', function () { var s = location.hash.slice(1); if (bySlug[s] && cur && cur.slug !== s) go(s, false); });
  var start = location.hash.slice(1), saved = null; try { saved = localStorage.getItem('fl_eq'); } catch (e) {}
  go(bySlug[start] ? start : bySlug[saved] ? saved : teams[0].slug, false);
})();
