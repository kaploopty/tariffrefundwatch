// Atom feed of the change-log records about one company. Valid (and empty) when there are none yet.
import { NAME } from '../../../lib/site.js';
import { companies } from '../../../lib/data.js';
import { forCompany } from '../../../lib/changes.js';
import { atomFeed, asAtom } from '../../../lib/feeds.js';
export const getStaticPaths = () => companies.map((c) => ({ params: { slug: c.slug }, props: { c } }));
export const GET = ({ props: { c } }) => asAtom(atomFeed({
  title: `${NAME}: ${c.name} tariff refund changes`, selfPath: `/company/${c.slug}/feed.xml`, altPath: `/company/${c.slug}/`, items: forCompany(c.slug), updated: c.updated,
}));
