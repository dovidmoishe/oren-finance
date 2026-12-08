# Growth reporting

The standalone admin dashboard and marketing bot use the reporting API to read traffic, agent activation and campaign metrics.

## What is implemented

- Nest module `api/src/admin` with collection, report, dashboard and authentication controllers.
- Aggregate reports accept the marketing bot bearer or an admin session with reports.read.
- Historical import is an offline operator command. There is no import HTTP route.
- Durable pageviews in Postgres, daily rollups inside the existing API process, and configurable raw-data retention.
- Country for each pageview from the request address, using the free DB-IP Lite database the API downloads each month. Only the two-letter code is stored. Visits by country and by referring site roll up daily and are reported at `GET /api/admin/reports/breakdowns`.
- Top pages and landing pages at `GET /api/admin/reports/pages`, behind the same report guard. Filters: `channel` (`all`, `search`, `social`, `ai`, `other`, `direct`), `group` (`path` or `route`, which folds dynamic routes such as `/app/stocks/*`), and `match` (one page or one route). The rollup keeps four more daily grains for this: `page_referrer` (pages by the site that started the visit), `landing` (the first page of each visit), and `route` and `route_referrer` (routes that combine several pages, such as `/app/stocks/*`, so a visit to two stock pages counts as one visit). Migration `0037_growth_page_grains` allows them. The `path`, `page_referrer` and `landing` grains store the path as the report shows it, so pages that the privacy rules merge into one (two Wrapped cards, two ids under `:id`) also count a visit once. "All sources" top pages read the older `path` grain; landing pages, source filters and exact route counts start from the first rollup after deploy, reaching back as far as raw pageviews are kept (30 days by default). Days rolled up before that have no route rows, so grouping by route adds up the visits of each page in the route for those days, and pages merged by the privacy rules add up their raw paths. Reports show only counts per path. Query strings and fragments are dropped, paths are capped at 200 characters, routes that carry a person's id (trade reviews, Wrapped cards, trader profiles) show as their pattern, and id-like segments elsewhere show as `:id`.
- Funnel events for setup, OAuth outcomes, in-app `getStockResearch`, and successful MCP `get_stock` as `mcp_stock_context`.
- Successful MCP get_stock_research calls count toward research activation. The funnel reports stock detail calls separately.
- Trade counts read from the existing intent, approval, and execution tables. Signing and transaction behavior are unchanged.
- A provenance-aware import format. The November 2026 recovery file is a fixture and a manual import source. It is not loaded by deploy and it is not a baseline.

## Consent

The web collector runs only after a visitor accepts analytics in the cookie notice. Until then it stores and sends nothing: no `oren.growth.v1` visitor id, no pageview, no setup event, and no `X-Oren-Attribution` header. Accepting counts the current page. Refusing or withdrawing deletes `oren.growth.v1`. Global Privacy Control and Do Not Track count as a refusal without showing the notice. The choice is the first-party `oren-consent` cookie (`1.granted` or `1.denied`, about six months), and the footer and Settings both reopen it. Performance timings follow the same choice; timings measured before it wait in memory and are dropped on refusal.

Browser pageviews, sessions and uniques therefore cover consenting visitors only. Caddy access logs still record every request, but reports prefer beacon totals for any day that has them, so traffic from this release onward counts consenting visitors rather than all visitors.

## What is not implemented

- No X, BulkPublish, or revenue sync, and no invented charges. Those series stay `unavailable` until a manual import.
- No experiment assignment engine and no significance claim.
- No production role grant and no production history import were run.
- No live trade was verified.

## Auth

Reports accept exactly two kinds of caller. Ordinary Oren and Privy logins are denied.

1. **Marketing bot.** A bearer secret the bot possesses. The database stores only its SHA-256 hash. The principal is `marketing_bot` and the permission is `marketing.bot.read`. It cannot invite admins, import history, or trade. A browser `Origin` on that bearer is denied.
2. **Separate admin accounts.** Email and password in `admin_accounts`, not Privy. A master admin invites others and assigns only `reports.read` or `dashboard.access`. The invitation creates a single-use temporary password, shown once in the API response to the master, and it expires in 24 hours. The first successful login consumes it. Until that person chooses a new password, the session cannot read reports or manage accounts. There is no email delivery.

Sessions are HttpOnly cookies scoped to `/api/admin`, with a CSRF header required for changes. Login failures are throttled. Unknown emails get the same error as a bad password. Password change and revocation invalidate sessions. Bootstrap and master recovery are offline commands with no default password. This change does not create an account or a token.

## Definitions

| Term | Meaning |
| --- | --- |
| Pageview | An accepted document navigation after bot, prefetch, asset, API, and internal-host filters. |
| Session | A browser session id rotated after 30 idle minutes. A session that crosses midnight counts once per civil day. Summing those days is not the all-time session count. |
| Visit | A session on one civil day. Country and referrer breakdowns count visits, not people. |
| Country | ISO 3166-1 code from the visitor's address at collection time, using DB-IP Lite. The address is not stored. Visits before country capture, and private or unknown addresses, have none. |
| Referrer | The other site, without `www.`, on a visit's first pageview that day. Same-site links and visits without a referrer are direct. Only the host is kept, never the referring page. |
| Landing page | The path of a visit's first pageview that day. |
| Channel | The kind of site that started a visit: search (Google, Bing, DuckDuckGo, Yahoo and similar), social, AI assistants, other sites, or direct. Classified when the report runs, so the list can change without a new rollup. |
| Page visitors | Daily uniques for a page or route, added up across days. Not distinct people. Days rolled up before route rows existed also add them up across the pages in a route. |
| Page visits | Visits that included a page or a route, counted once per visit each day. Days rolled up before route rows existed add them up across the pages in a route. |
| Daily uniques | Distinct durable visitor ids that day. |
| Lifetime uniques | Distinct durable visitor ids. Visitor ids are kept, not purged. Never the sum of daily uniques. |
| People | Unavailable. Oren has accounts, not a person id. |
| Connection | A row in `mcp_connections`. A setup click, a refused prompt, a failed prompt, and an expired or revoked grant are not connections. |
| Research activation | In-app `getStockResearch` and MCP `get_stock_research`. Prompts are not stored. |
| MCP stock context | A successful `get_stock` call. Canonical stock detail, not a research report. |
| Prepared trade | One intent, or one browser execution that is not already tied to an intent. |
| Confirmed trade | A confirmed intent, once. The linked execution is not counted again. Browser and delegated lanes stay separate. |

Dates accept `UTC` and `Africa/Lagos` (WAT, UTC+1, no daylight saving). A missing day is `unavailable`, not zero.

## Historical coverage

The operator can import the recovery file offline. The start time on 29 October 2026 varies between sources and remains unresolved.
