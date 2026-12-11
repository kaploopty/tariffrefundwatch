import { daysBetween } from './interest.js';

// Route finder rules. Pure function shared by the page script and the unit tests.
// Encodes the published criteria: CAPE Phase 1 (CSMS #68340863), Phase 2 (CSMS #69035485),
// Phase 3 (CBP declarations in Freestyle World, CIT No. 26-01088) and the class definition (Slip Op. 26-123).


export const IEEPA_FROM = '2025-02-04'; // first IEEPA duties (China) applied to goods entered on or after this date
export const IEEPA_TO = '2026-02-23';   // last day of entry subject to IEEPA duties (collection ended 24 Feb 2026)

/**
 * input: { entryDate, liquidation: 'unliquidated'|'liquidated'|'unknown', liquidationDate, ownSuit: bool,
 *          reconFlag: 'no'|'flagged'|'flagged-filed', drawback: bool, today }
 * returns { route, title, next:[...], trackIds:[...] }
 */
export function findRoute(i) {
  const out = (route, title, next, trackIds = []) => ({ route, title, next, trackIds });
  if (!i.entryDate) return out('incomplete', 'Enter an entry date', []);
  if (i.entryDate < IEEPA_FROM || i.entryDate > IEEPA_TO)
    return out('not-covered', 'Outside the IEEPA duty period', [
      `IEEPA duties applied to goods entered from ${IEEPA_FROM} through ${IEEPA_TO}. An entry outside those dates did not carry IEEPA duties.`,
      'Duties under Section 232, Section 301 or Section 122 are not part of the CAPE refund process.',
    ]);
  if (i.drawback || i.reconFlag === 'flagged-filed')
    return out('future-phase', 'Not yet accepted by CAPE (future phase)', [
      'CBP has said entries with a type 09 reconciliation entry on file and entries associated with drawback will be handled in future CAPE phases that are still being scoped.',
      'Watch the change log or subscribe to the feed for the announcement.',
    ], ['cape-phase-1']);
  let withinCape = null;
  if (i.liquidation === 'unliquidated') withinCape = true;
  else if (i.liquidation === 'liquidated' && i.liquidationDate) withinCape = daysBetween(i.liquidationDate, i.today) <= 80;
  if (withinCape === null)
    return out('need-liquidation', 'Check the liquidation status first', [
      'The route depends on whether the entry is unliquidated, liquidated within the last 80 days, or liquidated more than 80 days ago.',
      'Liquidation status and date are shown in ACE reports and on CBP\'s bulletin notices of liquidation; a customs broker can look it up.',
    ]);
  if (withinCape) {
    if (i.reconFlag === 'flagged')
      return out('phase-2', 'CAPE Phase 2: entries flagged for reconciliation', [
        'File a CAPE declaration in the ACE Portal (importer of record or the broker that filed the entry).',
        'Phase 2 accepts entry types 01, 02 and 06 flagged for reconciliation where no type 09 reconciliation entry has been filed.',
        'Refunds are paid by ACH only: the importer of record or its Form 4811 designee must be enrolled for ACH refunds in ACE.',
      ], ['cape-phase-2']);
    return out('phase-1', 'CAPE Phase 1: unliquidated entries and entries within 80 days of liquidation', [
      'File a CAPE declaration in the ACE Portal (importer of record or the broker that filed the entry).',
      'Entries with an open or suspended protest, AD/CVD entries pending liquidation and a few other types are rejected in Phase 1.',
      'Refunds are paid by ACH only: the importer of record or its Form 4811 designee must be enrolled for ACH refunds in ACE.',
    ], ['cape-phase-1']);
  }
  if (i.ownSuit)
    return out('phase-3', 'CAPE Phase 3: finally liquidated entries of importers with their own court order', [
      'Phase 3 is open only to plaintiffs in individual Court of International Trade cases with a reliquidation order whose counsel gave CBP a valid importer-of-record number.',
      'CBP grants access on a rolling basis and emails counsel when a plaintiff can file; ask your counsel whether access has been granted.',
    ], ['cape-phase-3']);
  return out('class', 'Class action route: finally liquidated entries, no suit of your own', [
    'CAPE does not currently accept entries liquidated more than 80 days ago unless the importer has its own court order.',
    'The Court of International Trade certified a class in Freestyle World, Inc. v. United States covering importers of record that paid IEEPA duties and have not filed their own action. No class-wide refund order has been entered yet.',
    'Filing your own action or a protest are separate legal steps with deadlines; that is a question for a customs attorney.',
  ], ['class-action-freestyle-world', 'federal-circuit-appeal']);
}
