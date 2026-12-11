import test from 'node:test';
import assert from 'node:assert/strict';
import { extractFigures, buildReport, describeReport, courtStamp, normalise } from '../scripts/lib/figures.mjs';
import { pdfToText } from '../scripts/lib/pdf.mjs';
import { fixture, makePdf, seed } from './helpers.mjs';

const figuresFile = seed('figures');
const previous = figuresFile.reports[0];
const text = fixture('figures-declaration.txt');

// The sentences of the 1 December 2026 declaration (ECF No. 74) as quoted in data/figures.json and read from the PDF.
const ECF74 = `Case 1:26-cv-01088-RKE Document 74 Filed 12/01/26 Page 1 of 4
DECLARATION OF BRANDON LORD RESPONDING TO NOVEMBER 13, 2026 COURT ORDER
3. As of 12pm eastern time on Tuesday, November 24, 2026, 328,026 CAPE declarations have been submitted, of which 231,897 CAPE declarations passed the file validations.
4. As of 12pm eastern time on Tuesday, November 24, 2026, (a) the CAPE declarations that passed the file validations cover 44.64 million entries; (b) 36.77 million of the accepted entries have subsequently been liquidated and/or reliquidated without IEEPA duties;
5. approximately $138.73 billion in both potential and certified refunds have been accepted for processing in CAPE. Of this total amount, refunds (duties plus interest) of approximately $130.94 billion have been completed using the CAPE Refund component, certified by the agency, and sent to the U.S. Department of Treasury (“Treasury”) for disbursement.
6. As of 12pm eastern time on Tuesday, November 24, 2026, 17,619 refunds, totaling approximately $646.51 million, have not been transmitted to Treasury because Automated Clearing House account information has not been provided by the importer of record or its authorized CBP Form 4811 designee.
8. As of 3pm eastern time on Tuesday, November 24, 2026, 5,085 CAPE declarations have been accepted for processing in Phase 3 (i.e., have passed the entry and file validations), covering 16,094,086 entries.
9. These categories of IEEPA entries collectively cover over 380,000 entries and approximately $5 billion in IEEPA duties.`;

test('figures: the wording of ECF No. 74 yields exactly the numbers in data/figures.json', () => {
  const res = extractFigures(ECF74, { previous: figuresFile.reports[1], filed: '2026-12-01' });
  assert.equal(res.ok, true, JSON.stringify(res.reasons));
  for (const k of ['asOf', 'refundedUsd', 'acceptedUsd', 'capeDeclarations', 'declarationsPassedValidation', 'entriesLiquidatedWithoutIeepa', 'achHoldCount', 'achHoldUsd', 'phase3Declarations', 'phase3Entries', 'futurePhasesEntries', 'futurePhasesUsd'])
    assert.equal(res.figures[k], previous[k], k);
  assert.deepEqual(courtStamp(ECF74), { ecf: 74, filed: '2026-12-01' });
});

test('figures: a later declaration is extracted and passes the checks against the previous report', () => {
  const res = extractFigures(text, { previous, filed: '2026-12-11' });
  assert.equal(res.ok, true, JSON.stringify(res.reasons));
  assert.deepEqual(res.figures, {
    asOf: '2026-12-08', capeDeclarations: 334512, declarationsPassedValidation: 236418, acceptedUsd: 139120000000, refundedUsd: 132070000000,
    achHoldCount: 16904, achHoldUsd: 611300000, phase3Declarations: 5420, phase3Entries: 16201774, entriesLiquidatedWithoutIeepa: 37410000,
    futurePhasesEntries: 380000, futurePhasesUsd: 5000000000,
  });
  const report = buildReport(res.figures, { filed: '2026-12-11', ecf: 80, sourceUrl: 'https://storage.courtlistener.com/recap/x/x.80.0.pdf', caseName: 'Freestyle World, Inc. v. United States', caseNo: '26-01088', previous });
  assert.equal(report.sourceShort, 'CBP declaration, ECF No. 80');
  assert.equal(report.totalCollectedUsd, previous.totalCollectedUsd, 'total collected is carried forward');
  assert.deepEqual(Object.keys(report).slice(0, 5), ['asOf', 'filed', 'sourceName', 'sourceShort', 'sourceUrl']);
  const d = describeReport(report);
  assert.equal(d.title, 'CBP figures as of 8 December 2026: $132.07 billion refunded');
  assert.match(d.text, /334,512 \(236,418 passed file validations\).*\$139\.12 billion.*16,904, approximately \$611\.3 million.*5,420 declarations covering 16,201,774 entries/);
});

test('figures: page headers and line breaks inside a sentence do not matter; wording variants of the time are accepted', () => {
  const broken = text.replace('334,512 CAPE declarations have been\nsubmitted', '334,512 CAPE\nCase 1:26-cv-01088-RKE Document 80 Filed 12/11/26 Page 2 of 4\ndeclarations have been submitted').replace(/12pm eastern time/g, '12:00 p.m. ET');
  assert.ok(!normalise(broken).includes('Document 80'));
  const res = extractFigures(broken, { previous, filed: '2026-12-11' });
  assert.equal(res.ok, true, JSON.stringify(res.reasons));
  assert.equal(res.figures.capeDeclarations, 334512);
});

test('figures: anything missing, ambiguous or implausible means nothing is extracted, with reasons', () => {
  const cases = [
    ['missing refunded', text.replace('have been completed using', 'were finished using'), /not found: refunds completed/],
    ['missing ACH', text.replace('have not been transmitted to Treasury', 'are pending'), /not found: refunds held/],
    ['two different totals', text + '\nrefunds (duties plus interest) of approximately $99.99 billion have been completed', /ambiguous.*refunds completed/],
    ['refunded fell', text.replace('$132.07 billion', '$120.07 billion'), /refundedUsd fell/],
    ['unit slip', text.replace('$132.07 billion', '$132.07 million'), /refundedUsd=132070000 is outside|refundedUsd fell/],
    ['declarations fell', text.replace('334,512', '34,512'), /capeDeclarations/],
    ['passed more than submitted', text.replace('236,418', '936,418'), /passed validation/],
    ['refunded above accepted', text.replace('$139.12 billion', '$125.00 billion'), /exceeds acceptedUsd|acceptedUsd fell/],
    ['as-of in the future', text.replace(/December 8, 2026/g, 'December 28, 2026'), /after the filing date/],
    ['as-of not newer', text.replace(/December 8, 2026/g, 'November 24, 2026'), /not after the previous/],
    ['bad date', text.replace(/December 8, 2026/g, 'Decembr 8, 2026'), /as-of|not found|missing/],
    ['html error page', '<html><body>Access denied</body></html>', /almost no text|not found/],
    ['empty', '', /almost no text/],
  ];
  for (const [name, t, why] of cases) {
    const res = extractFigures(t, { previous, filed: '2026-12-11' });
    assert.equal(res.ok, false, name);
    assert.equal(res.figures, undefined, name);
    assert.match(res.reasons.join('; '), why, name);
  }
});

test('figures: text is extracted from a real PDF and gives the same numbers', async () => {
  const pdf = makePdf(text.split('\n'));
  assert.equal(Buffer.from(pdf.slice(0, 5)).toString(), '%PDF-');
  const fromPdf = await pdfToText(pdf);
  assert.match(fromPdf, /334,512 CAPE declarations have been\s+submitted/);
  const res = extractFigures(fromPdf, { previous, filed: '2026-12-11' });
  assert.equal(res.ok, true, JSON.stringify(res.reasons));
  assert.equal(res.figures.refundedUsd, 132070000000);
  assert.equal(res.figures.phase3Entries, 16201774);
  assert.deepEqual(courtStamp(fromPdf), { ecf: 80, filed: '2026-12-11' });
  await assert.rejects(pdfToText(new TextEncoder().encode('<html>not a pdf</html>')), /not a PDF/);
});
