/**
 * Scrape status overview. Run any time (even mid-scrape) to see how many
 * products each store has on disk and its last verification result.
 *
 *   npm run status
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { DATA_DIR, readJSON } from '../utils/storage.js';
import { ALL_STORES } from '../../config/stores.js';

function pad(s, n) {
  return String(s).padEnd(n);
}

const STATUS_ICON = { success: '✅', partial: '🟡', incomplete: '🔴' };

const rows = [];
let totalProducts = 0;

for (const slug of Object.keys(ALL_STORES)) {
  const dir = path.join(DATA_DIR, slug);
  let products = 0;
  let status = '—';
  try {
    const arr = await readJSON(path.join(dir, 'products.json'), []);
    products = arr.length;
    totalProducts += products;
  } catch {
    /* none */
  }
  const stats = await readJSON(path.join(dir, 'scrape_stats.json'), null);
  if (stats) status = `${STATUS_ICON[stats.scrape_status] || ''} ${stats.scrape_status} (missing ${stats.missing_products})`;
  else if (products === 0) status = '⚪ scrape edilməyib';
  rows.push({ store: ALL_STORES[slug].name, products, status });
}

console.log('\n  MAĞAZA        MƏHSUL   STATUS');
console.log('  ' + '-'.repeat(52));
for (const r of rows) {
  console.log(`  ${pad(r.store, 13)} ${pad(r.products, 8)} ${r.status}`);
}
console.log('  ' + '-'.repeat(52));
console.log(`  ${pad('CƏMİ', 13)} ${pad(totalProducts, 8)}\n`);

// Is a scrape currently running? (best-effort: recent file modification)
try {
  const entries = await fs.readdir(DATA_DIR, { withFileTypes: true });
  let newest = 0;
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    try {
      const st = await fs.stat(path.join(DATA_DIR, e.name, 'products.json'));
      newest = Math.max(newest, st.mtimeMs);
    } catch {
      /* skip */
    }
  }
  if (newest) {
    const ago = Math.round((Date.now() - newest) / 1000);
    console.log(`  Son yazılma: ${ago}s əvvəl${ago < 120 ? ' (scrape aktiv ola bilər)' : ''}\n`);
  }
} catch {
  /* ignore */
}
