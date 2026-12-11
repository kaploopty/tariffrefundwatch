// Checks the built site in dist/ and exits non-zero if anything is wrong. Run after `astro build` (npm run check).
// No dependencies beyond Node: pages are read with regular expressions and a very small tag scanner.
//
// What it checks
//   every HTML page   one <title>, a meta description, one <h1> (the widget is exempt), a canonical link that
//                     points at the page itself on the configured site address, JSON-LD that parses,
//                     real text inside <main> once scripts are removed (content does not depend on JavaScript)
//   across pages      no two indexable pages share a title; every internal link, image and script resolves to
//                     a file; every indexable page is in the XML sitemaps and nothing else is; every indexable
//                     page can be reached from the home page in at most 3 clicks
//   other files       XML is well formed (one root, balanced tags, escaped ampersands); JSON parses;
//                     the old site name appears nowhere; the IndexNow / Google files exist when configured
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = process.argv[2] ? join(process.cwd(), process.argv[2]) : join(ROOT, 'dist');
const config = JSON.parse(readFileSync(join(ROOT, 'site.config.json'), 'utf8'));
const SITE = config.siteUrl.replace(/\/+$/, '');
const MAX_CLICKS = 3;
const MIN_MAIN_TEXT = 40; // characters of visible text a page must have without JavaScript
const OLD_NAME = /refund[\s-]?radar/i;
const TEXT_FILE = /\.(html|xml|json|txt|csv|svg|js|css|webmanifest)$|^_headers$|^_redirects$/;

const problems = [];
const fail = (where, what) => problems.push(`${where}: ${what}`);

if (!existsSync(DIST)) { console.error(`check-site: ${DIST} does not exist. Run the build first.`); process.exit(1); }

// ---- collect files ------------------------------------------------------------------------------------------
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p); else files.push(relative(DIST, p).split(sep).join('/'));
  }
})(DIST);
const fileSet = new Set(files);
const read = (f) => readFileSync(join(DIST, f), 'utf8');

const googleFile = String(config.googleVerificationFile || '').trim();
const indexNowKey = String(config.indexNowKey || '').trim();
if (googleFile) {
  if (!fileSet.has(googleFile)) fail(googleFile, 'googleVerificationFile is set in site.config.json but the file was not built');
  else if (read(googleFile).trim() !== `google-site-verification: ${googleFile}`) fail(googleFile, 'unexpected content');
}
if (indexNowKey) {
  if (!fileSet.has(`${indexNowKey}.txt`)) fail(`${indexNowKey}.txt`, 'indexNowKey is set in site.config.json but the key file was not built');
  else if (read(`${indexNowKey}.txt`).trim() !== indexNowKey) fail(`${indexNowKey}.txt`, 'does not contain the key');
}

// ---- small helpers ----------------------------------------------------------------------------------------
const decode = (s) => s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos|nbsp);/gi, (m, e) => {
  e = e.toLowerCase();
  if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }[e];
});
/** attributes of one tag's source text, e.g. '<a href="/x/" rel=y>' -> {href:'/x/', rel:'y'} */
function attrs(tag) {
  const out = {};
  const re = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  const body = tag.replace(/^<[^\s>\/]+/, '').replace(/\/?>$/, '');
  let m;
  while ((m = re.exec(body))) out[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? '');
  return out;
}
/** every opening tag with the given name: [{...attributes}] */
const tags = (html, name) => (html.match(new RegExp(`<${name}(?=[\\s>/])[^>]*>`, 'gi')) || []).map(attrs);
const stripScripts = (html) => html.replace(/<script\b[\s\S]*?<\/script\s*>/gi, '').replace(/<style\b[\s\S]*?<\/style\s*>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
const visibleText = (html) => decode(stripScripts(html).replace(/<noscript\b[\s\S]*?<\/noscript\s*>/gi, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
/** site path of an HTML file: 'x/index.html' -> '/x/', 'index.html' -> '/', '404.html' -> '/404.html' */
const pagePath = (f) => (f === 'index.html' ? '/' : f.endsWith('/index.html') ? '/' + f.slice(0, -'index.html'.length) : '/' + f);
/** file in dist that a site path is served from, or null */
function resolveFile(path) {
  let p;
  try { p = decodeURIComponent(path); } catch { p = path; }
  p = p.replace(/^\/+/, '');
  if (p === '' || p.endsWith('/')) return fileSet.has(p + 'index.html') ? p + 'index.html' : null;
  if (fileSet.has(p)) return p;
  return null; // '/x' without the trailing slash is not a valid address on this site
}
/** a link target as a site path ('/x/'), or null when it leaves the site or is not a fetchable address */
function internalPath(href, from) {
  if (href == null) return null;
  href = href.trim();
  if (href === '' || href.startsWith('#') || /^(mailto|tel|data|javascript|blob|about):/i.test(href)) return null;
  let u;
  try { u = new URL(href, SITE + from); } catch { return null; }
  if (u.origin !== new URL(SITE).origin) return null;
  return u.pathname;
}

// ---- pages ------------------------------------------------------------------------------------------------
const pages = new Map(); // path -> {file, title, noindex, links:Set}
const broken = new Map(); // missing target -> pages that point at it
for (const f of files.filter((x) => x.endsWith('.html'))) {
  if (f === googleFile) continue; // verification file, not a page
  const html = read(f);
  const path = pagePath(f);
  const is404 = f === '404.html';
  const head = (html.match(/<head\b[^>]*>([\s\S]*?)<\/head\s*>/i) || [, ''])[1];
  const noScript = stripScripts(html);

  const titles = head.match(/<title\b[^>]*>[\s\S]*?<\/title\s*>/gi) || [];
  if (titles.length !== 1) fail(path, `${titles.length} <title> elements in <head> (expected 1)`);
  const title = titles[0] ? decode(titles[0].replace(/<[^>]+>/g, '')).trim() : '';
  if (titles.length === 1 && !title) fail(path, 'empty <title>');

  const metas = tags(head, 'meta');
  const desc = metas.filter((m) => m.name === 'description');
  if (desc.length !== 1 || !desc[0].content.trim()) fail(path, desc.length ? 'meta description is empty or repeated' : 'no meta description');
  const noindex = metas.some((m) => m.name === 'robots' && /noindex/i.test(m.content || ''));

  const h1 = (noScript.match(/<h1(?=[\s>])[^>]*>/gi) || []).length;
  if (path !== '/widget/' && h1 !== 1) fail(path, `${h1} <h1> elements (expected 1)`);

  const canon = tags(head, 'link').filter((l) => (l.rel || '').toLowerCase() === 'canonical');
  if (canon.length !== 1) fail(path, `${canon.length} canonical links (expected 1)`);
  else if (!canon[0].href.startsWith(SITE + '/')) fail(path, `canonical ${canon[0].href} does not start with ${SITE}/`);
  else if (!is404 && canon[0].href !== SITE + path) fail(path, `canonical ${canon[0].href} is not the page's own address`);

  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (!/type\s*=\s*["']?application\/ld\+json/i.test(m[1])) continue;
    try { JSON.parse(m[2]); } catch (e) { fail(path, `JSON-LD does not parse (${e.message})`); }
  }

  const main = (noScript.match(/<main\b[^>]*>([\s\S]*?)<\/main\s*>/i) || [])[1];
  if (main == null) fail(path, 'no <main> element');
  else if (visibleText(main).length < MIN_MAIN_TEXT) fail(path, 'almost no text inside <main> without JavaScript');

  // links and other references (script bodies are already removed, so strings inside scripts are not mistaken for tags)
  const links = new Set();
  const refs = [];
  for (const a of tags(noScript, 'a')) if ('href' in a) { refs.push(a.href); const p = internalPath(a.href, path); if (p) links.add(p); }
  for (const t of ['link', 'area']) for (const a of tags(noScript, t)) if ('href' in a) refs.push(a.href);
  for (const t of ['img', 'iframe', 'source', 'video', 'audio', 'embed']) for (const a of tags(noScript, t)) if ('src' in a) refs.push(a.src);
  for (const a of tags(html, 'script')) if ('src' in a) refs.push(a.src);
  for (const m of metas) if (['og:image', 'og:url', 'twitter:image'].includes(m.property || m.name)) refs.push(m.content);
  for (const r of new Set(refs)) {
    const p = internalPath(r, path);
    if (p && !resolveFile(p)) broken.set(p, [...(broken.get(p) || []), path]);
  }
  pages.set(path, { file: f, title, noindex, links });
}

// a missing target is reported once, however many pages point at it
for (const [target, from] of broken) fail(target, `does not exist but is linked from ${from.length} page${from.length === 1 ? '' : 's'} (${from.slice(0, 3).join(', ')}${from.length > 3 ? ', ...' : ''})`);

const indexable = [...pages].filter(([path, p]) => !p.noindex && path !== '/404.html').map(([path]) => path);

// ---- duplicate titles ---------------------------------------------------------------------------------------
const byTitle = new Map();
for (const path of indexable) { const t = pages.get(path).title; byTitle.set(t, [...(byTitle.get(t) || []), path]); }
for (const [t, where] of byTitle) if (where.length > 1) fail(where.join(' and '), `same <title>: "${t}"`);

// ---- XML and JSON files -------------------------------------------------------------------------------------
/** basic well-formedness: declaration first if present, one root, balanced tags, no bare & or < in text or attributes */
function xmlProblem(src) {
  const text = src.replace(/^﻿/, '');
  if (/^\s+<\?xml/.test(text)) return 'whitespace before the XML declaration';
  const token = /<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([^\s>\/!?][^\s>\/]*)((?:\s+[^\s=>\/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<|([^<]+)/g;
  const bareAmp = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/;
  const stack = [];
  let roots = 0, m;
  while ((m = token.exec(text))) {
    const [all, close, open, attrText, selfClose, chars] = m;
    if (all === '<') return `stray "<" near "${text.slice(m.index, m.index + 40).replace(/\s+/g, ' ')}"`;
    if (chars != null) {
      if (bareAmp.test(chars)) return `unescaped "&" near "${chars.slice(Math.max(0, chars.search(bareAmp) - 20), chars.search(bareAmp) + 20).replace(/\s+/g, ' ')}"`;
      if (!stack.length && chars.trim()) return 'text outside the root element';
    } else if (open) {
      if (bareAmp.test(attrText)) return `unescaped "&" in an attribute of <${open}>`;
      if (!stack.length) { roots++; if (roots > 1) return 'more than one root element'; }
      if (!selfClose) stack.push(open);
    } else if (close) {
      const top = stack.pop();
      if (top !== close) return `</${close}> closes <${top ?? 'nothing'}>`;
    }
  }
  if (stack.length) return `<${stack.pop()}> is never closed`;
  if (roots !== 1) return 'no root element';
  return null;
}
let xmlCount = 0, jsonCount = 0;
for (const f of files) {
  if (/\.(xml|svg)$/.test(f)) { xmlCount++; const p = xmlProblem(read(f)); if (p) fail('/' + f, `XML is not well formed: ${p}`); }
  if (f.endsWith('.json')) { jsonCount++; try { JSON.parse(read(f)); } catch (e) { fail('/' + f, `JSON does not parse (${e.message})`); } }
  if (TEXT_FILE.test(f.split('/').pop())) {
    const m = OLD_NAME.exec(read(f));
    if (m) fail('/' + f, `contains the old site name ("${m[0]}")`);
  }
  if (OLD_NAME.test(f)) fail('/' + f, 'file name contains the old site name');
}
for (const f of ['feed.xml']) {
  if (!fileSet.has(f)) { fail('/' + f, 'missing'); continue; }
  const x = read(f);
  if (!/<feed xmlns="http:\/\/www\.w3\.org\/2005\/Atom">/.test(x) || !/<updated>\d{4}-\d\d-\d\dT[\d:]+Z<\/updated>/.test(x)) fail('/' + f, 'not an Atom feed with an <updated> time');
}
for (const f of ['robots.txt', 'llms.txt', 'feed.json', 'data/status.json', 'data/changes.json', 'data/changes.csv', 'data/companies.csv']) if (!fileSet.has(f)) fail('/' + f, 'missing');

// ---- sitemaps -----------------------------------------------------------------------------------------------
const locs = (x) => [...x.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => decode(m[1].trim()));
const inSitemaps = new Set();
let sitemapFiles = 0;
if (!fileSet.has('sitemap-index.xml')) fail('/sitemap-index.xml', 'missing');
else {
  for (const loc of locs(read('sitemap-index.xml'))) {
    const p = internalPath(loc, '/');
    const f = p && resolveFile(p);
    if (!f) { fail('/sitemap-index.xml', `lists ${loc}, which is not in the build`); continue; }
    sitemapFiles++;
    for (const u of locs(read(f))) {
      if (!u.startsWith(SITE + '/')) { fail('/' + f, `${u} is not on ${SITE}`); continue; }
      if (inSitemaps.has(u)) fail('/' + f, `${u} is listed more than once in the sitemaps`);
      inSitemaps.add(u);
    }
    for (const lm of read(f).matchAll(/<lastmod>([^<]*)<\/lastmod>/g)) if (!/^\d{4}-\d\d-\d\d$/.test(lm[1])) fail('/' + f, `bad lastmod "${lm[1]}"`);
  }
  const want = new Set(indexable.map((p) => SITE + p));
  for (const u of want) if (!inSitemaps.has(u)) fail(u.slice(SITE.length), 'indexable page is missing from the sitemaps');
  for (const u of inSitemaps) if (!want.has(u)) fail('sitemaps', `${u} is listed but is not an indexable page in the build`);
}
const robots = fileSet.has('robots.txt') ? read('robots.txt') : '';
if (robots && !robots.includes(`Sitemap: ${SITE}/sitemap-index.xml`)) fail('/robots.txt', 'no Sitemap line for this site address');

// ---- click depth from the home page ----------------------------------------------------------------------
const depth = new Map();
if (pages.has('/')) {
  depth.set('/', 0);
  const queue = ['/'];
  while (queue.length) {
    const at = queue.shift();
    for (const to of pages.get(at).links) if (pages.has(to) && !depth.has(to)) { depth.set(to, depth.get(at) + 1); queue.push(to); }
  }
} else fail('/', 'no home page in the build');
let maxDepth = 0;
const perDepth = {};
for (const path of indexable) {
  const d = depth.get(path);
  if (d == null) { if (pages.has('/')) fail(path, 'cannot be reached from the home page by following links'); continue; }
  perDepth[d] = (perDepth[d] || 0) + 1;
  if (d > maxDepth) maxDepth = d;
  if (d > MAX_CLICKS) fail(path, `${d} clicks from the home page (limit ${MAX_CLICKS})`);
}

// ---- report ---------------------------------------------------------------------------------------------------
console.log(`check-site: ${pages.size} HTML pages (${indexable.length} indexable), ${inSitemaps.size} URLs in ${sitemapFiles} sitemaps, ${xmlCount} XML/SVG files, ${jsonCount} JSON files`);
console.log(`check-site: deepest indexable page is ${maxDepth} click${maxDepth === 1 ? '' : 's'} from the home page (${Object.entries(perDepth).map(([d, n]) => `${n} at ${d}`).join(', ') || 'none reached'})`);
if (problems.length) {
  const shown = problems.slice(0, 60);
  console.error(`check-site: ${problems.length} problem${problems.length === 1 ? '' : 's'}`);
  for (const p of shown) console.error('  - ' + p);
  if (problems.length > shown.length) console.error(`  ... and ${problems.length - shown.length} more`);
  process.exit(1);
}
console.log('check-site: all checks passed');
