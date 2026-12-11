// XML sitemaps and the HTML site map. Both are built from allPages() in registry.js, so a page that a family module
// lists appears in both without further work here.
import { allPages, SITEMAP_GROUPS } from './registry.js';
import { abs } from './site.js';
import { xml, maxDate, monthName } from './format.js';
import { cases, csms, tariffs, tracks } from './data.js';
import { hubs, sorted } from './families/companies.js';

/** pages of one sitemap group; a page with an unknown group goes in 'static' so nothing is dropped */
export function pagesIn(group) {
  const seen = new Set();
  return allPages().filter((p) => {
    const g = SITEMAP_GROUPS.includes(p.group) ? p.group : 'static';
    if (g !== group || seen.has(p.path)) return false;
    seen.add(p.path);
    return true;
  });
}
export const urlsetXml = (pages) => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map((p) => `<url><loc>${xml(abs(p.path))}</loc>${p.lastmod ? `<lastmod>${p.lastmod}</lastmod>` : ''}</url>\n`).join('')}</urlset>
`;
/** the index lists each group that has pages; its lastmod is the latest lastmod among that group's pages */
export function sitemapIndexXml() {
  const rows = SITEMAP_GROUPS.map((g) => [g, pagesIn(g)]).filter(([, pages]) => pages.length).map(([g, pages]) => {
    const last = maxDate(pages.map((p) => p.lastmod));
    return `<sitemap><loc>${xml(abs(`/sitemap-${g}.xml`))}</loc>${last ? `<lastmod>${last}</lastmod>` : ''}</sitemap>\n`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${rows.join('')}</sitemapindex>
`;
}

// ---- HTML site map -------------------------------------------------------------------------------------------
// Pages reached through their own index and therefore not repeated here: change permalinks (on /changes/),
// the A–Z company hubs (on /companies/) and the site map itself.
const LISTED_ELSEWHERE = [/^\/changes\/[^/]+\/$/, /^\/companies\/[a-z0-9]\/$/, /^\/sitemap\/$/];

/** [{title, plain, items:[{path,label}]}] : only pages that exist in allPages(), in reading order */
export function siteMapSections() {
  const all = allPages().map((p) => p.path);
  const exists = new Set(all);
  const months = all.filter((p) => /^\/entry-month\/\d{4}-\d{2}\/$/.test(p)).sort();
  const messages = [...csms].sort((a, b) => (a.date === b.date ? (a.number < b.number ? 1 : -1) : a.date < b.date ? 1 : -1));
  const companyHubs = hubs().filter((h) => h.kind !== 'letter');
  const sections = [
    { title: 'Status', items: [['/', 'Home'], ['/status/', 'IEEPA refund status'], ['/changes/', 'Change log'], ['/timeline/', 'Timeline'], ['/route-finder/', 'Route finder'], ['/cape/', 'CAPE phases'],
      ...tracks.filter((t) => (t.page || '').startsWith('/cape/')).map((t) => [t.page, t.name])] },
    { title: 'Companies', items: [['/companies/', 'All companies'], ...companyHubs.map((h) => [`/companies/${h.key}/`, h.h1]), ...sorted.map((c) => [`/company/${c.slug}/`, `${c.name} tariff refund`])] },
    { title: 'Cases', plain: true, items: [['/cases/', 'All cases'], ...cases.map((c) => [`/case/${c.slug}/`, c.listName || c.crumb])] },
    { title: 'Tariff types', items: [['/tariff/', 'Which tariffs are refundable?'], ...tariffs.map((t) => [`/tariff/${t.slug}/`, t.name])] },
    { title: 'Entry months', items: [['/entry-month/', 'All entry months'], ...months.map((p) => [p, monthName(p.slice(13, 20))])] },
    { title: 'CBP messages', plain: true, items: [['/csms/', 'All CSMS messages'], ...messages.map((m) => [`/csms/${m.number}/`, `CSMS #${m.number}: ${m.subject}`])] },
    { title: 'Reference', items: [['/individuals/', 'Refunds for individuals'], ['/portal/', 'Refund portals'], ['/interest/', 'Interest'], ['/ach-holds/', 'ACH holds'], ['/glossary/', 'Glossary'], ['/embed/', 'Embed'], ['/data/', 'Data and API'], ['/sources/', 'Sources'], ['/about/', 'About and method']] },
  ];
  const placed = new Set();
  const out = sections.map((s) => ({
    title: s.title, plain: !!s.plain,
    items: s.items.filter(([path]) => exists.has(path) && !placed.has(path) && placed.add(path)).map(([path, label]) => ({ path, label })),
  }));
  // Anything a family module lists that has no place above still gets a link.
  const rest = [...exists].filter((p) => !placed.has(p) && !LISTED_ELSEWHERE.some((re) => re.test(p))).sort();
  if (rest.length) out.push({ title: 'Other pages', plain: false, items: rest.map((path) => ({ path, label: path })) });
  return out.filter((s) => s.items.length);
}
