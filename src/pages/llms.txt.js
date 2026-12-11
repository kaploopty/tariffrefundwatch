// /llms.txt: short plain-text summary with links, for AI assistants.
import { llmsText } from '../lib/status.js';
import { asText } from '../lib/feeds.js';
export const GET = () => asText(llmsText(false));
