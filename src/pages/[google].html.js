// Google Search Console verification file. When "googleVerificationFile" is set in site.config.json
// (for example "google1234abcd.html") this serves that file with the body Google expects. Nothing is emitted when it is empty.
import { config } from '../lib/site.js';
const file = String(config.googleVerificationFile || '').trim();
export const getStaticPaths = () => (/^google[A-Za-z0-9_-]+\.html$/.test(file) ? [{ params: { google: file.replace(/\.html$/, '') } }] : []);
export const GET = () => new Response(`google-site-verification: ${file}`, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
