// Daily email digest through Buttondown. Sends one email listing the change records found since the last
// digest. Does nothing (exit 0) when BUTTONDOWN_API_KEY is not set or there is nothing new.
import { makeHttp } from './lib/http.mjs';
import { openStore, loadState, saveState, loadConfig, siteUrlOf } from './lib/store.mjs';
import { todayET, addDays } from './lib/util.mjs';
import { dLong } from '../src/lib/format.js';
import { cli, isMain } from './lib/cli.mjs';

export const ENDPOINT = 'https://api.buttondown.com/v1/emails';
const LABEL = { docket: 'Court docket', csms: 'CBP message', sec: 'SEC filing', fr: 'Federal Register', congress: 'Congress', suit: 'New lawsuit', figures: 'CBP figures' };
const md = (s) => String(s).replace(/([\\\[\]*_`])/g, '\\$1');

/** records that go into today's email: found by the scripts, dated within the last 3 days, not sent before */
export function pending(changes, state, today) {
  const sent = new Set(state.digest.sentIds || []);
  return changes.filter((c) => c.seed === false && c.date >= addDays(today, -3) && c.date <= today && !sent.has(c.id))
    .sort((a, b) => (a.date === b.date ? (a.id < b.id ? -1 : 1) : a.date < b.date ? 1 : -1));
}

export function compose(items, siteUrl, today) {
  const lines = items.map((c) => `- ${dLong(c.date)} · ${LABEL[c.type] || 'Change'}: [${md(c.title)}](${siteUrl}/changes/${c.id}/)`);
  return {
    subject: `Tariff refund changes, ${dLong(today)}`,
    body: `<!-- buttondown-editor-mode: plaintext -->\n${items.length} change${items.length === 1 ? '' : 's'} recorded since the last email:\n\n${lines.join('\n')}\n\nEvery item links to its record and source. Full change log: ${siteUrl}/changes/\n`,
  };
}

export async function run({ fetch, dataDir, now = new Date(), log = () => {}, sleep, apiKey = process.env.BUTTONDOWN_API_KEY, config } = {}) {
  if (!apiKey) { log('[digest] BUTTONDOWN_API_KEY is not set: skipped'); return { added: 0, sent: 0, note: 'skipped: no API key' }; }
  const store = openStore(dataDir);
  const state = loadState(store.dir);
  const today = todayET(now);
  if (state.digest.lastSent === today) { log('[digest] already sent today'); return { added: 0, sent: 0, note: 'already sent today' }; }
  const items = pending(store.get('changes'), state, today);
  if (!items.length) { log('[digest] nothing new: no email'); return { added: 0, sent: 0, note: 'nothing new' }; }
  const siteUrl = siteUrlOf(config || loadConfig());
  const http = makeHttp({ fetch, sleep, log, retries: 0, config }); // no retry: a repeated POST could send the email twice
  const res = await http.json(ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Token ${apiKey}`, 'Content-Type': 'application/json', 'X-Buttondown-Live-Dangerously': 'true' },
    body: JSON.stringify({ ...compose(items, siteUrl, today), status: 'about_to_send' }),
  });
  state.digest.lastSent = today;
  state.digest.sentIds = [...(state.digest.sentIds || []), ...items.map((c) => c.id)].slice(-500);
  saveState(store.dir, state);
  log(`[digest] sent ${items.length} change(s)${res && res.id ? ` as ${res.id}` : ''}`);
  return { added: 0, sent: items.length, requests: http.count() };
}

if (isMain(import.meta.url)) cli('digest', run);
