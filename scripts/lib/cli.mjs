// Tiny command-line wrapper shared by the scripts: runs `run`, prints the result,
// tells the GitHub workflow how many records were added, and exits non-zero on failure.
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const isMain = (metaUrl) => process.argv[1] && fileURLToPath(metaUrl) === process.argv[1];
export const log = (...a) => console.log(...a);

export async function cli(name, run, args = {}) {
  try {
    const out = (await run({ log, ...args })) || {};
    log(`[${name}] done: ${out.added ?? 0} new record(s)${out.requests != null ? `, ${out.requests} request(s)` : ''}${out.note ? ` (${out.note})` : ''}`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `added=${out.added ?? 0}\n`);
  } catch (e) {
    console.error(`[${name}] FAILED: ${e.stack || e.message}`);
    process.exitCode = 1;
  }
}
