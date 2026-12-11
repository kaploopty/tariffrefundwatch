// HTTP helper: descriptive User-Agent, timeout, a small retry with backoff on 429/5xx,
// polite spacing between requests, and a request counter that every script logs.
import { loadConfig, siteUrlOf } from './store.mjs';

export const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));
export function userAgent(config) {
  let site = 'https://tariffrefundwatch.pages.dev';
  try { site = siteUrlOf(config || loadConfig()) || site; } catch { /* keep default */ }
  return `TariffRefundWatch/1.0 (+${site}; contact via site)`;
}

const why = (e) => `${e.message}${e.cause && (e.cause.code || e.cause.message) ? ` (${e.cause.code || e.cause.message})` : ''}`;

export class HttpError extends Error {
  constructor(status, url, body) {
    super(`HTTP ${status} for ${url}${body ? ': ' + String(body).replace(/\s+/g, ' ').slice(0, 160) : ''}`);
    this.status = status;
    this.url = url;
  }
}

/**
 * makeHttp({ fetch, sleep, log, spacingMs, retries, timeoutMs, headers, beforeRequest })
 * -> { text(url, opts), json(url, opts), bytes(url, opts), count() }
 * beforeRequest(url) runs before every network attempt (used for the CourtListener budget).
 */
export function makeHttp({ fetch = globalThis.fetch, sleep = realSleep, log = () => {}, spacingMs = 1000, retries = 2, timeoutMs = 30000, headers = {}, beforeRequest, config } = {}) {
  let count = 0;
  const ua = userAgent(config);
  async function request(url, opts = {}) {
    for (let attempt = 0; ; attempt++) {
      if (count > 0 || attempt > 0) await sleep(attempt > 0 ? spacingMs * 2 ** attempt + 2000 * attempt : spacingMs);
      if (beforeRequest) await beforeRequest(url);
      count++;
      let res, err;
      try {
        res = await fetch(url, {
          method: opts.method || 'GET',
          headers: { 'User-Agent': ua, Accept: opts.accept || '*/*', ...headers, ...(opts.headers || {}) },
          body: opts.body,
          redirect: 'follow',
          signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined,
        });
      } catch (e) { err = e; }
      const retryable = err || res.status === 429 || res.status >= 500;
      if (!retryable && res.ok) return res;
      if (retryable && attempt < retries) {
        log(`  retry ${attempt + 1}/${retries} after ${err ? why(err) : 'HTTP ' + res.status}: ${url}`);
        continue;
      }
      if (err) throw new Error(`request failed for ${url}: ${why(err)}`);
      let body = '';
      try { body = await res.text(); } catch { /* ignore */ }
      throw new HttpError(res.status, url, body);
    }
  }
  return {
    request,
    async text(url, opts) { return (await request(url, opts)).text(); },
    async json(url, opts) {
      const t = await (await request(url, { accept: 'application/json', ...opts })).text();
      try { return JSON.parse(t); } catch { throw new Error(`not JSON from ${url}: ${t.replace(/\s+/g, ' ').slice(0, 120)}`); }
    },
    async bytes(url, opts) { return new Uint8Array(await (await request(url, opts)).arrayBuffer()); },
    count: () => count,
  };
}
