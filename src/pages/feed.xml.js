// Atom feed of the whole change log.
import { NAME } from '../lib/site.js';
import { log } from '../lib/changes.js';
import { atomFeed, asAtom } from '../lib/feeds.js';
import { TODAY } from '../lib/data.js';
export const GET = () => asAtom(atomFeed({ title: `${NAME}: tariff refund change log`, selfPath: '/feed.xml', altPath: '/changes/', items: log, updated: TODAY }));
