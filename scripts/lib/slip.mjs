// U.S. Court of International Trade slip opinions page (one page per year, newest first).
import { htmlToText, usDate, must } from './util.mjs';

export const slipUrl = (year) => `https://www.cit.uscourts.gov/content/slip-opinions-${year}`;

/** HTML -> [{ number:'26-123', caption, note, date (ISO or null), courtNo, judge, url }] ; throws if the table is missing */
export function parseSlipOpinions(html, pageUrl) {
  must(typeof html === 'string' && /<table\b/i.test(html), 'CIT slip opinions: no table on the page');
  const rows = [];
  for (const tr of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...tr[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
    if (cells.length < 5) continue;
    const number = htmlToText(cells[0]).replace(/\s+/g, ' ').trim();
    if (!/^\d{2}-\d{1,3}$/.test(number)) continue;
    const href = /href\s*=\s*["']([^"']+\.pdf)["']/i.exec(cells[0]);
    let url = null;
    if (href) { try { url = new URL(href[1], pageUrl).href; } catch { /* leave null */ } }
    const lines = htmlToText(cells[1]).split('\n').map((s) => s.trim()).filter(Boolean);
    rows.push({
      number, caption: lines[0] || '', note: lines.slice(1).join(' '),
      date: usDate(htmlToText(cells[2])), courtNo: htmlToText(cells[3]).replace(/\s+/g, ' ').trim(),
      judge: htmlToText(cells[4]).replace(/\s+/g, ' ').trim(), url,
    });
  }
  must(rows.length > 0, 'CIT slip opinions: the table has no opinion rows');
  return rows;
}

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** '1:26-cv-01088' -> '26-01088' (the form the court prints) */
export const citNo = (docketNumber) => { const m = /(\d{2})-cv-(\d{5})/.exec(String(docketNumber ?? '')); return m ? `${m[1]}-${m[2]}` : null; };

/** the tracked CIT case an opinion belongs to: same court number, or the same caption */
export function matchCase(op, cases) {
  return cases.find((c) => {
    if (!/International Trade/i.test(c.court || '')) return false;
    const no = citNo(c.docketNumber);
    if (no && new RegExp(`(^|[^\\d-])${no}($|[^\\d])`).test(op.courtNo)) return true;
    return [c.crumb, c.short].filter(Boolean).some((n) => norm(n) === norm(op.caption));
  }) || null;
}
