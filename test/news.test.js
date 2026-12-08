process.env.GAME_DB = ':memory:';
const { test } = await import('node:test');
const assert = (await import('node:assert/strict')).default;
const { parseFeed, buildAliases, teamsIn, refreshNews, pickNews } = await import('../src/news.js');

const teams = [{ id: '529', name: 'Barcelona' }, { id: '541', name: 'Real Madrid' }, { id: '530', name: 'Atletico Madrid' }, { id: '9005', name: 'RCD Espanyol de Barcelona' }, { id: '531', name: 'Athletic Club' }, { id: '538', name: 'Celta Vigo' }, { id: '543', name: 'Real Betis' }];
const al = buildAliases(teams);
const NOW = new Date('2026-12-06T20:00:00Z').getTime();
const rss = `<?xml version="1.0"?><rss><channel>
<item><title><![CDATA[El Barça golea al Celta con un doblete de Lamine]]></title><link>https://www.marca.com/futbol/barcelona/2026/12/06/a.html?ref=rss</link><pubDate>Sun, 06 Dec 2026 19:10:00 +0100</pubDate><media:thumbnail url="https://e00-marca.uecdn.es/img.jpg"/></item>
<item><title>El Atlético de Madrid &amp; el Real Madrid, a por el derbi</title><link>https://www.marca.com/b.html</link><pubDate>Sun, 06 Dec 2026 18:00:00 +0100</pubDate></item>
<item><title>Noticia vieja del Betis</title><link>https://www.marca.com/c.html</link><pubDate>Mon, 01 Jan 2024 10:00:00 +0100</pubDate></item>
<item><title>Tenis: final de la Davis</title><link>https://www.as.com/d.html</link><pubDate>Sun, 06 Dec 2026 17:00:00 +0100</pubDate></item>
</channel></rss>`;

test('parsea RSS con CDATA, entidades y miniatura', () => {
  const it = parseFeed(rss);
  assert.equal(it.length, 4); assert.equal(it[0].title, 'El Barça golea al Celta con un doblete de Lamine'); assert.equal(it[0].img, 'https://e00-marca.uecdn.es/img.jpg');
  assert.equal(it[1].title, 'El Atlético de Madrid & el Real Madrid, a por el derbi');
});
test('etiqueta equipos sin confundir Madrid, Atlético ni Barcelona/Espanyol', () => {
  assert.deepEqual(teamsIn('El Barça golea al Celta', al).sort(), ['529', '538']);
  assert.deepEqual(teamsIn('El Atlético de Madrid y el Real Madrid, a por el derbi', al).sort(), ['530', '541']);
  assert.deepEqual(teamsIn('El Madrid ficha a un central', al), ['541']);
  assert.deepEqual(teamsIn('El Espanyol de Barcelona gana en Cornellà', al), ['9005']);
  assert.deepEqual(teamsIn('Messi y el Barcelona', al), ['529']);
  assert.deepEqual(teamsIn('Tenis: final de la Davis', al), []);
});
test('refresca: filtra por equipos (AS), conserva todo (Marca), quita antiguas y duplicadas', async () => {
  const f = async () => ({ ok: true, text: async () => rss });
  const doc = await refreshNews({ teams, fetcher: f, now: NOW, feeds: [{ name: 'Marca', url: 'x', all: true }, { name: 'AS', url: 'y' }] });
  const titles = doc.items.map(i => i.title);
  assert.ok(!titles.some(t => /vieja/.test(t))); // más de 7 días
  assert.equal(doc.items.filter(i => /golea/.test(i.title)).length, 1); // dedupe por enlace (sin ?ref)
  assert.ok(titles.some(t => /Davis/.test(t))); // Marca lo conserva (all)
  assert.equal(doc.items[0].source, 'Marca'); assert.deepEqual(doc.errors, []);
  assert.deepEqual(pickNews(doc, { teams: ['541'] }).map(i => i.title), ['El Atlético de Madrid & el Real Madrid, a por el derbi']);
});
test('si un medio falla, se anota y se conserva lo anterior', async () => {
  const prev = [{ title: 'Previa', link: 'https://x.es/p', at: '2026-12-06T10:00:00.000Z', teams: ['529'], source: 'AS' }];
  const doc = await refreshNews({ teams, fetcher: async () => ({ ok: false, status: 503 }), now: NOW, previous: prev, feeds: [{ name: 'Marca', url: 'x', all: true }] });
  assert.equal(doc.errors.length, 1); assert.equal(doc.items.length, 1);
});
test('detecta titulares de posibles fichajes y los filtra', async () => {
  const { isRumor, pickNews } = await import('../src/news.js');
  assert.equal(isRumor('El Betis negocia por un extremo para suceder a Abde'), true);
  assert.equal(isRumor('La cláusula de 60 millones de Abde'), true);
  assert.equal(isRumor('Real Madrid: sorpresa en el once para el derbi'), false);
  assert.equal(isRumor('Pellegrini habla de la salida de balón'), false);
  const doc = { items: [{ title: 'Oferta por un delantero', link: 'https://a/1', at: new Date().toISOString(), teams: [] }, { title: 'Crónica del derbi', link: 'https://a/2', at: new Date().toISOString(), teams: [] }] };
  assert.deepEqual(pickNews(doc, { rumores: true }).filter(i => !i.seed).map(i => i.title), ['Oferta por un delantero']);
});
test('la sección de rumores nunca queda vacía: capa amplia y rumores destacados', async () => {
  const { pickNews } = await import('../src/news.js');
  const now = new Date().toISOString();
  const doc = { items: [{ title: 'Crónica del derbi', link: 'https://a/1', at: now, teams: [] }] };
  const r = pickNews(doc, { rumores: true });
  assert.ok(r.length >= 3 && r.every(i => i.link.startsWith('https://')));
  const doc2 = { items: [{ title: 'El futuro de Isco en el Betis', link: 'https://a/2', at: now, teams: [] }] };
  assert.equal(pickNews(doc2, { rumores: true })[0].title, 'El futuro de Isco en el Betis');
});
