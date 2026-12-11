// /data/changes.csv: the change log as CSV.
import { log, changeUrl } from '../../lib/changes.js';
import { csv, asCsv } from '../../lib/feeds.js';
export const GET = () => asCsv(csv([
  ['date', 'type', 'title', 'text', 'source_url', 'company', 'case', 'csms', 'permalink'],
  ...log.map((c) => [c.date, c.type, c.title, c.text, c.sourceUrl, c.company, c.case, c.csms, changeUrl(c)]),
]));
