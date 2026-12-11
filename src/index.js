// Polite scraper: three catalogue pages of Books to Scrape -> 60 checked records.
const fs = require('node:fs/promises');
const path = require('node:path');
const cheerio = require('cheerio');
const { BookSchema } = require('./schema');

const BASE = 'https://books.toscrape.com/';
const USER_AGENT = 'FlyRankInternship-A9/1.0 (+https://github.com/omar12209388-dot/flyrank-polite-scraper)';
const DELAY_MS = 500;
const TIMEOUT_MS = 10000;
const MAX_CATALOGUE_PAGES = 3;
const BROKEN_URL = 'https://books.toscrape.com/catalogue/this-book-does-not-exist_9999/index.html';

const ROOT = path.join(__dirname, '..');
const CACHE_DIR = path.join(ROOT, 'cache');
const OUT_DIR = path.join(ROOT, 'output');

const stats = {
  pages_fetched: 0,
  cache_hits: 0,
  failed_pages: 0,
  invalid_records: 0,
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function cachePath(url) {
  const slug = url.replace(BASE, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');
  return path.join(CACHE_DIR, `${slug || 'root'}.html`);
}

async function readCache(url) {
  try {
    return await fs.readFile(cachePath(url), 'utf8');
  } catch {
    return null;
  }
}

async function politeFetch(url, { useCache = true } = {}) {
  if (useCache) {
    const cached = await readCache(url);
    if (cached) {
      stats.cache_hits += 1;
      console.log(`CACHE HIT ${url} (${cached.length} bytes)`);
      return { html: cached, status: 200, fromCache: true };
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    await sleep(DELAY_MS); // never hammer the site
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
      signal: controller.signal,
    });
    stats.pages_fetched += 1;
    if (res.status !== 200) {
      console.log(`FETCH ${url} -> ${res.status} (not parsed)`);
      return { html: null, status: res.status, fromCache: false };
    }
    const html = await res.text();
    await fs.mkdir(CACHE_DIR, { recursive: true });
    await fs.writeFile(cachePath(url), html, 'utf8');
    console.log(`FETCH ${url} (${html.length} bytes)`);
    return { html, status: 200, fromCache: false };
  } catch (err) {
    stats.pages_fetched += 1;
    console.log(`FETCH ${url} -> ${err.name === 'AbortError' ? 'timeout' : err.message}`);
    return { html: null, status: 0, fromCache: false };
  } finally {
    clearTimeout(timer);
  }
}

async function discover() {
  const cataloguePages = [];
  const bookUrls = [];
  let url = new URL('catalogue/page-1.html', BASE).href;

  for (let i = 0; i < MAX_CATALOGUE_PAGES && url; i += 1) {
    const { html } = await politeFetch(url);
    if (!html) break;
    cataloguePages.push(url);

    const $ = cheerio.load(html);
    $('.product_pod h3 a').each((_, el) => {
      const href = $(el).attr('href');
      if (href) bookUrls.push(new URL(href, url).href);
    });

    const next = $('.next a').attr('href');
    url = next ? new URL(next, url).href : null;
  }

  const unique = [...new Set(bookUrls)].sort();
  console.log(`catalogue_pages=${cataloguePages.length} discovered=${bookUrls.length} unique_urls=${unique.length}`);
  return { cataloguePages, uniqueUrls: unique };
}

function extract(html, productUrl, sourcePage, fetchedAt) {
  const $ = cheerio.load(html);
  const main = $('.product_main');
  const ratingClass = main.find('.star-rating').attr('class') || '';
  const ratingText = ratingClass.replace('star-rating', '').trim() || 'Unrated';
  const description = $('#product_description')
    .next('p')
    .text()
    .replace(/\s*\.\.\.more\s*$/, '')
    .trim();

  return {
    title: main.find('h1').text().trim(),
    product_url: productUrl,
    price_text: main.find('.price_color').first().text().trim(),
    availability_text: main.find('.availability').text().replace(/\s+/g, ' ').trim(),
    rating_text: ratingText,
    description: description || null,
    source_page: sourcePage,
    fetched_at: fetchedAt,
  };
}

function normalize(raw) {
  const price = Number(raw.price_text.replace(/[^0-9.]/g, ''));
  return {
    title: raw.title,
    product_url: raw.product_url,
    price_gbp: Number.isFinite(price) ? price : NaN,
    price_text: raw.price_text,
    availability_text: raw.availability_text,
    in_stock: /in stock/i.test(raw.availability_text),
    rating_text: raw.rating_text,
    description: raw.description,
    source_page: raw.source_page,
    fetched_at: raw.fetched_at,
  };
}

async function main() {
  const startedAt = new Date();
  const withBroken = process.argv.includes('--with-broken');

  const { cataloguePages, uniqueUrls } = await discover();
  const targets = withBroken ? [...uniqueUrls, BROKEN_URL] : uniqueUrls;

  const sourceByUrl = new Map(uniqueUrls.map((u) => [u, cataloguePages[0]]));
  const books = [];
  const errors = [];
  const seen = new Set();

  for (const bookUrl of targets) {
    const fetchedAt = new Date().toISOString();
    const { html, status } = await politeFetch(bookUrl);
    if (!html) {
      stats.failed_pages += 1;
      errors.push({ product_url: bookUrl, reason: `fetch failed with status ${status || 'timeout'}` });
      continue;
    }

    try {
      const raw = extract(html, bookUrl, sourceByUrl.get(bookUrl) || cataloguePages[0] || BASE, fetchedAt);
      const record = normalize(raw);
      const parsed = BookSchema.safeParse(record);
      if (!parsed.success) {
        stats.invalid_records += 1;
        errors.push({ product_url: bookUrl, reason: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
        continue;
      }
      if (seen.has(parsed.data.product_url)) continue; // identity is the canonical URL
      seen.add(parsed.data.product_url);
      books.push(parsed.data);
    } catch (err) {
      stats.invalid_records += 1;
      errors.push({ product_url: bookUrl, reason: `extract failed: ${err.message}` });
    }
  }

  books.sort((a, b) => a.product_url.localeCompare(b.product_url));
  const finishedAt = new Date();
  const report = {
    start_time: startedAt.toISOString(),
    duration_ms: finishedAt - startedAt,
    catalogue_pages: cataloguePages.length,
    detail_pages: targets.length,
    pages_fetched: stats.pages_fetched,
    cache_hits: stats.cache_hits,
    valid_records: books.length,
    invalid_records: stats.invalid_records,
    failed_pages: stats.failed_pages,
    user_agent: USER_AGENT,
    delay_ms: DELAY_MS,
  };

  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.writeFile(path.join(OUT_DIR, 'books.json'), `${JSON.stringify(books, null, 2)}\n`);
  await fs.writeFile(path.join(OUT_DIR, 'errors.json'), `${JSON.stringify(errors, null, 2)}\n`);
  await fs.writeFile(path.join(OUT_DIR, 'run-report.json'), `${JSON.stringify(report, null, 2)}\n`);

  console.log('one raw record:', JSON.stringify(books[0], null, 2));
  console.log('run-report:', JSON.stringify(report));
}

main().catch((err) => {
  console.error('run failed:', err);
  process.exit(1);
});
