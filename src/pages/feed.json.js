// JSON Feed 1.1 of the whole change log.
import { NAME } from '../lib/site.js';
import { log } from '../lib/changes.js';
import { jsonFeed, asJsonFeed } from '../lib/feeds.js';
export const GET = () => asJsonFeed(jsonFeed({ title: `${NAME}: tariff refund change log`, selfPath: '/feed.json', altPath: '/changes/', items: log }));
