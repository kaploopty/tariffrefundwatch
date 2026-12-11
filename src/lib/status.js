// The machine-readable summary of the whole site: /data/status.json, and the plain-text versions for /llms.txt.
import { SITE, NAME, abs } from './site.js';
import { figures, latestFigures, tracks, cases, companies, meta, dataLastChanged, STATUS_LABEL, categoryBySlug } from './data.js';
import { dLong, usd, num } from './format.js';
import { sorted } from './families/companies.js';
import { log, changeUrl, typeLabel } from './changes.js';
import { dataFiles } from './datafiles.js';

// Status ids as published in the data files (kept stable for people who already read them).
const PUBLIC_STATUS = { refunding: 'refunding', portal: 'portal', 'price-cuts': 'price-cuts', other: 'other-stated', none: 'no-statement' };
const nextDate = (n) => (n ? { date: n.date, label: n.text, sourceUrl: n.url || null } : null);

export function statusJson() {
  const f = latestFigures;
  return {
    source: SITE + '/',
    license: 'CC BY 4.0',
    dataLastChanged,
    lastChecked: meta.lastChecked,
    figures: f ? {
      asOf: f.asOf, sourceName: f.sourceName, sourceUrl: f.sourceUrl,
      refundedUsd: f.refundedUsd, refundedIncludesInterest: f.refundedIncludesInterest ?? null,
      capeDeclarations: f.capeDeclarations, achHoldCount: f.achHoldCount, achHoldUsd: f.achHoldUsd,
      phase3Declarations: f.phase3Declarations, liquidatedNotSuedUsd: f.liquidatedNotSuedUsd ?? null,
      extra: {
        capeDeclarationsPassedFileValidation: f.declarationsPassedValidation ?? null,
        entriesCoveredByPassedDeclarations: f.entriesCoveredByPassedDeclarations ?? null,
        entriesLiquidatedOrReliquidatedWithoutIeepa: f.entriesLiquidatedWithoutIeepa ?? null,
        entriesFailedEntryValidation: f.entriesFailedEntryValidation ?? null,
        acceptedForProcessingUsd: f.acceptedUsd ?? null,
        phase3Entries: f.phase3Entries ?? null,
        phase3AsOf: f.phase3AsOf ?? null,
        totalIeepaDutiesCollectedUsd: f.totalCollectedUsd ?? null,
        totalIeepaDutiesSourceUrl: f.totalCollectedSourceUrl ?? null,
        futurePhasesEntries: f.futurePhasesEntries ?? null,
        futurePhasesUsd: f.futurePhasesUsd ?? null,
      },
      notes: figures.notes,
    } : null,
    // oldest first
    figuresHistory: [...figures.reports].reverse().map((r) => ({
      asOf: r.asOf, capeDeclarations: r.capeDeclarations, acceptedUsd: r.acceptedUsd, refundedUsd: r.refundedUsd,
      achHoldCount: r.achHoldCount, achHoldUsd: r.achHoldUsd, phase3Declarations: r.phase3Declarations, phase3Entries: r.phase3Entries,
      sourceName: r.sourceShort || r.sourceName, sourceUrl: r.sourceUrl,
    })),
    tracks: tracks.map((t) => ({
      id: t.id, name: t.name, status: t.status, statusDetail: t.summary, opened: t.started || null,
      nextDate: nextDate(t.next), lastChanged: t.lastChanged, sourceUrl: t.primaryUrl || t.source?.url || null,
    })),
    cases: cases.map((c) => ({
      slug: c.slug, name: c.listName || c.crumb, court: c.court, docketNumber: c.docketNumber,
      nextDeadline: nextDate(c.next), lastActivity: c.lastActivity, url: abs(`/case/${c.slug}/`),
    })),
    companies: sorted.map((c) => ({
      slug: c.slug, name: c.name, category: c.category, status: PUBLIC_STATUS[c.status] || c.status, statusLabel: STATUS_LABEL[c.status], statusAsOf: c.statusAsOf,
      ownRefundSuit: c.ownSuit ? { caseName: c.ownSuit.caseName, court: c.ownSuit.court, docketNumber: c.ownSuit.docketNumber, filed: c.ownSuit.filed || null, url: c.ownSuit.url || null } : null,
      classActions: c.classActions.length, lastChanged: c.updated, url: abs(`/company/${c.slug}/`),
    })),
  };
}

/** rows for /data/companies.csv (header first) */
export function companiesCsvRows() {
  return [
    ['company', 'category', 'status', 'status_as_of', 'statement_source', 'refund_portal', 'own_refund_suit_docket', 'own_refund_suit_filed', 'class_actions', 'sec_filings', 'last_changed', 'page'],
    ...sorted.map((c) => [c.name, categoryBySlug[c.category]?.name || c.category, STATUS_LABEL[c.status], c.statusAsOf, c.statements[0]?.url || '', c.portalUrl || '',
      c.ownSuit?.docketNumber || '', c.ownSuit?.filed || '', c.classActions.length, c.secFilings.length, c.updated, abs(`/company/${c.slug}/`)]),
  ];
}

/** llms.txt (full = false) and llms-full.txt (full = true): the same outline, the full one adds the explanatory sentences */
export function llmsText(full = false) {
  const f = latestFigures;
  const L = [];
  L.push(`# ${NAME}`, '');
  L.push(`> Independent, automatically refreshed status of US tariff refunds (IEEPA duties struck down by the Supreme Court on 20 February 2026): CBP's CAPE refund process, the court cases, and company-by-company refund status. Built from public records. Data last changed ${dLong(dataLastChanged)}. Free to cite and reuse under CC BY 4.0; link to the page used.`, '');
  L.push('## Current status', '');
  if (f) L.push(`- As of ${dLong(f.asOf)}, CBP reported about ${usd(f.refundedUsd)} refunded (duties plus interest), ${num(f.capeDeclarations)} CAPE declarations submitted, and ${num(f.achHoldCount)} refunds (${usd(f.achHoldUsd)}) on hold for missing ACH details. Source: ${f.sourceUrl}`);
  for (const t of tracks) L.push(`- ${t.name}: ${t.status}.${full && t.summary ? ' ' + t.summary : ''}${t.next ? ` Next date: ${dLong(t.next.date)} (${t.next.text}).` : ''} Last changed ${dLong(t.lastChanged)}.`);
  L.push('', '## Key pages', '');
  L.push(`- [Status of every refund track](${abs('/status/')})`);
  L.push(`- [Change log](${abs('/changes/')}): every detected change, dated`);
  L.push(`- [Route finder](${abs('/route-finder/')}): which refund route applies to an entry`);
  L.push(`- [CAPE phases](${abs('/cape/')})`);
  L.push(`- [Companies](${abs('/companies/')}): is a company giving tariff refunds`);
  L.push(`- [Refunds for individuals](${abs('/individuals/')})`);
  L.push(`- [Interest rates](${abs('/interest/')})`);
  L.push(`- [Timeline](${abs('/timeline/')})`);
  L.push('', '## Data', '');
  const fileNames = { '/feed.xml': 'Atom feed' };
  for (const d of dataFiles().filter((x) => x.path.startsWith('/data/') || x.path === '/feed.xml')) L.push(`- [${fileNames[d.path] || d.path.split('/').pop()}](${abs(d.path)})`);
  L.push('', '## Cases', '');
  for (const c of cases) L.push(`- [${c.listName || c.crumb}](${abs(`/case/${c.slug}/`)}): ${c.court}, ${c.docketNumber}. Last activity ${dLong(c.lastActivity)}.${c.next ? ` Next deadline ${dLong(c.next.date)}.` : ''}${full && c.summary ? ' ' + c.summary : ''}`);
  L.push('', '## Companies', '');
  L.push('Status is each company\'s own stated position on the date shown; "no statement found" does not mean the company declined.', '');
  for (const c of sorted) L.push(`- [${c.name}](${abs(`/company/${c.slug}/`)}): ${STATUS_LABEL[c.status]} (as of ${dLong(c.statusAsOf)}).${full && c.statusNote ? ' ' + c.statusNote : ''}${c.ownSuit ? ` Own refund suit: ${c.ownSuit.docketNumber}.` : ''}${c.classActions.length ? ` Class actions naming it: ${c.classActions.length}.` : ''}`);
  if (full) {
    L.push('', '## Latest changes', '');
    for (const c of log.slice(0, 25)) L.push(`- ${c.date} · ${typeLabel(c)}: [${c.title}](${changeUrl(c)})`);
  }
  L.push('', '## Notes', '');
  L.push('- Information only, not legal advice.');
  L.push("- Figures are CBP's own, reported as approximate, and always carry an as-of date.");
  return L.join('\n') + '\n';
}
