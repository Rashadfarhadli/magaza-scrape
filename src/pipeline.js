/**
 * End-to-end pipeline: scrape -> compare -> statistics -> excel export.
 * Used by the CLI, the cron job and the API's "run now" endpoint.
 */

import { scrapeAll } from './scrapers/index.js';
import { runComparison } from './comparison/techbarComparison.js';
import { runStatistics } from './statistics/statistics.js';
import { exportAll } from './export/excelExport.js';
import { createLogger } from './utils/logger.js';

const log = createLogger('pipeline');

/**
 * Run the full pipeline.
 * @param {object} opts
 * @param {boolean} [opts.scrape=true]  scrape live sites (false = reuse data on disk)
 * @param {boolean} [opts.exportExcel=true]
 */
export async function runPipeline({ scrape = true, exportExcel = true } = {}) {
  const t0 = Date.now();
  log.info(`pipeline start (scrape=${scrape}, export=${exportExcel})`);

  if (scrape) {
    await scrapeAll();
  } else {
    log.info('skipping scrape — using existing data on disk');
  }

  const comparison = await runComparison();
  const stats = await runStatistics();
  let exports = null;
  if (exportExcel) exports = await exportAll();

  const seconds = ((Date.now() - t0) / 1000).toFixed(1);
  log.ok(`pipeline done in ${seconds}s`);
  return {
    comparison_count: comparison.length,
    stores: Object.keys(stats.storeStats).length,
    exports,
  };
}
