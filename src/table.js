// Clasificación calculada con los resultados.
// matches: [{ home, away, gh, ga, date }] con resultado. Criterio de desempate simplificado:
// puntos, diferencia de goles y goles a favor (LaLiga usa antes el resultado entre los empatados).
export function standings(teamIds, matches) {
  const rows = Object.fromEntries(
    teamIds.map(id => [id, { team: id, pj: 0, g: 0, e: 0, p: 0, gf: 0, gc: 0, pts: 0, form: [] }])
  );
  const played = matches
    .filter(m => Number.isInteger(m.gh) && Number.isInteger(m.ga) && rows[m.home] && rows[m.away])
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  for (const m of played) {
    const h = rows[m.home];
    const a = rows[m.away];
    h.pj++; a.pj++;
    h.gf += m.gh; h.gc += m.ga;
    a.gf += m.ga; a.gc += m.gh;
    if (m.gh > m.ga) { h.g++; h.pts += 3; a.p++; h.form.push('G'); a.form.push('P'); }
    else if (m.gh < m.ga) { a.g++; a.pts += 3; h.p++; h.form.push('P'); a.form.push('G'); }
    else { h.e++; a.e++; h.pts++; a.pts++; h.form.push('E'); a.form.push('E'); }
  }
  const list = Object.values(rows).map(r => ({ ...r, dg: r.gf - r.gc, form: r.form.slice(-5) }));
  list.sort((x, y) => y.pts - x.pts || y.dg - x.dg || y.gf - x.gf || x.team.localeCompare(y.team));
  list.forEach((r, i) => { r.pos = i + 1; });
  return list;
}
