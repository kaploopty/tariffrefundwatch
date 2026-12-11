// /badge/status.svg: the site-wide status badge.
import { statusBadge } from '../../lib/statusbadge.js';
import { asSvg } from '../../lib/feeds.js';
export const GET = () => asSvg(statusBadge());
