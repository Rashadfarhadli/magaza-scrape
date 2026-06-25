/**
 * Scraper orchestration. Runs one or all stores through the generic engine
 * and persists each dataset (with history snapshot) via the storage layer.
 */

import { BaseScraper } from './BaseScraper.js';
import { scrapeTechbar } from './stores/techbar.js';
import { ALL_STORES, STORE_LIST, TECHBAR, getStore } from '../../config/stores.js';
import { saveStoreData } from '../utils/storage.js';
import { runStatistics } from '../statistics/statistics.js';
import { runComparison } from '../comparison/techbarComparison.js';
import { createLogger } from '../utils/logger.js';

const log = createLogger('scrape');

/**
 * Rebuild the derived data the dashboard reads (statistics + Techbar
 * comparison) so the UI reflects whatever is on disk right after a scrape.
 * `comparison` is the expensive part, so callers can skip it mid-run and do it
 * once at the end.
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
}

/**
 * Store-specific scrapers. A store whose structure can't be handled by the
 * generic engine (e.g. an API-only storefront) registers a custom function
 * here; everything else falls through to the config-driven BaseScraper.
 */
const CUSTOM_SCRAPERS = {
  techbar: scrapeTechbar,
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
  const custom = CUSTOM_SCRAPERS[slug];
  if (custom) {
    try {
      dataset = await custom(config, options);
      await saveStoreData(slug, dataset);
      log.ok(`${config.name}: saved ${dataset.products.length} products`);
    } catch (err) {
      log.error(`${config.name} failed: ${err.stack || err.message}`);
      return null;
    }
  } else {
    const scraper = new BaseScraper(config, options);
    try {
      dataset = await scraper.scrape();
      await saveStoreData(slug, dataset);
      log.ok(`${config.name}: saved ${dataset.products.length} products`);
    } catch (err) {
      log.error(`${config.name} failed: ${err.stack || err.message}`);
      await scraper.close().catch(() => {});
      return null;
    }
  }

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
