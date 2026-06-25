/**
 * Statistics generation. Produces three JSON reports from on-disk data:
 *
 *   store_statistics.json     — per store: totals + category breakdown + dates
 *   category_statistics.json  — per category: product counts across stores
 *   price_statistics.json     — price min/max/avg/median per store & category
 */

import path from 'node:path';
import {
  loadStoreProducts, loadStoreCategories, listStoresWithData,
  writeJSON, readJSON, paths, DATA_DIR,
} from '../utils/storage.js';
import { parsePrice, round } from '../utils/normalize.js';
import { createLogger } from '../utils/logger.js';

const log = createLogger('stats');

function priceSummary(values) {
  const nums = values.map(parsePrice).filter((n) => n != null && n > 0).sort((a, b) => a - b);
  if (!nums.length) return { count: 0, min: null, max: null, avg: null, median: null };
  const sum = nums.reduce((a, b) => a + b, 0);
  const mid = Math.floor(nums.length / 2);
  const median = nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
  return {
    count: nums.length,
    min: round(nums[0]),
    max: round(nums[nums.length - 1]),
    avg: round(sum / nums.length),
    median: round(median),
  };
}

export async function buildStatistics() {
  const slugs = await listStoresWithData();

  const storeStats = {};
  const categoryStats = {}; // category -> { total, stores: {store:count} }
  const priceStats = { by_store: {}, by_category: {}, overall: null };
  const allPrices = [];

  for (const slug of slugs) {
    const products = await loadStoreProducts(slug);
    const categories = await loadStoreCategories(slug);
    const storeName = products[0]?.store || slug;
    const catCounts = {};
    const prices = [];

    for (const p of products) {
      const cat = p.category || 'Uncategorized';
      catCounts[cat] = (catCounts[cat] || 0) + 1;

      categoryStats[cat] = categoryStats[cat] || { total: 0, stores: {} };
      categoryStats[cat].total += 1;
      categoryStats[cat].stores[storeName] = (categoryStats[cat].stores[storeName] || 0) + 1;

      const price = parsePrice(p.price);
      if (price != null) {
        prices.push(price);
        allPrices.push(price);
        const cs = (priceStats.by_category[cat] = priceStats.by_category[cat] || []);
        cs.push(price);
      }
    }

    const lastScraped = products.reduce(
      (max, p) => (p.scraped_date > max ? p.scraped_date : max),
      '',
    );

    storeStats[storeName] = {
      slug,
      total_products: products.length,
      category_count: categories.length || Object.keys(catCounts).length,
      last_scraped: lastScraped || null,
      categories: catCounts,
    };

    priceStats.by_store[storeName] = priceSummary(prices);
  }

  // Reduce per-category price arrays to summaries.
  for (const cat of Object.keys(priceStats.by_category)) {
    priceStats.by_category[cat] = priceSummary(priceStats.by_category[cat]);
  }
  priceStats.overall = priceSummary(allPrices);

  // Cheapest store overall = lowest average price (among stores with data).
  const ranked = Object.entries(priceStats.by_store)
    .filter(([, s]) => s.avg != null)
    .sort((a, b) => a[1].avg - b[1].avg);
  priceStats.cheapest_store = ranked[0]?.[0] || null;
  priceStats.most_expensive_store = ranked[ranked.length - 1]?.[0] || null;

  return { storeStats, categoryStats, priceStats };
}

/** Aggregate the per-store scrape_stats.json files (coverage / verification). */
export async function buildScrapeStatistics() {
  const slugs = await listStoresWithData();
  const out = {};
  for (const slug of slugs) {
    const s = await readJSON(path.join(DATA_DIR, slug, 'scrape_stats.json'), null);
    if (s) out[s.store || slug] = s;
  }
  return out;
}

/** Build and persist all statistics files. */
export async function runStatistics() {
  const { storeStats, categoryStats, priceStats } = await buildStatistics();
  const scrapeStats = await buildScrapeStatistics();
  const generated_at = new Date().toISOString();

  await writeJSON(paths.storeStats, storeStats);
  await writeJSON(paths.categoryStats, { generated_at, categories: categoryStats });
  await writeJSON(paths.priceStats, { generated_at, ...priceStats });
  await writeJSON(path.join(DATA_DIR, 'statistics', 'scrape_statistics.json'), { generated_at, stores: scrapeStats });

  log.ok(
    `stats: ${Object.keys(storeStats).length} stores, ` +
      `${Object.keys(categoryStats).length} categories`,
  );
  return { storeStats, categoryStats, priceStats };
}
