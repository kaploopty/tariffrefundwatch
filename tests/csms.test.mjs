import test from 'node:test';
import assert from 'node:assert/strict';
import { run, parseFeed, isRelevant, topicsFor, FEED } from '../scripts/fetch-csms.mjs';
import { tempData, read, snapshot, fakeFetch, fixture, noSleep, NOW, seed } from './helpers.mjs';

const opts = (dir, fetch) => ({ fetch, dataDir: dir, now: NOW, sleep: noSleep });

test('csms: parses the feed (number, subject, ET date, sent stamp, plain-text body)', () => {
  const items = parseFeed(fixture('csms.rss'));
  assert.equal(items.length, 3);
  const a = items[0];
  assert.equal(a.number, '70711234');
  assert.equal(a.subject, 'UPDATE – Consolidated Administration and Processing of Entries (CAPE) for IEEPA Refunds – Test Fixture Message');
  assert.equal(a.date, '2026-12-10');
  assert.equal(a.sent, '12/10/2026 04:05 PM EST');
  assert.equal(a.url, 'https://content.govdelivery.com/accounts/USDHSCBP/bulletins/4370001');
  assert.equal(a.body, 'This is a test fixture standing in for a CBP message about CAPE declarations for IEEPA refunds & interest.\n\nFilers should review the IEEPA Duty Refunds page.\n\n- First fixture bullet about entries flagged for reconciliation\n- Second fixture bullet about ACH refunds\n\nQuestions: example@cbp.dhs.gov.');
  assert.ok(!/</.test(a.body) && !/Cargo Systems Messaging Service/.test(a.body));
});

test('csms: keyword rules keep every seeded subject and drop unrelated ones', () => {
  const seeded = seed('csms');
  for (const c of seeded) assert.ok(isRelevant(c.subject, c.body), c.subject);
  assert.equal(isRelevant('Harmonized System Update (HSU) 2699', 'Tariff schedule maintenance.'), false);
  assert.equal(isRelevant('Delays in outbound notifications for Air, Ocean, and Rail Manifest', 'CBP is aware trade may be experiencing delays.'), false);
  assert.equal(isRelevant('ACE deployment', 'The escape hatch was landscaped.'), false, 'CAPE must be a whole upper-case word');
  const hrefs = topicsFor('UPDATE – CAPE for IEEPA Refunds - Entries Flagged for Reconciliation', 'liquidation of entries; interest; ACH').map((t) => t.href);
  assert.deepEqual(hrefs, ['/cape/', '/cape/phase-2/', '/ach-holds/', '/interest/', '/glossary/#liquidation']);
  assert.deepEqual(topicsFor('Ending Collection of International Emergency Economic Powers Act Duties', ''), [{ href: '/status/', label: 'Status' }]);
});

test('csms: a new message is added exactly once, with a change record; a re-run adds nothing', async () => {
  const dir = tempData();
  const fetch = fakeFetch([[FEED, fixture('csms.rss')]]);
  const n = read(dir, 'csms').length, nc = read(dir, 'changes').length;
  const out = await run(opts(dir, fetch));
  assert.equal(out.added, 1);
  assert.equal(out.requests, 1, 'one request per run');
  const csms = read(dir, 'csms');
  assert.equal(csms.length, n + 1);
  const rec = csms[csms.length - 1];
  assert.deepEqual(Object.keys(rec), ['number', 'subject', 'date', 'sent', 'url', 'topics', 'body', 'bodyIsSummary']);
  assert.equal(rec.number, '70711234');
  assert.equal(rec.bodyIsSummary, false);
  assert.deepEqual(rec.topics.map((t) => t.href), ['/cape/', '/cape/phase-2/', '/ach-holds/', '/interest/']);
  const changes = read(dir, 'changes');
  assert.equal(changes.length, nc + 1);
  const ch = changes.find((c) => c.csms === '70711234');
  assert.equal(ch.id, '2026-12-10-csms-70711234');
  assert.equal(ch.type, 'csms');
  assert.equal(ch.title, `CSMS #70711234: ${rec.subject}`);
  assert.equal(ch.text, rec.body);
  assert.equal(ch.sourceUrl, rec.url);
  assert.equal(ch.seed, false);
  assert.ok(!csms.some((c) => c.number === '70700001'), 'unrelated message is not added');

  const snap = snapshot(dir);
  const again = await run(opts(dir, fetch));
  assert.equal(again.added, 0);
  assert.equal(snapshot(dir), snap, 're-run writes nothing');
});

test('csms: a known summary is replaced by CBP\'s text without a change record', async () => {
  const dir = tempData();
  const nc = read(dir, 'changes').length;
  const out = await run(opts(dir, fakeFetch([[FEED, fixture('csms.rss')]])));
  assert.equal(out.upgraded, 1);
  const rec = read(dir, 'csms').find((c) => c.number === '70162211');
  assert.equal(rec.bodyIsSummary, false);
  assert.match(rec.body, /^Test fixture: full text of the message as CBP sent it/);
  assert.equal(rec.sent, '10/09/2026 12:18 PM EDT', 'other fields are untouched');
  assert.equal(read(dir, 'changes').length, nc + 1, 'only the new message makes a change record');
});

test('csms: malformed responses throw and leave the data untouched', async () => {
  for (const body of ['<html><body>503 Service Unavailable</body></html>', '', '<rss><channel><title>x</title></channel></rss>', '<rss><channel><item><title>No number here</title><link>https://content.govdelivery.com/x</link></item></channel></rss>']) {
    const dir = tempData();
    const snap = snapshot(dir);
    await assert.rejects(run(opts(dir, fakeFetch([[FEED, body]]))), /CSMS feed/);
    assert.equal(snapshot(dir), snap);
  }
  const dir = tempData();
  const snap = snapshot(dir);
  await assert.rejects(run(opts(dir, fakeFetch([[FEED, { status: 500, body: 'oops' }]]))), /HTTP 500/);
  assert.equal(snapshot(dir), snap);
});
