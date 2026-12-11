// After a deploy: tell IndexNow (Bing, Yandex, Seznam, Naver...) which pages changed.
// Reads the sitemaps in dist/, compares each page's <lastmod> with the one remembered in data/state.json
// from the previous deploy, and submits the new and changed URLs in one request.
//   node scripts/indexnow.mjs              submit changes (after deploy)
//   node scripts/indexnow.mjs --write-key  write dist/<key>.txt if the build did not (before deploy)
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeHttp } from './lib/http.mjs';
import { loadState, saveState, loadConfig, siteUrlOf, ROOT, dataDirOf } from './lib/store.mjs';
import { xmlBlocks, xmlTag } from './lib/util.mjs';
import { cli, isMain } from './lib/cli.mjs';

export const ENDPOINT = 'https://api.indexnow.org/indexnow';
const validKey = (k) => typeof k === 'string' && /^[A-Za-z0-9-]{8,128}$/.test(k);

/** { url: lastmod } for every page in the built sitemaps */
export function readSitemaps(distDir, siteUrl) {
  const local = (loc) => { const u = new URL(loc); return join(distDir, decodeURIComponent(u.pathname)); };
  const index = join(distDir, 'sitemap-index.xml');
  if (!existsSync(index)) throw new Error(`no sitemap-index.xml in ${distDir} (run the build first)`);
  const out = {};
  const children = xmlBlocks(readFileSync(index, 'utf8'), 'sitemap').map((b) => xmlTag(b, 'loc')).filter(Boolean);
  for (const child of children.length ? children : [`${siteUrl}/sitemap-index.xml`]) {
    const f = local(child);
    if (!existsSync(f)) throw new Error(`sitemap ${child} is listed but ${f} does not exist`);
    for (const u of xmlBlocks(readFileSync(f, 'utf8'), 'url')) {
      const loc = xmlTag(u, 'loc');
      if (loc.startsWith(siteUrl + '/') || loc === siteUrl) out[loc] = xmlTag(u, 'lastmod') || '';
    }
  }
  return out;
}

export async function run({ fetch, dataDir, distDir = join(ROOT, 'dist'), log = () => {}, sleep, config } = {}) {
  config = config || loadConfig();
  const key = config.indexNowKey;
  if (!key) { log('[indexnow] indexNowKey is not set in site.config.json: skipped'); return { added: 0, submitted: 0, note: 'skipped: no key' }; }
  if (!validKey(key)) throw new Error('indexNowKey must be 8 to 128 letters, digits or dashes');
  const siteUrl = siteUrlOf(config);
  const now = readSitemaps(distDir, siteUrl);
  if (!Object.keys(now).length) throw new Error('the sitemaps list no pages for ' + siteUrl);
  const dir = dataDirOf(dataDir);
  const state = loadState(dir);
  const old = state.indexnow.lastmods || {};
  const sameSite = state.indexnow.siteUrl === siteUrl && Object.keys(old).length > 0;
  // first run for this address: only the home page, so day one does not ping every URL
  const urls = sameSite ? Object.keys(now).filter((u) => !(u in old) || old[u] !== now[u]) : [`${siteUrl}/`];
  if (urls.length) {
    const http = makeHttp({ fetch, sleep, log, config });
    await http.request(ENDPOINT, {
      method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host: new URL(siteUrl).host, key, keyLocation: `${siteUrl}/${key}.txt`, urlList: urls.slice(0, 10000) }),
    });
  }
  state.indexnow = { siteUrl, lastmods: now };
  saveState(dir, state);
  log(`[indexnow] ${Object.keys(now).length} pages in the sitemaps, ${urls.length} submitted${sameSite ? '' : ' (first run for this address: home page only)'}`);
  return { added: 0, submitted: urls.length };
}

/** makes sure the key file is part of the upload; the build may already have written it */
export function writeKey({ distDir = join(ROOT, 'dist'), config = loadConfig(), log = () => {} } = {}) {
  const key = config.indexNowKey;
  if (!key) return false;
  if (!validKey(key)) throw new Error('indexNowKey must be 8 to 128 letters, digits or dashes');
  const f = join(distDir, `${key}.txt`);
  if (existsSync(f)) return false;
  writeFileSync(f, key);
  log(`[indexnow] wrote ${key}.txt`);
  return true;
}

if (isMain(import.meta.url)) {
  if (process.argv.includes('--write-key')) { try { writeKey({ log: console.log }); } catch (e) { console.error(`[indexnow] ${e.message}`); process.exitCode = 1; } }
  else cli('indexnow', run);
}
