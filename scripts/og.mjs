// Builds the Open Graph images (1200 x 630 PNG) into public/og/ before `astro build`.
//   default.png            site name, headline figure, as-of date
//   company-<slug>.png     one per company page: name, status, as-of date
//   case-<slug>.png        one per tracked case: short name, status, last activity
//   phase-1|2|3.png        CAPE phases: name, status, opened date
//   route-finder.png
// Plain Node: reads data/*.json directly, draws with satori (layout to SVG) and resvg (SVG to PNG).
// An image is redrawn only when what it shows has changed (see the manifest below).
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, unlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';
import { dShort, usd, num } from '../src/lib/format.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(ROOT); // src/lib/data.js resolves the data folder from the working directory
const { STATUS_LABEL, STATUS_CHIP } = await import('../src/lib/data.js'); // label text only; the data itself is read below
const load = (name) => JSON.parse(readFileSync(join(ROOT, 'data', name + '.json'), 'utf8'));
const config = JSON.parse(readFileSync(join(ROOT, 'site.config.json'), 'utf8'));
const NAME = config.name;
const HOST = config.siteUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '');
const OUT = join(ROOT, 'public', 'og');
const MANIFEST = join(ROOT, 'node_modules', '.cache', 'og-images.json'); // { "file.png": hash of what it shows }
const VERSION = 1; // raise to force every image to be redrawn after a design change

const W = 1200, H = 630;
const INK = '#1b1d21', MUTE = '#5b616b', BG = '#fbfaf7', LINE = '#e3e0d8';
const COLOR = { good: '#17694a', mid: '#8a5a00', none: '#565b63', accent: '#0b5cad' };
const TINT = { good: '#e3f3ea', mid: '#fbefd3', none: '#ecebe7', accent: '#e2edf8' };
const fonts = [400, 700].map((weight) => ({
  name: 'Inter', weight, style: 'normal',
  data: readFileSync(join(ROOT, 'node_modules', '@fontsource', 'inter', 'files', `inter-latin-${weight}-normal.woff`)),
}));

// satori takes plain {type, props} objects, so no JSX is needed
const el = (type, style, children) => ({ type, props: { style, children } });
const titleSize = (s) => (s.length <= 16 ? 104 : s.length <= 26 ? 86 : s.length <= 40 ? 68 : s.length <= 64 ? 54 : 44);

/** one card: coloured bar on the left, site name, small label, big title, status chip, footer line */
function card({ kind = 'accent', eyebrow, title, chip, foot }) {
  return el('div', { width: W, height: H, display: 'flex', backgroundColor: BG, color: INK, fontFamily: 'Inter' }, [
    el('div', { width: 28, height: H, backgroundColor: COLOR[kind] }),
    el('div', { display: 'flex', flexDirection: 'column', justifyContent: 'space-between', flexGrow: 1, width: W - 28, padding: '56px 72px 52px 64px' }, [
      el('div', { display: 'flex', fontSize: 30, fontWeight: 700 }, NAME),
      el('div', { display: 'flex', flexDirection: 'column' }, [
        eyebrow ? el('div', { display: 'flex', fontSize: 30, color: MUTE, marginBottom: 14 }, eyebrow) : null,
        el('div', { display: 'flex', fontSize: titleSize(title), fontWeight: 700, lineHeight: 1.1, letterSpacing: -1 }, title),
        chip ? el('div', { display: 'flex', marginTop: 30 }, [
          el('div', { display: 'flex', fontSize: 34, fontWeight: 700, color: COLOR[kind], backgroundColor: TINT[kind], borderRadius: 999, padding: '10px 28px' }, chip),
        ]) : null,
      ].filter(Boolean)),
      el('div', { display: 'flex', justifyContent: 'space-between', fontSize: 26, color: MUTE, borderTop: `2px solid ${LINE}`, paddingTop: 22 }, [
        el('div', { display: 'flex' }, foot || ''),
        el('div', { display: 'flex' }, HOST),
      ]),
    ]),
  ]);
}

// ---- what to draw ----------------------------------------------------------------------------------------------
const figures = load('figures').reports[0];
const companies = load('companies').companies;
const cases = load('cases');
const tracks = load('tracks');
const images = [];
const add = (file, spec) => images.push({ file, spec });

add('default.png', figures
  ? { kind: 'good', eyebrow: 'US tariff refunds (IEEPA)', title: `${usd(figures.refundedUsd)} refunded`, chip: `${num(figures.capeDeclarations)} CAPE declarations filed`, foot: `CBP figures as of ${dShort(figures.asOf)}` }
  : { eyebrow: 'US tariff refunds (IEEPA)', title: 'Refund status, court cases and companies', foot: 'Built from public records' });
for (const c of companies) {
  add(`company-${c.slug}.png`, { kind: STATUS_CHIP[c.status] || 'none', eyebrow: 'Tariff refund status', title: c.name, chip: STATUS_LABEL[c.status] || c.status, foot: `As of ${dShort(c.statusAsOf)}` });
}
for (const c of cases) {
  add(`case-${c.slug}.png`, { kind: c.chip?.cls || 'none', eyebrow: `${c.court.replace(/^United States /, '')} · ${c.docketNumber}`, title: c.short || c.crumb, chip: c.chip?.label || null, foot: c.lastActivity ? `Last activity ${dShort(c.lastActivity)}` : '' });
}
for (const t of tracks) {
  const m = /^cape-phase-([123])$/.exec(t.id);
  if (m) add(`phase-${m[1]}.png`, { kind: t.chip || 'none', eyebrow: 'IEEPA refund track', title: t.name, chip: t.status, foot: t.started ? `${t.startLabel || 'Opened'} ${dShort(t.started)}` : '' });
}
add('route-finder.png', { eyebrow: 'IEEPA refunds', title: 'Refund route finder', chip: 'Which refund track applies to an entry?', foot: 'With an interest estimate' });

// ---- draw what changed -------------------------------------------------------------------------------------------
mkdirSync(OUT, { recursive: true });
let manifest = {};
try { manifest = JSON.parse(readFileSync(MANIFEST, 'utf8')); } catch { /* first run */ }
const next = {};
let drawn = 0;
for (const { file, spec } of images) {
  const hash = createHash('sha256').update(JSON.stringify([VERSION, NAME, HOST, spec])).digest('hex');
  next[file] = hash;
  const path = join(OUT, file);
  if (manifest[file] === hash && existsSync(path)) continue;
  const svg = await satori(card(spec), { width: W, height: H, fonts });
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: W } }).render().asPng();
  if (!existsSync(path) || !readFileSync(path).equals(png)) writeFileSync(path, png);
  drawn++;
}
// remove images for pages that no longer exist
let removed = 0;
for (const f of readdirSync(OUT)) if (f.endsWith('.png') && !next[f]) { unlinkSync(join(OUT, f)); removed++; }
mkdirSync(dirname(MANIFEST), { recursive: true });
writeFileSync(MANIFEST, JSON.stringify(next, null, 1));
console.log(`og: ${images.length} images, ${drawn} drawn, ${images.length - drawn} unchanged${removed ? `, ${removed} removed` : ''}`);
