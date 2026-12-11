// CBP Cargo Systems Messaging Service (CSMS) bulletins, from CBP's GovDelivery RSS feed.
// Keeps only messages about IEEPA refunds, CAPE and ACH refunds. One request per run.
import { makeHttp } from './lib/http.mjs';
import { openStore, addChange } from './lib/store.mjs';
import { etDate, etStamp, htmlToText, xmlBlocks, xmlTag, must } from './lib/util.mjs';
import { cli, isMain } from './lib/cli.mjs';

export const FEED = 'https://content.govdelivery.com/accounts/USDHSCBP/widgets/USDHSCBP_WIDGET_2.rss';

/** does this message belong on the site? (subject and body are CBP's text) */
export function isRelevant(subject, body) {
  const all = `${subject}\n${body}`;
  return /\bIEEPA\b|International Emergency Economic Powers/i.test(all)
    || /\bCAPE\b/.test(all) || /Consolidated Administration and Processing of Entries/i.test(all)
    || /Section 122\b/i.test(all)
    || /\brefunds?\b/i.test(subject)
    || /\bACH\b[^.]{0,80}\brefunds?\b|\brefunds?\b[^.]{0,80}\bACH\b|electronic refunds?/i.test(all)
    || /Form 4811\b/i.test(all);
}

/** topic links, by the same keyword rules the seeded records follow; only pages that exist */
export function topicsFor(subject, body) {
  const all = `${subject}\n${body}`;
  const cape = /\bCAPE\b/.test(all) || /Consolidated Administration and Processing of Entries/i.test(all);
  const t = [];
  if (cape) t.push({ href: '/cape/', label: 'CAPE' });
  if (cape && /\bPhase (1|One|I)\b/.test(all)) t.push({ href: '/cape/phase-1/', label: 'CAPE Phase 1' });
  if (cape && (/\bPhase (2|Two|II)\b/.test(all) || /flagged for reconciliation/i.test(all))) t.push({ href: '/cape/phase-2/', label: 'CAPE Phase 2' });
  if (/\bACH\b|electronic refunds?|Form 4811\b/i.test(all)) t.push({ href: '/ach-holds/', label: 'ACH refunds' });
  if (/\binterest\b/i.test(all)) t.push({ href: '/interest/', label: 'Interest' });
  if (/\b(re)?liquidat/i.test(all)) t.push({ href: '/glossary/#liquidation', label: 'Liquidation' });
  if (/\bprotests?\b/i.test(all)) t.push({ href: '/glossary/#protest', label: 'Protest' });
  if (/Section 122\b/i.test(all)) t.push({ href: '/tariff/section-122/', label: 'Section 122' });
  if (!t.length || (!cape && /\bIEEPA\b|International Emergency Economic Powers/i.test(all))) t.push({ href: '/status/', label: 'Status' });
  return t;
}

/** CBP's message text from the feed item's HTML: everything after the bulletin's own <h2> heading */
export function bodyFromDescription(html, subject) {
  let h = String(html ?? '');
  const h2 = /<\/h2\s*>/i.exec(h);
  if (h2) h = h.slice(h2.index + h2[0].length);
  let text = htmlToText(h);
  // without an <h2> the masthead and the heading are still in the text: drop them
  const paras = text.split('\n\n').filter((p) => !/^Cargo Systems Messaging Service$/i.test(p) && !/^CSMS\s*#\s*\d+\s*[-–]/.test(p) && p !== subject);
  return paras.join('\n\n').trim();
}

/** RSS text -> [{number, subject, date, sent, url, body}] ; throws when the feed is not what we expect */
export function parseFeed(xml) {
  must(typeof xml === 'string' && /<rss\b/i.test(xml) && /<channel\b/i.test(xml), 'CSMS feed: response is not an RSS document');
  const items = xmlBlocks(xml, 'item');
  must(items.length > 0, 'CSMS feed: no items in the feed');
  const out = [];
  for (const it of items) {
    const title = xmlTag(it, 'title').replace(/\s+/g, ' ').trim();
    const m = /^CSMS\s*#\s*(\d{6,10})\s*[-–—:]\s*(.+)$/.exec(title);
    const guid = xmlTag(it, 'guid').trim();
    const number = m ? m[1] : /^\d{6,10}$/.test(guid) ? guid : null;
    const subject = m ? m[2].trim() : title;
    const url = xmlTag(it, 'link').trim();
    const pub = new Date(xmlTag(it, 'pubDate'));
    const date = etDate(pub);
    if (!number || !subject || !date || !/^https:\/\/content\.govdelivery\.com\//.test(url)) continue; // not a CSMS bulletin we can cite
    out.push({ number, subject, date, sent: etStamp(pub), url, body: bodyFromDescription(xmlTag(it, 'description'), subject) });
  }
  must(out.length > 0, `CSMS feed: ${items.length} items but none had a CSMS number, date and link`);
  return out;
}

export async function run({ fetch, dataDir, now = new Date(), log = () => {}, sleep } = {}) {
  const http = makeHttp({ fetch, sleep, log });
  const store = openStore(dataDir);
  const csms = store.get('csms');
  const changes = store.get('changes');

  const items = parseFeed(await http.text(FEED));
  const known = new Map(csms.map((c) => [String(c.number), c]));
  let added = 0, upgraded = 0;
  for (const it of items.sort((a, b) => (a.date === b.date ? a.number - b.number : a.date < b.date ? -1 : 1))) {
    const have = known.get(it.number);
    if (have) {
      if (have.bodyIsSummary && it.body.length >= 80) { have.body = it.body; have.bodyIsSummary = false; upgraded++; }
      continue;
    }
    if (!isRelevant(it.subject, it.body)) continue;
    if (!it.body) { log(`  CSMS #${it.number} matches but has no text in the feed yet; will retry next run`); continue; }
    const rec = { number: it.number, subject: it.subject, date: it.date, sent: it.sent, url: it.url, topics: topicsFor(it.subject, it.body), body: it.body, bodyIsSummary: false };
    csms.push(rec);
    known.set(it.number, rec);
    addChange(changes, { id: `${it.date}-csms-${it.number}`, date: it.date, type: 'csms', title: `CSMS #${it.number}: ${it.subject}`, text: it.body, sourceUrl: it.url, csms: it.number });
    added++;
    log(`  new: CSMS #${it.number} ${it.subject}`);
  }
  csms.sort((a, b) => (a.date === b.date ? Number(a.number) - Number(b.number) : a.date < b.date ? -1 : 1)); // oldest first
  store.save();
  log(`[csms] ${items.length} items in feed, ${added} new, ${upgraded} summaries replaced with CBP's text, ${http.count()} request(s)`);
  return { added, upgraded, requests: http.count() };
}

if (isMain(import.meta.url)) cli('csms', run);
