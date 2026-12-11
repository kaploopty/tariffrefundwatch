// Once a day: (a) look for newly filed Court of International Trade suits by tracked companies,
// (b) refresh about 30 company dockets in rotation, (c) write the daily heartbeat (meta.lastChecked).
import { openStore, addChange, loadState, saveState, markSeen } from './lib/store.mjs';
import { makeClient, latestEntries, pickNew, docketIdFromUrl, BudgetError, SITE } from './lib/courtlistener.mjs';
import { clip, todayET, addDays, isoNow, isIsoDate, must } from './lib/util.mjs';
import { cli, isMain } from './lib/cli.mjs';

export const ROTATION_PER_NIGHT = 30;
export const KEEP_ENTRIES = 20;
const later = (a, b) => (!a || (b && b > a) ? b : a);

const SUFFIX = /\b(incorporated|inc|corporation|corp|company|co|llc|l l c|ltd|limited|plc|lp|llp|s a|n v|ag|se|gmbh|holdings?|et al|the)\b/g;
/** 'Costco Wholesale Corporation' -> 'costco wholesale' (for exact comparison only) */
export const coreName = (s) => String(s ?? '').toLowerCase().replace(/&/g, ' and ').replace(/['’.]/g, '').replace(/[^a-z0-9]+/g, ' ').replace(SUFFIX, ' ').replace(/\s+/g, ' ').trim();
/** plaintiff side of a caption: 'A, Inc. v. United States' -> 'A, Inc.' */
export const plaintiffOf = (caseName) => String(caseName ?? '').split(/\s+v\.?\s+/i)[0].trim();

/**
 * Exact match only: the plaintiff's name (or a listed party's), without corporate suffixes, must equal the
 * company's legal name or short name. 'Apple Rubber Products Inc.' does not match Apple.
 */
export function matchCompany(result, companies) {
  const names = [plaintiffOf(result.caseName), ...(Array.isArray(result.party) ? result.party : [])].map(coreName).filter(Boolean);
  return companies.find((c) => [c.legalName, c.name].map(coreName).filter(Boolean).some((n) => names.includes(n))) || null;
}

const quoted = (s) => `"${String(s).replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim()}"`;
/** search string: the tracked names, each as an exact phrase */
export const searchQuery = (names) => names.map(quoted).join(' OR ');

/** (a) new suits. Returns the number of change records added. */
export async function findSuits({ client, companies, directoryOnly, changes, state, now, log }) {
  const targets = companies.filter((c) => !c.ownSuit);
  const names = [...new Set([...targets.map((c) => c.legalName || c.name), ...directoryOnly.map((d) => d.name)].filter(Boolean))];
  if (!names.length) return 0;
  const after = addDays(todayET(now), -30);
  const [y, m, d] = after.split('-');
  const res = await client.get(`/search/?type=r&court=cit&filed_after=${encodeURIComponent(`${m}/${d}/${y}`)}&order_by=${encodeURIComponent('dateFiled desc')}&q=${encodeURIComponent(searchQuery(names))}`);
  must(res && Array.isArray(res.results), 'CourtListener search: no results list in the response');
  let added = 0;
  for (const r of res.results) {
    const filed = typeof r.dateFiled === 'string' ? r.dateFiled.slice(0, 10) : null;
    if (!r.caseName || !r.docket_id || !isIsoDate(filed) || filed < after) continue;
    if (r.court_id && r.court_id !== 'cit') continue;
    const path = typeof r.docket_absolute_url === 'string' && r.docket_absolute_url.startsWith('/docket/') ? r.docket_absolute_url : `/docket/${r.docket_id}/`;
    const url = SITE + path;
    const c = matchCompany(r, targets);
    if (!c) {
      const key = String(r.docket_id);
      if (!(state.seen.suitCandidates || []).includes(key)) log(`  candidate (not added; needs a hand check): ${r.caseName}, ${r.docketNumber || ''}, filed ${filed}, ${url}`);
      markSeen(state, 'suitCandidates', key, 300);
      continue;
    }
    if (c.ownSuit) continue; // two results for one company in the same run: keep the first (newest)
    c.ownSuit = { caseName: r.caseName, court: 'U.S. Court of International Trade', docketNumber: r.docketNumber || '', filed, judge: r.assignedTo || '', url, urlLabel: 'CourtListener / RECAP', entries: [] };
    c.updated = later(c.updated, filed);
    addChange(changes, {
      id: `${filed}-${c.slug}-suit-filed`, date: filed, type: 'suit', company: c.slug,
      title: `${c.name}: ${r.caseName} filed in the Court of International Trade`,
      text: `${r.caseName}${r.docketNumber ? `, No. ${r.docketNumber}` : ''}, U.S. Court of International Trade, filed ${filed}.`, sourceUrl: url,
    });
    added++;
    log(`  new suit: ${c.name}: ${r.caseName} (${url})`);
  }
  return added;
}

/** (b) rotation over company dockets on CourtListener. Returns the number of change records added. */
export async function rotateDockets({ client, companies, changes, state, log, perNight = ROTATION_PER_NIGHT }) {
  const list = companies.filter((c) => c.ownSuit && docketIdFromUrl(c.ownSuit.url)).sort((a, b) => (a.slug < b.slug ? -1 : 1));
  if (!list.length) return 0;
  const n = Math.min(perNight, list.length);
  let pointer = Number.isInteger(state.rotation.pointer) ? state.rotation.pointer % list.length : 0;
  let added = 0;
  for (let i = 0; i < n; i++) {
    const c = list[pointer];
    const suit = c.ownSuit;
    const id = docketIdFromUrl(suit.url);
    let fetched;
    try {
      fetched = await latestEntries(client, id, suit.url);
    } catch (e) {
      if (e instanceof BudgetError) { log(`::warning::${e.message}; the rotation continues tomorrow from ${c.slug}`); break; }
      throw e;
    }
    pointer = (pointer + 1) % list.length;
    suit.entries = Array.isArray(suit.entries) ? suit.entries : [];
    const key = `docket:${id}`;
    const firstVisit = !state.seen[key];
    // first visit: fill the list without change records (these are not new filings, only newly listed here)
    const fresh = firstVisit ? pickNew(fetched, suit.entries, []) : pickNew(fetched, suit.entries, state.seen[key]);
    for (const e of [...fresh].reverse()) {
      suit.entries.push({ date: e.date, number: e.number, text: e.text, url: e.url });
      if (firstVisit) continue;
      addChange(changes, {
        id: `${e.date}-${c.slug}-suit-${e.number != null ? e.number : 'e' + e.id}`, date: e.date, type: 'docket', company: c.slug,
        title: `${c.name}: ${clip(e.text, 110)}`, text: e.text, sourceUrl: e.url,
      });
      added++;
      log(`  new: ${c.name} ${e.date} #${e.number ?? '-'} ${clip(e.text, 70)}`);
    }
    if (fresh.length) {
      suit.entries.sort((a, b) => (a.date === b.date ? (a.number != null && b.number != null ? b.number - a.number : 0) : a.date < b.date ? 1 : -1));
      suit.entries = suit.entries.slice(0, KEEP_ENTRIES);
      suit.lastActivity = later(suit.lastActivity, suit.entries[0].date);
      c.updated = later(c.updated, suit.lastActivity);
    }
    markSeen(state, key, fetched.map((e) => e.id), 200);
  }
  state.rotation.pointer = pointer;
  return added;
}

export async function run({ fetch, dataDir, now = new Date(), log = () => {}, sleep, token } = {}) {
  const store = openStore(dataDir);
  const state = loadState(store.dir);
  const started = Date.now();
  const clock = () => new Date(now.getTime() + (Date.now() - started));
  let added = 0, requests = 0, used = 0;
  try {
    const client = makeClient({ fetch, sleep, log, state, now: clock, token });
    const co = store.get('companies');
    const changes = store.get('changes');
    const before = changes.length;
    try {
      await findSuits({ client, companies: co.companies, directoryOnly: co.directoryOnly || [], changes, state, now, log });
      await rotateDockets({ client, companies: co.companies, changes, state, log });
    } catch (e) {
      if (!(e instanceof BudgetError)) throw e;
      log(`::warning::${e.message}`);
    }
    added = changes.length - before;
    requests = client.count();
    used = client.used();
  } catch (e) {
    // Nothing fetched is written. The request count and a heartbeat in state.json are, so the repository
    // still gets its daily commit (GitHub disables schedules after 60 idle days) without claiming a check.
    const s = loadState(store.dir);
    saveState(store.dir, { ...s, courtlistener: state.courtlistener, heartbeat: isoNow(now) });
    throw e;
  }
  // (c) heartbeat: the one write that happens every day
  store.get('meta').lastChecked = isoNow(now);
  state.heartbeat = isoNow(now);
  store.save();
  saveState(store.dir, state);
  log(`[suits] ${added} new record(s); CourtListener requests this run: ${requests}, today: ${used}`);
  return { added, requests };
}

if (isMain(import.meta.url)) cli('suits', run);
