/** CLI: export products / comparison / statistics workbooks to data/exports/. */
import { exportAll } from '../export/excelExport.js';
import { createLogger } from '../utils/logger.js';

const log = createLogger('cli');
exportAll()
  .then((out) => {
    log.ok(`exported:\n  ${out.products}\n  ${out.comparison}\n  ${out.statistics}`);
    process.exit(0);
  })
  .catch((err) => {
    log.error(err.stack || err.message);
    process.exit(1);
  });
