/**
 * Scraper orchestration. Runs one or all stores through the generic engine
 * and persists each dataset (with history snapshot) via the storage layer.
 */

import { BaseScraper } from './BaseScraper.js';
import { scrapeTechbar } from './stores/techbar.js';
import { scrapeDeltastore } from './stores/deltastore.js';
import { ALL_STORES, STORE_LIST, TECHBAR, getStore } from '../../config/stores.js';
import path from 'node:path';
import { saveStoreData, loadStoreProducts, paths, ensureDir } from '../utils/storage.js';
import { runStatistics } from '../statistics/statistics.js';
import { runComparison } from '../comparison/techbarComparison.js';
import { exportComparison, exportStatistics } from '../export/excelExport.js';
import { createLogger } from '../utils/logger.js';

const log = createLogger('scrape');

/**
 * Rebuild the derived data the dashboard reads (statistics + Techbar
 * comparison) so the UI reflects whatever is on disk right after a scrape.
 * Also regenerates the comparison + statistics Excel files so a download always
 * matches the latest comparison. `comparison` is the expensive part, so callers
 * can skip it mid-run and do it once at the end.
 */
export async function refreshDerived({ comparison = true } = {}) {
  if (comparison) {
    try {
      await runComparison();
    } catch (err) {
      log.warn(`comparison rebuild failed: ${err.message}`);
    }
  }
  try {
    await runStatistics();
  } catch (err) {
    log.warn(`statistics rebuild failed: ${err.message}`);
  }
  // Auto-refresh the Excel exports so they never lag behind the comparison.
  try {
    await ensureDir(paths.exportsDir);
    await exportComparison(path.join(paths.exportsDir, 'comparison.xlsx'));
    await exportStatistics(path.join(paths.exportsDir, 'statistics.xlsx'));
  } catch (err) {
    log.warn(`excel refresh failed: ${err.message}`);
  }
}

/**
 * Store-specific scrapers. A store whose structure can't be handled by the
 * generic engine (e.g. an API-only storefront) registers a custom function
 * here; everything else falls through to the config-driven BaseScraper.
 */
const CUSTOM_SCRAPERS = {
  techbar: scrapeTechbar,
  deltastore: scrapeDeltastore,
  // noutbuklar is WooCommerce and exposes the same public Store API as Techbar,
  // so we reuse that fast, browser-free, reliably-stocked scraper (the slow
  // HTML crawl kept getting rate-limited by the site).
  noutbuklar: scrapeTechbar,
};

/**
 * Scrape a single store by slug and persist its data. Returns the dataset.
 *
 * By default, after a successful save it refreshes the derived data
 * (statistics + Techbar comparison) so the dashboard updates automatically.
 * Pass `{ refresh: false }` to skip (used by scrapeAll, which refreshes once
 * at the end instead of after every store).
 */
export async function scrapeStore(slug, options = {}) {
  const config = getStore(slug);
  if (!config) throw new Error(`Unknown store: ${slug}`);
  log.info(`starting ${config.name} (${config.baseUrl})`);
  const refresh = options.refresh !== false;

  let dataset = null;
  let scraper = null;
  try {
    const custom = CUSTOM_SCRAPERS[slug];
    if (custom) {
      dataset = await custom(config, options);
    } else {
      scraper = new BaseScraper(config, options);
      dataset = await scraper.scrape();
    }
  } catch (err) {
    log.error(`${config.name} failed: ${err.stack || err.message}`);
    await scraper?.close().catch(() => {});
    return null;
  }

  // Data-safety guard: a timed-out / blocked scrape can come back empty. Never
  // let that overwrite good data. We judge FAILURE by how many product URLs we
  // couldn't fetch (missing_products / products_found) — NOT by the saved count,
  // because saving only in-stock products legitimately reduces the total.
  const newCount = dataset?.products?.length || 0;
  const prevCount = (await loadStoreProducts(slug)).length;
  const found = dataset?.stats?.products_found || 0;
  const missing = dataset?.stats?.missing_products || 0;
  const failRatio = found ? missing / found : 0;
  const looksFailed = newCount === 0 || (found === 0 && prevCount >= 20) || failRatio > 0.3;
  if (looksFailed) {
    log.warn(
      `${config.name}: scrape looks failed (saved ${newCount}, had ${prevCount}, ` +
        `missing ${missing}/${found}) — keeping existing data, NOT overwriting.`,
    );
    return { ...dataset, rejected: true, prevCount, newCount };
  }

  await saveStoreData(slug, dataset);
  log.ok(`${config.name}: saved ${newCount} products`);

  if (refresh) {
    log.info('refreshing statistics & comparison (dashboard auto-update)…');
    await refreshDerived({ comparison: true });
  }
  return dataset;
}

/**
 * Scrape every enabled competitor store plus Techbar (the reference store).
 * Stores run sequentially to stay polite to each site; products inside a
 * store run concurrently (see BaseScraper).
 */
export async function scrapeAll(options = {}) {
  const targets = [...STORE_LIST.filter((s) => s.enabled), TECHBAR];
  const results = {};
  // Skip per-store refresh during the loop; rebuild derived data once at the end.
  for (const store of targets) {
    results[store.slug] = await scrapeStore(store.slug, { ...options, refresh: false });
  }
  log.info('all stores done — rebuilding statistics & comparison…');
  await refreshDerived({ comparison: true });
  return results;
}

export { ALL_STORES };
