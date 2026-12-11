// Court dockets for the cases in data/cases.json (CourtListener REST API v4, one request per case),
// the Court of International Trade's slip-opinions page, and CBP's headline figures when a new CBP
// declaration with a free PDF appears on the Freestyle World docket.
import { makeHttp } from './lib/http.mjs';
import { openStore, addChange, loadState, saveState, markSeen, wasSeen } from './lib/store.mjs';
import { makeClient, latestEntries, pickNew, BudgetError } from './lib/courtlistener.mjs';
import { parseSlipOpinions, matchCase, slipUrl, citNo } from './lib/slip.mjs';
import { extractFigures, buildReport, describeReport, courtStamp } from './lib/figures.mjs';
import { clip, todayET } from './lib/util.mjs';
import { cli, isMain } from './lib/cli.mjs';

export const FIGURES_CASE = 'freestyle-world-v-united-states';
export const CBP_REPORT = /Declaration of .*Lord|progress report|status report.*CAPE/i;
const byNewest = (a, b) => (a.date === b.date ? (a.number != null && b.number != null ? b.number - a.number : 0) : a.date < b.date ? 1 : -1);
const later = (a, b) => (!a || (b && b > a) ? b : a);

/** applies new entries to a case record; returns the entries added */
export function applyEntries({ item, fetched, state, changes, tracks, log }) {
  const key = `docket:${item.courtlistenerId}`;
  const fresh = pickNew(fetched, item.entries, state.seen[key] ? state.seen[key] : null);
  // a filing that was listed without a free PDF and now has one: point the stored entry at the PDF
  for (const e of fetched) if (e.pdfUrl && e.number != null) { const old = item.entries.find((x) => x.number === e.number && x.date === e.date && /courtlistener\.com\/docket\//.test(x.url || '')); if (old) old.url = e.pdfUrl; }
  for (const e of [...fresh].reverse()) {
    item.entries.push({ date: e.date, number: e.number, text: e.text, url: e.url });
    addChange(changes, {
      id: `${e.date}-${item.slug}-${e.number != null ? e.number : 'e' + e.id}`, date: e.date, type: 'docket',
      title: `${item.short}: ${clip(e.text, 110)}`, text: e.text, sourceUrl: e.url, case: item.slug,
    });
    item.lastActivity = later(item.lastActivity, e.date);
    item.updated = later(item.updated, e.date);
    const track = item.trackId && tracks.find((t) => t.id === item.trackId);
    if (track) track.lastChanged = later(track.lastChanged, e.date);
    log(`  new: ${item.short} ${e.date} #${e.number ?? '-'} ${clip(e.text, 70)}`);
  }
  if (fresh.length) item.entries.sort(byNewest);
  markSeen(state, key, fetched.map((e) => e.id), 200);
  return fresh;
}

/** tries to read CBP's figures from one filing; never throws. Returns 'added' | 'rejected' | 'retry' */
async function tryFigures({ cand, item, store, changes, http, pdfToText, log }) {
  const figures = store.get('figures');
  let text;
  try {
    text = await pdfToText(await http.bytes(cand.pdfUrl));
  } catch (e) {
    log(`  figures: could not read ${cand.pdfUrl}: ${e.message}; will try again`);
    return 'retry';
  }
  const stamp = courtStamp(text);
  const filed = stamp.filed || cand.date;
  const ecf = cand.number ?? stamp.ecf;
  const previous = figures.reports[0] || null;
  const res = extractFigures(text, { previous, filed });
  if (!res.ok || ecf == null) {
    log(`::warning::figures not updated from ECF No. ${ecf ?? '?'} (${cand.pdfUrl}): ${res.ok ? 'no ECF number' : res.reasons.join('; ')}. The previous figures stay, with their as-of date.`);
    return 'rejected';
  }
  const report = buildReport(res.figures, { filed, ecf, sourceUrl: cand.pdfUrl, caseName: item.crumb || item.short, caseNo: citNo(item.docketNumber) || item.docketNumber, previous });
  figures.reports.unshift(report);
  const d = describeReport(report);
  addChange(changes, { id: `${filed}-cbp-figures-as-of-${report.asOf}`, date: filed, type: 'figures', title: d.title, text: d.text, sourceUrl: `${cand.pdfUrl}#page=1`, case: item.slug });
  log(`  figures: new report as of ${report.asOf} from ECF No. ${ecf}`);
  return 'added';
}

/** new slip opinions for tracked CIT cases -> change records. Returns the number added. */
export async function checkSlipOpinions({ http, cases, changes, state, now, log, baseline = {} }) {
  const year = todayET(now).slice(0, 4);
  const url = slipUrl(year);
  let html;
  try {
    html = await http.text(url);
  } catch (e) {
    if (e.status === 404 && todayET(now).slice(5, 7) === '01') { log(`  slip opinions: no ${year} page yet`); return 0; }
    throw e;
  }
  const ops = parseSlipOpinions(html, url);
  const first = !state.seen.slip;
  let added = 0;
  for (const op of ops.reverse()) {
    if (wasSeen(state, 'slip', op.number)) continue;
    const c = matchCase(op, cases);
    if (c && !op.date) { log(`  slip opinions: ${op.number} matches ${c.short} but its date is unreadable; will look again`); continue; }
    markSeen(state, 'slip', op.number, 600);
    if (!c || (first && !(op.date > (baseline[c.slug] ?? c.lastActivity ?? '')))) continue; // first run: older opinions are already in the seeded record
    const src = op.url || `${url}#${op.number}`;
    const rec = addChange(changes, {
      id: `${op.date}-${c.slug}-slip-op-${op.number}`, date: op.date, type: 'docket', case: c.slug,
      title: `${c.short}: Slip Op. ${op.number} issued by the Court of International Trade`,
      text: `Slip Op. ${op.number}: ${op.caption}${op.note ? ` (${op.note})` : ''}. Court No. ${op.courtNo}. Judge: ${op.judge}.`, sourceUrl: src,
    });
    if (rec) { added++; c.lastActivity = later(c.lastActivity, op.date); c.updated = later(c.updated, op.date); log(`  new: Slip Op. ${op.number} ${op.caption}`); }
  }
  return added;
}

export async function run({ fetch, dataDir, now = new Date(), log = () => {}, sleep, token, pdfToText } = {}) {
  const store = openStore(dataDir);
  const state = loadState(store.dir);
  const cases = store.get('cases');
  const changes = store.get('changes');
  const tracks = store.get('tracks');
  const before = changes.length;
  const baseline = Object.fromEntries(cases.map((c) => [c.slug, c.lastActivity || '']));
  const started = Date.now();
  const clock = () => new Date(now.getTime() + (Date.now() - started)); // `now` is the start of the run
  const client = makeClient({ fetch, sleep, log, state, now: clock, token });
  const web = makeHttp({ fetch, sleep, log, spacingMs: 2000 });
  pdfToText = pdfToText || (await import('./lib/pdf.mjs')).pdfToText;
  state.figures = state.figures && Array.isArray(state.figures.pending) ? state.figures : { pending: [] };

  try {
    for (const item of cases.filter((c) => c.courtlistenerId)) {
      let fetched;
      try {
        fetched = await latestEntries(client, item.courtlistenerId, item.url);
      } catch (e) {
        if (e instanceof BudgetError) { log(`::warning::${e.message}; remaining cases wait for the next run`); break; }
        throw e;
      }
      const fresh = applyEntries({ item, fetched, state, changes, tracks, log });
      if (item.slug !== FIGURES_CASE) continue;
      // CBP reports: new filings that look like one, plus earlier ones still waiting for a free PDF
      const pending = state.figures.pending;
      for (const e of fresh) if (CBP_REPORT.test(e.text) && !pending.some((p) => p.id === e.id)) pending.push({ id: e.id, tries: 0 });
      for (const p of [...pending]) {
        const cand = fetched.find((e) => e.id === p.id);
        const drop = () => pending.splice(pending.indexOf(p), 1);
        p.tries++;
        if (!cand || !cand.pdfUrl) { if (!cand || p.tries > 40) drop(); else log(`  figures: ECF No. ${cand.number ?? '?'} has no free PDF yet`); continue; }
        const r = await tryFigures({ cand, item, store, changes, http: web, pdfToText, log });
        if (r !== 'retry' || p.tries > 12) drop();
      }
    }
  } catch (e) {
    saveState(store.dir, { ...loadState(store.dir), courtlistener: state.courtlistener }); // keep the request count honest
    throw e;
  }

  // Slip opinions come from a different site. If it is down, the docket data above is still saved.
  let slipError = null;
  state.slip = state.slip || { failingSince: '', lastAlert: '' };
  try {
    await checkSlipOpinions({ http: web, cases, changes, state, now, log, baseline });
    state.slip.failingSince = '';
  } catch (e) {
    const today = todayET(now);
    state.slip.failingSince = state.slip.failingSince || today;
    log(`::warning::CIT slip-opinions page could not be read (failing since ${state.slip.failingSince}): ${e.message}`);
    // tell the owner by failing the job, but only once a day and only after three days of failures
    if (state.slip.failingSince <= todayET(new Date(now.getTime() - 3 * 86400000)) && state.slip.lastAlert !== today) { state.slip.lastAlert = today; slipError = e; }
  }

  const added = changes.length - before;
  store.save();
  saveState(store.dir, state);
  const requests = client.count() + web.count();
  log(`[dockets] ${added} new record(s); CourtListener requests this run: ${client.count()}, today: ${client.used()}; other requests: ${web.count()}`);
  if (slipError) throw new Error(`CIT slip-opinions page has been unreadable since ${state.slip.failingSince}: ${slipError.message} (docket data was saved)`);
  return { added, requests };
}

if (isMain(import.meta.url)) cli('dockets', run);
