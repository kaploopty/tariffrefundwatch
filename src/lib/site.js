// Site-wide settings. Everything comes from site.config.json at the project root.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const ROOT = process.cwd();
export const config = JSON.parse(readFileSync(join(ROOT, 'site.config.json'), 'utf8'));
export const SITE = config.siteUrl.replace(/\/+$/, '');
export const NAME = config.name;
/** absolute URL for a site path */
export const abs = (path) => SITE + (path.startsWith('/') ? path : '/' + path);
/** page title with the site name appended */
export const T = (s) => `${s} | ${NAME}`;
export const CONTACT_LINE = config.contact
  ? config.contact
  : 'contact details will be added here.';
