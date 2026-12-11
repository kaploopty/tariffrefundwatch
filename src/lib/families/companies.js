// Company pages and company hub pages: titles, groupings and the page list used by sitemaps.
import { companies, categories, STATUS_LABEL, STATUS_ORDER, STATUS_CHIP } from '../data.js';
import { dShort, maxDate } from '../format.js';
import { badgeSvg } from '../badge.js';

export const isCarrier = (c) => c.category === 'carriers';
export function companyTitle(c) {
  if (isCarrier(c)) return `${c.name} tariff refund: status, portal and how to claim`;
  const asked = `${c.name} tariff refund: is ${c.name} giving refunds to customers?`;
  return asked.length > 75 ? `${c.name} tariff refund: status, lawsuits and statements` : asked; // keep long names from overflowing the title
}
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export function companyDescription(c) {
  const bits = [STATUS_LABEL[c.status]];
  if (c.ownSuit) bits.push('own refund suit');
  if (c.classActions.length) bits.push(plural(c.classActions.length, 'class action'));
  if (c.secFilings.length) bits.push('SEC disclosures');
  return `${c.name} tariff refund status as of ${dShort(c.statusAsOf)}: ${bits.join(', ')}. Sourced statement, lawsuits and filings, with dates and links.`;
}
export const companyBadge = (c) => badgeSvg(`${c.name} tariff refund`, STATUS_LABEL[c.status].toLowerCase(), STATUS_CHIP[c.status]);

const byName = (a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase());
export const sorted = [...companies].sort(byName);
export const LISTS = [
  { key: 'refunding-customers', h1: 'Who is giving tariff refunds?', title: 'Who is giving tariff refunds? Companies refunding customers', filter: (c) => c.status === 'refunding' || c.status === 'portal' },
  { key: 'sued', h1: 'Companies that sued for tariff refunds', title: 'Companies that sued for tariff refunds in the Court of International Trade', filter: (c) => !!c.ownSuit },
  { key: 'class-actions', h1: 'Tariff refund class actions, by company', title: 'Tariff refund class actions against companies: list by company', filter: (c) => c.classActions.length > 0 },
];
export const letters = [...new Set(sorted.map((c) => c.name[0].toLowerCase()))].sort();

/** every hub page under /companies/<key>/ */
export function hubs() {
  const out = [];
  for (const cat of categories) out.push({ key: cat.slug, kind: 'category', label: cat.name, h1: cat.h1, title: cat.title, items: sorted.filter((c) => c.category === cat.slug) });
  for (const l of LISTS) out.push({ key: l.key, kind: 'list', label: l.h1, h1: l.h1, title: l.title, items: sorted.filter(l.filter) });
  for (const ch of letters) out.push({ key: ch, kind: 'letter', label: ch.toUpperCase(), h1: `Tariff refund status: companies starting with ${ch.toUpperCase()}`, title: `Companies starting with ${ch.toUpperCase()}: tariff refund status`, items: sorted.filter((c) => c.name[0].toLowerCase() === ch) });
  for (const h of out) {
    h.updated = maxDate(h.items.map((c) => c.updated), h.key === 'refunding-customers' ? sorted.filter((c) => c.status === 'price-cuts').map((c) => c.updated) : []);
    const names = h.items.map((c) => c.name);
    h.description = `${h.h1}: ${plural(names.length, 'company').replace('companys', 'companies')} (${names.length > 6 ? names.slice(0, 6).join(', ') + ' and more' : names.join(', ')}), each with refund status, lawsuits and sources.`;
  }
  return out;
}
/** "3 companies. Refunding customers directly: 3 · …" */
export function statusBreakdown(items) {
  const parts = STATUS_ORDER.map((s) => [s, items.filter((c) => c.status === s).length]).filter(([, n]) => n).map(([s, n]) => `${STATUS_LABEL[s]}: ${n}`);
  return `${items.length} ${items.length === 1 ? 'company' : 'companies'}. ${parts.join(' · ')}`;
}
export const companiesUpdated = () => maxDate(companies.map((c) => c.updated));

/** pages for sitemaps: [{path,lastmod}] */
export function list() {
  return [
    { path: '/companies/', lastmod: companiesUpdated() },
    ...hubs().filter((h) => h.items.length).map((h) => ({ path: `/companies/${h.key}/`, lastmod: h.updated })),
    ...sorted.map((c) => ({ path: `/company/${c.slug}/`, lastmod: c.updated })),
  ];
}
