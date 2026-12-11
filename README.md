# Tariff Refund Watch

A static website that tracks the status of refunds of U.S. tariffs collected under the International
Emergency Economic Powers Act (IEEPA): CBP's CAPE refund process and its phases, the court cases, what
individual companies have said and filed, CBP's messages to the trade, interest rates, and bills in Congress.

The site looks after itself. Scheduled GitHub Actions jobs read free public sources, update the JSON files in
`/data`, commit only when something changed, rebuild the site and deploy it to Cloudflare Pages. Running cost
is $0 (plus about $10.46 a year if you register the .com domain).

- Pages: `src/` (Astro). Content: `data/*.json` only. Refresh scripts: `scripts/`. Tests: `tests/`.
- Workflow: `.github/workflows/refresh.yml`. Settings: `site.config.json`.
- Code is MIT licensed (see `LICENSE`). The data is CC BY 4.0.

---

## One-time setup, in order

1. **Domain (optional, recommended before launch).** Buy `tariffrefundwatch.com` at Cloudflare Registrar
   (about $10.46 a year, at cost). You can launch on the free `tariffrefundwatch.pages.dev` address first and
   switch later; see "The base-URL switch" below.
2. **GitHub.** Create a **public** repository named `tariffrefundwatch` and push this project to its `main`
   branch. (Public repositories get unlimited free Actions minutes.) The first push starts the workflow; it
   will say "nothing is deployed" until step 4 is done. That is expected.
3. **Cloudflare Pages.** In the Cloudflare dashboard: Workers & Pages → Create → Pages → **Direct Upload** →
   project name `tariffrefundwatch`. You do not need to upload anything by hand; the workflow uploads.
4. **Repository secrets.** GitHub → the repository → Settings → Secrets and variables → Actions → New
   repository secret:

   | Secret | Needed | Where it comes from |
   |---|---|---|
   | `CLOUDFLARE_API_TOKEN` | yes | Cloudflare → My Profile → API Tokens → Create Token → permission "Account / Cloudflare Pages / Edit" |
   | `CLOUDFLARE_ACCOUNT_ID` | yes | Cloudflare dashboard → Workers & Pages → Account ID (right-hand column) |
   | `COURTLISTENER_TOKEN` | yes | Free account at courtlistener.com → Profile → Developer Tools → API token |
   | `CONGRESS_API_KEY` | optional | Free key from api.congress.gov (Sign Up). Without it the Congress check is skipped. |
   | `BUTTONDOWN_API_KEY` | optional | buttondown.com → Settings → API. Without it no email digest is sent. |

5. **First run.** GitHub → Actions → "Refresh data and deploy" → Run workflow → job `all`. This runs every
   fetcher, the tests, then builds and deploys. Open `https://tariffrefundwatch.pages.dev` to check.
   **Read the log of the "dockets" and "suits" groups of this first run** (see "Known limits").
6. **Google Search Console.** Either
   - a *URL-prefix* property for `https://tariffrefundwatch.pages.dev` with the **HTML file** method: Google
     gives you a file name like `google1234567890abcdef.html`; put that name in `googleVerificationFile` in
     `site.config.json`, commit, wait for the deploy, then press Verify; or
   - a *Domain* property for `tariffrefundwatch.com`, verified with the DNS TXT record Google shows (add it
     in Cloudflare DNS). This needs the custom domain.

   Then submit the sitemap: `/sitemap-index.xml`.
7. **Bing (optional).** Bing Webmaster Tools → Import from Google Search Console. If `indexNowKey` is set,
   Bing is also told about changed pages after every deploy.

## The base-URL switch

The site's address is the single line

```json
"siteUrl": "https://tariffrefundwatch.pages.dev"
```

in `site.config.json`. Once `tariffrefundwatch.com` is registered, attached to the Pages project as a custom
domain (Cloudflare → Workers & Pages → tariffrefundwatch → Custom domains) **and resolving in a browser**,
change that one line to

```json
"siteUrl": "https://tariffrefundwatch.com"
```

and commit. Canonical tags, sitemaps, structured data, Open Graph tags, feeds and `llms.txt` all follow from
it; the commit triggers a build and deploy by itself.

- Do **not** switch before the domain resolves: every canonical tag would point at an address that does not
  answer.
- Nothing needs to be added to `public/_redirects`. Cloudflare Pages keeps serving the `pages.dev` address;
  the canonical tags tell search engines that the `.com` pages are the real ones. A Bulk Redirect from
  `tariffrefundwatch.pages.dev` to `tariffrefundwatch.com` (Cloudflare → Rules → Bulk Redirects) is optional.
- After switching, add the `.com` property in Search Console (step 6) and submit the sitemap again. The first
  IndexNow run for the new address submits only the home page, then changed pages as usual.

## Settings: `site.config.json`

| Key | What it does |
|---|---|
| `siteUrl` | The site's address. See "The base-URL switch". No trailing slash. |
| `name` | Site name used in titles and structured data. |
| `contact` | Contact line shown on the site (for corrections). Empty: a placeholder sentence is shown. |
| `repoUrl` | Link to the public GitHub repository, shown as the source of the data and code. |
| `cloudflareBeaconToken` | Token for Cloudflare Web Analytics (free, no cookies). Cloudflare → Analytics & Logs → Web Analytics → add the site → copy the token. Empty: no analytics script. |
| `googleVerificationFile` | File name from Search Console's HTML-file method (step 6). Empty: no file. |
| `indexNowKey` | Any 32-character hexadecimal string you make up (for example from `openssl rand -hex 16`). The site serves it at `/<key>.txt` and `scripts/indexnow.mjs` uses it. Empty: IndexNow is skipped. |
| `buttondownUser` | Your Buttondown username, for the subscribe form. Empty: no form. Sending also needs the `BUTTONDOWN_API_KEY` secret. |

## Refresh schedule

All times are US Eastern. The workflow uses GitHub's `timezone: 'America/New_York'` field on each schedule
line, so the times follow daylight saving time. The sentences visitors read are in `src/lib/schedule.js`;
if you change a cron line, change that file too.

| Source | Script | Cron (America/New_York) | When | Why then |
|---|---|---|---|---|
| CBP messages (CSMS) | `fetch-csms.mjs` | `7 8-23 * * 1-5` and `7 12 * * 6,0` | hourly 8 AM to 11 PM on weekdays; noon on weekends | CBP posts at irregular times, sometimes in the evening. One request per run. |
| Court dockets, slip opinions, CBP figures | `fetch-dockets.mjs` | `22 9,13,17,21 * * 1-5` and `22 12 * * 6,0` | 9:22 AM, 1:22 PM, 5:22 PM, 9:22 PM on weekdays; 12:22 PM on weekends | Entries can appear on CourtListener hours after filing. One API request per case. |
| New suits, company dockets, heartbeat | `fetch-suits.mjs` | `37 2 * * *` | 2:37 AM daily | Uses most of the day's CourtListener budget, so it runs when nothing else does. About 30 company dockets a night, in rotation. |
| Federal Register | `fetch-fr.mjs` | `35 9,11,16 * * 1-5` | 9:35 AM, 11:35 AM, 4:35 PM on weekdays | Shortly after the Federal Register's three daily posting times. 3 requests. |
| SEC filings | `fetch-edgar.mjs` | `10 6 * * 2-6` | 6:10 AM, Tuesday to Saturday | After the SEC's nightly indexing of the previous business day. 1 to 3 requests. |
| Bills in Congress | `fetch-congress.mjs` | `45 10 * * *` | 10:45 AM daily | Congress.gov updates bill status the morning after a session day. About 7 requests. |
| Email digest | `digest.mjs` | `30 18 * * 1-5` | 6:30 PM on weekdays | One email with the records found since the last one; nothing is sent when nothing changed. |

Every run: checkout → `npm ci` → the fetcher → commit `data/` if it changed → if the content data differs from
what was last deployed (the daily heartbeat guarantees this once a day) and fewer than 15 deploys were made
today: `npm run build` → `wrangler pages deploy` → IndexNow → commit `data/state.json`.

A run can also be started by hand (Actions → Run workflow): any single job, `all`, or `build-only` (build and
deploy without fetching). Manual runs also run the tests. A commit that changes the site itself (anything
outside `data/`, `tests/` and `*.md`) is built and deployed automatically.

**When something fails** the job ends red and GitHub emails the repository owner. A fetcher never writes
partial or doubtful data: it reads and checks everything first and writes at the end, so a failed run leaves
the data as it was and the next scheduled run tries again. Two soft cases do not fail the job: CBP figures
that cannot be read with certainty from a new declaration (the previous figures stay, with their date; the
log says why), and a Court of International Trade slip-opinions page that is briefly unreachable (it fails
the job only after three days).

## Free-tier budget

| Limit | Use |
|---|---|
| GitHub Actions, public repository: free | 27 scheduled runs on a weekday (16 CSMS, 4 dockets, 1 suits, 3 Federal Register, 1 SEC, 1 Congress, 1 digest); 4 at weekends. Most finish in about a minute; the nightly suits run takes about 9 minutes because requests are 15 seconds apart. |
| CourtListener free API: 5 requests/minute, 50/hour, 125/day | Up to 48 of 125 a day: dockets up to 16 (one per tracked case, four runs), suits 1 search (2 with a retry) plus 30 rotation dockets. Requests are spaced 15 seconds apart; the count per Eastern day and per hour is kept in `data/state.json` and the scripts stop (without failing) at 118 a day or 46 an hour. |
| Cloudflare Pages free plan: 500 builds a month | `scripts/deploy-guard.mjs` allows at most 15 deploys a day (15 × 31 = 465 < 500) and skips the deploy when the data is the same as the last deploy. Typical days have 2 to 6. |
| SEC EDGAR: 10 requests/second | 1 to 3 requests a day, with the descriptive User-Agent the SEC asks for. |
| Federal Register, GovDelivery: no key | 9 and 16 requests a day. |
| Congress.gov: 5,000 requests/hour | about 7 a day. |
| Buttondown free plan | 1 email on days with changes. Up to 100 subscribers. |
| GitHub disables schedules after 60 days without repository activity | The 2:37 AM job writes `meta.lastChecked` every day, so there is a commit every day. |

Only one run happens at a time (one concurrency group; a running job is never cancelled). GitHub keeps at
most one waiting run per group, so if two schedules pile up behind a long run the older waiting one is
dropped; the schedule times are spread out so this does not normally happen, and every fetcher catches up on
its next run because it works from what is stored, not from the clock.

## Data files (`/data`)

These files are the site's only content store. Scripts add to them; they never delete records.

| File | What it holds |
|---|---|
| `changes.json` | The change log, newest first. One record per detected change: `id` (`<YYYY-MM-DD>-<slug>`, unique, also the page address), `date`, `type` (`docket`, `csms`, `sec`, `fr`, `congress`, `suit`, `figures`), `title`, `text`, `sourceUrl`, `company`, `case`, `csms`, `seed` (true for hand-entered history, false for records the scripts add), optional `topic` (`interest`). A record is never added twice: same `id` or same `sourceUrl` means duplicate. |
| `csms.json` | CBP messages, oldest first: `number`, `subject`, `date`, `sent`, `url`, `topics` (links to site pages), `body`, `bodyIsSummary` (true: a hand-written summary; the script replaces it with CBP's text when the message is in the feed). |
| `cases.json` | Tracked court cases: `slug`, `short`, `court`, `docketNumber`, `judge`, `url`, `courtlistenerId` (set it to have the docket followed; null: not followed), `lastActivity`, `updated`, `summary`, `chip`, `next`, `trackId`, `entries` (newest first: `date`, `number`, `text`, `url`). |
| `companies.json` | `categories`; `companies` (each has a page: `slug`, `name`, `legalName`, `cik`, `category`, `status`, `statusAsOf`, `statusNote`, `updated`, `statements`, `portalUrl`, `howToClaim`, `ownSuit`, `classActions`, `secFilings`, `timeline`); `directoryOnly` (companies with a single record: a table row, no page). |
| `figures.json` | `notes` (hand-written) and `reports`, newest first: CBP's headline figures with `asOf`, `filed`, `sourceShort`, `sourceUrl`, `refundedUsd`, `acceptedUsd`, `capeDeclarations`, `declarationsPassedValidation`, `achHoldCount`, `achHoldUsd`, `phase3Declarations`, `phase3Entries` and a few optional ones. |
| `rates.json` | Quarterly customs interest rates: `from`, `to`, `overpaymentCorpPct`, `overpaymentNonCorpPct`, `underpaymentPct`, `published`, `url`, `citation`. |
| `bills.json` | Bills in Congress: `number`, `title`, `url`, `what` (hand-written one-liner), `introduced`, `latestAction`, `latestActionDate`, `latestActionSource` (`congress.gov` once the script has refreshed it). |
| `tracks.json` | The refund routes shown on the status page (CAPE phases, class action, appeal, Section 122 suit, legislation). Scripts only move `lastChanged`. |
| `meta.json` | `lastChecked` (the daily heartbeat), plus hand-kept notes. |
| `tariffs.json`, `timeline.json` | Hand-kept reference content. Not touched by scripts. |
| `state.json` | Bookkeeping for the scripts, created on the first run and never shown on the site: ids already seen per source, the CourtListener request counter, the rotation pointer, deploys today and the fingerprint of the data last deployed, digest and IndexNow memory. Safe to delete: the scripts rebuild it (the next IndexNow run then submits only the home page). |

What the scripts write, and what they never write:

- Court text, CBP text, Federal Register titles and abstracts and filing metadata are copied as published.
  Nothing is summarised or reworded, and no dollar amount is ever taken from an SEC filing.
- CBP's headline figures are read from CBP's declarations by `scripts/lib/figures.mjs` with patterns tied
  to CBP's own sentences, then checked for plausibility against the previous report. On any doubt nothing
  is written.
- Company statements, statuses, portal links, case summaries, the `what` line of a bill and
  `figures.json` `notes` are written by a person. A new bill found by the script gets an empty `what`.

## Company pages: the two-data-block rule

A company gets its own page only when there are **two independent records** about it (for example its own
refund suit and an SEC filing; or a public statement and a consumer class action) and a person has checked
its category. A company with one record goes in `directoryOnly` and appears only as a row in the tables.
The scripts never create a company page. When the nightly job sees a new Court of International Trade suit
whose plaintiff is not exactly a tracked company, it only prints a "candidate" line in the run log.

To add a company by hand:

1. Check you have two independent records with source links.
2. Copy an existing object in `data/companies.json` → `companies` and fill it in: `slug` (lower-case,
   hyphens, unique), `name`, `legalName` (exactly as in court captions: the suit matcher compares it),
   `cik` (the SEC's number for the company, digits only, or `""` if it does not file with the SEC),
   `category` (one of the `categories` slugs), `status`, `statusAsOf`, `statusNote`, `updated`, `page: true`,
   `statements` (exact quotes with attribution and link), `ownSuit` (or `null`), `classActions`,
   `secFilings`, `timeline`.
3. If the company was in `directoryOnly`, remove it there.
4. Run `npm test` and `npm run build`, then commit. From then on the scripts add its SEC filings (if `cik`
   is set), find its Court of International Trade suit (if `ownSuit` is null) and follow the suit's docket
   (if `ownSuit.url` is a CourtListener docket link).

To follow another court case, add it to `data/cases.json` with its `courtlistenerId` (the number in the
CourtListener docket URL). Each followed case costs four CourtListener requests a weekday.

## Running locally

```sh
npm ci            # install (Node 22)
npm test          # unit tests; they use fixtures and a temporary copy of the data, never the network or /data
npm run build     # Open Graph images, pages, site check; output in dist/
npm run dev       # local preview while editing pages
```

- `TRW_TODAY=2026-12-11 npm run build` pins "today" for the pages (relative dates, deadlines).
- `TRW_DATA_DIR=/some/copy node scripts/fetch-csms.mjs` runs a fetcher against a copy of the data.
- Each fetcher is `export async function run({ fetch, dataDir, now, log, sleep }) → { added }` with a small
  command-line wrapper, so it can be driven from a test with a fake `fetch`.
- Environment variables used by the scripts: `COURTLISTENER_TOKEN`, `CONGRESS_API_KEY`, `BUTTONDOWN_API_KEY`.

## Known limits

- **Read the first live "dockets" and "suits" run logs.** The build environment this was written in could
  not reach the data sources, so the fetchers were tested against fixtures. The CSMS feed, the Federal
  Register lists, the EDGAR search response, the slip-opinions page and CBP's declaration wording were
  checked against live responses. The CourtListener docket-entry and search field names, the single
  Federal Register document record and the Congress.gov JSON were written from documentation and prior
  knowledge, not a live response. A wrong field name shows up as a failed run with a clear message or as "0
  new" where you expected entries; it cannot write wrong data. If CourtListener answers 403 for
  docket entries, the script switches by itself to the search API and remembers that.
- **CourtListener terms.** The free API is for non-commercial, low-volume use. If the site is sponsored,
  carries advertising or is sold, check Free Law Project's terms and ask them about a paid arrangement first.
- **Buttondown free tier** stops at 100 subscribers. The first API-sent email may need the newsletter's
  sending address to be confirmed in Buttondown.
- **Company statements are not refreshed automatically.** Statuses, quotes and portal links were entered by
  hand and each shows its own date. Before promoting the site, spot-check the quotes in
  `data/companies.json` against their source links.
- **Hand-written text can go stale after an automatic update.** When a new CBP report arrives, the numbers in
  `figures.json` update but the `notes` paragraph there and the sentences in `tracks.json` that quote
  figures keep their older, dated wording until someone edits them.
- **Suit matching is deliberately strict.** A suit filed by a subsidiary under a different name is logged as
  a candidate, not attached to the company.
- **Topic links on new CBP messages** are assigned by keyword rules and only point to pages that exist today.
- GitHub may delay scheduled runs by several minutes at busy times, and can skip one under heavy load.
