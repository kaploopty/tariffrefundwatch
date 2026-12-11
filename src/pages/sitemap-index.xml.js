// Sitemap index: one line per group sitemap, with the latest lastmod among that group's pages.
import { sitemapIndexXml } from '../lib/sitemap.js';
import { asXml } from '../lib/feeds.js';
export const GET = () => asXml(sitemapIndexXml());
