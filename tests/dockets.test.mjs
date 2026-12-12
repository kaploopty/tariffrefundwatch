import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../scripts/fetch-dockets.mjs';
import { latestEntries, pickNew, makeClient, DAY_LIMIT, HOUR_LIMIT, BudgetError } from '../scripts/lib/courtlistener.mjs';
import { parseSlipOpinions, matchCase, citNo } from '../scripts/lib/slip.mjs';
import { loadState, saveState, emptyState } from '../scripts/lib/store.mjs';
import { tempData, read, snapshot, fakeFetch, fixture, noSleep, NOW, makePdf } from './helpers.mjs';

const FREESTYLE = 72304044;
const pdfBytes = makePdf(fixture('figures-declaration.txt').split('\n'));
const routes = (over = {}) => [
  [`docket-entries/?docket=${FREESTYLE}&`, over.freestyle ?? fixture('cl-entries-freestyle.json')],
  ['docket-entries/?docket=', over.others ?? fixture('cl-entries-empty.json')],
  ['storage.courtlistener.com/recap/gov.uscourts.cit.19175/gov.uscourts.cit.19175.80.0.pdf', over.pdf ?? pdfBytes],
  ['cit.uscourts.gov/content/slip-opinions-2026', over.slip ?? fixture('slip-opinions.html')],
];
const opts = (dir, fetch, more = {}) => ({ fetch, dataDir: dir, now: NOW, sleep: noSleep, token: 'test-token', ...more });

test('dockets: new entries are added once (entry, change record, dates, track); figures and slip opinion follow', async () => {
  const dir = tempData();
  const fetch = fakeFetch(routes());
  const before = read(dir, 'cases').find((c) => c.slug === 'freestyle-world-v-united-states');
  const out = await run(opts(dir, fetch));

  const cl = fetch.calls.filter((c) => c.url.includes('/api/rest/v4/'));
  assert.equal(cl.length, read(dir, 'cases').filter((c) => c.courtlistenerId).length, 'one API request per case');
  for (const c of cl) assert.equal(c.init.headers.Authorization, 'Token test-token');
  assert.ok(!fetch.calls.find((c) => c.url.includes('storage.courtlistener.com')).init.headers.Authorization, 'the token is not sent to the file host');
  assert.match(cl[0].url, /docket-entries\/\?docket=72304044&order_by=-date_filed/);

  const kase = read(dir, 'cases').find((c) => c.slug === 'freestyle-world-v-united-states');
  assert.equal(kase.entries.length, before.entries.length + 2, 'entries 80 and 81 only: 78 predates the seeded list, 79 is stored');
  assert.deepEqual(kase.entries.slice(0, 3).map((e) => e.number), [81, 80, 79]);
  assert.deepEqual(Object.keys(kase.entries[0]), ['date', 'number', 'text', 'url']);
  assert.equal(kase.entries[1].url, 'https://storage.courtlistener.com/recap/gov.uscourts.cit.19175/gov.uscourts.cit.19175.80.0.pdf');
  assert.equal(kase.entries[0].url, 'https://www.courtlistener.com/docket/72304044/freestyle-world-inc-v-united-states-of-america/#entry-81', 'no free PDF: the docket page');
  assert.equal(kase.lastActivity, '2026-12-11');
  assert.equal(kase.updated, '2026-12-11');
  assert.equal(read(dir, 'tracks').find((t) => t.id === 'class-action-freestyle-world').lastChanged, '2026-12-11');

  const changes = read(dir, 'changes');
  const ch = changes.find((c) => c.id === '2026-12-11-freestyle-world-v-united-states-81');
  assert.equal(ch.type, 'docket');
  assert.equal(ch.case, 'freestyle-world-v-united-states');
  assert.equal(ch.text, 'ORDER (fixture): the parties shall file a joint status report on or before January 8, 2027. (test fixture text, not a real entry)');
  assert.ok(ch.title.startsWith('Freestyle World v. United States: ORDER (fixture): the parties shall file') && ch.title.endsWith('…') && ch.title.length < 150);
  assert.equal(ch.seed, false);

  // figures from the declaration's PDF
  const figures = read(dir, 'figures');
  assert.equal(figures.reports[0].asOf, '2026-12-08');
  assert.equal(figures.reports[0].refundedUsd, 132070000000);
  assert.equal(figures.reports[0].sourceShort, 'CBP declaration, ECF No. 80');
  assert.equal(figures.reports[0].filed, '2026-12-11');
  assert.equal(figures.reports[1].asOf, '2026-11-24', 'earlier reports are kept');
  assert.ok(changes.find((c) => c.type === 'figures' && c.id === '2026-12-11-cbp-figures-as-of-2026-12-08'));

  // slip opinion 26-148 is new; 26-123 (October) predates the seeded record and is only remembered
  const slip = changes.filter((c) => /slip-op/.test(c.id));
  assert.deepEqual(slip.map((c) => c.id), ['2026-12-11-freestyle-world-v-united-states-slip-op-26-148']);
  assert.equal(slip[0].sourceUrl, 'https://www.cit.uscourts.gov/sites/cit/files/26-148.pdf');
  assert.equal(out.added, 4);

  const state = loadState(dir);
  assert.equal(state.courtlistener.count, cl.length);
  assert.equal(state.courtlistener.day, '2026-12-11');

  // second run with the same responses: nothing new, content files untouched
  const snap = snapshot(dir, ['state.json']);
  const again = await run(opts(dir, fetch));
  assert.equal(again.added, 0);
  assert.equal(snapshot(dir, ['state.json']), snap);
  assert.equal(loadState(dir).courtlistener.count, cl.length * 2, 'the request counter keeps counting');
});

test('dockets: cases without courtlistenerId are skipped', async () => {
  const dir = tempData();
  const fetch = fakeFetch(routes());
  await run(opts(dir, fetch));
  const ids = read(dir, 'cases').filter((c) => c.courtlistenerId).map((c) => String(c.courtlistenerId));
  for (const c of fetch.calls.filter((x) => x.url.includes('docket-entries'))) assert.ok(ids.some((id) => c.url.includes(`docket=${id}&`)));
  assert.equal(read(dir, 'cases').find((c) => c.slug === 'fff-associates-v-trump').entries.length, 1);
});

test('dockets: malformed or failed responses throw and leave content data untouched', async () => {
  for (const [name, bad, why] of [
    ['html error page', '<html><body><h1>502 Bad Gateway</h1></body></html>', /not JSON/],
    ['no results list', { detail: 'Something else' }, /no results list/],
    ['server error', { status: 500, body: 'oops' }, /HTTP 500/],
    ['bad token', { status: 400, body: '{"detail":"Invalid"}' }, /HTTP 400/],
  ]) {
    const dir = tempData();
    const snap = snapshot(dir, ['state.json']);
    await assert.rejects(run(opts(dir, fakeFetch(routes({ others: bad })))), why, name);
    assert.equal(snapshot(dir, ['state.json']), snap, name);
    assert.ok(loadState(dir).courtlistener.count >= 2, 'requests made before the failure are still counted');
  }
  const dir = tempData();
  const snap = snapshot(dir);
  await assert.rejects(run(opts(dir, fakeFetch(routes()), { token: '' })), /COURTLISTENER_TOKEN/);
  assert.equal(snapshot(dir), snap);
});

test('dockets: entries with missing fields are ignored, never stored', async () => {
  const dir = tempData();
  const junk = { results: [{ id: 1, date_filed: '2026-12-11', entry_number: 90, description: '' }, { id: 2, date_filed: 'soon', entry_number: 91, description: 'x' }, { date_filed: '2026-12-11', description: 'no id' }, null].filter(Boolean) };
  const out = await run(opts(dir, fakeFetch(routes({ freestyle: junk, slip: fixture('slip-opinions.html').replace('Freestyle World, Inc. v. United States<br />', 'Other Co. v. United States<br />').replace('<td>26-01088</td><td>Eaton</td><td>1581(i)</td></tr>', '<td>20-00001</td><td>Eaton</td><td>1581(i)</td></tr>') }))));
  assert.equal(out.added, 0);
});

test('dockets: a figures failure is soft: entries are saved, figures stay, the run succeeds', async () => {
  for (const pdf of [new TextEncoder().encode('<html>denied</html>'), makePdf(fixture('figures-declaration.txt').replace('$132.07 billion', '$13.07 billion').split('\n')), { status: 404, body: 'gone' }]) {
    const dir = tempData();
    const logs = [];
    const out = await run(opts(dir, fakeFetch(routes({ pdf })), { log: (m) => logs.push(m) }));
    assert.equal(out.added, 3, 'two docket entries and the slip opinion');
    assert.equal(read(dir, 'figures').reports[0].asOf, '2026-11-24');
    assert.ok(logs.some((l) => /figures/.test(l)), 'the reason is logged');
  }
});

test('dockets: an unreadable slip-opinions page does not lose docket data', async () => {
  const dir = tempData();
  const out = await run(opts(dir, fakeFetch(routes({ slip: '<html>maintenance</html>' }))));
  assert.equal(out.added, 3);
  assert.equal(loadState(dir).slip.failingSince, '2026-12-11');
  // still failing three days later: the job fails once that day so the owner is told
  const later = new Date(NOW.getTime() + 3 * 86400000);
  await assert.rejects(run(opts(dir, fakeFetch(routes({ slip: '<html>maintenance</html>' })), { now: later })), /slip-opinions page has been unreadable since 2026-12-11/);
  assert.equal((await run(opts(dir, fakeFetch(routes({ slip: '<html>maintenance</html>' })), { now: later }))).added, 0, 'only one alert a day');
});

test('courtlistener: the daily and hourly budgets are respected and persisted', async () => {
  const dir = tempData();
  const s = loadState(dir);
  s.courtlistener = { day: '2026-12-11', count: DAY_LIMIT, recent: [] };
  saveState(dir, s);
  const fetch = fakeFetch(routes());
  const snap = snapshot(dir, ['state.json']);
  const out = await run(opts(dir, fetch));
  assert.equal(fetch.calls.filter((c) => c.url.includes('/api/rest/')).length, 0, 'no API request once the daily budget is used');
  assert.equal(snapshot(dir, ['state.json']) === snap || out.added === 1, true); // only the slip opinion (another site) can be new
  assert.equal(loadState(dir).courtlistener.count, DAY_LIMIT);

  // a new Eastern day resets the count
  const fetch2 = fakeFetch(routes());
  await run(opts(dir, fetch2, { now: new Date(NOW.getTime() + 86400000) }));
  assert.ok(fetch2.calls.filter((c) => c.url.includes('/api/rest/')).length > 0);

  // hourly window
  const state = emptyState();
  let t = NOW.getTime();
  const client = makeClient({ fetch: fakeFetch([['', { results: [] }]]), sleep: noSleep, state, now: () => new Date(t), token: 'k' });
  for (let i = 0; i < HOUR_LIMIT; i++) await client.get('/x/');
  assert.equal(client.left(), 0);
  await assert.rejects(client.get('/x/'), BudgetError);
  t += 3600001;
  assert.ok(client.left() > 0, 'the hourly window slides');
  assert.equal(state.courtlistener.count, HOUR_LIMIT);
  assert.ok(DAY_LIMIT <= 125 && HOUR_LIMIT <= 50);
});

test('courtlistener: requests are spaced 15 s apart (5 a minute allowed)', async () => {
  const sleeps = [];
  const client = makeClient({ fetch: fakeFetch([['', { results: [] }]]), sleep: async (ms) => { sleeps.push(ms); }, state: emptyState(), now: () => NOW, token: 'k' });
  await client.get('/a/'); await client.get('/b/'); await client.get('/c/');
  assert.deepEqual(sleeps, [15000, 15000]);
});

test('courtlistener: falls back to the search API when docket-entries is not permitted, and remembers it', async () => {
  const state = emptyState();
  const fetch = fakeFetch([
    ['docket-entries', { status: 403, body: '{"detail":"You do not have permission to perform this action."}' }],
    ['search/?type=rd', { results: [{ docket_entry_id: 9, entry_date_filed: '2026-12-11', entry_number: 5, document_number: '5', attachment_number: null, description: 'Order (fixture).', is_available: true, filepath_local: 'recap/gov.uscourts.cit.1/gov.uscourts.cit.1.5.0.pdf' }, { docket_entry_id: 9, entry_date_filed: '2026-12-11', entry_number: 5, attachment_number: 1, description: 'Exhibit' }] }],
  ]);
  const client = makeClient({ fetch, sleep: noSleep, state, now: () => NOW, token: 'k' });
  const got = await latestEntries(client, 123, 'https://www.courtlistener.com/docket/123/x/');
  assert.deepEqual(got, [{ id: 9, date: '2026-12-11', number: 5, text: 'Order (fixture).', pdfUrl: 'https://storage.courtlistener.com/recap/gov.uscourts.cit.1/gov.uscourts.cit.1.5.0.pdf', url: 'https://storage.courtlistener.com/recap/gov.uscourts.cit.1/gov.uscourts.cit.1.5.0.pdf' }]);
  assert.equal(state.courtlistener.viaSearch, true);
  await latestEntries(client, 123, 'https://www.courtlistener.com/docket/123/x/');
  assert.equal(fetch.calls.filter((c) => c.url.includes('docket-entries')).length, 1);
});

test('pickNew: first visit takes only entries after the newest stored one; later visits take unseen ids', () => {
  const stored = [{ date: '2026-12-10', number: 79, text: 'a' }, { date: '2026-12-09', number: 77, text: 'b' }];
  const fetched = [{ id: 5, date: '2026-12-11', number: 80, text: 'n' }, { id: 4, date: '2026-12-10', number: 79, text: 'a2' }, { id: 3, date: '2026-12-10', number: null, text: 'minute order' }, { id: 2, date: '2026-12-09', number: 78, text: 'old' }];
  assert.deepEqual(pickNew(fetched, stored, null).map((e) => e.id), [5]);
  assert.deepEqual(pickNew(fetched, stored, ['5', '4', '2']).map((e) => e.id), [3]);
  assert.deepEqual(pickNew(fetched, stored, ['5', '4', '3', '2']).map((e) => e.id), []);
});

test('pickNew: on the first visit a hand-entered entry without a number is not added again from the docket', () => {
  const stored = [{ date: '2026-08-11', number: null, text: 'Order entered on 8/11/2026 (hand-written summary)' }, { date: '2026-06-04', number: 99, text: 'm' }];
  const fetched = [{ id: 9, date: '2026-08-12', number: 111, text: 'Transcript' }, { id: 8, date: '2026-08-11', number: 110, text: 'Order entered on 8/11/2026: ORDERED that ...' }];
  assert.deepEqual(pickNew(fetched, stored, null).map((e) => e.id), [9]);
  const two = [...fetched, { id: 7, date: '2026-08-11', number: 112, text: 'a second filing that day' }];
  assert.deepEqual(pickNew(two, stored, null).map((e) => e.id), [9, 7], 'only as many as there are hand-entered entries that day');
  assert.deepEqual(pickNew(fetched, stored, ['9']).map((e) => e.id), [8], 'later visits go by seen ids as before');
});

test('slip opinions: table parsing and matching to tracked cases', () => {
  const ops = parseSlipOpinions(fixture('slip-opinions.html'), 'https://www.cit.uscourts.gov/content/slip-opinions-2026');
  assert.equal(ops.length, 4);
  assert.deepEqual(ops[0], { number: '26-148', caption: 'Freestyle World, Inc. v. United States', note: 'Fixture row', date: '2026-12-11', courtNo: '26-01088', judge: 'Eaton', url: 'https://www.cit.uscourts.gov/sites/cit/files/26-148.pdf' });
  assert.equal(ops[2].url, null, 'confidential opinions have no link');
  assert.throws(() => parseSlipOpinions('<html>Access denied</html>', 'x'), /no table/);
  assert.throws(() => parseSlipOpinions('<table><tr><td>a</td></tr></table>', 'x'), /no opinion rows/);
  assert.equal(citNo('1:26-cv-01088'), '26-01088');
  const cases = [{ slug: 'a', court: 'United States Court of International Trade', docketNumber: '1:26-cv-01088', crumb: 'Freestyle World, Inc. v. United States' }, { slug: 'b', court: 'Supreme Court of the United States', docketNumber: '24-1287', crumb: 'X v. Y' }];
  assert.equal(matchCase(ops[0], cases).slug, 'a');
  assert.equal(matchCase({ courtNo: 'Consol. 26-01088 & 26-01606', caption: 'Other' }, cases).slug, 'a');
  assert.equal(matchCase({ courtNo: '26-010881', caption: 'Other' }, cases), null);
  assert.equal(matchCase(ops[1], cases), null);
});
