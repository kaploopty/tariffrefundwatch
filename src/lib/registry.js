// Every indexable page on the site with the date its data last changed.
// Used by the XML sitemaps, the HTML site map and the IndexNow step. Each family module owns its own list.
import { list as companyPages } from './families/companies.js';
import { list as corePages } from './families/core.js';
import { list as sitePages } from './families/site.js';

export const SITEMAP_GROUPS = ['static', 'companies', 'cases', 'csms', 'changes'];
/** [{path, lastmod, group}] */
export function allPages() {
  return [
    ...corePages(),
    ...companyPages().map((p) => ({ group: 'companies', ...p })),
    ...sitePages(),
  ];
}
