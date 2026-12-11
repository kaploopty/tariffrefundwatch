// Everything the route finder page needs at build time: the data handed to the browser and the inline script.
// The script is assembled from src/lib/interest.js and src/lib/route.js themselves, so the browser runs the same
// functions the unit tests exercise.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './site.js';
import { rates, tracks, TODAY } from './data.js';
import { routeTracks } from './families/site.js';

/** data embedded in the page as `boot` */
export function bootData() {
  return {
    rates: [...rates].sort((a, b) => (a.from < b.from ? -1 : 1)).map(({ from, to, overpaymentCorpPct, overpaymentNonCorpPct }) => ({ from, to, overpaymentCorpPct, overpaymentNonCorpPct })),
    today: TODAY,
    links: Object.fromEntries(routeTracks().map((t) => [t.id, t.href])),
    names: Object.fromEntries(tracks.map((t) => [t.id, `${t.name}: ${t.status}`])),
  };
}
/** an ES module's source as plain script: import lines dropped, `export` keywords removed */
export const asPlainScript = (src) => src.replace(/^\s*import\s[^;]*;\s*$/gm, '').replace(/^(\s*)export\s+(?=(const|let|var|function|class|async)\b)/gm, '$1').trim();
const lib = (name) => asPlainScript(readFileSync(join(ROOT, 'src', 'lib', name), 'utf8'));

/** the page's one inline script: boot data, the two shared modules, then the form handler */
export function routeFinderScript() {
  const page = readFileSync(join(ROOT, 'src', 'lib', 'routefinder.client.js'), 'utf8').replace(/^(\/\/[^\n]*\n)+/, '').trim(); // without the file's header comment
  const boot = JSON.stringify(bootData()).replace(/</g, '\\u003c');
  return `var boot=${boot};\n${lib('interest.js')}\n${lib('route.js')}\n${page}\n`;
}
