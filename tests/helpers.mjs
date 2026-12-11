// Shared test helpers: a temporary copy of /data and a fake fetch that serves fixtures.
import { cpSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(HERE, '..');
export const fixture = (name) => readFileSync(join(HERE, 'fixtures', name), 'utf8');
export const NOW = new Date('2026-12-11T20:00:00Z'); // 3 PM ET
export const noSleep = async () => {};

/** the frozen copy of /data the tests run against (tests/fixtures/data), so live data can change freely */
export const SEED = join(HERE, 'fixtures', 'data');
export const seed = (name) => JSON.parse(readFileSync(join(SEED, name + '.json'), 'utf8'));
/**
 * A private temporary data directory, so tests never write to the real one.
 * Default: a copy of the frozen fixture data. { live: true }: a copy of the real /data (for format checks).
 */
export function tempData({ live = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'trw-data-'));
  const from = live ? join(ROOT, 'data') : SEED;
  for (const f of readdirSync(from)) if (f.endsWith('.json') && f !== 'state.json') cpSync(join(from, f), join(dir, f));
  return dir;
}
export const read = (dir, name) => JSON.parse(readFileSync(join(dir, name + '.json'), 'utf8'));
/** fingerprint of every file in a data dir */
export function snapshot(dir, except = []) {
  const h = createHash('sha1');
  for (const f of readdirSync(dir).sort()) if (!except.includes(f)) h.update(f).update(readFileSync(join(dir, f)));
  return h.digest('hex');
}

/**
 * fakeFetch([[test, reply], ...]) : test is a string (substring of the URL) or RegExp;
 * reply is a string/object body, { status, body }, or a function (url, init) => reply.
 * The returned function has .calls (list of { url, init }).
 */
export function fakeFetch(routes) {
  const calls = [];
  const f = async (url, init = {}) => {
    url = String(url);
    calls.push({ url, init });
    for (const [test, reply] of routes) {
      if (typeof test === 'string' ? !url.includes(test) : !test.test(url)) continue;
      let r = typeof reply === 'function' ? reply(url, init) : reply;
      if (r === null || typeof r !== 'object' || r instanceof Uint8Array || !('body' in r)) r = { status: 200, body: r };
      const body = r.body instanceof Uint8Array ? r.body : typeof r.body === 'string' ? r.body : JSON.stringify(r.body);
      return new Response(body, { status: r.status || 200 });
    }
    return new Response('not found (no fixture)', { status: 404 });
  };
  f.calls = calls;
  return f;
}

/** a small real PDF (one page, Helvetica) with one text line per input line; built by hand, no library */
export function makePdf(lines) {
  const esc = (s) => s.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[^\x20-\x7e]/g, '?').replace(/([\\()])/g, '\\$1');
  const stream = `BT /F1 8 Tf 40 760 Td 10 TL\n${lines.map((l) => `(${esc(l)}) Tj T*`).join('\n')}\nET`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(Buffer.byteLength(pdf, 'latin1')); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(pdf, 'latin1'));
}
