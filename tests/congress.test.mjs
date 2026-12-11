import test from 'node:test';
import assert from 'node:assert/strict';
import { run, billRef } from '../scripts/fetch-congress.mjs';
import { tempData, read, snapshot, fakeFetch, fixture, noSleep, NOW } from './helpers.mjs';

const bill = (type, number, actionDate, text, more = {}) => JSON.parse(fixture('congress-bill.json').replaceAll('NUMBER', String(number)).replaceAll('TYPE', type).replace('ACTIONDATE', actionDate).replace('ACTIONTEXT', text));
/** every seeded bill answers with its stored action, except the overrides */
function routes(dir, over = {}, list = fixture('congress-list.json')) {
  const r = [];
  for (const [path, b] of Object.entries(over)) r.push([`/bill/119/${path}?`, b]);
  for (const b of read(dir, 'bills')) {
    const ref = billRef(b.url);
    r.push([`/bill/119/${ref.type}/${ref.number}?`, bill(ref.type.toUpperCase(), ref.number, b.latestActionDate || b.introduced, b.latestAction)]);
  }
  r.push(['/bill/119?', list]);
  return r;
}
const opts = (dir, fetch, more = {}) => ({ fetch, dataDir: dir, now: NOW, sleep: noSleep, apiKey: 'test-key', ...more });
const EMPTY = { bills: [] };

test('congress: without an API key nothing is requested or written', async () => {
  const dir = tempData();
  const snap = snapshot(dir);
  const fetch = fakeFetch([]);
  const out = await run(opts(dir, fetch, { apiKey: '' }));
  assert.equal(out.added, 0);
  assert.equal(fetch.calls.length, 0);
  assert.equal(snapshot(dir), snap);
});

test('congress: bill links map to API paths', () => {
  assert.deepEqual(billRef('https://www.congress.gov/bill/119th-congress/senate-bill/3905'), { congress: 119, type: 's', number: 3905 });
  assert.deepEqual(billRef('https://www.congress.gov/bill/119th-congress/house-bill/7865'), { congress: 119, type: 'hr', number: 7865 });
  assert.equal(billRef('https://example.org/bill'), null);
});

test('congress: a later action updates the bill, adds one change and touches the legislation track', async () => {
  const dir = tempData();
  const fetch = fakeFetch(routes(dir, { 's/3905': bill('S', 3905, '2026-12-09', 'Committee on Finance. Hearings held.') }, EMPTY));
  const out = await run(opts(dir, fetch));
  assert.equal(out.added, 1);
  assert.equal(out.requests, read(dir, 'bills').length + 1);
  assert.equal(fetch.calls[0].init.headers['X-Api-Key'], 'test-key');
  assert.ok(fetch.calls.every((c) => !c.url.includes('test-key')), 'the key is never in a URL');
  const b = read(dir, 'bills').find((x) => x.number === 'S. 3905');
  assert.equal(b.latestAction, 'Committee on Finance. Hearings held.');
  assert.equal(b.latestActionDate, '2026-12-09');
  assert.equal(b.what, 'Refunds of IEEPA duties to importers of record', 'hand-written fields are kept');
  const ch = read(dir, 'changes').find((c) => c.type === 'congress');
  assert.equal(ch.id, '2026-12-09-s-3905-committee-on-finance-hearings');
  assert.equal(ch.title, 'S. 3905 (Tariff Refund Act of 2026): Committee on Finance. Hearings held.');
  assert.equal(ch.seed, false);
  assert.equal(read(dir, 'tracks').find((t) => t.id === 'legislation').lastChanged, '2026-12-09');

  const snap = snapshot(dir);
  const again = await run(opts(dir, fakeFetch(routes(dir, {}, EMPTY))));
  assert.equal(again.added, 0);
  assert.equal(snapshot(dir), snap);
});

test('congress: Congress.gov wording of an old referral replaces the seeded wording without a change record', async () => {
  const dir = tempData();
  const out = await run(opts(dir, fakeFetch(routes(dir, { 's/3905': bill('S', 3905, '2026-02-24', 'Read twice and referred to the Committee on Finance.'), 'hr/10494': bill('HR', 10494, '2026-09-17', 'Referred to the House Committee on Ways and Means.') }, EMPTY))));
  assert.equal(out.added, 0);
  const bills = read(dir, 'bills');
  assert.equal(bills.find((x) => x.number === 'S. 3905').latestAction, 'Read twice and referred to the Committee on Finance.');
  assert.equal(bills.find((x) => x.number === 'H.R. 10494').latestActionDate, '2026-09-17');
  assert.equal(read(dir, 'tracks').find((t) => t.id === 'legislation').lastChanged, '2026-09-18', 'the track date does not move');
});

test('congress: a new tariff refund or rebate bill is appended with an empty "what"', async () => {
  const dir = tempData();
  const n = read(dir, 'bills').length;
  const detail = bill('HR', 11999, '2026-12-09', 'Referred to the House Committee on Ways and Means.');
  detail.bill.title = 'Fixture Tariff Rebate Check Act';
  detail.bill.introducedDate = '2026-12-09';
  const out = await run(opts(dir, fakeFetch(routes(dir, { 'hr/11999': detail }))));
  assert.equal(out.added, 1);
  const bills = read(dir, 'bills');
  assert.equal(bills.length, n + 1);
  assert.deepEqual(bills[n], { number: 'H.R. 11999', title: 'Fixture Tariff Rebate Check Act', url: 'https://www.congress.gov/bill/119th-congress/house-bill/11999', what: '', introduced: '2026-12-09', latestAction: 'Referred to the House Committee on Ways and Means.', latestActionDate: '2026-12-09', latestActionSource: 'congress.gov' });
  assert.ok(read(dir, 'changes').find((c) => c.id === '2026-12-09-h-r-11999-new-bill'));
  const snap = snapshot(dir);
  assert.equal((await run(opts(dir, fakeFetch(routes(dir, { 'hr/11999': detail }))))).added, 0);
  assert.equal(snapshot(dir), snap);
});

test('congress: malformed responses throw and leave the data untouched', async () => {
  for (const [over, list, why] of [
    [{ 's/3905': '<html>API_KEY_INVALID</html>' }, EMPTY, /not JSON/],
    [{ 's/3905': { error: { code: 'API_KEY_INVALID' } } }, EMPTY, /unexpected response/],
    [{ 'hr/7865': { status: 429, body: 'slow down' } }, EMPTY, /HTTP 429/],
    [{}, { error: 'x' }, /bill list: unexpected response/],
  ]) {
    const dir = tempData();
    const snap = snapshot(dir);
    await assert.rejects(run(opts(dir, fakeFetch(routes(dir, over, list)))), why);
    assert.equal(snapshot(dir), snap);
  }
});
