// Page list and shared helpers for: home, status, cases, CAPE phases, CBP messages, tariff types, entry months,
// interest, ACH holds, timeline. Every "Updated" date on those pages comes from a function in this file, and
// list() uses the same functions, so the sitemap dates and the dates printed on the pages cannot drift apart.
// list() returns [{path, lastmod, group}] where group is one of 'static' | 'cases' | 'csms'.
import { tracks, cases, csms, tariffs, timeline, changes, rates, figures, meta, companies, latestFigures, TODAY } from '../data.js';
import { dShort, maxDate, monthName } from '../format.js';
import { interestOn, addDays, daysBetween } from '../interest.js';
import { IEEPA_FROM, IEEPA_TO } from '../route.js';
import { companiesUpdated } from './companies.js';

/* ---------- tracks and CAPE phases ---------- */
/** a "next date" record, or null once its date has passed */
export const upcoming = (next) => (next && next.date >= TODAY ? next : null);
/** CAPE phase tracks, in order, each with its phase number and the CBP messages tagged with its page */
export const phases = tracks.filter((t) => /^cape-phase-\d+$/.test(t.id)).map((t) => ({ ...t, n: +t.id.split('-').pop() }));
export const newestFirst = (list) => [...list].reverse(); // csms.json is oldest first; reversing keeps same-day order stable
export const messagesFor = (href) => newestFirst(csms).filter((m) => m.topics.some((x) => x.href === href));
export const phaseUpdated = (p) => maxDate(p.lastChanged, p.keyDates.map((k) => k.date).filter((d) => d <= TODAY), messagesFor(p.page).map((m) => m.date));
export const capeUpdated = () => maxDate(phases.map(phaseUpdated));
export const statusUpdated = () => maxDate(tracks.map((t) => t.lastChanged), latestFigures?.filed);
export const homeUpdated = () => maxDate(statusUpdated(), changes[0]?.date, companiesUpdated());

/* ---------- cases ---------- */
export const courtShort = (court) => court.replace(/^United States /, '');
/** name used in lists, where two cases can share a caption */
export const caseLabel = (c) => c.listName || c.crumb;
export const caseUpdated = (c) => maxDate(c.updated, c.lastActivity, c.entries.map((e) => e.date));
export const suingCompanies = () => companies.filter((c) => c.ownSuit).sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
export const casesUpdated = () => maxDate(cases.map(caseUpdated), suingCompanies().map((c) => [c.ownSuit.filed, c.ownSuit.lastActivity, ...(c.ownSuit.entries || []).map((e) => e.date)]));
export function caseDescription(c) {
  const next = upcoming(c.next);
  return `${c.crumb} (${c.docketNumber}, ${courtShort(c.court)}): ${next ? `next deadline ${dShort(next.date)}, ` : ''}last activity ${dShort(c.lastActivity)}. Docket entries with links.`;
}

/* ---------- CBP messages ---------- */
export const csmsUpdated = () => maxDate(csms.map((m) => m.date));
export const csmsTitle = (m) => `CSMS #${m.number}: ${m.subject.slice(0, 80)}`.trim();
export const csmsDescription = (m) => `CSMS #${m.number}, sent by CBP on ${dShort(m.date)}: ${m.subject}. ${m.body.replace(/\s+/g, ' ').slice(0, 110)}`.slice(0, 250).trim();
/** other messages that share a topic with this one, newest first. "Status" is the catch-all topic, so it does not count as shared. */
const GENERAL_TOPIC = '/status/';
export function relatedMessages(m, max = 8) {
  const mine = new Set(m.topics.map((t) => t.href).filter((h) => h !== GENERAL_TOPIC));
  return newestFirst(csms).filter((x) => x.number !== m.number && x.topics.some((t) => mine.has(t.href))).slice(0, max);
}

/* ---------- tariff types ---------- */
export const tariffsUpdated = () => maxDate(tariffs.map((t) => t.updated));
export const tariffDescription = (t) => `${t.h1} ${t.chip.label}. ${t.summary}`.slice(0, 300).trim();
const SHORT_STATUS = { good: 'Refundable', mid: 'Disputed in court', '': 'Not part of the refund process' };
export const tariffShortStatus = (t) => SHORT_STATUS[t.chip.cls] ?? t.chip.label;
export const legalBasisShort = (t) => t.legalBasis.replace(/\s*\([^)]*\)\s*$/, '');
/** "5 April 2025 to 24 February 2026 (goods …)" -> "5 Apr 2025 to 24 Feb 2026"; anything without two dates -> generic wording */
export function inForceShort(t) {
  const m = t.inForce.match(/^(\d{1,2}) ([A-Z][a-z]+) (\d{4}) to (\d{1,2}) ([A-Z][a-z]+) (\d{4})/);
  return m ? `${m[1]} ${m[2].slice(0, 3)} ${m[3]} to ${m[4]} ${m[5].slice(0, 3)} ${m[6]}` : 'in force (start dates vary by product)';
}

/* ---------- interest and entry months ---------- */
export const LIQUIDATION_DAYS = 314; // CBP's usual liquidation cycle
export const CAPE_WINDOW_DAYS = 80;  // CAPE Phases 1 and 2 accept entries up to 80 days after liquidation
export const ratesNewestFirst = [...rates].sort((a, b) => (a.from < b.from ? 1 : -1));
export const interestUpdated = () => maxDate(rates.map((r) => r.published));
/** the IRS-announced rate for a quarter CBP has not published yet, or null once CBP's notice is in rates.json */
export const pendingRate = () => (meta.pendingRateNote && !rates.some((r) => r.from >= meta.pendingRateNote.quarterFrom) ? meta.pendingRateNote : null);
export const entryMonths = [...new Set(tariffs.flatMap((t) => t.months))].sort();
export const ordersInForce = (ym) => tariffs.filter((t) => t.months.includes(ym));
const lastDay = (ym) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).toISOString().slice(0, 10);
/** everything the entry-month pages show for one month, computed for TODAY */
export function monthFacts(ym) {
  const first = `${ym}-01`, last = lastDay(ym), mid = `${ym}-15`;
  const liqFrom = addDays(first, LIQUIDATION_DAYS), liqTo = addDays(last, LIQUIDATION_DAYS);
  const winFrom = addDays(liqFrom, CAPE_WINDOW_DAYS), winTo = addDays(liqTo, CAPE_WINDOW_DAYS);
  const position = TODAY < liqFrom ? 'unliquidated' : TODAY > winTo ? 'past' : 'window';
  return {
    ym, name: monthName(ym), mid, liqFrom, liqTo, winFrom, winTo, position,
    orders: ordersInForce(ym),
    days: daysBetween(mid, TODAY),
    corp: interestOn(1000, mid, TODAY, rates, true).interest,
    nonCorp: interestOn(1000, mid, TODAY, rates, false).interest,
  };
}
export const POSITION_SHORT = {
  unliquidated: 'Mostly unliquidated: CAPE Phase 1 or 2',
  window: 'Liquidating now: check the 80-day window',
  past: 'Mostly past the 80-day window: court order or class action',
};
export const POSITION_LONG = {
  unliquidated: 'Entries on the usual schedule have not liquidated yet.',
  window: 'Entries on the usual schedule are liquidating or inside the 80-day window now. The date matters: check each entry.',
  past: 'Entries on the usual schedule are past the 80-day window.',
};
export const entryMonthIndexUpdated = () => maxDate(interestUpdated(), tariffs.filter((t) => t.months.length).map((t) => t.updated));
export const entryMonthUpdated = (ym) => maxDate(meta.routesChanged, interestUpdated(), ordersInForce(ym).map((t) => t.updated));
export { IEEPA_FROM, IEEPA_TO };

/* ---------- ACH holds, timeline ---------- */
export const achReports = () => figures.reports.filter((r) => r.achHoldCount != null);
export const achUpdated = () => maxDate(achReports().map((r) => r.asOf), messagesFor('/ach-holds/').map((m) => m.date));
export const timelineUpdated = () => maxDate(timeline.map((e) => e.date));

/** pages for sitemaps: [{path, lastmod, group}] */
export function list() {
  const s = (path, lastmod) => ({ path, lastmod, group: 'static' });
  return [
    s('/', homeUpdated()),
    s('/status/', statusUpdated()),
    { path: '/cases/', lastmod: casesUpdated(), group: 'cases' },
    ...cases.map((c) => ({ path: `/case/${c.slug}/`, lastmod: caseUpdated(c), group: 'cases' })),
    s('/cape/', capeUpdated()),
    ...phases.map((p) => s(`/cape/phase-${p.n}/`, phaseUpdated(p))),
    { path: '/csms/', lastmod: csmsUpdated(), group: 'csms' },
    ...csms.map((m) => ({ path: `/csms/${m.number}/`, lastmod: m.date, group: 'csms' })),
    s('/tariff/', tariffsUpdated()),
    ...tariffs.map((t) => s(`/tariff/${t.slug}/`, t.updated)),
    s('/entry-month/', entryMonthIndexUpdated()),
    ...entryMonths.map((ym) => s(`/entry-month/${ym}/`, entryMonthUpdated(ym))),
    s('/interest/', interestUpdated()),
    s('/ach-holds/', achUpdated()),
    s('/timeline/', timelineUpdated()),
  ];
}
