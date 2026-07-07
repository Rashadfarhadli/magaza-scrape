/**
 * Dedicated Techbar.az scraper.
 *
 * Techbar is a JS-rendered WooCommerce storefront with no XML sitemap, but it
 * exposes the standard, public **WooCommerce Store API**:
 *
 *   /wp-json/wc/store/v1/products?per_page=100&page=N
 *   /wp-json/wc/store/v1/products/categories?per_page=100
 *
 * The Store API returns the complete catalogue with structured prices,
 * categories, images and attributes — so we read it directly (fast, exact,
 * 100% coverage) instead of crawling rendered HTML. Pagination is driven by
 * the `X-WP-TotalPages` response header.
 *
 * Prices are returned as integer minor units (e.g. "27600" with
 * currency_minor_unit = 2 -> 276.00 AZN).
 */

import { createLogger } from '../../utils/logger.js';
import { extractBrand, extractModel, clean, today } from '../../utils/normalize.js';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/124.0 Safari/537.36';

function toAmount(value, minorUnit) {
  if (value == null || value === '') return '';
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  return Math.round((n / 10 ** (minorUnit ?? 2)) * 100) / 100;
}

function stripHtml(html) {
  return clean(String(html || '').replace(/<[^>]+>/g, ' '));
}

function mapProduct(item, storeName) {
  const p = item.prices || {};
  const minor = p.currency_minor_unit ?? 2;
  const price = toAmount(p.price, minor);
  const regular = toAmount(p.regular_price, minor);
  const sale = toAmount(p.sale_price, minor);
  const oldPrice = item.on_sale && regular && regular !== price ? regular : '';

  // categories: last is most specific; first usable as top category.
  const cats = (item.categories || []).map((c) => c.name).filter(Boolean);
  const brandsApi = (item.brands || []).map((b) => b.name).filter(Boolean);

  // Specifications from product attributes (structured) — nothing dropped.
  const specifications = {};
  for (const attr of item.attributes || []) {
    const key = clean(attr.name);
    const val = (attr.terms || []).map((t) => clean(t.name)).filter(Boolean).join(', ');
    if (key && val) specifications[key] = val;
  }

  const name = clean(item.name);
  return {
    name,
    brand: brandsApi[0] || extractBrand(name),
    model: extractModel(name),
    sku: clean(item.sku),
    category: cats[0] || '',
    subcategory: cats[1] || '',
    url: item.permalink || '',
    images: (item.images || []).map((img) => img.src).filter(Boolean),
    price: price === '' ? '' : price,
    old_price: oldPrice,
    discount:
      oldPrice && price && oldPrice > price
        ? `${Math.round(((oldPrice - price) / oldPrice) * 100)}%`
        : '',
    currency: p.currency_code || 'AZN',
    stock: item.is_in_stock ? 'Stokda var' : 'Stokda yoxdur',
    store: storeName,
    scraped_date: today(),
    description: stripHtml(item.short_description || item.description).slice(0, 4000),
    specifications,
  };
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const totalPages = Number(res.headers.get('x-wp-totalpages')) || null;
  const total = Number(res.headers.get('x-wp-total')) || null;
  const data = await res.json();
  return { data, totalPages, total };
}

/**
 * Scrape Techbar via the Store API. Returns the standard dataset shape
 * ({ meta, stats, products, categories, prices }) so it slots into the same
 * storage / pipeline as the generic scraper.
 */
export async function scrapeTechbar(config, options = {}) {
  const log = createLogger(config.slug);
  const base = config.baseUrl.replace(/\/$/, '');
  const perPage = 100;
  const startedAt = new Date().toISOString();
  const products = [];

  log.info('starting Techbar via WooCommerce Store API');

  // Only in-stock products are wanted, and the Store API returns exactly those
  // by default — so we sweep in-stock + backorder and skip out-of-stock
  // entirely. This is both correct (no sold-out items) and much faster (Techbar
  // has ~4.4k out-of-stock products we no longer fetch).
  const seenIds = new Set();
  let pagesScanned = 0;
  let expected = 0;
  const failed = []; // [stockStatus, page]

  for (const stock of ['instock', 'onbackorder']) {
    let totalPages = 1;
    let statusTotal = 0;
    for (let page = 1; page <= totalPages; page++) {
      const url =
        `${base}/wp-json/wc/store/v1/products` +
        `?per_page=${perPage}&page=${page}&stock_status=${stock}`;
      try {
        const { data, totalPages: tp, total } = await fetchJson(url);
        if (page === 1) {
          totalPages = Math.min(
            tp || 1,
            Number(process.env.MAX_PAGES || tp || 1),
          );
          statusTotal = total || 0;
          expected += statusTotal;
          if (statusTotal) log.info(`${stock}: ${statusTotal} products across ${tp} page(s)`);
        }
        if (!data.length) break;
        for (const it of data) {
          if (seenIds.has(it.id)) continue;
          seenIds.add(it.id);
          products.push(mapProduct(it, config.name));
        }
        pagesScanned++;
        options.onProgress?.({ phase: 'fetching', saved: products.length, total: expected || null });
      } catch (err) {
        log.warn(`${stock} page ${page} failed: ${err.message}`);
        failed.push([stock, page]);
      }
    }
  }

  // Retry any failed pages once.
  for (const [stock, page] of [...failed]) {
    try {
      const { data } = await fetchJson(
        `${base}/wp-json/wc/store/v1/products?per_page=${perPage}&page=${page}&stock_status=${stock}`,
      );
      for (const it of data) {
        if (seenIds.has(it.id)) continue;
        seenIds.add(it.id);
        products.push(mapProduct(it, config.name));
      }
      pagesScanned++;
      failed.splice(failed.indexOf([stock, page]), 1);
    } catch {
      /* leave as missing */
    }
  }

  // Categories from the Store API category list.
  let categories = [];
  try {
    const { data } = await fetchJson(
      `${base}/wp-json/wc/store/v1/products/categories?per_page=100`,
    );
    categories = data.map((c) => ({
      name: c.name,
      url: c.permalink || '',
      subcategories: [],
      product_count: c.count ?? 0,
    }));
  } catch (err) {
    log.warn(`category list failed: ${err.message}`);
  }

  const productsSaved = products.length;
  const missing = expected ? Math.max(0, expected - productsSaved) : failed.length * perPage;
  const status = missing === 0 ? 'success' : missing / (expected || productsSaved) < 0.02 ? 'partial' : 'incomplete';

  const stats = {
    store: config.name,
    categories_found: categories.length,
    pages_scanned: pagesScanned,
    products_found: expected ?? productsSaved,
    products_saved: productsSaved,
    missing_products: missing,
    scrape_status: status,
    scraped_at: startedAt,
    finished_at: new Date().toISOString(),
  };

  log[status === 'success' ? 'ok' : 'warn'](
    `Techbar: saved ${productsSaved}/${expected ?? productsSaved} (missing ${missing}) — ${status}`,
  );

  const prices = products.map((p) => ({
    name: p.name, sku: p.sku, price: p.price, old_price: p.old_price,
    discount: p.discount, currency: p.currency, url: p.url, scraped_date: p.scraped_date,
  }));

  return {
    meta: {
      store: config.name,
      slug: config.slug,
      baseUrl: config.baseUrl,
      scraped_at: startedAt,
      finished_at: new Date().toISOString(),
      product_count: productsSaved,
      category_count: categories.length,
    },
    stats,
    products,
    categories,
    prices,
  };
}
