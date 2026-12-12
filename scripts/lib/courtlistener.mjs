// CourtListener REST API v4 client with the free-tier budget built in.
// Free limits: 5 requests a minute, 50 an hour, 125 a day. We stay under all three:
// requests are spaced 15 s apart and counted in data/state.json per US Eastern day.
import { makeHttp, HttpError } from './http.mjs';
import { dayCounter } from './store.mjs';
import { must, isIsoDate } from './util.mjs';

export const API = 'https://www.courtlistener.com/api/rest/v4';
export const SITE = 'https://www.courtlistener.com';
export const STORAGE = 'https://storage.courtlistener.com/';
export const DAY_LIMIT = 118;  // of 125: leaves room for retries
export const HOUR_LIMIT = 46;  // of 50
export const SPACING_MS = 15000;

export class BudgetError extends Error {}

/** docket id from a CourtListener docket URL, or null */
export const docketIdFromUrl = (url) => { const m = /^https:\/\/www\.courtlistener\.com\/docket\/(\d+)\//.exec(String(url ?? '')); return m ? Number(m[1]) : null; };

/**
 * makeClient({ fetch, sleep, log, state, now, token }) -> { get(pathAndQuery), left(), count() }
 * Every network attempt is checked against, and added to, the counters in `state`.
 */
export function makeClient({ fetch, sleep, log = () => {}, state, now = () => new Date(), token = process.env.COURTLISTENER_TOKEN, spacingMs = SPACING_MS }) {
  must(token, 'COURTLISTENER_TOKEN is not set (add it as a repository secret)');
  const nowFn = typeof now === 'function' ? now : () => now;
  const counter = () => {
    const c = dayCounter(state, 'courtlistener', nowFn());
    const t = nowFn().getTime();
    c.recent = (c.recent || []).filter((x) => t - x < 3600000 && x <= t);
    return c;
  };
  const left = () => { const c = counter(); return Math.max(0, Math.min(DAY_LIMIT - c.count, HOUR_LIMIT - c.recent.length)); };
  const http = makeHttp({
    fetch, sleep, log, spacingMs, retries: 1,
    headers: { Authorization: `Token ${token}` },
    beforeRequest: () => {
      const c = counter();
      if (left() <= 0) throw new BudgetError(`CourtListener budget used up (${c.count} requests today, ${c.recent.length} in the last hour)`);
      c.count++;
      c.recent.push(nowFn().getTime());
    },
  });
  return { state, get: (pathAndQuery) => http.json(pathAndQuery.startsWith('http') ? pathAndQuery : API + pathAndQuery), left, count: http.count, used: () => counter().count };
}

const mainDoc = (docs) => (Array.isArray(docs) ? docs : []).find((d) => d && (d.document_type === 1 || d.document_type === 'PACER Document' || d.attachment_number == null)) || null;
const pdfOf = (d) => (d && d.is_available === true && typeof d.filepath_local === 'string' && /^recap\/[\w./-]+\.pdf$/i.test(d.filepath_local) ? STORAGE + d.filepath_local : null);
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/**
 * Latest docket entries for one docket, newest first, in one request:
 * [{ id, date, number, text, pdfUrl, url }]. `text` is the court's own entry text.
 * `docketUrl` is the public docket page, used for entries without a free PDF.
 */
export async function latestEntries(client, docketId, docketUrl) {
  let raw;
  try {
    if (client.state.courtlistener.viaSearch) throw new HttpError(403, 'docket-entries (remembered)');
    raw = await client.get(`/docket-entries/?docket=${docketId}&order_by=-date_filed&omit=recap_documents__plain_text`);
    must(raw && Array.isArray(raw.results), `CourtListener docket-entries for ${docketId}: no results list in the response`);
    raw = raw.results.map((e) => {
      const doc = mainDoc(e.recap_documents);
      return { id: e.id, date: e.date_filed, number: e.entry_number, text: clean(e.description) || clean(doc && doc.description), pdfUrl: pdfOf(doc) };
    });
  } catch (e) {
    // Some accounts are not allowed to read docket-entries directly. The search API returns the same filings.
    if (!(e instanceof HttpError) || (e.status !== 401 && e.status !== 403)) throw e;
    client.state.courtlistener.viaSearch = true; // remembered in state so later runs do not spend a request finding this out again
    const s = await client.get(`/search/?type=rd&q=${encodeURIComponent(`docket_id:${docketId}`)}&order_by=${encodeURIComponent('entry_date_filed desc')}`);
    must(s && Array.isArray(s.results), `CourtListener search for docket ${docketId}: no results list in the response`);
    raw = s.results.filter((d) => d.attachment_number == null).map((d) => ({
      id: d.docket_entry_id, date: d.entry_date_filed, number: d.entry_number ?? d.document_number,
      text: clean(d.description) || clean(d.short_description), pdfUrl: pdfOf(d),
    }));
  }
  const base = String(docketUrl || `${SITE}/docket/${docketId}/`).split(/[?#]/)[0];
  const out = [];
  for (const e of raw) {
    if (e.id == null || !isIsoDate(e.date) || !e.text) continue; // sealed, undated or text-less rows are not shown
    const number = Number.isInteger(Number(e.number)) && e.number !== null && e.number !== '' && Number(e.number) > 0 ? Number(e.number) : null;
    out.push({ id: Number(e.id), date: e.date, number, text: e.text, pdfUrl: e.pdfUrl, url: e.pdfUrl || `${base}#${number != null ? 'entry-' + number : 'minute-entry-' + e.id}` });
  }
  return out.sort((a, b) => (a.date === b.date ? (b.number ?? 0) - (a.number ?? 0) || b.id - a.id : a.date < b.date ? 1 : -1));
}

/**
 * Which fetched entries are new for a stored list?
 * - seenIds: CourtListener entry ids already handled for this docket (from state); null on the first visit.
 * - first visit: only entries filed after the newest stored entry (or the same day with a higher number).
 * - later visits: any entry whose id was not seen before, unless its number is already stored.
 */
export function pickNew(fetched, stored, seenIds) {
  const numbers = new Set(stored.map((e) => e.number).filter((n) => n != null));
  const texts = new Set(stored.map((e) => `${e.date}|${e.text}`));
  const newest = stored.map((e) => e.date).filter(Boolean).sort().pop() || '';
  const maxNo = Math.max(0, ...stored.filter((e) => e.date === newest && e.number != null).map((e) => e.number));
  // first visit: a hand-entered entry without an ECF number on the newest date stands for one fetched entry on
  // that date (its text is worded differently), so that many of the lowest-numbered ones there are not added again
  const handOnNewest = stored.filter((e) => e.date === newest && e.number == null).length;
  const covered = new Set(seenIds ? [] : fetched
    .filter((e) => e.date === newest && e.number != null && e.number > maxNo)
    .sort((a, b) => a.number - b.number).slice(0, handOnNewest).map((e) => e.id));
  return fetched.filter((e) => {
    if (e.number != null && numbers.has(e.number)) return false;
    if (texts.has(`${e.date}|${e.text}`)) return false;
    if (seenIds) return !seenIds.includes(String(e.id));
    if (covered.has(e.id)) return false;
    return e.date > newest || (e.date === newest && e.number != null && e.number > maxNo);
  });
}
