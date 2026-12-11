// Change log helpers shared by /changes/, the permalinks, the feeds and the data files.
import { changes, CHANGE_TYPE_LABEL } from './data.js';
import { dShort, clip } from './format.js';
import { abs, T } from './site.js';

/** newest first; records of the same day in id order (the order the log, feeds and data files all use) */
export const log = [...changes].sort((a, b) => (a.date === b.date ? (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) : a.date < b.date ? 1 : -1));
export const typeLabel = (c) => CHANGE_TYPE_LABEL[c.type] || 'Change';
export const changePath = (c) => `/changes/${c.id}/`;
export const changeUrl = (c) => abs(changePath(c));
/** noon UTC timestamp for a record that only has a date */
export const stamp = (iso) => `${iso}T12:00:00Z`;

export const changeTitle = (c) => T(`${c.title.length > 72 ? clip(c.title, 70) : c.title} (${dShort(c.date)})`);
export const changeDescription = (c) => `${dShort(c.date)} · ${typeLabel(c)}: ${c.text.split('\n')[0].slice(0, 190).trim()}`;

// Types whose records are a series in themselves when no case or company is attached.
const SERIES = ['csms', 'fr', 'congress', 'figures'];
/** up to `n` other records about the same case, the same company, or the same series; newest first */
export function relatedTo(c, n = 6) {
  const same = c.case ? (o) => o.case === c.case
    : c.company ? (o) => o.company === c.company
    : SERIES.includes(c.type) ? (o) => o.type === c.type && !o.case && !o.company
    : () => false;
  return log.filter((o) => o.id !== c.id && same(o)).slice(0, n);
}
/** [{ym, items}] newest month first */
export function byMonth(items = log) {
  const out = [];
  for (const c of items) {
    const ym = c.date.slice(0, 7);
    if (!out.length || out[out.length - 1].ym !== ym) out.push({ ym, items: [] });
    out[out.length - 1].items.push(c);
  }
  return out;
}
export const forCompany = (slug) => log.filter((c) => c.company === slug);
export const forCase = (slug) => log.filter((c) => c.case === slug);
/** the record as published in /data/changes.json */
export const publicRecord = ({ seed, topic, ...c }) => ({ ...c, permalink: changeUrl(c) });
