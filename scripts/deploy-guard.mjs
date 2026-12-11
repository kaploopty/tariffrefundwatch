// Decides whether this run should build and deploy, and prints "deploy=true" or "deploy=false".
//   node scripts/deploy-guard.mjs          deploy when the content data differs from the last deployed data
//   node scripts/deploy-guard.mjs --force  deploy even if the data is the same (build-only runs, code changes)
//   node scripts/deploy-guard.mjs --done   after a successful deploy: remember what was deployed
// At most 15 deploys per US Eastern day: Cloudflare Pages' free plan allows 500 builds a month.
// The counter goes up each time the answer is true.
import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { loadState, saveState, dayCounter, dataDirOf } from './lib/store.mjs';
import { isMain } from './lib/cli.mjs';

export const MAX_DEPLOYS_PER_DAY = 15;

/** fingerprint of the content data: every data/*.json except state.json */
export function dataHash(dataDir) {
  const dir = dataDirOf(dataDir);
  const h = createHash('sha256');
  for (const f of readdirSync(dir).sort()) if (f.endsWith('.json') && f !== 'state.json') h.update(f).update(readFileSync(join(dir, f)));
  return h.digest('hex').slice(0, 32);
}

export function guard({ dataDir, now = new Date(), max = MAX_DEPLOYS_PER_DAY, force = false } = {}) {
  const state = loadState(dataDir);
  const c = dayCounter(state, 'deploys', now);
  if (!force && c.dataHash && c.dataHash === dataHash(dataDir)) return { deploy: false, count: c.count, reason: 'the data is the same as the last deploy' };
  if (c.count >= max) return { deploy: false, count: c.count, reason: `deploy limit reached (${c.count} today); the first run after midnight ET will publish` };
  c.count++;
  saveState(dataDir, state);
  return { deploy: true, count: c.count };
}

/** call after a successful deploy */
export function done({ dataDir, now = new Date() } = {}) {
  const state = loadState(dataDir);
  dayCounter(state, 'deploys', now).dataHash = dataHash(dataDir);
  saveState(dataDir, state);
}

if (isMain(import.meta.url)) {
  if (process.argv.includes('--done')) { done(); console.log('deploy recorded'); }
  else {
    const r = guard({ force: process.argv.includes('--force') });
    console.log(`deploy=${r.deploy}`);
    if (r.reason) console.log(r.reason);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `deploy=${r.deploy}\n`);
  }
}
