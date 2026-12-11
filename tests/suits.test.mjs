import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { run, matchCompany, coreName, searchQuery, ROTATION_PER_NIGHT } from '../scripts/fetch-suits.mjs';
import { DAY_LIMIT } from '../scripts/lib/courtlistener.mjs';
import { loadState, saveState } from '../scripts/lib/store.mjs';
import { tempData, read, snapshot, fakeFetch, fixture, noSleep, NOW } from './helpers.mjs';

const COSTCO = 71973233;
const routes = (over = {}) => [
  ['search/?type=r', over.search ?? fixture('cl-search.json')],
  [`docket-entries/?docket=${COSTCO}&`, over.costco ?? fixture('cl-entries-costco.json')],
  ['docket-entries/?docket=', over.others ?? fixture('cl-entries-empty.json')],
];
const opts = (dir, fetch, more = {}) => ({ fetch, dataDir: dir, now: NOW, sleep: noSleep, token: 'test-token', ...more });
const company = (dir, slug) => read(dir, 'companies').companies.find((c) => c.slug === slug);

test('suits: company names match exactly, never by prefix', () => {
  const cos = [{ slug: 'apple', name: 'Apple', legalName: 'Apple Inc.' }, { slug: 'costco', name: 'Costco', legalName: 'Costco Wholesale Corporation' }, { slug: 'lowes', name: "Lowe's", legalName: "Lowe's Companies, Inc." }];
  assert.equal(coreName('Costco Wholesale Corporation'), 'costco wholesale');
  assert.equal(matchCompany({ caseName: 'Apple Rubber Products Inc. v. United States' }, cos), null);
  assert.equal(matchCompany({ caseName: 'Apple Inc. v. United States' }, cos).slug, 'apple');
  assert.equal(matchCompany({ caseName: 'Costco Wholesale Corp. et al. v. United States' }, cos).slug, 'costco');
  assert.equal(matchCompany({ caseName: "Lowe's Companies, Inc. v. U.S. Customs and Border Protection" }, cos).slug, 'lowes');
  assert.equal(matchCompany({ caseName: 'Importer LLC v. United States', party: ['Importer LLC', 'APPLE INC.'] }, cos).slug, 'apple');
  assert.equal(matchCompany({ caseName: 'United States v. Somebody' }, cos), null);
  assert.equal(searchQuery(['Target Corporation', 'Say "hi" Inc.']), '"Target Corporation" OR "Say hi Inc."');
});

test('suits: a new suit by a tracked company sets ownSuit and adds one change; candidates are only logged', async () => {
  const dir = tempData();
  const logs = [];
  const fetch = fakeFetch(routes());
  const out = await run(opts(dir, fetch, { log: (m) => logs.push(m) }));
  const target = company(dir, 'target');
  assert.deepEqual(target.ownSuit, {
    caseName: 'Target Corporation v. United States', court: 'U.S. Court of International Trade', docketNumber: '1:26-cv-05701', filed: '2026-12-08', judge: 'Jane R. Fixture',
    url: 'https://www.courtlistener.com/docket/73900001/target-corporation-v-united-states/', urlLabel: 'CourtListener / RECAP', entries: [],
  });
  const ch = read(dir, 'changes').filter((c) => c.type === 'suit');
  assert.equal(ch.length, 1);
  assert.equal(ch[0].id, '2026-12-08-target-suit-filed');
  assert.equal(ch[0].company, 'target');
  assert.equal(ch[0].seed, false);
  assert.equal(company(dir, 'apple').ownSuit, null, 'Apple Rubber Products is not Apple');
  assert.ok(logs.some((l) => /candidate.*Puma North America/.test(l)), 'near matches are logged for a hand check');
  assert.equal(read(dir, 'companies').companies.length, 31, 'no company page is created automatically');
  const search = fetch.calls.find((c) => c.url.includes('search/?type=r'));
  assert.match(decodeURIComponent(search.url), /court=cit&filed_after=11\/11\/2026&order_by=dateFiled desc&q=.*"Target Corporation"/);
  assert.ok(!decodeURIComponent(search.url).includes('"Costco Wholesale Corporation"'), 'companies that already have a suit are not searched');
  assert.equal(out.added, 1);

  // heartbeat
  assert.equal(read(dir, 'meta').lastChecked, '2026-12-11T20:00:00Z');
  // rotation, first visit: entries are filled in without change records
  const costco = company(dir, 'costco');
  assert.deepEqual(costco.ownSuit.entries.map((e) => e.number), [12, 11, 1]);
  assert.equal(costco.ownSuit.lastActivity, '2026-11-20');
  assert.equal(costco.ownSuit.entries[0].url, 'https://storage.courtlistener.com/recap/gov.uscourts.cit.17400/gov.uscourts.cit.17400.12.0.pdf');
  assert.equal(read(dir, 'changes').filter((c) => c.company === 'costco' && c.seed === false).length, 0);

  // next night: the search returns the same suit (nothing new), Costco has one new entry
  const fetch2 = fakeFetch(routes({ costco: fixture('cl-entries-costco-2.json') }));
  const out2 = await run(opts(dir, fetch2, { now: new Date(NOW.getTime() + 86400000) }));
  assert.equal(out2.added, 1);
  const c2 = company(dir, 'costco');
  assert.deepEqual(c2.ownSuit.entries.map((e) => e.number), [13, 12, 11, 1]);
  assert.equal(c2.ownSuit.lastActivity, '2026-12-10');
  assert.equal(c2.updated, '2026-12-10');
  const dch = read(dir, 'changes').find((c) => c.id === '2026-12-10-costco-suit-13');
  assert.equal(dch.type, 'docket');
  assert.equal(dch.company, 'costco');
  assert.equal(dch.title, 'Costco: Joint status report (fixture).');
  assert.ok(fetch2.calls.some((c) => c.url.includes('docket=73900001&')), 'the new Target docket joined the rotation');

  // third night, same responses: only the heartbeat changes
  const snap = snapshot(dir, ['state.json', 'meta.json']);
  const out3 = await run(opts(dir, fakeFetch(routes({ costco: fixture('cl-entries-costco-2.json') })), { now: new Date(NOW.getTime() + 2 * 86400000) }));
  assert.equal(out3.added, 0);
  assert.equal(snapshot(dir, ['state.json', 'meta.json']), snap);
  assert.equal(read(dir, 'meta').lastChecked, '2026-12-13T20:00:00Z');
});

test('suits: the heartbeat changes only meta.lastChecked', async () => {
  const dir = tempData();
  const before = read(dir, 'meta');
  const snap = snapshot(dir, ['state.json', 'meta.json']);
  await run(opts(dir, fakeFetch(routes({ search: { count: 0, results: [] }, costco: fixture('cl-entries-empty.json') }))));
  assert.equal(snapshot(dir, ['state.json', 'meta.json']), snap);
  const after = read(dir, 'meta');
  assert.deepEqual({ ...after, lastChecked: '' }, { ...before, lastChecked: '' });
});

test('suits: rotation visits at most 30 dockets a night, keeps 20 entries, and moves the pointer', async () => {
  const dir = tempData();
  const co = read(dir, 'companies');
  co.companies.forEach((c, i) => { c.ownSuit = { caseName: `${c.legalName} v. United States`, court: 'U.S. Court of International Trade', docketNumber: '', filed: null, judge: '', url: `https://www.courtlistener.com/docket/${80000000 + i}/x/`, urlLabel: 'CourtListener / RECAP', entries: [] }; });
  co.companies.push({ ...co.companies[0], slug: 'zz-extra-1' }, { ...co.companies[1], slug: 'zz-extra-2' }, { ...co.companies[2], slug: 'zz-extra-3', ownSuit: { url: 'https://www.scribd.com/doc/1', entries: [] } });
  writeFileSync(join(dir, 'companies.json'), JSON.stringify(co, null, 1));
  const many = { results: Array.from({ length: 25 }, (_, i) => ({ id: 1000 + i, date_filed: `2026-11-${String(i + 1).padStart(2, '0')}`, entry_number: i + 1, description: `Entry ${i + 1} (fixture).`, recap_documents: [] })) };
  const sleeps = [];
  const fetch = fakeFetch([['search/?type=r', { results: [] }], ['docket-entries', many]]);
  await run(opts(dir, fetch, { sleep: async (ms) => { sleeps.push(ms); } }));
  const visited = fetch.calls.filter((c) => c.url.includes('docket-entries'));
  assert.equal(visited.length, ROTATION_PER_NIGHT);
  assert.equal(fetch.calls.length, ROTATION_PER_NIGHT + 1, 'one search plus the rotation');
  assert.ok(sleeps.length >= ROTATION_PER_NIGHT && sleeps.every((ms) => ms === 15000), 'requests are 15 s apart');
  assert.equal(loadState(dir).rotation.pointer, 30);
  const after = read(dir, 'companies').companies;
  assert.equal(after.filter((c) => c.ownSuit && c.ownSuit.entries.length === 20).length, 30);
  assert.equal(after.find((c) => c.ownSuit && c.ownSuit.entries.length === 20).ownSuit.entries[0].number, 25, 'newest first');
  // the next night continues where it stopped and wraps around
  const fetch2 = fakeFetch([['search/?type=r', { results: [] }], ['docket-entries', many]]);
  await run(opts(dir, fetch2, { now: new Date(NOW.getTime() + 86400000) }));
  const first = fetch2.calls.filter((c) => c.url.includes('docket-entries'))[0].url;
  assert.ok(!visited.some((c) => c.url === first), 'starts with a docket not visited the night before');
  assert.equal(loadState(dir).rotation.pointer, (30 + 30) % 33);
});

test('suits: malformed responses throw; content data and meta stay untouched; the state heartbeat is still written', async () => {
  for (const [bad, why] of [['<html>Bad Gateway</html>', /not JSON/], [{ detail: 'error' }, /no results list/], [{ status: 500, body: 'x' }, /HTTP 500/]]) {
    const dir = tempData();
    const snap = snapshot(dir, ['state.json']);
    await assert.rejects(run(opts(dir, fakeFetch(routes({ search: bad })))), why);
    assert.equal(snapshot(dir, ['state.json']), snap);
    assert.equal(loadState(dir).heartbeat, '2026-12-11T20:00:00Z');
  }
  const dir = tempData();
  const snap = snapshot(dir, ['state.json']);
  await assert.rejects(run(opts(dir, fakeFetch(routes({ costco: { results: 'nope' } })))), /no results list/);
  assert.equal(snapshot(dir, ['state.json']), snap, 'a failure in the rotation also discards the new suit found before it');
});

test('suits: with the CourtListener budget used up, no request is made and the heartbeat still happens', async () => {
  const dir = tempData();
  const s = loadState(dir);
  s.courtlistener = { day: '2026-12-11', count: DAY_LIMIT, recent: [] };
  saveState(dir, s);
  const fetch = fakeFetch(routes());
  const out = await run(opts(dir, fetch));
  assert.equal(fetch.calls.length, 0);
  assert.equal(out.added, 0);
  assert.equal(read(dir, 'meta').lastChecked, '2026-12-11T20:00:00Z');
});
