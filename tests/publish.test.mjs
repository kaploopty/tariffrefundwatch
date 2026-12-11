import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run as digest, pending, compose, ENDPOINT as BUTTONDOWN } from '../scripts/digest.mjs';
import { run as indexnow, readSitemaps, writeKey, ENDPOINT as INDEXNOW } from '../scripts/indexnow.mjs';
import { guard, done, dataHash, MAX_DEPLOYS_PER_DAY } from '../scripts/deploy-guard.mjs';
import { addChange, loadState } from '../scripts/lib/store.mjs';
import { tempData, read, snapshot, fakeFetch, noSleep, NOW } from './helpers.mjs';

const SITE = 'https://tariffrefundwatch.pages.dev';
const config = (over = {}) => ({ siteUrl: SITE, name: 'Tariff Refund Watch', indexNowKey: '0123456789abcdef0123456789abcdef', ...over });

function withChanges(dir, recs) {
  const changes = read(dir, 'changes');
  for (const r of recs) addChange(changes, { type: 'docket', text: 't', ...r });
  writeFileSync(join(dir, 'changes.json'), JSON.stringify(changes, null, 1));
}
const dopts = (dir, fetch, more = {}) => ({ fetch, dataDir: dir, now: NOW, sleep: noSleep, apiKey: 'bd-key', config: config(), ...more });

test('digest: quiet without a key, and when there is nothing new (seeded records never count)', async () => {
  const dir = tempData();
  const snap = snapshot(dir);
  const fetch = fakeFetch([]);
  assert.equal((await digest(dopts(dir, fetch, { apiKey: '' }))).sent, 0);
  assert.equal((await digest(dopts(dir, fetch))).sent, 0);
  assert.equal(fetch.calls.length, 0);
  assert.equal(snapshot(dir), snap);
});

test('digest: one email with the new records, then nothing more that day', async () => {
  const dir = tempData();
  withChanges(dir, [
    { id: '2026-12-11-a-new-entry', date: '2026-12-11', title: 'Case A: Order [sealed]', sourceUrl: 'https://example.org/1' },
    { id: '2026-12-10-b-late-arrival', date: '2026-12-10', title: 'Case B: filed yesterday, found today', sourceUrl: 'https://example.org/2' },
    { id: '2026-11-01-c-old', date: '2026-11-01', title: 'Old backfill', sourceUrl: 'https://example.org/3' },
  ]);
  const fetch = fakeFetch([[BUTTONDOWN, { status: 201, body: { id: 'em_fixture', status: 'about_to_send' } }]]);
  const out = await digest(dopts(dir, fetch));
  assert.equal(out.sent, 2);
  assert.equal(fetch.calls.length, 1);
  const { url, init } = fetch.calls[0];
  assert.equal(url, 'https://api.buttondown.com/v1/emails');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers.Authorization, 'Token bd-key');
  const body = JSON.parse(init.body);
  assert.equal(body.subject, 'Tariff refund changes, 11 December 2026');
  assert.equal(body.status, 'about_to_send');
  assert.match(body.body, /- 11 December 2026 · Court docket: \[Case A: Order \\\[sealed\\\]\]\(https:\/\/tariffrefundwatch\.pages\.dev\/changes\/2026-12-11-a-new-entry\/\)/);
  assert.match(body.body, /changes\/2026-12-10-b-late-arrival\//);
  assert.ok(!body.body.includes('2026-11-01-c-old'));
  const state = loadState(dir);
  assert.equal(state.digest.lastSent, '2026-12-11');
  assert.deepEqual(state.digest.sentIds, ['2026-12-11-a-new-entry', '2026-12-10-b-late-arrival']);
  assert.equal((await digest(dopts(dir, fetch))).sent, 0);
  assert.equal(fetch.calls.length, 1, 'no second email the same day');
  // next day: already-sent records are not sent again
  assert.equal((await digest(dopts(dir, fetch, { now: new Date(NOW.getTime() + 86400000) }))).sent, 0);
  assert.equal(fetch.calls.length, 1);
});

test('digest: a failed send throws, is not retried, and is not remembered as sent', async () => {
  const dir = tempData();
  withChanges(dir, [{ id: '2026-12-11-a-new-entry', date: '2026-12-11', title: 'A', sourceUrl: 'https://example.org/1' }]);
  const fetch = fakeFetch([[BUTTONDOWN, { status: 500, body: 'oops' }]]);
  await assert.rejects(digest(dopts(dir, fetch)), /HTTP 500/);
  assert.equal(fetch.calls.length, 1);
  assert.equal(loadState(dir).digest.lastSent, '');
  assert.equal(pending(read(dir, 'changes'), loadState(dir), '2026-12-11').length, 1);
  assert.equal(compose([{ id: 'x', date: '2026-12-11', type: 'sec', title: 'T' }], SITE, '2026-12-11').body.includes('1 change recorded'), true);
});

// ---- IndexNow ----
function dist(pages) {
  const dir = mkdtempSync(join(tmpdir(), 'trw-dist-'));
  writeFileSync(join(dir, 'sitemap-index.xml'), `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>${SITE}/sitemap-0.xml</loc></sitemap></sitemapindex>`);
  writeFileSync(join(dir, 'sitemap-0.xml'), `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Object.entries(pages).map(([p, m]) => `<url><loc>${SITE}${p}</loc>${m ? `<lastmod>${m}</lastmod>` : ''}</url>`).join('')}</urlset>`);
  return dir;
}
const PAGES = { '/': '2026-12-10T00:00:00.000Z', '/status/': '2026-12-10T00:00:00.000Z', '/company/costco/': '2026-12-04T00:00:00.000Z', '/about/': '' };
const iopts = (dir, distDir, fetch, more = {}) => ({ fetch, dataDir: dir, distDir, sleep: noSleep, config: config(), ...more });

test('indexnow: skipped without a key; the first run submits only the home page and stores the baseline', async () => {
  const dir = tempData();
  const fetch = fakeFetch([[INDEXNOW, { status: 200, body: '' }]]);
  assert.equal((await indexnow(iopts(dir, dist(PAGES), fetch, { config: config({ indexNowKey: '' }) }))).submitted, 0);
  assert.equal(fetch.calls.length, 0);
  assert.equal(existsSync(join(dir, 'state.json')), false);

  const out = await indexnow(iopts(dir, dist(PAGES), fetch));
  assert.equal(out.submitted, 1);
  const body = JSON.parse(fetch.calls[0].init.body);
  assert.deepEqual(body, { host: 'tariffrefundwatch.pages.dev', key: '0123456789abcdef0123456789abcdef', keyLocation: `${SITE}/0123456789abcdef0123456789abcdef.txt`, urlList: [`${SITE}/`] });
  assert.equal(fetch.calls[0].init.headers['Content-Type'], 'application/json; charset=utf-8');
  assert.equal(Object.keys(loadState(dir).indexnow.lastmods).length, 4);
});

test('indexnow: later runs submit new and changed URLs in one batch, and nothing when nothing changed', async () => {
  const dir = tempData();
  const fetch = fakeFetch([[INDEXNOW, { status: 202, body: '' }]]);
  await indexnow(iopts(dir, dist(PAGES), fetch));
  await indexnow(iopts(dir, dist(PAGES), fetch));
  assert.equal(fetch.calls.length, 1, 'unchanged sitemaps: no request');
  const next = { ...PAGES, '/status/': '2026-12-11T00:00:00.000Z', '/changes/2026-12-11-x/': '2026-12-11T00:00:00.000Z' };
  const out = await indexnow(iopts(dir, dist(next), fetch));
  assert.equal(out.submitted, 2);
  assert.equal(fetch.calls.length, 2);
  assert.deepEqual(JSON.parse(fetch.calls[1].init.body).urlList.sort(), [`${SITE}/changes/2026-12-11-x/`, `${SITE}/status/`]);
});

test('indexnow: a refused submission throws and the baseline is not advanced; a missing sitemap throws', async () => {
  const dir = tempData();
  await indexnow(iopts(dir, dist(PAGES), fakeFetch([[INDEXNOW, '']])));
  const before = loadState(dir).indexnow.lastmods;
  await assert.rejects(indexnow(iopts(dir, dist({ ...PAGES, '/new/': '2026-12-11' }), fakeFetch([[INDEXNOW, { status: 403, body: 'key not valid' }]]))), /HTTP 403/);
  assert.deepEqual(loadState(dir).indexnow.lastmods, before);
  await assert.rejects(indexnow(iopts(dir, mkdtempSync(join(tmpdir(), 'trw-empty-')), fakeFetch([]))), /no sitemap-index\.xml/);
  assert.deepEqual(Object.keys(readSitemaps(dist(PAGES), SITE)).length, 4);
});

test('indexnow: the key file is written into dist when the build did not', () => {
  const d = dist(PAGES);
  assert.equal(writeKey({ distDir: d, config: config() }), true);
  assert.equal(readFileSync(join(d, '0123456789abcdef0123456789abcdef.txt'), 'utf8'), '0123456789abcdef0123456789abcdef');
  assert.equal(writeKey({ distDir: d, config: config() }), false);
  assert.equal(writeKey({ distDir: d, config: config({ indexNowKey: '' }) }), false);
  assert.throws(() => writeKey({ distDir: d, config: config({ indexNowKey: '../x' }) }));
});

// ---- deploy guard ----
test('deploy guard: 15 deploys a US Eastern day, then false until the next day', () => {
  const dir = tempData();
  for (let i = 1; i <= MAX_DEPLOYS_PER_DAY; i++) assert.deepEqual(guard({ dataDir: dir, now: NOW }), { deploy: true, count: i });
  const no = guard({ dataDir: dir, now: NOW });
  assert.equal(no.deploy, false);
  assert.match(no.reason, /limit reached/);
  assert.equal(guard({ dataDir: dir, now: NOW, force: true }).deploy, false, 'the limit also holds for forced deploys');
  assert.equal(loadState(dir).deploys.count, 15);
  assert.deepEqual(guard({ dataDir: dir, now: new Date(NOW.getTime() + 86400000) }), { deploy: true, count: 1 });
  assert.ok(MAX_DEPLOYS_PER_DAY * 31 < 500, 'stays under the Cloudflare Pages free plan');
});

test('deploy guard: no deploy when the data is what was last deployed; the heartbeat or any new record changes that', () => {
  const dir = tempData();
  assert.equal(guard({ dataDir: dir, now: NOW }).deploy, true);
  done({ dataDir: dir, now: NOW });
  const same = guard({ dataDir: dir, now: NOW });
  assert.equal(same.deploy, false);
  assert.equal(same.count, 1, 'a "false" does not use up a deploy');
  assert.equal(guard({ dataDir: dir, now: NOW, force: true }).deploy, true, 'build-only runs deploy anyway');
  done({ dataDir: dir, now: NOW });
  const h = dataHash(dir);
  writeFileSync(join(dir, 'state.json'), JSON.stringify({ ...loadState(dir), heartbeat: 'x' }, null, 1));
  assert.equal(dataHash(dir), h, 'state.json is not content');
  const meta = read(dir, 'meta');
  writeFileSync(join(dir, 'meta.json'), JSON.stringify({ ...meta, lastChecked: '2026-12-12T07:37:00Z' }, null, 1));
  assert.notEqual(dataHash(dir), h);
  assert.equal(guard({ dataDir: dir, now: new Date(NOW.getTime() + 86400000) }).deploy, true, 'the remembered data survives the day change');
});
