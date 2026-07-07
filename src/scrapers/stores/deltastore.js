/**
 * Dedicated DeltaStore.az scraper.
 *
 * DeltaStore is a Next.js storefront whose prices are rendered client-side from
 * a separate JSON API (api.deltastore.az). Driving a browser per page is slow
 * (~6s each, networkidle) AND misses prices on pages that don't render them, so
 * instead we hit the API directly:
 *
 *   product list : /sitemap-product.xml            (all product slugs)
 *   product data : api.deltastore.az/api/product/<slug>
 *   categories   : api.deltastore.az/api/category/featured-categories/100
 *
 * This is browser-free, an order of magnitude faster, and returns a price for
 * every product the API knows about (including out-of-stock ones).
 */

import { createLogger } from '../../utils/logger.js';
import { extractBrand, extractModel, clean, round, today } from '../../utils/normalize.js';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const API = 'https://api.deltastore.az/api';
const IMG_BASE = 'https://deltastoreimages.s3.eu-central-1.amazonaws.com/';

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function fetchText(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

/** Run `fn` over items with a fixed concurrency limit. */
async function mapLimit(items, limit, fn) {
  const queue = [...items];
  const workers = Array.from({ length: Math.max(1, limit) }, async () => {
    while (queue.length) await fn(queue.shift());
  });
  await Promise.all(workers);
}

function stripHtml(html) {
  return clean(
    String(html || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&[a-z]+;/gi, ' '),
  );
}

/** Build a categoryID -> name map by walking the category tree recursively. */
function buildCategoryMap(tree, map = {}) {
  for (const node of tree || []) {
    if (node && node.id != null) map[node.id] = clean(node.name);
    if (node.children) buildCategoryMap(node.children, map);
  }
  return map;
}

/** Classify a pipe-separated summary into labelled specs (CPU/RAM/etc.). */
function specsFromSummary(summary) {
  const parts = clean(summary).split(/\s*[|•·]\s*/).map((s) => s.trim()).filter((s) => s.length > 1);
  const out = {};
  let extra = 0;
  for (const p of parts) {
    if (/\b(ryzen|core i[3579]|intel|amd|celeron|pentium)\b/i.test(p) && !/(rtx|gtx|radeon)/i.test(p)) out.CPU = p;
    else if (/\b(rtx|gtx|geforce|radeon|video)\b/i.test(p)) out.GPU = p;
    else if (/\b(ddr\d|\d+\s?gb)\b/i.test(p) && /ddr|ram/i.test(p)) out.RAM = p;
    else if (/\b(ssd|hdd|nvme|tb)\b/i.test(p)) out.Storage = p;
    else if (/\b(\d{2}(\.\d)?["”']|fhd|qhd|ips|hz|oled)\b/i.test(p)) out.Display = p;
    else if (/\b(windows|dos|macos|linux)\b/i.test(p)) out.OS = p;
    else if (/\b\d+w\b/i.test(p)) out.Power = p;
    else out[`Spec ${++extra}`] = p;
  }
  return out;
}

function mapProduct(j, catMap, storeName) {
  const name = clean(j.name);
  const price = Number(j.price) > 0 ? round(Number(j.price)) : '';
  const discount = Number(j.discount) || 0;
  const oldPrice = discount > 0 && discount < 100 && price ? round(price / (1 - discount / 100)) : '';

  const images = [];
  if (Array.isArray(j.pictures)) for (const p of j.pictures) if (p.url) images.push(IMG_BASE + p.url);
  if (!images.length && j.thumbnailUrl) images.push(IMG_BASE + j.thumbnailUrl);

  const summary = clean(j.summary);
  const skuMatch = summary.match(/\b([A-Z]{2,}\d[A-Z0-9-]*)\b/);

  return {
    name,
    brand: extractBrand(name),
    model: extractModel(name),
    sku: skuMatch ? skuMatch[1] : '',
    category: catMap[j.categoryID] || '',
    subcategory: '',
    url: `https://deltastore.az/product/${j.sanitizedName || ''}`,
    images,
    price,
    old_price: oldPrice,
    discount: discount > 0 ? `${discount}%` : '',
    currency: 'AZN',
    stock: Number(j.stockQuantity) > 0 ? 'Stokda var' : 'Stokda yoxdur',
    store: storeName,
    scraped_date: today(),
    description: stripHtml(j.mySpecification || j.description).slice(0, 4000),
    specifications: specsFromSummary(summary),
  };
}

export async function scrapeDeltastore(config, options = {}) {
  const log = createLogger(config.slug);
  const startedAt = new Date().toISOString();
  const concurrency = Number(process.env.SCRAPE_CONCURRENCY || 15);

  // 1) Product slugs from the sitemap (Azerbaijani URLs only).
  const xml = await fetchText('https://deltastore.az/sitemap-product.xml');
  const slugs = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)]
    .map((m) => m[1])
    .filter((u) => /\/product\//.test(u) && !/\/ru\//.test(u))
    .map((u) => u.split('/product/')[1].replace(/\/$/, ''))
    .filter(Boolean);
  const uniqueSlugs = [...new Set(slugs)];
  log.info(`sitemap: ${uniqueSlugs.length} product slugs`);

  // 2) Category id -> name map.
  let catMap = {};
  try {
    const tree = await fetchJson(`${API}/category/featured-categories/100`);
    catMap = buildCategoryMap(tree);
    log.info(`category map: ${Object.keys(catMap).length} categories`);
  } catch (err) {
    log.warn(`category tree failed: ${err.message}`);
  }

  // 3) Fetch every product via the API (browser-free, concurrent).
  const products = [];
  let processed = 0;
  let failed = 0;
  const cap = Math.min(uniqueSlugs.length, Number(process.env.MAX_PRODUCTS_TOTAL || uniqueSlugs.length));
  const targets = uniqueSlugs.slice(0, cap);

  await mapLimit(targets, concurrency, async (slug) => {
    try {
      const j = await fetchJson(`${API}/product/${encodeURIComponent(slug)}`);
      // Error responses look like {type,title,status,traceId} with no price.
      // Only keep IN-STOCK products (stockQuantity > 0) — skip sold-out ones.
      if (j && j.name && j.price != null && Number(j.stockQuantity) > 0) {
        products.push(mapProduct(j, catMap, config.name));
      }
    } catch {
      failed++;
    }
    if (++processed % 500 === 0) {
      log.info(`progress: ${products.length} saved / ${targets.length}`);
      options.onProgress?.({ phase: 'fetching', saved: products.length, total: targets.length });
    }
  });
  options.onProgress?.({ phase: 'fetching', saved: products.length, total: targets.length });

  // Build category list from what products actually used.
  const catCounts = {};
  for (const p of products) {
    const c = p.category || 'Uncategorized';
    catCounts[c] = (catCounts[c] || 0) + 1;
  }
  const categories = Object.entries(catCounts).map(([name, count]) => ({
    name, url: '', subcategories: [], product_count: count,
  }));

  const productsSaved = products.length;
  const missing = failed;
  const status = missing === 0 ? 'success' : missing / targets.length < 0.02 ? 'partial' : 'incomplete';

  const stats = {
    store: config.name,
    categories_found: categories.length,
    pages_scanned: targets.length,
    products_found: targets.length,
    products_saved: productsSaved,
    missing_products: missing,
    scrape_status: status,
    scraped_at: startedAt,
    finished_at: new Date().toISOString(),
  };

  log[status === 'success' ? 'ok' : 'warn'](
    `DeltaStore: saved ${productsSaved} products (${failed} failed) — ${status}`,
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
