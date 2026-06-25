/**
 * JSON file storage layer. No SQL, no MongoDB — everything lives on disk.
 *
 * Layout (relative to repo root):
 *   data/<store>/products.json
 *   data/<store>/categories.json
 *   data/<store>/prices.json
 *   data/comparison/techbar_comparison.json
 *   data/statistics/{store,category,price}_statistics.json
 *   data/history/<store>/<ISO-timestamp>/...   <- never deleted, full history
 *
 * Writing a store dataset also drops a timestamped copy under data/history,
 * so old data is preserved exactly as required.
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..', '..');
export const DATA_DIR = path.join(ROOT, 'data');
export const HISTORY_DIR = path.join(DATA_DIR, 'history');

export async function ensureDir(dir) {
  await fs.mkdir(dir, { recursive: true });
}

export async function readJSON(filePath, fallback = null) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
}

export async function writeJSON(filePath, data) {
  await ensureDir(path.dirname(filePath));
  await fs.writeFile(filePath, JSON.stringify(data, null, 2), 'utf8');
  return filePath;
}

function storeDir(slug) {
  return path.join(DATA_DIR, slug);
}

/** Absolute path to one of a store's three data files. */
export function storeFile(slug, file) {
  return path.join(storeDir(slug), `${file}.json`);
}

/**
 * Persist a full store dataset: products / categories / prices.
 * Also archives a timestamped snapshot under data/history/<slug>/<ts>/.
 */
export async function saveStoreData(slug, { products, categories, prices, stats }) {
  const dir = storeDir(slug);
  await ensureDir(dir);

  await writeJSON(path.join(dir, 'products.json'), products);
  await writeJSON(path.join(dir, 'categories.json'), categories);
  await writeJSON(path.join(dir, 'prices.json'), prices);
  if (stats) await writeJSON(path.join(dir, 'scrape_stats.json'), stats);

  // History snapshot — old data is kept, never overwritten.
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const snapDir = path.join(HISTORY_DIR, slug, stamp);
  await ensureDir(snapDir);
  await writeJSON(path.join(snapDir, 'products.json'), products);
  await writeJSON(path.join(snapDir, 'categories.json'), categories);
  await writeJSON(path.join(snapDir, 'prices.json'), prices);
  if (stats) await writeJSON(path.join(snapDir, 'scrape_stats.json'), stats);

  return { dir, snapshot: snapDir };
}

export async function loadStoreProducts(slug) {
  return (await readJSON(storeFile(slug, 'products'), [])) || [];
}

export async function loadStoreCategories(slug) {
  return (await readJSON(storeFile(slug, 'categories'), [])) || [];
}

export async function loadStorePrices(slug) {
  return (await readJSON(storeFile(slug, 'prices'), [])) || [];
}

/** List store slugs that actually have data on disk. */
export async function listStoresWithData() {
  try {
    const entries = await fs.readdir(DATA_DIR, { withFileTypes: true });
    const skip = new Set(['comparison', 'statistics', 'history', 'exports']);
    const slugs = [];
    for (const e of entries) {
      if (!e.isDirectory() || skip.has(e.name)) continue;
      const p = storeFile(e.name, 'products');
      try {
        await fs.access(p);
        slugs.push(e.name);
      } catch {
        /* no products.json -> skip */
      }
    }
    return slugs;
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

export const paths = {
  comparison: path.join(DATA_DIR, 'comparison', 'techbar_comparison.json'),
  storeStats: path.join(DATA_DIR, 'statistics', 'store_statistics.json'),
  categoryStats: path.join(DATA_DIR, 'statistics', 'category_statistics.json'),
  priceStats: path.join(DATA_DIR, 'statistics', 'price_statistics.json'),
  exportsDir: path.join(DATA_DIR, 'exports'),
};
