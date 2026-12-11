# Polite scraper — FlyRank Backend AI Engineering, W5 A9 (BE-05)

A small, polite scraping pipeline. It downloads the first three catalogue pages of Books to Scrape, visits all 60 book pages, turns messy HTML into clean, checked JSON, survives a broken page without crashing, and ends every run with an honest report.

Built for week 5 assignment **BE-05 — The polite scraper** in the FlyRank AI Internship, Backend AI Engineering track. JavaScript lane: Node 20+, built-in `fetch`, Cheerio for HTML, Zod for the schema.

## Run it

```bash
npm install
npm run scrape            # normal run
npm run scrape:broken     # same run, plus one deliberately fake book URL
```

Two outputs land in `output/`: `books.json` (the good records) and `run-report.json` (what happened), plus `errors.json` when something is set aside. Cached HTML lands in `cache/`, which is git-ignored.

## Target classification

- **Site:** <https://books.toscrape.com/>. I read <https://toscrape.com/> first: it describes itself as a set of sandboxes "for you to practise your web scraping skills", so scraping it is what it exists for. It is a static practice catalogue, not a real shop.
- **Scope:** the first three catalogue pages only, 20 books each, 60 books total. I stop where the site stops: the crawler follows the catalogue's own "next" link and stops after page 3.
- **Data collected:** title, product URL, price text and price as a number, availability text, star rating, description, the catalogue page it was found on, and a fetch timestamp. Nothing personal, no accounts, no images, no reviews.
- **robots.txt:** requested once with `curl -s -o /dev/null -w "%{http_code}" https://books.toscrape.com/robots.txt` → **404, no robots file found**. A missing file is not permission, it is just a missing file; the sandbox's own statement is what makes this appropriate.
- **Rate:** one request at a time, 500 ms apart, 10 s timeout, everything cached on disk.

I will not reuse this code on another site without checking its rules and terms first.

## Politeness rules in the code

| Rule | How it is implemented |
| --- | --- |
| Say who you are | `User-Agent: FlyRankInternship-A9/1.0 (+https://github.com/omar12209388-dot/flyrank-polite-scraper)` on every request |
| Go slowly | `await sleep(500)` before every real request; cached pages are read from disk and cost the site nothing |
| Give up rather than hang | `AbortController` with a 10 s timeout on every fetch |
| Check the status before parsing | only `200` is treated as HTML; anything else is a failed fetch and is logged, never parsed |
| Cache once, read many | each page is written to `cache/<url-slug>.html` and read back on later runs |
| Do not retry refusals | a 404 or 403 is not retried; only network errors and 5xx would be retried once |
| Only what is needed | 60 book pages, no images, no reviews, no crawling beyond page 3 |

## The record schema

Defined in `src/schema.js` with Zod; every record is validated before it is stored, and a record that fails goes to `errors.json` with its reason instead of `books.json`.

| Field | Type | Notes |
| --- | --- | --- |
| `title` | string, required | from the product area's `h1` |
| `product_url` | URL string, required | absolute URL, and the record's identity for de-duplication |
| `price_gbp` | number, required | `£51.77` → `51.77` |
| `price_text` | string, required | the original `£51.77`, kept beside the clean number |
| `availability_text` | string, required | e.g. `In stock (22 available)` |
| `in_stock` | boolean, required | derived from the availability text |
| `rating_text` | string, required | `Three` (the class name on the star widget) |
| `description` | string or null, required key | `null` when the page has no description; never invented |
| `source_page` | URL string, required | the catalogue page the book was discovered on |
| `fetched_at` | string, required | ISO timestamp, the receipt for when the value was read |

## A real run

```json
{
  "start_time": "2026-12-11T19:21:31.811Z",
  "duration_ms": 1047,
  "catalogue_pages": 3,
  "detail_pages": 61,
  "pages_fetched": 1,
  "cache_hits": 63,
  "valid_records": 60,
  "invalid_records": 0,
  "failed_pages": 1,
  "user_agent": "FlyRankInternship-A9/1.0 (+https://github.com/omar12209388-dot/flyrank-polite-scraper)",
  "delay_ms": 500
}
```

That is the `npm run scrape:broken` run: one deliberately fake URL was added on purpose, so `failed_pages` is 1, `errors.json` records `fetch failed with status 404`, and `books.json` still holds exactly the 60 good records.

The first, cold run took 37.3 s for 63 real requests (3 catalogue pages + 60 book pages) and produced `valid_records: 60, invalid_records: 0, failed_pages: 0`. Running it again with a warm cache takes about 0.3 s and reports `pages_fetched: 0, cache_hits: 63`, and `books.json` is still exactly 60 records: identity is the canonical product URL, so re-running never duplicates anything.

## Why no browser

The data this assignment needs is already in the HTML the server sends: the price, the rating and the description are in the markup of each book page. A headless browser would render JavaScript this site does not need, download images and fonts, and cost the server far more than one cached HTML request per page. Rendering is the right tool when the data is only assembled by JavaScript after load; here it would be cost with no benefit.

## Ethics note

Use a site's official API when one exists; scraping is the fallback, not the default. Never bypass a login, a paywall, or a block: if a site says no, that is the answer. Collect only the fields the job actually needs, keep the volume small, and identify yourself so a site owner can reach you. Cache aggressively so that developing the scraper costs the site one request per page rather than hundreds.

## How it was built

| Stage | Commit | What it covers |
| --- | --- | --- |
| 0 | `Stage 0: project setup` | package, dependencies, `npm run scrape` |
| 0 | `Stage 0: keep cache out of git` | `.gitignore` covers `cache/` and `node_modules/` |
| 1-3 | `Stages 1-3: polite fetch, cache, discovery and extraction` | user agent, timeout, status check, cache, "next" link crawling, absolute URLs, de-duplication, the eight raw fields |
| 4 | `Stage 4: schema validation` | Zod schema, price normalization, canonical-URL identity, `errors.json` |
| 4 | `Stage 4: sample output` | `output/books.json` with the 60 records |
| 5 | `Stage 5: failure handling and run report` | per-page isolation, `failed_pages`, `run-report.json` |
| 6 | `Stage 6: README` | this file |

Not built: the optional AI rematch stage — there is no `ai-version/` here.

## One honest limitation

`rating_text` keeps the site's word for the rating (`Three`) rather than a number, because the word is what the page actually says; turning it into `3` would be my inference, not the site's data. The other limitation worth naming: the crawler stops at three catalogue pages by design, so this is not a general-purpose site crawler and would need the "next" logic revisited before pointing it anywhere else.

Built with AI assistance for the code and these notes; every checkpoint above was run before its commit.
