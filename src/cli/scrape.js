/**
 * CLI: scrape stores.
 *   node src/cli/scrape.js              # scrape all stores + Techbar
 *   node src/cli/scrape.js --store raptor
 */
import { scrapeAll, scrapeStore } from '../scrapers/index.js';
import { createLogger } from '../utils/logger.js';

const log = createLogger('cli');

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : null;
}

const store = arg('store');
(async () => {
  if (store) {
    await scrapeStore(store);
  } else {
    await scrapeAll();
  }
  log.ok('scrape finished');
  process.exit(0);
})().catch((err) => {
  log.error(err.stack || err.message);
  process.exit(1);
});
