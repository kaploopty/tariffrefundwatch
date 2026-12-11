// The sources page: the automatically checked primary sources, and every site cited anywhere in the data files.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './site.js';
import { host } from './format.js';

export const PRIMARY = [
  { url: 'https://content.govdelivery.com/accounts/USDHSCBP/widgets/USDHSCBP_WIDGET_2.rss', name: 'CBP CSMS messages (GovDelivery)', note: "CBP's bulletins to the trade; the feed carries about the last two months" },
  { url: 'https://www.cbp.gov/trade/programs-administration/trade-remedies/ieepa-duty-refunds', name: 'CBP IEEPA duty refunds page', note: 'Official reference page (linked, not copied)' },
  { url: 'https://www.courtlistener.com/', name: 'CourtListener and RECAP (Free Law Project)', note: 'Federal court dockets and filed documents' },
  { url: 'https://www.federalregister.gov/', name: 'Federal Register', note: 'Executive orders, CBP notices and the quarterly interest rates' },
  { url: 'https://efts.sec.gov/LATEST/search-index?q=%22IEEPA%22%20refund', name: 'SEC EDGAR full-text search', note: 'Company filings that mention IEEPA refunds' },
  { url: 'https://www.congress.gov/', name: 'Congress.gov', note: 'Refund and rebate bills' },
  { url: 'https://www.cit.uscourts.gov/', name: 'U.S. Court of International Trade', note: 'Slip opinions' },
];

/** every external URL found in any string of any data file */
export function dataUrls() {
  const urls = new Set();
  const walk = (o) => {
    if (typeof o === 'string') { for (const m of o.matchAll(/https?:\/\/[^\s"'<>)]+/g)) urls.add(m[0]); }
    else if (o && typeof o === 'object') for (const v of Object.values(o)) walk(v);
  };
  const dir = join(ROOT, 'data');
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.json')).sort()) walk(JSON.parse(readFileSync(join(dir, f), 'utf8')));
  return [...urls];
}
/** host names (without www.) of every cited URL, A–Z */
export const citedHosts = () => [...new Set(dataUrls().map(host).filter(Boolean))].sort();
