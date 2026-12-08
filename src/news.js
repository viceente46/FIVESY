// Actualidad: titulares de la prensa deportiva por RSS (gratis, sin clave). Solo se guarda título, medio, enlace y fecha: el lector
// pulsa y va a la web del medio. Se etiqueta cada titular con los equipos de LaLiga que nombra.
const FEEDS = [
  { name: 'Marca', url: 'https://e00-marca.uecdn.es/rss/futbol/primera-division.xml', all: true },
  { name: 'AS', url: 'https://feeds.as.com/mrss-s/pages/as/site/as.com/section/futbol/portada/' },
  { name: 'Mundo Deportivo', url: 'https://www.mundodeportivo.com/feed/rss/futbol' },
  { name: 'Sport', url: 'https://www.sport.es/es/rss/last-news/news.xml' }
];
import { readFileSync } from 'node:fs';
const DAY = 86400000;

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = s => String(s ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
  return ENT[e.toLowerCase()] ?? m;
}).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const tag = (xml, name) => { const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i')); return m ? decode(m[1]) : ''; };

// RSS 2.0 (<item>) y Atom (<entry>)
export function parseFeed(xml) {
  const out = [];
  for (const m of String(xml).matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)) {
    const b = m[2];
    const link = tag(b, 'link') || (b.match(/<link[^>]*href="([^"]+)"/i)?.[1] ?? '');
    const date = new Date(tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated') || tag(b, 'dc:date'));
    const title = tag(b, 'title');
    const img = b.match(/<(?:media:thumbnail|media:content|enclosure)[^>]*url="([^"]+)"/i)?.[1] || '';
    if (title && /^https?:\/\//.test(link) && !Number.isNaN(date.getTime())) out.push({ title, link, at: date.toISOString(), img: /^https:\/\//.test(img) ? img : '' });
  }
  return out;
}

// ---- Qué equipos nombra un titular ----
const STOP = new Set(['fc', 'cf', 'cd', 'ud', 'rcd', 'sd', 'ca', 'rc', 'club', 'de', 'del', 'la', 'el', 'balompie', 'futbol', 'sad']);
const norm = s => ` ${String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()} `;
const squash = s => norm(s).replace(/ (de|del|la|el) /g, ' ').replace(/\s+/g, ' ');
// Alias típicos que no salen del nombre oficial (clave: nombre normalizado sin «de»)
const EXTRA = { barcelona: ['barca', 'blaugrana', 'fc barcelona'], 'real madrid': ['madrid', 'merengue', 'madridista'], 'atletico madrid': ['atleti', 'atletico', 'colchonero'], 'athletic club': ['athletic', 'leones'], 'real betis': ['betis', 'betico'], 'real sociedad': ['la real', 'txuri urdin'], 'rayo vallecano': ['rayo'], 'celta vigo': ['celta'], 'deportivo coruna': ['depor', 'deportivo'], 'espanyol barcelona': ['espanyol', 'periquito'], 'racing santander': ['racing'] };

export function buildAliases(teams) {
  const names = teams.map(t => squash(t.name).trim());
  const list = [];
  teams.forEach((t, i) => {
    const full = names[i], words = full.split(' ').filter(w => !STOP.has(w));
    const al = new Set([full, words.join(' '), ...(EXTRA[full] || [])]);
    for (const w of words) if (w.length >= 4 && names.filter(n => n.split(' ').includes(w)).length === 1) al.add(w); // palabra que solo está en este club
    for (const a of al) if (a.trim().length >= 3) list.push({ a: a.trim(), id: t.id });
  });
  return list.sort((x, y) => y.a.length - x.a.length);
}
// Se busca de más largo a más corto y se tapa lo encontrado: «Atlético de Madrid» no cuenta como «Madrid» a secas
export function teamsIn(text, aliases) {
  let t = squash(text); const ids = [];
  for (const { a, id } of aliases) {
    const re = new RegExp(` ${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} `);
    if (re.test(t)) { if (!ids.includes(id)) ids.push(id); t = t.replace(new RegExp(` ${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} `, 'g'), ' # '); }
  }
  return ids;
}

// ---- Actualización ----
export async function refreshNews({ teams, fetcher = fetch, now = Date.now(), previous = [], feeds = FEEDS }) {
  const aliases = buildAliases(teams), errors = [], items = [];
  for (const f of feeds) {
    try {
      const r = await fetcher(f.url, { headers: { 'user-agent': 'Mozilla/5.0 (Fivesy)', accept: 'application/rss+xml, application/xml, text/xml' }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error(`respondió ${r.status}`);
      for (const it of parseFeed(await r.text())) {
        const ids = teamsIn(it.title, aliases);
        if (ids.length || f.all) items.push({ ...it, source: f.name, teams: ids });
      }
    } catch (e) { errors.push(`${f.name}: ${e.message}`); }
  }
  const seen = new Set(), merged = [];
  for (const it of [...items, ...previous]) {
    const k = it.link.split('?')[0];
    if (seen.has(k) || now - new Date(it.at).getTime() > (isRumor(it.title) ? 14 : 7) * DAY || new Date(it.at).getTime() > now + 6 * 3600000) continue;
    seen.add(k); merged.push(it);
  }
  merged.sort((a, b) => b.at.localeCompare(a.at));
  return { updated: new Date(now).toISOString(), errors, items: merged.slice(0, 300) };
}

// ¿El titular habla de un posible fichaje, traspaso, cláusula o salida? (heurística por palabras; son rumores de prensa, no hechos)
const RUMOR = /\b(fichaj\w*|fichar\w*|ficha por|traspas\w*|clausula|cesion|cedid[oa]|sondea\w*|sondeo|oferta\w* por|ofrece|pretend\w*|interesa\w*|interes por|negocia\w*|mercado de fichajes|refuerzo\w*|sustituto|relevo de|pone precio|se va|se marcha|adios|operacion salida|salida del|quiere fichar|apunta a)\b/;
export const isRumor = title => RUMOR.test(norm(title));

// Filtro de la API: por equipo(s), máximo n; rumores: solo titulares de posibles fichajes
// Segunda capa, más amplia: titulares sobre el futuro, el mercado o el próximo mercado de invierno (para que la sección no quede vacía)
const WEAK = /\b(futuro|renovar|renovacion|contrato|enero|invierno|mercado|llegada|llegar|refuerzo|salir|dejar|objetivo|prioridad|candidato|suena|tienta|quiere|lista de|descarte)\b/;
const isWeak = title => WEAK.test(norm(title));
let SEEDS = []; try { SEEDS = JSON.parse(readFileSync(new URL('./rumores-semilla.json', import.meta.url), 'utf8')); } catch {}

export function pickNews(doc, { teams = [], limit = 20, rumores = false } = {}) {
  const n = Math.min(50, Math.max(1, limit));
  const byTeam = (doc?.items || []).filter(i => !teams.length || i.teams.some(t => teams.includes(t)));
  if (!rumores) return byTeam.slice(0, n);
  const strong = byTeam.filter(i => i.rumor || isRumor(i.title)), got = new Set(strong.map(i => i.link));
  const out = [...strong];
  for (const i of byTeam) if (out.length < Math.min(n, 8) && !got.has(i.link) && isWeak(i.title)) { out.push(i); got.add(i.link); } // relleno con la capa amplia
  // Si aun así hay pocos, se añaden rumores destacados guardados en el repositorio (sin fecha: pueden no ser de hoy)
  if (!teams.length) for (const sd of SEEDS) if (out.length < Math.min(n, 5) && !got.has(sd.link)) out.push({ ...sd, seed: true });
  return out.slice(0, n);
}
