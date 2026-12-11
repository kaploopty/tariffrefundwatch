import { defineConfig } from 'astro/config';
import { readFileSync } from 'node:fs';

// The site's base URL is the single "siteUrl" line in site.config.json.
const cfg = JSON.parse(readFileSync(new URL('./site.config.json', import.meta.url), 'utf8'));

export default defineConfig({
  site: cfg.siteUrl,
  trailingSlash: 'always',
  build: { format: 'directory', inlineStylesheets: 'always' },
  compressHTML: true,
  devToolbar: { enabled: false },
});
