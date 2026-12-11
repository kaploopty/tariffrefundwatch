import test from 'node:test';
import assert from 'node:assert/strict';
import { run, parseRates, isRelevant } from '../scripts/fetch-fr.mjs';
import { tempData, read, snapshot, fakeFetch, fixture, noSleep, NOW, seed } from './helpers.mjs';

const routes = (over = {}) => [
  ['Quarterly', over.rates ?? fixture('fr-rates.json')],
  ['documents.json', over.docs ?? fixture('fr-documents.json')],
  ['public-inspection-documents/current.json', over.pi ?? fixture('fr-pi.json')],
  ['documents/2026-25200.json', over.doc ?? fixture('fr-doc-2026-25200.json')],
];
const opts = (dir, fetch) => ({ fetch, dataDir: dir, now: NOW, sleep: noSleep });
const ABS = JSON.parse(fixture('fr-rates.json')).results[0].abstract;

test('fr: rates are parsed only when certain', () => {
  assert.deepEqual(parseRates(ABS), { from: '2027-01-01', to: '2027-03-31', overpaymentCorpPct: 7, overpaymentNonCorpPct: 8, underpaymentPct: 8 });
  const alt = 'For the calendar quarter beginning April 1, 2026, the interest rates for overpayments will be 5 percent for corporations and 6 percent for non-corporations, and the interest rate for underpayments will be 6 percent for both corporations and non-corporations.';
  assert.deepEqual(parseRates(alt), { from: '2026-04-01', to: '2026-06-30', overpaymentCorpPct: 5, overpaymentNonCorpPct: 6, underpaymentPct: 6 });
  assert.equal(parseRates(ABS.replace('January 1, 2027', 'January 15, 2027')), null, 'not a quarter start');
  assert.equal(parseRates(ABS.replace('7 percent for corporations', '9 percent for corporations')), null, 'corporate rate must be one point lower');
  assert.equal(parseRates(ABS.replace('8 percent for both', '9 percent for both')), null, 'underpayment must equal the non-corporate overpayment rate');
  assert.equal(parseRates(ABS.replace('and 7 percent for corporations', '')), null, 'a missing rate');
  assert.equal(parseRates(ABS.replace('8 percent for both corporations and non-corporations', '8 percent for corporations and 9 percent for non-corporations')), null, 'two underpayment rates');
  assert.equal(parseRates(''), null);
  assert.equal(parseRates(null), null);
});

test('fr: the parser reproduces every seeded quarter from the standard wording', () => {
  const MONTH = { '01': 'January', '04': 'April', '07': 'July', '10': 'October' };
  for (const r of seed('rates')) {
    const abs = `For the calendar quarter beginning ${MONTH[r.from.slice(5, 7)]} 1, ${r.from.slice(0, 4)}, the interest rates for underpayments will be ${r.underpaymentPct} percent for both corporations and non-corporations. The interest rate for overpayments will be ${r.overpaymentNonCorpPct} percent for non-corporations and ${r.overpaymentCorpPct} percent for corporations.`;
    const { from, to, overpaymentCorpPct, overpaymentNonCorpPct, underpaymentPct } = r;
    assert.deepEqual(parseRates(abs), { from, to, overpaymentCorpPct, overpaymentNonCorpPct, underpaymentPct });
  }
});

test('fr: new documents and the quarterly notice are added once; a re-run adds nothing', async () => {
  const dir = tempData();
  const fetch = fakeFetch(routes());
  const nr = read(dir, 'rates').length;
  const out = await run(opts(dir, fetch));
  assert.equal(out.added, 3, 'the rates notice, one CBP notice, one public-inspection document');
  assert.equal(out.requests, 4, 'three list requests plus the notice itself');

  const rates = read(dir, 'rates');
  assert.equal(rates.length, nr + 1);
  assert.deepEqual(rates[rates.length - 1], {
    from: '2027-01-01', to: '2027-03-31', overpaymentCorpPct: 7, overpaymentNonCorpPct: 8, published: '2026-12-11',
    url: 'https://www.federalregister.gov/documents/2026/12/11/2026-25200/quarterly-irs-interest-rates-used-in-calculating-interest-on-overdue-accounts-and-refunds-of-customs',
    citation: '91 FR 77001', underpaymentPct: 8,
  });
  assert.deepEqual(Object.keys(rates[rates.length - 1]), Object.keys(rates[0]), 'same shape and key order as the seeded rows');

  const changes = read(dir, 'changes');
  const rc = changes.find((c) => c.id === '2026-12-11-interest-rates-2027-01-01');
  assert.equal(rc.title, 'Customs interest rates published for the quarter starting 2027-01-01');
  assert.equal(rc.text, 'Overpayments: 7% for corporations, 8% for non-corporations. Underpayments: 8%. 91 FR 77001.');
  assert.equal(rc.topic, 'interest');
  assert.equal(rc.type, 'fr');
  const doc = changes.find((c) => c.id === '2026-12-10-fr-2026-25111');
  assert.equal(doc.title, 'Fixture Notice: Consolidated Administration and Processing of Entries (CAPE) Refund Procedures for IEEPA Duties');
  assert.match(doc.text, /^Fixture abstract/);
  assert.equal(doc.topic, undefined);
  const pi = changes.find((c) => c.id === '2026-12-11-fr-2026-25390');
  assert.equal(pi.sourceUrl, 'https://www.federalregister.gov/public-inspection/2026-25390/fixture-refunds-of-ieepa-duties-disbursement-procedures');
  assert.equal(pi.text, 'Notice filed for public inspection; scheduled for publication in the Federal Register on 2026-12-14. Treasury Department.');
  assert.ok(!changes.some((c) => /2026-25050|2026-25001|2026-25320/.test(c.id)), 'no refund mention, wrong agency and unrelated documents are skipped');
  assert.equal(changes.filter((c) => c.sourceUrl.includes('2026-19292')).length, 1, 'the seeded October notice is not added again');

  const q = fetch.calls.map((c) => decodeURIComponent(c.url));
  assert.match(q[0], /documents\.json\?conditions\[term\]=IEEPA&conditions\[publication_date\]\[gte\]=2026-12-04&order=newest/);
  assert.match(q[1], /conditions\[agencies\]\[\]=u-s-customs-and-border-protection/);

  const snap = snapshot(dir);
  const again = await run(opts(dir, fetch));
  assert.equal(again.added, 0);
  assert.equal(again.requests, 3);
  assert.equal(snapshot(dir), snap);

  // when the public-inspection document is published it is not reported a second time
  const published = JSON.parse(fixture('fr-documents.json'));
  published.results.unshift({ title: 'Fixture: Refunds of IEEPA Duties; Disbursement Procedures', type: 'Notice', abstract: 'IEEPA refund disbursement.', document_number: '2026-25390', html_url: 'https://www.federalregister.gov/documents/2026/12/14/2026-25390/fixture', publication_date: '2026-12-14', agencies: [{ slug: 'treasury-department', name: 'Treasury Department' }] });
  const third = await run({ ...opts(dir, fakeFetch(routes({ docs: published }))), now: new Date('2026-12-14T15:00:00Z') });
  assert.equal(third.added, 0);
});

test('fr: when the rates cannot be read with certainty only the change record is added', async () => {
  const dir = tempData();
  const odd = JSON.parse(fixture('fr-rates.json'));
  odd.results[0].abstract = 'This notice announces new quarterly rates. See the table in the notice.';
  const nr = read(dir, 'rates').length;
  const out = await run(opts(dir, fakeFetch(routes({ rates: odd, docs: { count: 0 }, pi: { count: 0, results: [] } }))));
  assert.equal(out.added, 1);
  assert.equal(read(dir, 'rates').length, nr);
  const ch = read(dir, 'changes').find((c) => c.id === '2026-12-11-fr-2026-25200');
  assert.equal(ch.topic, 'interest');
  assert.equal(ch.text, 'This notice announces new quarterly rates. See the table in the notice.');
});

test('fr: relevance needs IEEPA, a refund word and a followed agency', () => {
  const d = JSON.parse(fixture('fr-documents.json')).results;
  assert.deepEqual(d.map(isRelevant), [true, false, false]);
});

test('fr: malformed responses throw and leave the data untouched', async () => {
  for (const [over, why] of [
    [{ docs: '<html>Rate limited</html>' }, /not JSON/],
    [{ docs: { errors: 'bad' } }, /unexpected response/],
    [{ pi: { status: 503, body: 'x' } }, /HTTP 503/],
    [{ rates: { count: 2 } }, /no results list/],
    [{ doc: { document_number: 'other' } }, /unexpected response/],
  ]) {
    const dir = tempData();
    const snap = snapshot(dir);
    await assert.rejects(run(opts(dir, fakeFetch(routes(over)))), why);
    assert.equal(snapshot(dir), snap);
  }
});
