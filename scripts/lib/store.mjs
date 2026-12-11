// Reads and writes the JSON files in /data. Files are rewritten only when their content changed,
// in the same format as the seeded files (1-space indent; trailing newline kept as the file had it).
import { readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { todayET } from './util.mjs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** data directory: explicit argument, else env TRW_DATA_DIR, else <project>/data */
export const dataDirOf = (dir) => resolve(dir || process.env.TRW_DATA_DIR || join(ROOT, 'data'));
export const loadConfig = (root = ROOT) => JSON.parse(readFileSync(join(root, 'site.config.json'), 'utf8'));
export const siteUrlOf = (config) => String(config.siteUrl || '').replace(/\/+$/, '');

const file = (dir, name) => join(dir, name + '.json');

export function loadJson(dir, name, fallback) {
  const f = file(dir, name);
  if (!existsSync(f)) {
    if (fallback !== undefined) return fallback;
    throw new Error(`missing data file ${f}`);
  }
  return JSON.parse(readFileSync(f, 'utf8'));
}

/** returns true when the file was written (content differed) */
export function saveJson(dir, name, value) {
  const f = file(dir, name);
  const old = existsSync(f) ? readFileSync(f, 'utf8') : null;
  const text = JSON.stringify(value, null, 1) + (old !== null && old.endsWith('\n') ? '\n' : '');
  if (old === text) return false;
  const tmp = f + '.tmp';
  writeFileSync(tmp, text);
  renameSync(tmp, f); // atomic replace: a crash never leaves a half-written file
  return true;
}

/**
 * A set of data files loaded on first use and saved together at the end of a run.
 * Nothing touches the disk until save(), so a failed run leaves /data as it was.
 */
export function openStore(dataDir) {
  const dir = dataDirOf(dataDir);
  const cache = new Map();
  return {
    dir,
    get(name, fallback) {
      if (!cache.has(name)) cache.set(name, loadJson(dir, name, fallback));
      return cache.get(name);
    },
    /** writes every loaded file whose content changed; returns the names written */
    save(only) {
      const written = [];
      for (const [name, value] of cache) if (!only || only.includes(name)) if (saveJson(dir, name, value)) written.push(name);
      return written;
    },
  };
}

/**
 * Adds a change-log record unless one with the same id or the same sourceUrl exists.
 * Returns the record when added, null when it was a duplicate. Records are kept newest first.
 */
export function addChange(changes, rec) {
  for (const k of ['id', 'date', 'type', 'title', 'sourceUrl']) if (!rec[k]) throw new Error(`change record needs ${k}: ${JSON.stringify(rec).slice(0, 200)}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rec.date)) throw new Error(`change record date must be ISO: ${rec.date}`);
  if (!/^[a-z0-9-]+$/.test(rec.id)) throw new Error(`change id must be a URL slug: ${rec.id}`);
  if (!rec.id.startsWith(rec.date + '-')) throw new Error(`change id must start with its date: ${rec.id}`);
  if (changes.some((c) => c.id === rec.id || c.sourceUrl === rec.sourceUrl)) return null;
  const full = {
    id: rec.id, date: rec.date, type: rec.type, title: rec.title, text: rec.text ?? '', sourceUrl: rec.sourceUrl,
    company: rec.company ?? null, case: rec.case ?? null, csms: rec.csms ?? null, seed: false,
    ...(rec.topic ? { topic: rec.topic } : {}),
  };
  let i = changes.findIndex((c) => c.date < full.date);
  if (i < 0) i = changes.length;
  changes.splice(i, 0, full);
  return full;
}

// ---- state (data/state.json): bookkeeping for the scripts, never shown on the site ----
export const emptyState = () => ({ seen: {}, courtlistener: { day: '', count: 0, recent: [] }, rotation: { pointer: 0 }, deploys: { day: '', count: 0 }, digest: { lastSent: '', sentIds: [] }, indexnow: { lastmods: {} }, heartbeat: '' });
export function loadState(dir) {
  const s = loadJson(dataDirOf(dir), 'state', {});
  const e = emptyState();
  for (const k of Object.keys(e)) if (s[k] == null || typeof s[k] !== typeof e[k]) s[k] = e[k];
  return s;
}
export const saveState = (dir, state) => saveJson(dataDirOf(dir), 'state', state);

/** has this id been seen for this source? */
export const wasSeen = (state, source, id) => (state.seen[source] || []).includes(String(id));
/** remember ids for a source (newest last, capped so the file stays small) */
export function markSeen(state, source, ids, cap = 400) {
  const list = state.seen[source] || [];
  for (const id of [].concat(ids)) if (!list.includes(String(id))) list.push(String(id));
  state.seen[source] = list.slice(-cap);
}
/** per-ET-day counter, reset when the day changes; returns the counter object */
export function dayCounter(state, key, now = new Date()) {
  const day = todayET(now);
  if (!state[key] || state[key].day !== day) state[key] = { ...(state[key] || {}), day, count: 0 };
  return state[key];
}
