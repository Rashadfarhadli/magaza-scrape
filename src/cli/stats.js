/** CLI: rebuild statistics from data on disk. */
import { runStatistics } from '../statistics/statistics.js';
import { createLogger } from '../utils/logger.js';

const log = createLogger('cli');
runStatistics()
  .then(() => {
    log.ok('statistics written');
    process.exit(0);
  })
  .catch((err) => {
    log.error(err.stack || err.message);
    process.exit(1);
  });
