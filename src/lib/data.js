// Loads the JSON data files in /data. These files are the site's only content store:
// the refresh scripts in /scripts write them, the pages read them.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './site.js';
import { todayET } from './format.js';

const load = (name) => JSON.parse(readFileSync(join(ROOT, 'data', name + '.json'), 'utf8'));

const co = load('companies');
export const categories = co.categories;                 // [{slug,name,title,h1}]
export const companies = co.companies;                   // companies with their own page
export const directoryOnly = co.directoryOnly;           // single-record companies: table rows only
export const tracks = load('tracks');
export const cases = load('cases');
export const csms = load('csms');                        // oldest first
export const tariffs = load('tariffs');
export const timeline = load('timeline');                // newest first
export const changes = load('changes').sort((a, b) => (a.date === b.date ? (a.id < b.id ? 1 : -1) : a.date < b.date ? 1 : -1)); // newest first
export const rates = load('rates');
export const bills = load('bills');
export const figures = load('figures');                  // {notes, reports:[newest first]}
export const meta = load('meta');

export const TODAY = process.env.TRW_TODAY || todayET(); // TRW_TODAY=YYYY-MM-DD pins "today" for tests
export const latestFigures = figures.reports[0];
export const dataLastChanged = changes[0]?.date;

export const STATUS_LABEL = {
  refunding: 'Refunding customers directly',
  portal: 'Refund portal open',
  'price-cuts': 'Price cuts instead of refunds',
  other: 'Other stated position',
  none: 'No statement found',
};
export const STATUS_CHIP = { refunding: 'good', portal: 'good', 'price-cuts': 'mid', other: 'mid', none: 'none' };
export const STATUS_ORDER = ['refunding', 'portal', 'price-cuts', 'other', 'none'];
export const CHANGE_TYPE_LABEL = { docket: 'Court docket', csms: 'CBP message', sec: 'SEC filing', fr: 'Federal Register', congress: 'Congress', suit: 'New lawsuit', figures: 'CBP figures' };

export const companyBySlug = Object.fromEntries(companies.map((c) => [c.slug, c]));
export const caseBySlug = Object.fromEntries(cases.map((c) => [c.slug, c]));
export const trackById = Object.fromEntries(tracks.map((t) => [t.id, t]));
export const categoryBySlug = Object.fromEntries(categories.map((c) => [c.slug, c]));
export const csmsByNumber = Object.fromEntries(csms.map((c) => [c.number, c]));
