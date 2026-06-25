/**
 * Cron scheduler. Runs the full pipeline every day at 03:00 (server time).
 *
 *   npm run cron
 *
 * History is preserved automatically — saveStoreData() archives a timestamped
 * snapshot under data/history/ on every run, so old JSON is never deleted.
 *
 * Override the schedule with CRON_SCHEDULE (standard 5-field cron), e.g.
 *   CRON_SCHEDULE="0 */6 * * *" npm run cron   # every 6 hours
 */

import cron from 'node-cron';
import { runPipeline } from '../pipeline.js';
import { createLogger } from '../utils/logger.js';

const log = createLogger('cron');
const SCHEDULE = process.env.CRON_SCHEDULE || '0 3 * * *'; // 03:00 daily
const TZ = process.env.TZ || 'Asia/Baku';

let running = false;

async function job() {
  if (running) {
    log.warn('previous run still in progress — skipping this tick');
    return;
  }
  running = true;
  log.info('scheduled pipeline started');
  try {
    const result = await runPipeline({ scrape: true, exportExcel: true });
    log.ok(`scheduled pipeline done: ${JSON.stringify(result)}`);
  } catch (err) {
    log.error(`scheduled pipeline failed: ${err.stack || err.message}`);
  } finally {
    running = false;
  }
}

if (!cron.validate(SCHEDULE)) {
  log.error(`invalid CRON_SCHEDULE: ${SCHEDULE}`);
  process.exit(1);
}

cron.schedule(SCHEDULE, job, { timezone: TZ });
log.ok(`cron active — schedule "${SCHEDULE}" (TZ=${TZ}). Waiting for next run…`);

// Allow an immediate run with --now (useful for testing the job).
if (process.argv.includes('--now')) job();
