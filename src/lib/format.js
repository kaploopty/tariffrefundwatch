// Date and number formatting shared by pages, feeds and scripts. No dependencies.
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** '2026-12-04' -> '4 Dec 2026' */
export const dShort = (iso) => (iso ? `${+iso.slice(8, 10)} ${MON[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}` : '');
/** '2026-12-04' -> '4 December 2026' */
export const dLong = (iso) => (iso ? `${+iso.slice(8, 10)} ${MONTH[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}` : '');
/** '2025-04' -> 'April 2025' */
export const monthName = (ym) => `${MONTH[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
/** 328026 -> '328,026' */
export const num = (n) => Number(n).toLocaleString('en-US');
/** 130940000000 -> '$130.94 billion'; 646510000 -> '$646.51 million' */
export function usd(n) {
  if (n == null) return '';
  const f = (v) => String(+v.toFixed(2));
  if (n >= 1e9) return `$${f(n / 1e9)} billion`;
  if (n >= 1e6) return `$${f(n / 1e6)} million`;
  return '$' + num(n);
}
export const usd2 = (n) => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** latest of several ISO dates (ignores empty) */
export const maxDate = (...ds) => ds.flat().filter(Boolean).sort().pop() || null;
/** today's date in US Eastern time, as ISO */
export function todayET(now = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return p;
}
export const host = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const xml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
/** cut at a word boundary and add an ellipsis */
export function clip(s, n) {
  s = String(s ?? '');
  if (s.length <= n) return s;
  const cut = s.slice(0, n);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), n - 20)).trimEnd() + '…';
}
