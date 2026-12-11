// Builders for the Atom and JSON feeds, CSV files and the static-endpoint responses.
import { xml } from './format.js';
import { abs, NAME } from './site.js';
import { changeUrl, typeLabel, stamp } from './changes.js';
import { TODAY } from './data.js';

/** Atom 1.0 feed of change records. `updated` is used when there are no items, so an empty feed is still valid. */
export function atomFeed({ title, selfPath, altPath, items, updated }) {
  const when = stamp(items[0]?.date || updated || TODAY);
  const entries = items.map((c) => `<entry>
<title>${xml(c.title)}</title>
<id>${xml(changeUrl(c))}</id>
<link rel="alternate" type="text/html" href="${xml(changeUrl(c))}"/>
${c.sourceUrl ? `<link rel="related" href="${xml(c.sourceUrl)}"/>\n` : ''}<updated>${stamp(c.date)}</updated>
<category term="${xml(typeLabel(c))}"/>
<summary>${xml(c.text)}</summary>
</entry>
`).join('');
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
<title>${xml(title)}</title>
<id>${xml(abs(selfPath))}</id>
<link rel="self" type="application/atom+xml" href="${xml(abs(selfPath))}"/>
<link rel="alternate" type="text/html" href="${xml(abs(altPath))}"/>
<updated>${when}</updated>
<author><name>${xml(NAME)}</name></author>
${entries}</feed>
`;
}
/** JSON Feed 1.1 */
export function jsonFeed({ title, selfPath, altPath, items }) {
  return JSON.stringify({
    version: 'https://jsonfeed.org/version/1.1',
    title,
    home_page_url: abs(altPath),
    feed_url: abs(selfPath),
    items: items.map((c) => ({
      id: changeUrl(c), url: changeUrl(c), ...(c.sourceUrl ? { external_url: c.sourceUrl } : {}),
      title: c.title, content_text: c.text, date_published: stamp(c.date), tags: [typeLabel(c)],
    })),
  }, null, 1) + '\n';
}
const cell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
/** rows: array of arrays; first row is the header */
export const csv = (rows) => rows.map((r) => r.map(cell).join(',')).join('\n') + '\n';

const reply = (type) => (body) => new Response(body, { headers: { 'Content-Type': type } });
export const asAtom = reply('application/atom+xml; charset=utf-8');
export const asJsonFeed = reply('application/feed+json; charset=utf-8');
export const asJson = reply('application/json; charset=utf-8');
export const asCsv = reply('text/csv; charset=utf-8');
export const asText = reply('text/plain; charset=utf-8');
export const asXml = reply('application/xml; charset=utf-8');
export const asSvg = reply('image/svg+xml; charset=utf-8');
