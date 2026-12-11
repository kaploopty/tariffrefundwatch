// One XML sitemap per page group: /sitemap-static.xml, -companies, -cases, -csms, -changes.
import { SITEMAP_GROUPS } from '../lib/registry.js';
import { pagesIn, urlsetXml } from '../lib/sitemap.js';
import { asXml } from '../lib/feeds.js';
export const getStaticPaths = () => SITEMAP_GROUPS.map((group) => ({ params: { group } }));
export const GET = ({ params }) => asXml(urlsetXml(pagesIn(params.group)));
