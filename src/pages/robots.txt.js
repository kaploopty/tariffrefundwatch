// robots.txt: every crawler is welcome, AI crawlers included. Only the embeddable widget is kept out of indexes.
import { abs } from '../lib/site.js';
import { asText } from '../lib/feeds.js';
export const GET = () => asText(`# All crawlers welcome, including AI crawlers. Data is CC BY 4.0: ${abs('/data/')}
User-agent: *
Allow: /
Disallow: /widget/

Sitemap: ${abs('/sitemap-index.xml')}
`);
