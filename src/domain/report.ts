// Yazdırılacak aylık rapor (PDF olarak kaydedilir). Kullanıcının yazdığı her metin kaçışlanır: raporda kod çalışmasın.
export const escapeHtml = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export type ReportTable = { title: string; head: string[]; rows: string[][] };

// Her tablonun son sütunu sağa yaslanır (tutar).
export function reportHtml(title: string, subtitle: string, facts: [string, string][], tables: ReportTable[], lang: string) {
  const e = escapeHtml;
  const table = (t: ReportTable) => (t.rows.length === 0 ? '' : `<h2>${e(t.title)}</h2><table><thead><tr>${t.head.map((h) => `<th>${e(h)}</th>`).join('')}</tr></thead><tbody>${t.rows.map((r) => `<tr>${r.map((c) => `<td>${e(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8"><title>${e(title)}</title><style>
body{font:12px/1.45 -apple-system,Segoe UI,Roboto,sans-serif;color:#111827;margin:24px}h1{font-size:22px;margin:0;color:#0f766e}h2{font-size:14px;margin:20px 0 6px}
p{margin:2px 0 14px;color:#6b7280}dl{display:flex;gap:28px;margin:0}dt{color:#6b7280}dd{margin:0;font-size:17px;font-weight:700}
table{width:100%;border-collapse:collapse}th{text-align:left;color:#6b7280;font-weight:600}th,td{padding:5px 6px;border-bottom:1px solid #e5e7eb}th:last-child,td:last-child{text-align:right;white-space:nowrap}tr{break-inside:avoid}
</style></head><body><h1>${e(title)}</h1><p>${e(subtitle)}</p><dl>${facts.map(([k, v]) => `<div><dt>${e(k)}</dt><dd>${e(v)}</dd></div>`).join('')}</dl>${tables.map(table).join('')}</body></html>`;
}
