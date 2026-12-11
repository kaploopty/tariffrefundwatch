// Atom feed of the change-log records about one tracked case. Valid (and empty) when there are none yet.
import { NAME } from '../../../lib/site.js';
import { cases } from '../../../lib/data.js';
import { forCase } from '../../../lib/changes.js';
import { atomFeed, asAtom } from '../../../lib/feeds.js';
export const getStaticPaths = () => cases.map((c) => ({ params: { slug: c.slug }, props: { c } }));
export const GET = ({ props: { c } }) => asAtom(atomFeed({
  title: `${NAME}: ${c.listName || c.crumb} docket changes`, selfPath: `/case/${c.slug}/feed.xml`, altPath: `/case/${c.slug}/`, items: forCase(c.slug), updated: c.updated || c.lastActivity,
}));
