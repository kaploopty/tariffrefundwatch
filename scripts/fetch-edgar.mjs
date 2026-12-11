// SEC EDGAR full-text search: filings from the last 3 days that mention IEEPA refunds, matched to tracked
// companies by CIK. Records the filing only (date, form, link). No amounts are read and nothing is summarised.
import { makeHttp } from './lib/http.mjs';
import { openStore, addChange, loadState, saveState, markSeen } from './lib/store.mjs';
import { todayET, addDays, isIsoDate, must, slug } from './lib/util.mjs';
import { cli, isMain } from './lib/cli.mjs';

export const SEARCH = 'https://efts.sec.gov/LATEST/search-index';
export const FORMS = ['10-K', '10-Q', '8-K', '20-F', '6-K'];
export const NOTE = 'Mentions IEEPA refunds (found by full-text search; not summarised).';
const MAX_PAGES = 3;
const PAGE = 100;

/** one search hit -> { adsh, ciks:[number], form, root, date, fileType, url } or null when a field is missing */
export function readHit(h) {
  const s = h && h._source;
  const m = /^(\d{10}-\d{2}-\d{6}):(.+)$/.exec(String((h && h._id) || ''));
  if (!s || !m || !isIsoDate(s.file_date) || !Array.isArray(s.ciks) || !s.ciks.length) return null;
  const form = String(s.form || s.file_type || '').trim();
  const root = String((Array.isArray(s.root_forms) ? s.root_forms[0] : s.root_forms) || form).trim().toUpperCase();
  const ciks = s.ciks.map((c) => parseInt(c, 10)).filter((n) => Number.isInteger(n) && n > 0);
  if (!form || !ciks.length || !/^[\w.\-]+$/.test(m[2])) return null;
  return { adsh: m[1], file: m[2], ciks, form, root, date: s.file_date, fileType: String(s.file_type || ''), urlFor: (cik) => `https://www.sec.gov/Archives/edgar/data/${cik}/${m[1].replace(/-/g, '')}/${m[2]}` };
}

export async function run({ fetch, dataDir, now = new Date(), log = () => {}, sleep } = {}) {
  const http = makeHttp({ fetch, sleep, log, spacingMs: 1500 });
  const store = openStore(dataDir);
  const state = loadState(store.dir);
  const co = store.get('companies');
  const changes = store.get('changes');
  const before = changes.length;
  const today = todayET(now);
  const byCik = new Map(co.companies.filter((c) => parseInt(c.cik, 10) > 0).map((c) => [parseInt(c.cik, 10), c]));

  const hits = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = `${SEARCH}?q=${encodeURIComponent('"IEEPA" refund')}&dateRange=custom&startdt=${addDays(today, -3)}&enddt=${today}&forms=${encodeURIComponent(FORMS.join(','))}${page ? `&from=${page * PAGE}` : ''}`;
    const res = await http.json(url);
    must(res && res.hits && Array.isArray(res.hits.hits), 'EDGAR full-text search: no hits list in the response');
    hits.push(...res.hits.hits);
    const total = typeof res.hits.total === 'object' ? res.hits.total.value : res.hits.total;
    if (res.hits.hits.length < PAGE || !(total > (page + 1) * PAGE)) break;
  }

  // one record per filing and company; prefer the main document over an exhibit
  const filings = new Map();
  let unreadable = 0;
  for (const raw of hits) {
    const h = readHit(raw);
    if (!h) { unreadable++; continue; }
    if (!FORMS.includes(h.root)) continue;
    for (const cik of h.ciks) {
      if (!byCik.has(cik)) continue;
      const key = `${h.adsh}:${cik}`;
      const old = filings.get(key);
      if (!old || (h.fileType === h.form && old.h.fileType !== old.h.form)) filings.set(key, { h, cik });
    }
  }
  must(!(hits.length > 0 && unreadable === hits.length), 'EDGAR full-text search: none of the hits had the expected fields');

  for (const { h, cik } of [...filings.values()].sort((a, b) => (a.h.date < b.h.date ? -1 : 1))) {
    const c = byCik.get(cik);
    const acc = h.adsh.replace(/-/g, '');
    c.secFilings = Array.isArray(c.secFilings) ? c.secFilings : [];
    if (c.secFilings.some((f) => String(f.url || '').includes(`/${acc}/`))) continue; // this filing is already listed
    const url = h.urlFor(cik);
    c.secFilings.push({ date: h.date, form: h.form, url, note: NOTE });
    c.secFilings.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)); // newest first
    if (!c.updated || h.date > c.updated) c.updated = h.date;
    let id = `${h.date}-${c.slug}-${slug(h.form)}-sec`;
    if (changes.some((x) => x.id === id)) id = `${h.date}-${c.slug}-${slug(h.form)}-sec-${acc.slice(-6)}`;
    addChange(changes, { id, date: h.date, type: 'sec', company: c.slug, title: `${c.name}: ${h.form} filed with the SEC mentions IEEPA refunds`, text: NOTE, sourceUrl: url });
    markSeen(state, 'edgar', h.adsh, 500);
    log(`  new: ${c.name} ${h.form} ${h.date} ${url}`);
  }

  const added = changes.length - before;
  store.save();
  if (added) saveState(store.dir, state);
  log(`[sec] ${hits.length} hits, ${filings.size} for tracked companies, ${added} new, ${http.count()} request(s)`);
  return { added, requests: http.count() };
}

if (isMain(import.meta.url)) cli('sec', run);
