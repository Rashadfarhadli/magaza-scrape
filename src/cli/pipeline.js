/**
 * CLI: run the full pipeline.
 *   node src/cli/pipeline.js               # scrape + compare + stats + export
 *   node src/cli/pipeline.js --no-scrape   # reuse data on disk (fast)
 */
import { runPipeline } from '../pipeline.js';
import { createLogger } from '../utils/logger.js';

const log = createLogger('cli');
const scrape = !process.argv.includes('--no-scrape');

runPipeline({ scrape })
  .then((r) => {
    log.ok(`pipeline finished: ${JSON.stringify(r)}`);
    process.exit(0);
  })
  .catch((err) => {
    log.error(err.stack || err.message);
    process.exit(1);
  });
