// Interest estimate under 19 U.S.C. 1505(c) using the quarterly IRC 6621 overpayment rates CBP publishes.
// Daily compounding is assumed (IRC 6622). This is an estimate, not CBP's calculation.
// Pure functions: used at build time, in the browser (route finder) and in tests.
export const DAY = 86400000;
const d = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
const leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** rates: [{from,to,overpaymentCorpPct,overpaymentNonCorpPct,status}] ; returns {interest, days, usedProvisional} */
export function interestOn(principal, fromDate, toDate, rates, corporate = true) {
  let t = d(fromDate);
  const end = d(toDate);
  if (!(end > t) || !(principal > 0)) return { interest: 0, days: 0, lastRateUsed: null };
  const sorted = [...rates].sort((a, b) => (a.from < b.from ? -1 : 1));
  let factor = 1, days = 0, last = null;
  while (t < end) {
    const iso = new Date(t).toISOString().slice(0, 10);
    // rate for this day; after the last published quarter, carry the last published rate forward
    let r = sorted.find((q) => q.from <= iso && iso <= q.to) || (iso > sorted[sorted.length - 1].to ? sorted[sorted.length - 1] : sorted[0]);
    const pct = corporate ? r.overpaymentCorpPct : r.overpaymentNonCorpPct;
    factor *= 1 + pct / 100 / (leap(new Date(t).getUTCFullYear()) ? 366 : 365);
    last = r; days++; t += DAY;
  }
  return { interest: principal * (factor - 1), days, lastRateUsed: last };
}
export const addDays = (iso, n) => new Date(d(iso) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((d(b) - d(a)) / DAY);
