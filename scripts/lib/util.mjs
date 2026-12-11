// Small text and date helpers shared by the refresh scripts. No dependencies.
import { clip, todayET } from '../../src/lib/format.js';
export { clip, todayET };

const ET = 'America/New_York';

/** 'Lowe\'s Companies, Inc.' -> 'lowes-companies-inc' */
export function slug(s, max = 80) {
  return String(s ?? '')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/['’]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
}

/** Date or date string -> ISO date in US Eastern time, or null if it cannot be read */
export function etDate(d) {
  const dt = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(dt.getTime())) return null;
  return todayET(dt);
}

/** Date -> '04/13/2026 05:48 PM EDT' (the form CBP prints on its bulletins) */
export function etStamp(d) {
  const dt = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: ET, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: true, timeZoneName: 'short',
  }).formatToParts(dt).map((x) => [x.type, x.value]));
  return `${p.month}/${p.day}/${p.year} ${p.hour}:${p.minute} ${p.dayPeriod} ${p.timeZoneName}`;
}

/** now as '2026-12-11T21:30:00Z' (UTC, whole seconds) */
export const isoNow = (now = new Date()) => now.toISOString().replace(/\.\d{3}Z$/, 'Z');

const isIso = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
/** true for a real 'YYYY-MM-DD' date */
export const isIsoDate = isIso;
/** ISO date plus n days */
export const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
/** '12/04/2026' or '6/9/26' -> '2026-12-04'; null if not a date */
export function usDate(s) {
  const m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})\s*$/.exec(String(s ?? ''));
  if (!m) return null;
  const y = m[3].length === 2 ? '20' + m[3] : m[3];
  const iso = `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  return isIso(iso) && new Date(iso + 'T00:00:00Z').getUTCDate() === +m[2] ? iso : null;
}
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** 'November 24, 2026' -> '2026-11-24'; null if not a date */
export function longDate(s) {
  const m = /([A-Z][a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/.exec(String(s ?? ''));
  if (!m) return null;
  const mi = MONTHS.indexOf(m[1].toLowerCase());
  if (mi < 0) return null;
  const iso = `${m[3]}-${String(mi + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  return isIso(iso) && new Date(iso + 'T00:00:00Z').getUTCDate() === +m[2] ? iso : null;
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', sect: '§', reg: '®', trade: '™', copy: '©', bull: '•', middot: '·' };
export function decodeEntities(s) {
  return String(s ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : all;
    }
    return ENT[e.toLowerCase()] ?? all;
  });
}

/** HTML fragment -> plain text; paragraphs separated by one blank line, list items start with '- ' */
export function htmlToText(html) {
  let s = String(html ?? '');
  s = s.replace(/<!--[\s\S]*?-->/g, '').replace(/<(style|script|head|title)\b[\s\S]*?<\/\1\s*>/gi, '');
  s = s.replace(/[\r\n\t]+/g, ' ');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<li\b[^>]*>/gi, '\n- ');
  s = s.replace(/<\/(p|div|h[1-6]|ul|ol|table|tr|blockquote)\s*>/gi, '\n\n').replace(/<(p|h[1-6]|ul|ol|table|blockquote)\b[^>]*>/gi, '\n\n').replace(/<hr\b[^>]*>/gi, '\n\n');
  s = s.replace(/<[^>]+>/g, '');
  s = decodeEntities(s).replace(/ /g, ' ');
  const paras = s.split(/\n{2,}/).map((p) => p.split('\n').map((l) => l.replace(/ {2,}/g, ' ').trim()).filter(Boolean).join('\n')).filter(Boolean);
  return paras.join('\n\n');
}

/** text content of the first <tag>…</tag> in an XML fragment (CDATA unwrapped, entities decoded) */
export function xmlTag(xml, tag) {
  const m = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'i').exec(xml);
  if (!m) return '';
  const cd = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(m[1]);
  return cd ? cd[1] : decodeEntities(m[1]).trim();
}
/** all <tag>…</tag> blocks (inner XML) */
export function xmlBlocks(xml, tag) {
  return [...String(xml ?? '').matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'gi'))].map((m) => m[1]);
}
/** throws with a clear message when a condition fails; used to reject malformed responses */
export function must(cond, msg) {
  if (!cond) throw new Error(msg);
}
