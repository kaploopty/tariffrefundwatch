// /badge/<company>.svg: one status badge per company page.
import { companies } from '../../lib/data.js';
import { companyBadge } from '../../lib/families/companies.js';
import { asSvg } from '../../lib/feeds.js';
export const getStaticPaths = () => companies.filter((c) => c.slug !== 'status').map((c) => ({ params: { slug: c.slug }, props: { c } }));
export const GET = ({ props: { c } }) => asSvg(companyBadge(c));
