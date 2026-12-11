// The downloadable files listed on /data/ (and in llms.txt and the Dataset markup).
import { companies } from './data.js';
import { log } from './changes.js';

export const dataFiles = () => [
  { path: '/data/status.json', type: 'application/json', what: "Current status of every refund track, CBP's headline figures with their as-of date, tracked cases and company statuses" },
  { path: '/data/changes.json', type: 'application/json', what: `The full change log (${log.length} records)` },
  { path: '/data/changes.csv', type: 'text/csv', what: 'The change log as CSV' },
  { path: '/data/companies.csv', type: 'text/csv', what: `Refund status for ${companies.length} companies, with lawsuit and filing counts` },
  { path: '/feed.xml', type: 'application/atom+xml', what: 'Atom feed of the change log' },
  { path: '/feed.json', type: 'application/feed+json', what: 'JSON Feed of the change log' },
  { path: '/llms.txt', type: 'text/plain', what: 'Plain-text summary for AI assistants, with links' },
  { path: '/llms-full.txt', type: 'text/plain', what: 'Full current status in plain text' },
];
