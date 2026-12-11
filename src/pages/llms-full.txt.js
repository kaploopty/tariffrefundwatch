// /llms-full.txt: the same outline as /llms.txt with the full status sentences.
import { llmsText } from '../lib/status.js';
import { asText } from '../lib/feeds.js';
export const GET = () => asText(llmsText(true));
