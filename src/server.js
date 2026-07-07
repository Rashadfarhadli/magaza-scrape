/**
 * Express API + static host for the dashboard.
 *
 * Endpoints (all JSON unless noted):
 *   GET  /api/health
 *   GET  /api/overview                     aggregate cards for the Overview page
 *   GET  /api/stores                       per-store summary
 *   GET  /api/products                     filterable product list (paginated)
 *        ?store=&category=&brand=&q=&minPrice=&maxPrice=&page=&pageSize=
 *   GET  /api/filters                      distinct stores/categories/brands
 *   GET  /api/comparison                   techbar_comparison.json
 *   GET  /api/statistics/:kind             store | category | price
 *   GET  /api/price-analysis               chart-ready price datasets
 *   POST /api/export                       (re)generate xlsx workbooks
 *   GET  /api/export/:file                 download products|comparison|statistics .xlsx
 *   POST /api/run                          run pipeline (?scrape=true|false) — async
 *
 * In production the built dashboard (dashboard/dist) is served at /.
 */

import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  listStoresWithData, loadStoreProducts, loadStoreCategories,
  readJSON, paths, ROOT, DATA_DIR, ensureDir,
} from './utils/storage.js';
import { parsePrice } from './utils/normalize.js';
import { runComparison } from './comparison/techbarComparison.js';
import { runStatistics } from './statistics/statistics.js';
import {
  exportAll, exportProducts, exportComparison, exportStatistics,
} from './export/excelExport.js';
import { runPipeline } from './pipeline.js';
import { scrapeStore, refreshDerived } from './scrapers/index.js';
import { getStore, ALL_STORES, STORE_LIST, TECHBAR } from '../config/stores.js';
import { initScheduler, getSchedule, setSchedule, runNow, stopScraping } from './scheduler.js';
import { createLogger } from './utils/logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const log = createLogger('api');
const app = express();
const PORT = Number(process.env.PORT || 5000);

app.use(cors());
app.use(express.json());

// ---- helpers ----------------------------------------------------------------

/** Load every product across every store once. */
async function loadAllProducts() {
  const slugs = await listStoresWithData();
  const all = [];
  for (const slug of slugs) {
    const items = await loadStoreProducts(slug);
    for (const p of items) all.push({ ...p, _slug: slug });
  }
  return all;
}

function asyncRoute(fn) {
  return (req, res) => fn(req, res).catch((err) => {
    log.error(`${req.method} ${req.path}: ${err.stack || err.message}`);
    res.status(500).json({ error: err.message });
  });
}

// ---- API --------------------------------------------------------------------

app.get('/api/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));

app.get('/api/overview', asyncRoute(async (_req, res) => {
  const storeStats = await readJSON(paths.storeStats, {});
  const priceStats = await readJSON(paths.priceStats, {});
  const comparison = await readJSON(paths.comparison, { items: [] });

  const stores = Object.entries(storeStats);
  const totalProducts = stores.reduce((sum, [, s]) => sum + (s.total_products || 0), 0);
  const categorySet = new Set();
  for (const [, s] of stores) Object.keys(s.categories || {}).forEach((c) => categorySet.add(c));

  const mostProducts = stores.sort((a, b) => (b[1].total_products || 0) - (a[1].total_products || 0))[0];

  res.json({
    total_products: totalProducts,
    store_count: stores.length,
    category_count: categorySet.size,
    cheapest_store: priceStats.cheapest_store || null,
    most_products_store: mostProducts ? { name: mostProducts[0], count: mostProducts[1].total_products } : null,
    comparison_count: (comparison.items || []).length,
    last_updated: stores.reduce((m, [, s]) => (s.last_scraped > m ? s.last_scraped : m), ''),
  });
}));

app.get('/api/stores', asyncRoute(async (_req, res) => {
  const storeStats = await readJSON(paths.storeStats, {});
  const out = [];
  for (const [name, s] of Object.entries(storeStats)) {
    out.push({
      name,
      slug: s.slug,
      total_products: s.total_products,
      category_count: s.category_count,
      last_scraped: s.last_scraped,
      categories: s.categories,
    });
  }
  out.sort((a, b) => b.total_products - a.total_products);
  res.json(out);
}));

app.get('/api/filters', asyncRoute(async (_req, res) => {
  const products = await loadAllProducts();
  const stores = new Set();
  const categories = new Set();
  const brands = new Set();
  let min = Infinity;
  let max = 0;
  for (const p of products) {
    if (p.store) stores.add(p.store);
    if (p.category) categories.add(p.category);
    if (p.brand) brands.add(p.brand);
    const price = parsePrice(p.price);
    if (price != null) {
      if (price < min) min = price;
      if (price > max) max = price;
    }
  }
  res.json({
    stores: [...stores].sort(),
    categories: [...categories].sort(),
    brands: [...brands].sort(),
    priceRange: { min: Number.isFinite(min) ? min : 0, max },
  });
}));

app.get('/api/products', asyncRoute(async (req, res) => {
  const { store, category, brand, q } = req.query;
  const minPrice = req.query.minPrice ? Number(req.query.minPrice) : null;
  const maxPrice = req.query.maxPrice ? Number(req.query.maxPrice) : null;
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(200, Math.max(1, Number(req.query.pageSize) || 25));

  const comparison = await readJSON(paths.comparison, { items: [] });
  // index techbar price by sku/model/name for quick lookup
  const tbIndex = new Map();
  for (const item of comparison.items || []) {
    const keys = [item.sku, item.model, item.product].filter(Boolean).map((k) => String(k).toLowerCase());
    for (const k of keys) if (!tbIndex.has(k)) tbIndex.set(k, item);
  }

  let products = await loadAllProducts();
  const needle = q ? String(q).toLowerCase() : null;
  products = products.filter((p) => {
    if (store && p.store !== store) return false;
    if (category && p.category !== category) return false;
    if (brand && p.brand !== brand) return false;
    const price = parsePrice(p.price);
    if (minPrice != null && (price == null || price < minPrice)) return false;
    if (maxPrice != null && (price == null || price > maxPrice)) return false;
    if (needle && !`${p.name} ${p.brand} ${p.model} ${p.sku}`.toLowerCase().includes(needle)) return false;
    return true;
  });

  const total = products.length;
  const start = (page - 1) * pageSize;
  const slice = products.slice(start, start + pageSize).map((p) => {
    const keys = [p.sku, p.model, p.name].filter(Boolean).map((k) => String(k).toLowerCase());
    let tb = null;
    for (const k of keys) if (tbIndex.has(k)) { tb = tbIndex.get(k); break; }
    const price = parsePrice(p.price);
    const techbarPrice = tb ? tb.techbar_price : null;
    // Negative difference / percent => this store is cheaper than Techbar.
    const diff = techbarPrice != null && price != null ? Math.round((price - techbarPrice) * 100) / 100 : null;
    const percent = techbarPrice && price != null ? Math.round(((price - techbarPrice) / techbarPrice) * 1000) / 10 : null;
    return {
      name: p.name, brand: p.brand, model: p.model, sku: p.sku,
      store: p.store, category: p.category, subcategory: p.subcategory,
      price, old_price: parsePrice(p.old_price), discount: p.discount,
      currency: p.currency, stock: p.stock, url: p.url, images: p.images,
      specifications: p.specifications,
      techbar_price: techbarPrice, difference: diff, difference_percent: percent,
    };
  });

  res.json({ total, page, pageSize, pages: Math.ceil(total / pageSize), items: slice });
}));

app.get('/api/comparison', asyncRoute(async (_req, res) => {
  // Return matched items only (lighter); Techbar-only list has its own endpoint.
  const data = await readJSON(paths.comparison, { items: [] });
  const { techbar_only, ...rest } = data;
  res.json({ ...rest, techbar_only_total: (techbar_only || []).length });
}));

// Products Techbar sells that no other store has in stock (clickable links).
app.get('/api/comparison/techbar-only', asyncRoute(async (req, res) => {
  const data = await readJSON(paths.comparison, { techbar_only: [] });
  let list = data.techbar_only || [];
  const q = req.query.q ? String(req.query.q).toLowerCase() : null;
  if (q) list = list.filter((p) => `${p.product} ${p.brand} ${p.sku} ${p.category}`.toLowerCase().includes(q));
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = Math.min(200, Math.max(1, Number(req.query.pageSize) || 50));
  const total = list.length;
  const items = list.slice((page - 1) * pageSize, page * pageSize);
  res.json({ total, page, pageSize, pages: Math.ceil(total / pageSize), items });
}));

app.get('/api/statistics/:kind', asyncRoute(async (req, res) => {
  const map = {
    store: paths.storeStats,
    category: paths.categoryStats,
    price: paths.priceStats,
    scrape: path.join(DATA_DIR, 'statistics', 'scrape_statistics.json'),
  };
  const file = map[req.params.kind];
  if (!file) return res.status(404).json({ error: 'unknown statistics kind' });
  res.json(await readJSON(file, {}));
}));

app.get('/api/price-analysis', asyncRoute(async (_req, res) => {
  const priceStats = await readJSON(paths.priceStats, { by_store: {}, by_category: {} });
  const comparison = await readJSON(paths.comparison, { items: [] });
  const products = await loadAllProducts();

  // Avg price difference vs Techbar per store.
  const storeDiffs = {};
  for (const item of comparison.items || []) {
    for (const s of item.stores) {
      if (s.difference_percent == null) continue;
      (storeDiffs[s.name] = storeDiffs[s.name] || []).push(s.difference_percent);
    }
  }
  const avgDiffByStore = Object.entries(storeDiffs).map(([name, arr]) => ({
    store: name,
    avg_difference_percent: Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10,
    products_matched: arr.length,
  })).sort((a, b) => a.avg_difference_percent - b.avg_difference_percent);

  // Cheapest products overall.
  const cheapest = products
    .map((p) => ({ name: p.name, store: p.store, category: p.category, price: parsePrice(p.price) }))
    .filter((p) => p.price != null)
    .sort((a, b) => a.price - b.price)
    .slice(0, 15);

  res.json({
    avg_price_by_store: Object.entries(priceStats.by_store || {}).map(([store, s]) => ({ store, avg: s.avg, median: s.median, count: s.count })),
    avg_price_by_category: Object.entries(priceStats.by_category || {}).map(([category, s]) => ({ category, avg: s.avg, min: s.min, max: s.max })),
    avg_difference_vs_techbar: avgDiffByStore,
    cheapest_products: cheapest,
  });
}));

// ---- export -----------------------------------------------------------------

app.post('/api/export', asyncRoute(async (_req, res) => {
  const out = await exportAll();
  res.json({ ok: true, files: out });
}));

app.get('/api/export/:file', asyncRoute(async (req, res) => {
  const builders = {
    products: { file: 'products.xlsx', build: exportProducts },
    comparison: { file: 'comparison.xlsx', build: exportComparison },
    statistics: { file: 'statistics.xlsx', build: exportStatistics },
  };
  const spec = builders[req.params.file];
  if (!spec) return res.status(404).json({ error: 'unknown export' });
  const filePath = path.join(paths.exportsDir, spec.file);
  // Always regenerate FRESH so the download reflects the current data, never a
  // stale export from an earlier comparison/scrape.
  await ensureDir(paths.exportsDir);
  await spec.build(filePath);
  res.download(filePath, spec.file);
}));

// ---- on-demand per-store scrape (dashboard button) --------------------------

let scrapeState = {
  running: false, slug: null, store: null, phase: 'idle',
  saved: 0, total: null, status: null, startedAt: null, finishedAt: null, error: null,
};

// List of stores the dashboard can offer in the dropdown (+ an "all" option).
app.get('/api/scrape/stores', (_req, res) => {
  res.json([
    { slug: 'all', name: 'Bütün mağazalar', baseUrl: '' },
    ...Object.values(ALL_STORES).map((s) => ({ slug: s.slug, name: s.name, baseUrl: s.baseUrl })),
  ]);
});

app.get('/api/scrape/status', (_req, res) => res.json(scrapeState));

// Scrape EVERY store sequentially. Tracks the current store + overall progress.
app.post('/api/scrape/all', asyncRoute(async (_req, res) => {
  if (scrapeState.running) return res.status(409).json({ error: 'a scrape is already running', state: scrapeState });
  const targets = [...STORE_LIST.filter((s) => s.enabled), TECHBAR];
  scrapeState = {
    running: true, slug: 'all', store: 'Bütün mağazalar', phase: 'starting',
    saved: 0, total: null, status: null, allMode: true,
    storeIndex: 0, storeTotal: targets.length, currentStore: null, kept: [],
    startedAt: new Date().toISOString(), finishedAt: null, error: null,
  };
  res.status(202).json({ ok: true, message: 'scraping all stores…', state: scrapeState });

  (async () => {
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      scrapeState = { ...scrapeState, currentStore: t.name, storeIndex: i + 1, phase: 'fetching', saved: 0, total: null };
      const onProgress = (p) => { scrapeState = { ...scrapeState, saved: p.saved ?? scrapeState.saved, total: p.total ?? scrapeState.total }; };
      const ds = await scrapeStore(t.slug, { refresh: false, onProgress }).catch(() => null);
      if (ds?.rejected) scrapeState = { ...scrapeState, kept: [...scrapeState.kept, t.name] };
    }
    scrapeState = { ...scrapeState, phase: 'refreshing', currentStore: null };
    await refreshDerived({ comparison: true });
    scrapeState = { ...scrapeState, running: false, phase: 'done', status: 'success', finishedAt: new Date().toISOString() };
  })().catch((err) => {
    scrapeState = { ...scrapeState, running: false, phase: 'error', status: 'error', error: err.message, finishedAt: new Date().toISOString() };
  });
}));

// Start scraping ONE store, async. Live progress is pollable at /scrape/status.
// On completion scrapeStore() already refreshes statistics + comparison, so the
// dashboard reflects the new prices automatically.
app.post('/api/scrape/:slug', asyncRoute(async (req, res) => {
  const config = getStore(req.params.slug);
  if (!config) return res.status(404).json({ error: `unknown store: ${req.params.slug}` });
  if (scrapeState.running) return res.status(409).json({ error: 'a scrape is already running', state: scrapeState });

  scrapeState = {
    running: true, slug: config.slug, store: config.name, phase: 'starting',
    saved: 0, total: null, status: null,
    startedAt: new Date().toISOString(), finishedAt: null, error: null,
  };
  res.status(202).json({ ok: true, message: `scraping ${config.name}…`, state: scrapeState });

  const onProgress = (p) => {
    scrapeState = { ...scrapeState, phase: p.phase || scrapeState.phase, saved: p.saved ?? scrapeState.saved, total: p.total ?? scrapeState.total };
  };

  // Fire and forget; scrapeStore refreshes derived data when done.
  scrapeStore(config.slug, { onProgress })
    .then((dataset) => {
      if (dataset?.rejected) {
        // Scrape came back empty/too small — old data was kept on purpose.
        scrapeState = {
          ...scrapeState, running: false, phase: 'error', status: 'rejected',
          saved: dataset.prevCount,
          error: `Scrape ${dataset.newCount} məhsul qaytardı (əvvəl ${dataset.prevCount}). Köhnə data saxlanıldı — sayt yavaş ola bilər, yenidən cəhd et.`,
          finishedAt: new Date().toISOString(),
        };
        return;
      }
      scrapeState = {
        ...scrapeState, running: false, phase: 'done',
        saved: dataset?.products?.length ?? scrapeState.saved,
        status: dataset?.stats?.scrape_status || 'success',
        finishedAt: new Date().toISOString(),
      };
    })
    .catch((err) => {
      scrapeState = { ...scrapeState, running: false, phase: 'error', status: 'error', error: err.message, finishedAt: new Date().toISOString() };
    });
}));

// ---- scheduled scrape (daily, user-set time) --------------------------------

app.get('/api/schedule', asyncRoute(async (_req, res) => res.json(getSchedule())));

app.post('/api/schedule', asyncRoute(async (req, res) => {
  const { mode, at, time } = req.body || {};
  if (mode && !['off', 'once', 'daily'].includes(mode)) {
    return res.status(400).json({ error: "mode must be 'off' | 'once' | 'daily'" });
  }
  if (time != null && !/^\d{1,2}:\d{2}$/.test(time)) {
    return res.status(400).json({ error: 'time must be HH:MM' });
  }
  res.json(await setSchedule({ mode, at, time }));
}));

app.post('/api/schedule/run-now', asyncRoute(async (_req, res) => res.json(runNow())));

// Stop a running scheduled/full scrape (kills the child process tree).
app.post('/api/schedule/stop', asyncRoute(async (_req, res) => {
  const r = stopScraping();
  res.json({ ...r, schedule: getSchedule() });
}));

// ---- run pipeline -----------------------------------------------------------

let pipelineState = { running: false, startedAt: null, lastResult: null, lastError: null };

app.get('/api/run/status', (_req, res) => res.json(pipelineState));

app.post('/api/run', asyncRoute(async (req, res) => {
  if (pipelineState.running) return res.status(409).json({ error: 'pipeline already running', state: pipelineState });
  const scrape = req.query.scrape !== 'false';
  pipelineState = { running: true, startedAt: new Date().toISOString(), lastResult: null, lastError: null };
  res.status(202).json({ ok: true, message: `pipeline started (scrape=${scrape})`, state: pipelineState });

  // Fire and forget — status is pollable at /api/run/status.
  runPipeline({ scrape })
    .then((result) => { pipelineState = { running: false, startedAt: pipelineState.startedAt, lastResult: result, lastError: null }; })
    .catch((err) => { pipelineState = { running: false, startedAt: pipelineState.startedAt, lastResult: null, lastError: err.message }; });
}));

// Lightweight endpoints to rebuild derived data without scraping.
app.post('/api/rebuild', asyncRoute(async (_req, res) => {
  const comparison = await runComparison();
  await runStatistics();
  // Regenerate the Excel exports so a download reflects the new comparison.
  await ensureDir(paths.exportsDir);
  await exportComparison(path.join(paths.exportsDir, 'comparison.xlsx'));
  await exportStatistics(path.join(paths.exportsDir, 'statistics.xlsx'));
  res.json({
    ok: true,
    comparison_count: comparison.length,
    finished_at: new Date().toISOString(),
  });
}));

// ---- static dashboard -------------------------------------------------------

const distDir = path.join(ROOT, 'dashboard', 'dist');
app.use(express.static(distDir));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(distDir, 'index.html'), (err) => {
    if (err) res.status(404).send('Dashboard not built. Run: cd dashboard && npm install && npm run build');
  });
});

app.listen(PORT, async () => {
  log.ok(`API listening on http://localhost:${PORT}`);
  log.info(`dashboard (if built) served from ${distDir}`);
  const sch = await initScheduler();
  if (sch.enabled) log.info(`scheduled daily scrape at ${sch.time}`);
});
