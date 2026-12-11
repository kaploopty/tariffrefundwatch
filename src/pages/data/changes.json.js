// /data/changes.json: the full change log, newest first, each record with its permalink.
import { log, publicRecord } from '../../lib/changes.js';
import { asJson } from '../../lib/feeds.js';
export const GET = () => asJson(JSON.stringify(log.map(publicRecord), null, 1) + '\n');
