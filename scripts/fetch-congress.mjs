// Congress.gov API v3: latest action on each bill in data/bills.json, and newly introduced
// tariff refund / rebate bills. Needs CONGRESS_API_KEY; without it the script does nothing and exits 0.
import { makeHttp } from './lib/http.mjs';
import { openStore, addChange } from './lib/store.mjs';
import { clip, todayET, addDays, isIsoDate, must, slug } from './lib/util.mjs';
import { cli, isMain } from './lib/cli.mjs';

export const API = 'https://api.congress.gov/v3';
export const CONGRESS = 119;
export const NEW_BILL = /tariff (refund|rebate)/i;
const TYPES = { 'house-bill': 'hr', 'senate-bill': 's', 'house-joint-resolution': 'hjres', 'senate-joint-resolution': 'sjres', 'house-concurrent-resolution': 'hconres', 'senate-concurrent-resolution': 'sconres', 'house-resolution': 'hres', 'senate-resolution': 'sres' };
const LABEL = { hr: 'H.R.', s: 'S.', hjres: 'H.J.Res.', sjres: 'S.J.Res.', hconres: 'H.Con.Res.', sconres: 'S.Con.Res.', hres: 'H.Res.', sres: 'S.Res.' };
const SLUG = Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [v, k]));

/** congress.gov bill URL -> { congress, type, number } or null */
export function billRef(url) {
  const m = /congress\.gov\/bill\/(\d+)(?:st|nd|rd|th)-congress\/([a-z-]+)\/(\d+)/.exec(String(url ?? ''));
  return m && TYPES[m[2]] ? { congress: Number(m[1]), type: TYPES[m[2]], number: Number(m[3]) } : null;
}
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

export async function run({ fetch, dataDir, now = new Date(), log = () => {}, sleep, apiKey = process.env.CONGRESS_API_KEY } = {}) {
  if (!apiKey) { log('[congress] CONGRESS_API_KEY is not set: skipped'); return { added: 0, requests: 0, note: 'skipped: no API key' }; }
  // the key travels in a header, so it never appears in a logged URL
  const http = makeHttp({ fetch, sleep, log, headers: { 'X-Api-Key': apiKey } });
  const store = openStore(dataDir);
  const bills = store.get('bills');
  const changes = store.get('changes');
  const tracks = store.get('tracks');
  const before = changes.length;
  const touch = (date) => { const t = tracks.find((x) => x.id === 'legislation'); if (t && isIsoDate(date) && (!t.lastChanged || date > t.lastChanged)) t.lastChanged = date; };

  for (const b of bills) {
    const ref = billRef(b.url);
    if (!ref) { log(`  ${b.number}: URL is not a congress.gov bill link; skipped`); continue; }
    const res = await http.json(`${API}/bill/${ref.congress}/${ref.type}/${ref.number}?format=json`);
    must(res && res.bill && Number(res.bill.number) === ref.number, `Congress.gov ${b.number}: unexpected response`);
    const la = res.bill.latestAction;
    if (!la || !clean(la.text) || !isIsoDate(la.actionDate)) continue; // nothing recorded yet
    const text = clean(la.text);
    if (b.latestAction === text && b.latestActionDate === la.actionDate) continue;
    if (b.latestActionDate && la.actionDate < b.latestActionDate) continue; // never step backwards
    // The seeded records word the first referral by hand. Replacing that wording with Congress.gov's, on the
    // same or an earlier date, is not news; an action on a later date is.
    const isNews = la.actionDate > (b.latestActionDate || b.introduced || '') || (la.actionDate === b.latestActionDate && b.latestActionSource === 'congress.gov');
    b.latestAction = text;
    b.latestActionDate = la.actionDate;
    b.latestActionSource = 'congress.gov';
    if (!isNews) continue;
    addChange(changes, {
      id: `${la.actionDate}-${slug(b.number)}-${slug(text, 30)}`, date: la.actionDate, type: 'congress',
      title: `${b.number} (${b.title}): ${clip(text, 110)}`, text, sourceUrl: `${b.url}/all-actions#${la.actionDate}-${slug(text, 30)}`,
    });
    touch(la.actionDate);
    log(`  ${b.number}: ${la.actionDate} ${clip(text, 80)}`);
  }

  // newly introduced bills: one request, bills updated in the last 3 days
  const from = `${addDays(todayET(now), -3)}T00:00:00Z`;
  const list = await http.json(`${API}/bill/${CONGRESS}?format=json&limit=250&fromDateTime=${encodeURIComponent(from)}`);
  must(list && Array.isArray(list.bills), 'Congress.gov bill list: unexpected response');
  const have = new Set(bills.map((b) => { const r = billRef(b.url); return r ? `${r.type}${r.number}` : ''; }));
  for (const x of list.bills) {
    const type = String(x.type || '').toLowerCase();
    const number = Number(x.number);
    if (Number(x.congress) !== CONGRESS || !LABEL[type] || !Number.isInteger(number) || !NEW_BILL.test(x.title || '') || have.has(`${type}${number}`)) continue;
    const detail = await http.json(`${API}/bill/${CONGRESS}/${type}/${number}?format=json`);
    must(detail && detail.bill && Number(detail.bill.number) === number, `Congress.gov ${type} ${number}: unexpected response`);
    const la = detail.bill.latestAction || x.latestAction || {};
    const introduced = isIsoDate(detail.bill.introducedDate) ? detail.bill.introducedDate : null;
    const rec = {
      number: `${LABEL[type]} ${number}`, title: clean(detail.bill.title || x.title),
      url: `https://www.congress.gov/bill/${CONGRESS}th-congress/${SLUG[type]}/${number}`, what: '',
      introduced, latestAction: clean(la.text) || 'Introduced', latestActionDate: isIsoDate(la.actionDate) ? la.actionDate : null, latestActionSource: 'congress.gov',
    };
    bills.push(rec);
    have.add(`${type}${number}`);
    const date = rec.latestActionDate || introduced || todayET(now);
    addChange(changes, { id: `${date}-${slug(rec.number)}-new-bill`, date, type: 'congress', title: `${rec.number}: ${rec.title}`, text: `${introduced ? `Introduced ${introduced}. ` : ''}Latest action: ${rec.latestAction}`, sourceUrl: rec.url });
    touch(date);
    log(`  new bill (its "what" line is empty until someone writes it): ${rec.number} ${rec.title}`);
  }

  const added = changes.length - before;
  store.save();
  log(`[congress] ${bills.length} bills, ${added} new record(s), ${http.count()} request(s)`);
  return { added, requests: http.count() };
}

if (isMain(import.meta.url)) cli('congress', run);
