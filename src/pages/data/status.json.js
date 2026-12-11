// /data/status.json: current status of every track, headline figures, cases and companies.
import { statusJson } from '../../lib/status.js';
import { asJson } from '../../lib/feeds.js';
export const GET = () => asJson(JSON.stringify(statusJson(), null, 1) + '\n');
