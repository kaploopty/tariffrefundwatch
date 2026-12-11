// "How often this is checked" lines. One sentence per data source; shown on every page that uses that source.
// Keep these in step with .github/workflows/refresh.yml.
export const SCHEDULE = {
  csms: 'CBP messages: checked hourly from 8 AM to 11 PM ET on weekdays and at noon on weekends. CBP posts at irregular times.',
  dockets: 'Court dockets: checked 4 times each weekday (9:22 AM, 1:22 PM, 5:22 PM, 9:22 PM ET) and at 12:22 PM on weekends. Entries can appear on CourtListener hours after filing.',
  suits: 'New refund suits and company dockets: checked once a day at 2:37 AM ET, about 30 company dockets per night in rotation.',
  fr: 'Federal Register: checked at 9:35 AM, 11:35 AM and 4:35 PM ET on weekdays, after its three daily posting times.',
  sec: "SEC filings: checked at 6:10 AM ET, Tuesday to Saturday, after the SEC's nightly indexing.",
  congress: 'Bills in Congress: checked once a day at 10:45 AM ET. Congress.gov updates bill status the morning after a session day.',
  statements: 'Company statements and portal links: entered by hand from the cited sources and not refreshed automatically; each shows its own date.',
  figures: "Headline figures: taken from CBP's reports to the Court of International Trade, which arrive on dates the court sets. The docket check picks them up.",
};
export const SCHEDULE_ORDER = ['csms', 'dockets', 'suits', 'fr', 'sec', 'congress', 'statements', 'figures'];
