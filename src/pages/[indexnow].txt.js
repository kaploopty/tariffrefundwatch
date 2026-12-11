// IndexNow key file. When "indexNowKey" is set in site.config.json this serves /<key>.txt containing the key,
// which is how search engines confirm the site owns the key. Nothing is emitted when the key is empty.
import { config } from '../lib/site.js';
import { asText } from '../lib/feeds.js';
const key = String(config.indexNowKey || '').trim();
export const getStaticPaths = () => (/^[A-Za-z0-9-]{8,128}$/.test(key) ? [{ params: { indexnow: key } }] : []);
export const GET = () => asText(key);
