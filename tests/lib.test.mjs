import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addChange, saveJson, loadJson, loadState, saveState, markSeen, wasSeen, dayCounter, openStore } from '../scripts/lib/store.mjs';
import { slug, etDate, etStamp, usDate, longDate, htmlToText, addDays, isoNow } from '../scripts/lib/util.mjs';
import { makeHttp, userAgent } from '../scripts/lib/http.mjs';
import { tempData, read, fakeFetch, noSleep, ROOT } from './helpers.mjs';

const rec = (over = {}) => ({ id: '2026-12-11-test-record', date: '2026-12-11', type: 'docket', title: 'T', text: 'x', sourceUrl: 'https://example.org/a', ...over });

test('addChange adds a full record with seed:false and null links', () => {
  const list = [];
  const r = addChange(list, rec({ case: 'some-case' }));
  assert.deepEqual(Object.keys(r), ['id', 'date', 'type', 'title', 'text', 'sourceUrl', 'company', 'case', 'csms', 'seed']);
  assert.equal(r.seed, false);
  assert.equal(r.company, null);
  assert.equal(r.case, 'some-case');
  assert.equal(addChange(list, rec({ id: '2026-12-11-other', sourceUrl: 'https://example.org/b', topic: 'interest' })).topic, 'interest');
});

test('addChange de-duplicates by id and by sourceUrl', () => {
  const list = [];
  assert.ok(addChange(list, rec()));
  assert.equal(addChange(list, rec({ sourceUrl: 'https://example.org/different' })), null, 'same id');
  assert.equal(addChange(list, rec({ id: '2026-12-11-different-id' })), null, 'same sourceUrl');
  assert.equal(list.length, 1);
});

test('addChange never duplicates a seeded record and keeps the list newest first', () => {
  const dir = tempData();
  const changes = read(dir, 'changes');
  const n = changes.length;
  assert.equal(addChange(changes, rec({ sourceUrl: changes[5].sourceUrl })), null);
  assert.equal(addChange(changes, rec({ id: changes[7].id, date: changes[7].date })), null);
  addChange(changes, rec({ id: '2026-06-01-mid', date: '2026-06-01', sourceUrl: 'https://example.org/mid' }));
  assert.equal(changes.length, n + 1);
  for (let i = 1; i < changes.length; i++) assert.ok(changes[i - 1].date >= changes[i].date, `order at ${i}`);
});

test('addChange rejects records without the required fields or with a bad id', () => {
  assert.throws(() => addChange([], rec({ sourceUrl: '' })));
  assert.throws(() => addChange([], rec({ date: '12/11/2026' })));
  assert.throws(() => addChange([], rec({ id: '2026-12-10-wrong-date' })));
  assert.throws(() => addChange([], rec({ id: '2026-12-11-Bad Id' })));
});

test('live data: every change id is unique, URL-safe and starts with its date', () => {
  const changes = JSON.parse(readFileSync(join(ROOT, 'data', 'changes.json'), 'utf8'));
  assert.equal(new Set(changes.map((c) => c.id)).size, changes.length);
  for (const c of changes) assert.ok(c.id.startsWith(c.date + '-') && /^[a-z0-9-]+$/.test(c.id), c.id);
});

test('live data: every file parses, and saving it twice changes nothing the second time', () => {
  const dir = tempData({ live: true });
  for (const name of ['changes', 'csms', 'companies', 'cases', 'rates', 'bills', 'figures', 'tracks', 'meta']) {
    saveJson(dir, name, loadJson(dir, name));
    assert.equal(saveJson(dir, name, loadJson(dir, name)), false, name);
  }
});

test('saveJson writes only when the content changed and keeps the seeded format', () => {
  const dir = tempData();
  for (const name of ['changes', 'csms', 'companies', 'rates', 'bills', 'figures', 'tracks', 'meta']) {
    const before = readFileSync(join(dir, name + '.json'), 'utf8');
    const m = statSync(join(dir, name + '.json')).mtimeMs;
    assert.equal(saveJson(dir, name, loadJson(dir, name)), false, `${name} must round-trip unchanged`);
    assert.equal(readFileSync(join(dir, name + '.json'), 'utf8'), before);
    assert.equal(statSync(join(dir, name + '.json')).mtimeMs, m);
  }
  const meta = loadJson(dir, 'meta');
  meta.lastChecked = '2030-01-01T00:00:00Z';
  assert.equal(saveJson(dir, 'meta', meta), true);
  assert.equal(saveJson(dir, 'meta', meta), false);
});

test('saveJson keeps a trailing newline when the file had one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'trw-nl-'));
  writeFileSync(join(dir, 'a.json'), '{\n "x": 1\n}\n');
  saveJson(dir, 'a', { x: 2 });
  assert.equal(readFileSync(join(dir, 'a.json'), 'utf8'), '{\n "x": 2\n}\n');
});

test('store saves nothing until save() is called', () => {
  const dir = tempData();
  const store = openStore(dir);
  store.get('meta').lastChecked = 'changed';
  assert.notEqual(read(dir, 'meta').lastChecked, 'changed');
  assert.deepEqual(store.save(), ['meta']);
  assert.equal(read(dir, 'meta').lastChecked, 'changed');
});

test('state: defaults, seen ids, day counters reset on a new Eastern day', () => {
  const dir = tempData();
  const s = loadState(dir);
  assert.deepEqual(s.seen, {});
  markSeen(s, 'x', [1, 2, 2, '3']);
  assert.ok(wasSeen(s, 'x', 2) && wasSeen(s, 'x', '3') && !wasSeen(s, 'x', 4));
  markSeen(s, 'y', Array.from({ length: 50 }, (_, i) => i), 10);
  assert.equal(s.seen.y.length, 10);
  const c = dayCounter(s, 'deploys', new Date('2026-12-12T03:00:00Z')); // still 11 Dec in New York
  assert.equal(c.day, '2026-12-11');
  c.count = 7;
  assert.equal(dayCounter(s, 'deploys', new Date('2026-12-12T04:59:00Z')).count, 7);
  assert.equal(dayCounter(s, 'deploys', new Date('2026-12-12T05:01:00Z')).count, 0);
  saveState(dir, s);
  assert.deepEqual(loadState(dir).seen.x, ['1', '2', '3']);
});

test('slug and date helpers', () => {
  assert.equal(slug("Lowe's Companies, Inc."), 'lowes-companies-inc');
  assert.equal(slug('H.R. 7865'), 'h-r-7865');
  assert.equal(slug('10-Q'), '10-q');
  assert.equal(slug('Proposed class action complaint filed.', 30), 'proposed-class-action-complain');
  assert.equal(etDate('Fri, 16 Oct 2026 15:52:22 -0400'), '2026-10-16');
  assert.equal(etDate(new Date('2026-12-12T03:30:00Z')), '2026-12-11', 'late evening Eastern is still the same day');
  assert.equal(etDate('nonsense'), null);
  assert.equal(etStamp(new Date('2026-04-13T21:48:00Z')), '04/13/2026 05:48 PM EDT');
  assert.equal(etStamp(new Date('2026-01-02T15:02:00Z')), '01/02/2026 10:02 AM EST');
  assert.equal(usDate('12/04/2026'), '2026-12-04');
  assert.equal(usDate('6/09/2026'), '2026-06-09');
  assert.equal(usDate('12/01/26'), '2026-12-01');
  assert.equal(usDate('07/012026'), null);
  assert.equal(usDate('02/31/2026'), null);
  assert.equal(longDate('Tuesday, November 24, 2026'), '2026-11-24');
  assert.equal(longDate('Smarch 3, 2026'), null);
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(isoNow(new Date('2026-12-11T21:30:00.123Z')), '2026-12-11T21:30:00Z');
});

test('htmlToText keeps paragraphs and list items, drops tags, styles and entities', () => {
  const t = htmlToText('<style>p{color:red}</style><p>One &amp; two&nbsp;three</p><ul><li>a</li><li>b <b>bold</b></li></ul><p>Line<br/>break &#8211; done</p>');
  assert.equal(t, 'One & two three\n\n- a\n- b bold\n\nLine\nbreak – done');
});

test('http: descriptive User-Agent, retry on 429/5xx with backoff, error on 4xx, JSON check', async () => {
  assert.match(userAgent({ siteUrl: 'https://tariffrefundwatch.pages.dev/' }), /^TariffRefundWatch\/1\.0 \(\+https:\/\/tariffrefundwatch\.pages\.dev; contact via site\)$/);
  let n = 0;
  const sleeps = [];
  const fetch = fakeFetch([['flaky', () => (++n < 3 ? { status: n === 1 ? 429 : 503, body: 'busy' } : { ok: 1 })], ['html', '<html>Error</html>'], ['gone', { status: 404, body: 'nope' }]]);
  const http = makeHttp({ fetch, sleep: async (ms) => { sleeps.push(ms); }, spacingMs: 100 });
  assert.deepEqual(await http.json('https://x.test/flaky'), { ok: 1 });
  assert.equal(http.count(), 3);
  assert.ok(sleeps.length === 2 && sleeps[1] > sleeps[0], 'backoff grows');
  assert.match(fetch.calls[0].init.headers['User-Agent'], /^TariffRefundWatch\/1\.0 \(\+https:\/\//);
  await assert.rejects(http.json('https://x.test/html'), /not JSON/);
  await assert.rejects(http.text('https://x.test/gone'), /HTTP 404/);
  assert.equal(fetch.calls.filter((c) => c.url.includes('gone')).length, 1, '4xx is not retried');
  const down = makeHttp({ fetch: async () => { throw new Error('ECONNRESET'); }, sleep: noSleep, retries: 1 });
  await assert.rejects(down.text('https://x.test/'), /request failed.*ECONNRESET/);
  assert.equal(down.count(), 2);
});
