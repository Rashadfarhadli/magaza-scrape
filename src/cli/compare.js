/** CLI: rebuild Techbar comparison from data on disk. */
import { runComparison } from '../comparison/techbarComparison.js';
import { createLogger } from '../utils/logger.js';

const log = createLogger('cli');
runComparison()
  .then((c) => {
    log.ok(`comparison written: ${c.length} products`);
    process.exit(0);
  })
  .catch((err) => {
    log.error(err.stack || err.message);
    process.exit(1);
  });
