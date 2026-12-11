// Strict extractor for CBP's headline CAPE figures, from the text of the declarations CBP files in
// Freestyle World, Inc. v. United States (CIT No. 26-01088). Every pattern is anchored on the words
// CBP uses around the number. If a required figure is missing, appears twice with different values,
// or fails a sanity check, nothing is extracted: the site keeps the previous figures and their date.
import { longDate, usDate, isIsoDate, addDays } from './util.mjs';
import { dLong, usd, num } from '../../src/lib/format.js';

const N = '(\\d{1,3}(?:,\\d{3})+|\\d+)';                    // 328,026
const USD = '\\$\\s?(\\d+(?:,\\d{3})*(?:\\.\\d+)?)\\s(billion|million)'; // $130.94 billion
const ASOF = 'As of (?:\\d{1,2}(?::\\d{2})?\\s?[ap]\\.?m\\.?,? (?:eastern time|eastern|E[SD]?T),? on )?(?:[A-Z][a-z]+day, )?([A-Z][a-z]+ \\d{1,2}, \\d{4})';
const int = (s) => Number(s.replace(/,/g, ''));
const money = (v, unit) => Math.round(parseFloat(v.replace(/,/g, '')) * (unit.toLowerCase() === 'billion' ? 1e9 : 1e6));

// name -> [regex, (match) => fields]. `required` patterns must all be found.
const PATTERNS = [
  { name: 'declarations submitted', required: true,
    re: new RegExp(`${ASOF}, ${N} CAPE declarations have been submitted`, 'g'),
    get: (m) => ({ asOf: longDate(m[1]), capeDeclarations: int(m[2]) }) },
  { name: 'declarations that passed file validations', required: true,
    re: new RegExp(`of which ${N} CAPE declarations (?:have )?passed the file validations`, 'g'),
    get: (m) => ({ declarationsPassedValidation: int(m[1]) }) },
  { name: 'amount accepted for processing', required: true,
    re: new RegExp(`approximately ${USD} in (?:both )?potential and certified refunds ha(?:ve|s) been accepted for processing in CAPE`, 'g'),
    get: (m) => ({ acceptedUsd: money(m[1], m[2]) }) },
  { name: 'refunds completed', required: true,
    re: new RegExp(`refunds (?:\\(duties plus interest\\) )?of approximately ${USD} have been completed`, 'g'),
    get: (m) => ({ refundedUsd: money(m[1], m[2]) }) },
  { name: 'refunds held for missing ACH information', required: true,
    re: new RegExp(`${N} refunds, totaling approximately ${USD}, have not been transmitted to (?:the )?(?:U\\.S\\. Department of (?:the )?)?Treasury because Automated Clearing House`, 'g'),
    get: (m) => ({ achHoldCount: int(m[1]), achHoldUsd: money(m[2], m[3]) }) },
  { name: 'Phase 3 declarations and entries', required: true,
    re: new RegExp(`${N} CAPE declarations have been accepted for processing in Phase 3(?: \\([^)]{0,80}\\))?,? covering ${N} entries`, 'g'),
    get: (m) => ({ phase3Declarations: int(m[1]), phase3Entries: int(m[2]) }) },
  { name: 'entries liquidated without IEEPA duties', required: false,
    re: /(\d+(?:\.\d+)?) million of the accepted entries have subsequently been liquidated and\/or reliquidated without IEEPA duties/g,
    get: (m) => ({ entriesLiquidatedWithoutIeepa: Math.round(parseFloat(m[1]) * 1e6) }) },
  { name: 'future phases', required: false,
    re: new RegExp(`collectively cover over ${N} entries and approximately ${USD} in IEEPA duties`, 'g'),
    get: (m) => ({ futurePhasesEntries: int(m[1]), futurePhasesUsd: money(m[2], m[3]) }) },
];
export const REQUIRED_FIELDS = ['asOf', 'refundedUsd', 'acceptedUsd', 'capeDeclarations', 'declarationsPassedValidation', 'achHoldCount', 'achHoldUsd', 'phase3Declarations', 'phase3Entries'];

/** PDF text -> one line of text without the court's page headers, so sentences are whole again */
export function normalise(text) {
  return String(text ?? '')
    .replace(/Case \d:\d{2}-cv-\d{5}(?:-[A-Z]{2,4})*\s+Document \d+(?:-\d+)?\s+Filed \d{2}\/\d{2}\/\d{2,4}\s+Page \d+ of \d+/g, ' ')
    .replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\u00a0/g, ' ')
    .replace(/(\d{1,2})\s?([ap])\.?m\b\.?/gi, '$1$2m')   // 12 p.m. / 12 pm -> 12pm
    .replace(/-\n(?=[a-z])/g, '')                         // words hyphenated across lines
    .replace(/\s+/g, ' ').trim();
}

/** the court's stamp on each page: { ecf, filed } or nulls */
export function courtStamp(text) {
  const m = /Case \d:\d{2}-cv-\d{5}(?:-[A-Z]{2,4})*\s+Document (\d+)(?:-\d+)?\s+Filed (\d{2}\/\d{2}\/\d{2,4})/.exec(String(text ?? ''));
  return { ecf: m ? Number(m[1]) : null, filed: m ? usDate(m[2]) : null };
}

/**
 * extractFigures(text, { previous, filed }) -> { ok: true, figures } or { ok: false, reasons: [...] }
 * previous: the newest report already in data/figures.json (for the sanity checks). filed: ISO date of filing.
 */
export function extractFigures(text, { previous = null, filed = null } = {}) {
  const t = normalise(text);
  const reasons = [];
  const f = {};
  if (t.length < 200) return { ok: false, reasons: ['the document has almost no text (scanned image?)'] };
  for (const p of PATTERNS) {
    const found = [...t.matchAll(p.re)].map((m) => p.get(m));
    const distinct = [...new Set(found.map((x) => JSON.stringify(x)))];
    if (distinct.length === 0) { if (p.required) reasons.push(`not found: ${p.name}`); continue; }
    if (distinct.length > 1) { reasons.push(`ambiguous (${distinct.length} different values): ${p.name}`); continue; }
    Object.assign(f, found[0]);
  }
  if (reasons.length) return { ok: false, reasons };
  for (const k of REQUIRED_FIELDS) if (f[k] == null || (typeof f[k] === 'number' && !Number.isFinite(f[k]))) reasons.push(`missing or unreadable: ${k}`);
  if (reasons.length) return { ok: false, reasons };

  // ---- sanity checks: plausible ranges, internal consistency, movement since the previous report ----
  const bad = (cond, why) => { if (cond) reasons.push(why); };
  const between = (k, lo, hi) => bad(!(f[k] >= lo && f[k] <= hi), `${k}=${f[k]} is outside the plausible range ${lo}..${hi}`);
  bad(!isIsoDate(f.asOf), `as-of date not readable`);
  between('refundedUsd', 1e9, 250e9);
  between('acceptedUsd', 1e9, 250e9);
  between('capeDeclarations', 1000, 5e6);
  between('declarationsPassedValidation', 1000, 5e6);
  between('achHoldCount', 0, 1e6);
  between('achHoldUsd', 0, 50e9);
  between('phase3Declarations', 0, 2e6);
  between('phase3Entries', 0, 300e6);
  if (f.entriesLiquidatedWithoutIeepa != null) between('entriesLiquidatedWithoutIeepa', 1e5, 300e6);
  if (f.futurePhasesEntries != null) { between('futurePhasesEntries', 1000, 50e6); between('futurePhasesUsd', 1e6, 100e9); }
  bad(f.refundedUsd > f.acceptedUsd * 1.02, `refundedUsd ${f.refundedUsd} exceeds acceptedUsd ${f.acceptedUsd}`);
  bad(f.declarationsPassedValidation > f.capeDeclarations, 'more declarations passed validation than were submitted');
  bad(f.achHoldUsd > f.refundedUsd, 'ACH-held amount exceeds refunds completed');
  bad(f.phase3Declarations > f.capeDeclarations, 'more Phase 3 declarations than CAPE declarations');
  if (filed && isIsoDate(f.asOf)) {
    bad(f.asOf > filed, `as-of date ${f.asOf} is after the filing date ${filed}`);
    bad(f.asOf < addDays(filed, -60), `as-of date ${f.asOf} is more than 60 days before the filing date ${filed}`);
  }
  if (previous && isIsoDate(f.asOf)) {
    bad(!(f.asOf > previous.asOf), `as-of date ${f.asOf} is not after the previous report's ${previous.asOf}`);
    // cumulative figures should not fall (2% tolerance for rounding and corrections) or jump implausibly
    const grows = (k, maxFactor) => {
      if (previous[k] == null) return;
      bad(f[k] < previous[k] * 0.98, `${k} fell from ${previous[k]} to ${f[k]}`);
      bad(f[k] > previous[k] * maxFactor, `${k} jumped from ${previous[k]} to ${f[k]}`);
    };
    grows('refundedUsd', 1.5); grows('acceptedUsd', 1.5); grows('capeDeclarations', 2); grows('declarationsPassedValidation', 2);
    grows('phase3Declarations', 5); grows('phase3Entries', 3);
    if (previous.achHoldCount != null) bad(f.achHoldCount > previous.achHoldCount * 5 + 5000, `achHoldCount jumped from ${previous.achHoldCount} to ${f.achHoldCount}`);
  }
  if (reasons.length) return { ok: false, reasons };
  return { ok: true, figures: f };
}

/** builds the report object for data/figures.json (field names there are the contract) */
export function buildReport(figures, { filed, ecf, sourceUrl, caseName, caseNo, previous }) {
  const r = {
    asOf: figures.asOf, filed,
    sourceName: `CBP declaration filed ${dLong(filed)}, ${caseName}, CIT No. ${caseNo}, ECF No. ${ecf}`,
    sourceShort: `CBP declaration, ECF No. ${ecf}`,
    sourceUrl,
  };
  for (const k of ['refundedUsd', 'acceptedUsd', 'capeDeclarations', 'declarationsPassedValidation', 'entriesLiquidatedWithoutIeepa', 'achHoldCount', 'achHoldUsd', 'phase3Declarations', 'phase3Entries', 'futurePhasesEntries', 'futurePhasesUsd']) if (figures[k] != null) r[k] = figures[k];
  // total collected is not from the declaration: it has its own source and is carried forward unchanged
  if (previous && previous.totalCollectedUsd != null) { r.totalCollectedUsd = previous.totalCollectedUsd; if (previous.totalCollectedSourceUrl) r.totalCollectedSourceUrl = previous.totalCollectedSourceUrl; }
  return r;
}

/** change-log wording for a new report: numbers only, in a fixed sentence frame */
export function describeReport(r) {
  return {
    title: `CBP figures as of ${dLong(r.asOf)}: ${usd(r.refundedUsd)} refunded`,
    text: `CAPE declarations submitted: ${num(r.capeDeclarations)} (${num(r.declarationsPassedValidation)} passed file validations). Accepted for processing: approximately ${usd(r.acceptedUsd)}. Refunds completed: approximately ${usd(r.refundedUsd)}. Refunds not sent to Treasury for lack of ACH information: ${num(r.achHoldCount)}, approximately ${usd(r.achHoldUsd)}. Phase 3: ${num(r.phase3Declarations)} declarations covering ${num(r.phase3Entries)} entries. ${r.sourceShort}.`,
  };
}
