// Page list for: change log + permalinks and the reference pages (route finder, individuals, portal, glossary, about, sources, data, embed, site map).
// list() returns [{path, lastmod, group}] where group is one of 'static' | 'changes'. lastmod may be null for pages with no dated data.
// The "date this page's data last changed" for each of those pages is computed here, so the page and the sitemaps agree.
import { companies, tracks, trackById, csms, bills, rates, meta } from '../data.js';
import { maxDate } from '../format.js';
import { log, changePath } from '../changes.js';
import { sorted } from './companies.js';

/** tracks the route finder can send a reader to */
export const ROUTE_TRACK_IDS = ['cape-phase-1', 'cape-phase-2', 'cape-phase-3', 'class-action-freestyle-world', 'federal-circuit-appeal'];
export const routeTracks = () => ROUTE_TRACK_IDS.map((id) => trackById[id]).filter(Boolean);
/** companies that say they refund customers */
export const refunders = () => sorted.filter((c) => c.status === 'refunding' || c.status === 'portal');
/** companies with their own refund page (the carriers) */
export const withPortal = () => sorted.filter((c) => c.portalUrl);
/** CBP messages about electronic (ACH) refunds, newest first */
export const achMessages = () => [...csms].filter((m) => m.topics.some((t) => t.href === '/ach-holds/')).sort((a, b) => (a.date < b.date ? 1 : -1));

export const changesUpdated = () => log[0]?.date || null;
export const routeFinderUpdated = () => maxDate(meta.routesChanged, rates.map((r) => r.published), routeTracks().map((t) => t.lastChanged));
export const individualsUpdated = () => maxDate(refunders().map((c) => c.updated), withPortal().map((c) => c.updated), trackById.legislation?.lastChanged, bills.map((b) => [b.introduced, b.latestActionDate]));
export const portalUpdated = () => maxDate(withPortal().map((c) => c.updated), trackById['cape-phase-1']?.lastChanged, achMessages().slice(0, 5).map((m) => m.date));
export const dataUpdated = () => changesUpdated();

export function list() {
  const s = (path, lastmod = null) => ({ path, lastmod, group: 'static' });
  return [
    { path: '/changes/', lastmod: changesUpdated(), group: 'changes' },
    ...log.map((c) => ({ path: changePath(c), lastmod: c.date, group: 'changes' })),
    s('/route-finder/', routeFinderUpdated()),
    s('/individuals/', individualsUpdated()),
    s('/portal/', portalUpdated()),
    s('/data/', dataUpdated()),
    s('/glossary/'),
    s('/embed/'),
    s('/sources/'),
    s('/about/'),
    s('/sitemap/'),
  ];
}
