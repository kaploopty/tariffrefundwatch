import test from 'node:test';
import assert from 'node:assert/strict';
import { run, readHit, NOTE } from '../scripts/fetch-edgar.mjs';
import { tempData, read, snapshot, fakeFetch, fixture, noSleep, NOW } from './helpers.mjs';

const opts = (dir, fetch) => ({ fetch, dataDir: dir, now: NOW, sleep: noSleep });
const target = (dir) => read(dir, 'companies').companies.find((c) => c.slug === 'target');

test('edgar: a hit becomes a link to the filing document; CIKs compare as numbers', () => {
  const h = readHit(JSON.parse(fixture('edgar.json')).hits.hits[1]);
  assert.equal(h.urlFor(27419), 'https://www.sec.gov/Archives/edgar/data/27419/000002741926000095/tgt-20261031.htm');
  assert.deepEqual(h.ciks, [27419]);
  assert.equal(readHit({ _id: 'bad', _source: {} }), null);
  assert.equal(readHit({ _id: '0000027419-26-000095:../../x', _source: { ciks: ['27419'], file_date: '2026-12-10', form: '10-Q' } }), null);
  assert.equal(readHit(null), null);
});

test('edgar: filings of tracked companies are added once, newest first, without amounts; a re-run adds nothing', async () => {
  const dir = tempData();
  const before = target(dir);
  const fetch = fakeFetch([['efts.sec.gov/LATEST/search-index', fixture('edgar.json')]]);
  const out = await run(opts(dir, fetch));
  assert.equal(out.added, 2, 'the 8-K and the 10-Q; the 10-Q exhibit is the same filing');
  assert.equal(out.requests, 1);
  const url = decodeURIComponent(fetch.calls[0].url);
  assert.match(url, /q="IEEPA" refund&dateRange=custom&startdt=2026-12-08&enddt=2026-12-11&forms=10-K,10-Q,8-K,20-F,6-K/);
  assert.match(fetch.calls[0].init.headers['User-Agent'], /TariffRefundWatch/);

  const t = target(dir);
  assert.equal(t.secFilings.length, before.secFilings.length + 2);
  assert.deepEqual(t.secFilings[0], { date: '2026-12-10', form: '10-Q', url: 'https://www.sec.gov/Archives/edgar/data/27419/000002741926000095/tgt-20261031.htm', note: NOTE });
  assert.deepEqual(t.secFilings[1], { date: '2026-12-09', form: '8-K', url: 'https://www.sec.gov/Archives/edgar/data/27419/000002741926000091/tgt-ex991.htm', note: NOTE });
  for (let i = 1; i < t.secFilings.length; i++) assert.ok(t.secFilings[i - 1].date >= t.secFilings[i].date);
  assert.equal(t.updated, '2026-12-10');
  const changes = read(dir, 'changes').filter((c) => c.seed === false);
  assert.deepEqual(changes.map((c) => c.id), ['2026-12-10-target-10-q-sec', '2026-12-09-target-8-k-sec']);
  assert.equal(changes[0].title, 'Target: 10-Q filed with the SEC mentions IEEPA refunds');
  assert.equal(changes[0].company, 'target');
  assert.ok(!/\$|\d+ (million|billion)/.test(changes.map((c) => c.text).join(' ')), 'no dollar amounts');
  const wal = read(dir, 'companies').companies.find((c) => c.slug === 'walmart');
  assert.ok(!wal.secFilings.some((f) => f.form === 'S-8'), 'other form types are skipped');

  const snap = snapshot(dir);
  assert.equal((await run(opts(dir, fetch))).added, 0);
  assert.equal(snapshot(dir), snap);
});

test('edgar: a filing already listed by hand is not added again', async () => {
  const dir = tempData();
  const lulu = read(dir, 'companies').companies.find((c) => c.slug === 'lululemon');
  const hit = { _id: '0001397187-26-000150:lulu-ex311.htm', _source: { ciks: ['0001397187'], root_forms: ['10-Q'], file_date: '2026-12-08', form: '10-Q', adsh: '0001397187-26-000150', file_type: 'EX-31.1' } };
  assert.ok(lulu.secFilings.some((f) => f.url.includes('/000139718726000150/')), 'fixture assumption');
  const out = await run(opts(dir, fakeFetch([['search-index', { hits: { total: { value: 1 }, hits: [hit] } }]])));
  assert.equal(out.added, 0);
});

test('edgar: malformed responses throw and leave the data untouched; an empty result is fine', async () => {
  for (const [bad, why] of [['<html>Your Request Originates from an Undeclared Automated Tool</html>', /not JSON/], [{ message: 'Forbidden' }, /no hits list/], [{ status: 403, body: 'denied' }, /HTTP 403/], [{ hits: { total: { value: 2 }, hits: [{ _id: 'x' }, { nope: 1 }] } }, /none of the hits/]]) {
    const dir = tempData();
    const snap = snapshot(dir);
    await assert.rejects(run(opts(dir, fakeFetch([['search-index', bad]]))), why);
    assert.equal(snapshot(dir), snap);
  }
  const dir = tempData();
  const snap = snapshot(dir);
  assert.equal((await run(opts(dir, fakeFetch([['search-index', { hits: { total: { value: 0, relation: 'eq' }, hits: [] } }]])))).added, 0);
  assert.equal(snapshot(dir), snap);
});

test('edgar: at most three pages are requested', async () => {
  const dir = tempData();
  const page = { hits: { total: { value: 950 }, hits: Array.from({ length: 100 }, (_, i) => ({ _id: `0000000001-26-${String(i).padStart(6, '0')}:a.htm`, _source: { ciks: ['1'], root_forms: ['10-Q'], file_date: '2026-12-10', form: '10-Q', file_type: '10-Q' } })) } };
  const fetch = fakeFetch([['search-index', page]]);
  const out = await run(opts(dir, fetch));
  assert.equal(out.requests, 3);
  assert.match(fetch.calls[2].url, /from=200/);
});
