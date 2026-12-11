// /data/companies.csv: one row per company page.
import { companiesCsvRows } from '../../lib/status.js';
import { csv, asCsv } from '../../lib/feeds.js';
export const GET = () => asCsv(csv(companiesCsvRows()));
