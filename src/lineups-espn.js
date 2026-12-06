// Fuente gratuita y sin clave: la API pública (no documentada) de ESPN para LaLiga. Se adapta al mismo formato que API-Football
// para reutilizar syncLineups: '/fixtures' (partidos de un día) y '/fixtures/lineups' (titulares de un partido).
const BASE = 'https://site.api.espn.com/apis/site/v2/sports/soccer/esp.1';

const side = c => ({ id: String(c?.team?.id ?? ''), name: c?.team?.displayName || c?.team?.shortDisplayName || c?.team?.name || '' });

export function parseScoreboard(j) {
  return (j?.events || []).map(ev => {
    const cs = ev.competitions?.[0]?.competitors || [];
    const h = cs.find(c => c.homeAway === 'home'), a = cs.find(c => c.homeAway === 'away');
    return h && a ? { fixture: { id: ev.id }, teams: { home: side(h), away: side(a) } } : null;
  }).filter(Boolean);
}

// Solo devuelve los equipos con 11 titulares marcados: si ESPN aún no ha publicado el once, no devuelve nada
export function parseSummary(j) {
  const list = j?.rosters || j?.lineups || [];
  return list.map(r => {
    const starters = (r.roster || r.players || []).filter(x => x.starter === true || x.starter === 1);
    return { team: side(r), startXI: starters.map(x => ({ player: { id: x.athlete?.id ?? x.id, name: x.athlete?.displayName || x.athlete?.fullName || x.displayName || '' } })) };
  }).filter(x => x.startXI.length === 11);
}

export function espnCall(fetcher = fetch) {
  const get = async url => {
    const r = await fetcher(url, { headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0 (Fivesy)' }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`ESPN respondió ${r.status}`);
    return r.json();
  };
  return async (endpoint, params = {}) => {
    if (endpoint === '/fixtures') return parseScoreboard(await get(`${BASE}/scoreboard?dates=${String(params.date).replace(/-/g, '')}`));
    if (endpoint === '/fixtures/lineups') return parseSummary(await get(`${BASE}/summary?event=${encodeURIComponent(params.fixture)}`));
    throw new Error('Endpoint no soportado: ' + endpoint);
  };
}
