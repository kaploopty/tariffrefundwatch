// Federal Register (API v1, no key): new CBP / Treasury / Presidential documents about IEEPA refunds or CAPE,
// and CBP's quarterly interest-rate notice, whose rates go into data/rates.json. About 3 requests per run.
import { makeHttp } from './lib/http.mjs';
import { openStore, addChange, loadState, saveState, markSeen, wasSeen } from './lib/store.mjs';
import { todayET, addDays, isIsoDate, longDate, must, slug, etDate } from './lib/util.mjs';
import { cli, isMain } from './lib/cli.mjs';

export const API = 'https://www.federalregister.gov/api/v1';
export const RATES_TITLE = /Quarterly (IRS|Internal Revenue Service) Interest Rates Used in Calculating Interest on Overdue Accounts and Refunds/i;
const IEEPA = /\bIEEPA\b|International Emergency Economic Powers/i;
const REFUND = /\brefund|\bCAPE\b|Consolidated Administration and Processing of Entries/i;
const AGENCY = /customs-and-border-protection|treasury-department|homeland-security-department|executive-office-of-the-president|trade-representative/;

const q = (params) => params.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
const textOf = (d) => [d.title, d.abstract, d.excerpts].filter((x) => typeof x === 'string').join(' ').replace(/<[^>]+>/g, '');
const agencySlugs = (d) => (Array.isArray(d.agencies) ? d.agencies : []).map((a) => (a && (a.slug || slug(a.name || a.raw_name))) || '').join(' ');
const agencyNames = (d) => (Array.isArray(d.agencies) ? d.agencies : []).map((a) => a && (a.name || a.raw_name)).filter(Boolean).join('; ');
const clean = (s) => String(s ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

/** is this an IEEPA-refund document from one of the agencies we follow? */
export function isRelevant(d) {
  const t = textOf(d);
  return IEEPA.test(t) && REFUND.test(t) && (AGENCY.test(agencySlugs(d)) || d.type === 'Presidential Document');
}

const QUARTERS = { '01-01': '03-31', '04-01': '06-30', '07-01': '09-30', '10-01': '12-31' };
const PCT = /(\d{1,2}(?:\.\d{1,2})?) percent/g;
/**
 * Reads the quarter and the three rates from the notice's abstract. Returns null unless every part is
 * found once, unambiguously, and the rates have the relationship the statute fixes
 * (non-corporate overpayment = underpayment; corporate overpayment = one point lower).
 */
export function parseRates(abstract) {
  const t = clean(abstract);
  const qm = [...t.matchAll(/calendar quarter beginning ([A-Z][a-z]+ \d{1,2}, \d{4})/g)].map((m) => longDate(m[1]));
  if (!qm.length || new Set(qm).size !== 1 || !qm[0] || !QUARTERS[qm[0].slice(5)]) return null;
  const from = qm[0];
  let under = null, corp = null, non = null;
  for (const sentence of t.split(/(?<=\.)\s+/)) {
    if (!/percent/.test(sentence)) continue;
    // cut the sentence into the part about underpayments and the part about overpayments
    const marks = [...sentence.matchAll(/\b(underpayments?|overpayments?)\b/gi)].map((m) => ({ kind: m[1].toLowerCase().startsWith('under') ? 'under' : 'over', at: m.index }));
    for (let i = 0; i < marks.length; i++) {
      const seg = sentence.slice(marks[i].at, i + 1 < marks.length ? marks[i + 1].at : undefined);
      const nums = [...seg.matchAll(PCT)].map((m) => Number(m[1]));
      if (!nums.length) continue;
      if (marks[i].kind === 'under') {
        if (new Set(nums).size !== 1 || (under !== null && under !== nums[0])) return null;
        under = nums[0];
      } else {
        const n = /(\d{1,2}(?:\.\d{1,2})?) percent for non-corporations/.exec(seg);
        const c = /(\d{1,2}(?:\.\d{1,2})?) percent for (?!non-)corporations/.exec(seg);
        const both = /(\d{1,2}(?:\.\d{1,2})?) percent for both corporations and non-corporations/.exec(seg);
        const nv = both ? Number(both[1]) : n ? Number(n[1]) : null;
        const cv = both ? Number(both[1]) : c ? Number(c[1]) : null;
        if (nv === null || cv === null || (non !== null && non !== nv) || (corp !== null && corp !== cv)) return null;
        non = nv; corp = cv;
      }
    }
  }
  if (under === null || corp === null || non === null) return null;
  const ok = (x) => x > 0 && x <= 20;
  if (!ok(under) || !ok(corp) || !ok(non) || non !== under || corp !== non - 1) return null;
  return { from, to: `${from.slice(0, 4)}-${QUARTERS[from.slice(5)]}`, overpaymentCorpPct: corp, overpaymentNonCorpPct: non, underpaymentPct: under };
}

function checkList(res, what) {
  must(res && typeof res === 'object' && typeof res.count === 'number', `Federal Register ${what}: unexpected response`);
  if (res.count === 0) return [];
  must(Array.isArray(res.results), `Federal Register ${what}: count ${res.count} but no results list`);
  return res.results.filter((d) => d && d.document_number && d.title && /^https:\/\/www\.federalregister\.gov\//.test(d.html_url || ''));
}

export async function run({ fetch, dataDir, now = new Date(), log = () => {}, sleep } = {}) {
  const http = makeHttp({ fetch, sleep, log });
  const store = openStore(dataDir);
  const state = loadState(store.dir);
  const changes = store.get('changes');
  const rates = store.get('rates');
  const before = changes.length;
  const today = todayET(now);
  state.fr = state.fr || {};
  const since = addDays(isIsoDate(state.fr.lastPublished) && state.fr.lastPublished <= today ? state.fr.lastPublished : today, -7); // a week of overlap; seen ids stop repeats

  // 1. published documents that mention IEEPA
  const docs = checkList(await http.json(`${API}/documents.json?${q([['conditions[term]', 'IEEPA'], ['conditions[publication_date][gte]', since], ['order', 'newest'], ['per_page', '100']])}`), 'documents (IEEPA)');
  // 2. the quarterly interest-rate notice
  const notices = checkList(await http.json(`${API}/documents.json?${q([['conditions[term]', '"Quarterly IRS Interest Rates"'], ['conditions[agencies][]', 'u-s-customs-and-border-protection'], ['conditions[publication_date][gte]', addDays(since, -30)], ['order', 'newest'], ['per_page', '5']])}`), 'documents (interest rates)');
  // 3. documents on public inspection (filed, to be published in the next days)
  const pi = checkList(await http.json(`${API}/public-inspection-documents/current.json`), 'public inspection');

  let newest = state.fr.lastPublished || '';
  for (const d of notices.filter((x) => RATES_TITLE.test(x.title) && isIsoDate(x.publication_date)).reverse()) {
    newest = d.publication_date > newest ? d.publication_date : newest;
    if (wasSeen(state, 'fr', d.document_number) || changes.some((c) => c.sourceUrl === d.html_url)) { markSeen(state, 'fr', d.document_number); continue; }
    const r = parseRates(d.abstract);
    if (r && !rates.some((x) => x.from === r.from)) {
      // the citation is not in the search result: read the document's own record (one extra request, four times a year)
      const full = await http.json(`${API}/documents/${encodeURIComponent(d.document_number)}.json`);
      must(full && full.document_number === d.document_number, `Federal Register document ${d.document_number}: unexpected response`);
      const citation = typeof full.citation === 'string' && full.citation ? full.citation : full.volume && full.start_page ? `${full.volume} FR ${full.start_page}` : `FR Doc. ${d.document_number}`;
      rates.push({ from: r.from, to: r.to, overpaymentCorpPct: r.overpaymentCorpPct, overpaymentNonCorpPct: r.overpaymentNonCorpPct, published: d.publication_date, url: d.html_url, citation, underpaymentPct: r.underpaymentPct });
      rates.sort((a, b) => (a.from < b.from ? -1 : 1));
      addChange(changes, {
        id: `${d.publication_date}-interest-rates-${r.from}`, date: d.publication_date, type: 'fr', topic: 'interest',
        title: `Customs interest rates published for the quarter starting ${r.from}`,
        text: `Overpayments: ${r.overpaymentCorpPct}% for corporations, ${r.overpaymentNonCorpPct}% for non-corporations. Underpayments: ${r.underpaymentPct}%. ${citation}.`, sourceUrl: d.html_url,
      });
      log(`  new rates: quarter from ${r.from}: ${r.overpaymentCorpPct}% / ${r.overpaymentNonCorpPct}% / ${r.underpaymentPct}%`);
    } else if (!r) {
      log(`::warning::interest-rate notice ${d.document_number}: rates not read with certainty; change record only, data/rates.json unchanged`);
      addChange(changes, { id: `${d.publication_date}-fr-${slug(d.document_number)}`, date: d.publication_date, type: 'fr', topic: 'interest', title: clean(d.title), text: clean(d.abstract), sourceUrl: d.html_url });
    }
    markSeen(state, 'fr', d.document_number);
  }

  for (const d of docs.filter((x) => isIsoDate(x.publication_date)).reverse()) {
    newest = d.publication_date > newest ? d.publication_date : newest;
    if (wasSeen(state, 'fr', d.document_number) || RATES_TITLE.test(d.title) || !isRelevant(d)) continue;
    addChange(changes, { id: `${d.publication_date}-fr-${slug(d.document_number)}`, date: d.publication_date, type: 'fr', title: clean(d.title), text: clean(d.abstract) || `${d.type || 'Document'}. ${agencyNames(d)}.`, sourceUrl: d.html_url });
    markSeen(state, 'fr', d.document_number);
    log(`  new: ${d.publication_date} ${d.document_number} ${clean(d.title)}`);
  }

  for (const d of pi) {
    // public-inspection records carry no abstract: the title has to name the subject
    if (wasSeen(state, 'fr', d.document_number) || RATES_TITLE.test(d.title) || !(IEEPA.test(d.title) || /Consolidated Administration and Processing of Entries/i.test(d.title)) || !REFUND.test(d.title)) continue;
    const filed = etDate(d.filed_at) || today;
    const pub = isIsoDate(d.publication_date) ? d.publication_date : null;
    addChange(changes, {
      id: `${filed}-fr-${slug(d.document_number)}`, date: filed, type: 'fr', title: clean(d.title),
      text: `${d.type || 'Document'} filed for public inspection${pub ? `; scheduled for publication in the Federal Register on ${pub}` : ''}. ${agencyNames(d)}.`.replace(/\. \.$/, '.'), sourceUrl: d.html_url,
    });
    markSeen(state, 'fr', d.document_number);
    log(`  new (public inspection): ${d.document_number} ${clean(d.title)}`);
  }

  if (newest && newest <= today) state.fr.lastPublished = newest;
  const added = changes.length - before;
  store.save();
  saveState(store.dir, state);
  log(`[fr] ${docs.length} + ${notices.length} + ${pi.length} documents read, ${added} new, ${http.count()} request(s)`);
  return { added, requests: http.count() };
}

if (isMain(import.meta.url)) cli('fr', run);
