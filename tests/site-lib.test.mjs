// The two pure libraries the pages and the route finder share: route rules and the interest estimate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findRoute, IEEPA_FROM, IEEPA_TO } from '../src/lib/route.js';
import { interestOn, addDays, daysBetween } from '../src/lib/interest.js';
import { ROOT } from './helpers.mjs';

const rates = JSON.parse(readFileSync(join(ROOT, 'data', 'rates.json'), 'utf8'));
const TODAY = '2026-12-11';
const base = { entryDate: '2025-08-01', liquidation: 'unliquidated', liquidationDate: '', ownSuit: false, reconFlag: 'no', drawback: false, today: TODAY };
const route = (over) => findRoute({ ...base, ...over });

test('route: no entry date, and entries outside the IEEPA duty period', () => {
  assert.equal(route({ entryDate: '' }).route, 'incomplete');
  assert.equal(route({ entryDate: addDays(IEEPA_FROM, -1) }).route, 'not-covered');
  assert.equal(route({ entryDate: addDays(IEEPA_TO, 1) }).route, 'not-covered');
  assert.equal(route({ entryDate: IEEPA_FROM }).route, 'phase-1');
  assert.equal(route({ entryDate: IEEPA_TO }).route, 'phase-1');
  assert.equal(IEEPA_FROM, '2025-02-04');
  assert.equal(IEEPA_TO, '2026-02-23');
});

test('route: Phase 1 covers unliquidated entries and entries within 80 days of liquidation (CSMS #68340863)', () => {
  assert.equal(route({ liquidation: 'unliquidated' }).route, 'phase-1');
  assert.equal(route({ liquidation: 'liquidated', liquidationDate: addDays(TODAY, -80) }).route, 'phase-1');
  assert.equal(route({ liquidation: 'liquidated', liquidationDate: addDays(TODAY, -1) }).route, 'phase-1');
  assert.deepEqual(route({}).trackIds, ['cape-phase-1']);
});

test('route: Phase 2 covers entries flagged for reconciliation with no reconciliation entry filed (CSMS #69035485)', () => {
  const r = route({ reconFlag: 'flagged' });
  assert.equal(r.route, 'phase-2');
  assert.deepEqual(r.trackIds, ['cape-phase-2']);
  assert.equal(route({ reconFlag: 'flagged', liquidation: 'liquidated', liquidationDate: addDays(TODAY, -30) }).route, 'phase-2');
});

test('route: a reconciliation entry on file or drawback means a future phase, whatever else is true', () => {
  assert.equal(route({ reconFlag: 'flagged-filed' }).route, 'future-phase');
  assert.equal(route({ drawback: true }).route, 'future-phase');
  assert.equal(route({ drawback: true, liquidation: 'liquidated', liquidationDate: addDays(TODAY, -200), ownSuit: true }).route, 'future-phase');
});

test('route: more than 80 days after liquidation: Phase 3 with an own court order, otherwise the class action', () => {
  const old = { liquidation: 'liquidated', liquidationDate: addDays(TODAY, -81) };
  const p3 = route({ ...old, ownSuit: true });
  assert.equal(p3.route, 'phase-3');
  assert.deepEqual(p3.trackIds, ['cape-phase-3']);
  const cls = route({ ...old, ownSuit: false });
  assert.equal(cls.route, 'class');
  assert.deepEqual(cls.trackIds, ['class-action-freestyle-world', 'federal-circuit-appeal']);
  assert.equal(route({ ...old, ownSuit: true, reconFlag: 'flagged' }).route, 'phase-3', 'the reconciliation flag does not reopen CAPE Phase 2 after 80 days');
});

test('route: unknown liquidation status asks for it first; every result has a title and steps', () => {
  assert.equal(route({ liquidation: 'unknown' }).route, 'need-liquidation');
  assert.equal(route({ liquidation: 'liquidated', liquidationDate: '' }).route, 'need-liquidation');
  const tracks = JSON.parse(readFileSync(join(ROOT, 'data', 'tracks.json'), 'utf8')).map((t) => t.id);
  for (const over of [{}, { reconFlag: 'flagged' }, { drawback: true }, { liquidation: 'unknown' }, { liquidation: 'liquidated', liquidationDate: '2026-01-01' }, { liquidation: 'liquidated', liquidationDate: '2026-01-01', ownSuit: true }, { entryDate: '2024-01-01' }]) {
    const r = route(over);
    assert.ok(r.title && r.next.length > 0, r.route);
    for (const id of r.trackIds) assert.ok(tracks.includes(id), `${id} is a track in data/tracks.json`);
  }
});

test('interest: $1,000 from 2025-04-15 to 2026-12-11 with data/rates.json', () => {
  const corp = interestOn(1000, '2025-04-15', '2026-12-11', rates, true);
  const non = interestOn(1000, '2025-04-15', '2026-12-11', rates, false);
  assert.equal(corp.interest.toFixed(2), '101.81');
  assert.equal(non.interest.toFixed(2), '120.22');
  assert.equal(corp.days, daysBetween('2025-04-15', '2026-12-11'));
  assert.equal(corp.days, 605);
  assert.equal(corp.lastRateUsed.from, '2026-10-01');
});

test('interest: edge cases', () => {
  assert.deepEqual(interestOn(1000, '2026-01-01', '2026-01-01', rates), { interest: 0, days: 0, lastRateUsed: null });
  assert.equal(interestOn(0, '2025-04-15', '2026-12-11', rates).interest, 0);
  assert.equal(interestOn(1000, '2026-12-11', '2025-04-15', rates).interest, 0);
  // one day at 6% in a 365-day year
  assert.ok(Math.abs(interestOn(1000, '2025-05-01', '2025-05-02', rates, true).interest - 1000 * 0.06 / 365) < 1e-9);
  // after the last published quarter the last rate is carried forward
  const last = [...rates].sort((a, b) => (a.from < b.from ? -1 : 1)).pop();
  const beyond = interestOn(1000, addDays(last.to, 1), addDays(last.to, 31), rates, true);
  assert.equal(beyond.days, 30);
  assert.equal(beyond.lastRateUsed.from, last.from);
  assert.ok(beyond.interest > 0);
  // quarters are contiguous, so no day falls between two rows
  const sorted = [...rates].sort((a, b) => (a.from < b.from ? -1 : 1));
  for (let i = 1; i < sorted.length; i++) assert.equal(addDays(sorted[i - 1].to, 1), sorted[i].from);
});
