/**
 * Techbar.az price comparison.
 *
 * For every Techbar product we find matching products across all competitor
 * stores (via the matcher) and compute the percentage price difference:
 *
 *   difference_percent = ((store_price - techbar_price) / techbar_price) * 100
 *
 * Negative  -> the store is CHEAPER than Techbar (e.g. -9%)
 * Positive  -> the store is MORE EXPENSIVE than Techbar (e.g. +5%)
 *
 * Note: the spec text wrote the numerator as (techbar - store), but its own
 * worked example (Raptor 2000 vs Techbar 2200 => -9%) and the rule
 * "ucuzdursa -10%, bahadırsa +10%" require (store - techbar). We follow the
 * example / rule so "cheaper" is consistently negative.
 */

import { findMatches } from '../matching/matcher.js';
import {
  loadStoreProducts, listStoresWithData, writeJSON, paths,
} from '../utils/storage.js';
import {
  parsePrice, round, extractModel, extractBrand, clean,
} from '../utils/normalize.js';
import { createLogger } from '../utils/logger.js';

const log = createLogger('compare');

// --- candidate-index keys (must be cheap & consistent on both sides) ---------
function indexSku(sku) {
  const s = clean(sku).toLowerCase().replace(/[^a-z0-9]/g, '');
  return s.length >= 4 ? `sku:${s}` : '';
}
function indexModel(model, name) {
  const m = clean(model || extractModel(name)).toLowerCase().replace(/[^a-z0-9]/g, '');
  return m.length >= 4 ? `mdl:${m}` : '';
}
function indexBrand(brand, name) {
  const bRaw = brand || extractBrand(name);
  const b = clean(bRaw).toLowerCase();
  return b ? `brd:${b}` : '';
}

export function diffPercent(techbarPrice, storePrice) {
  const t = parsePrice(techbarPrice);
  const s = parsePrice(storePrice);
  if (!t || s == null) return null;
  // Negative => store cheaper than Techbar; positive => store more expensive.
  return round(((s - t) / t) * 100, 1);
}

/**
 * Build the full comparison dataset from data already on disk.
 * @returns {Promise<object[]>} array of comparison entries
 */
export async function buildComparison() {
  const allSlugs = await listStoresWithData();
  if (!allSlugs.includes('techbar')) {
    log.warn('no techbar data found — comparison will be empty');
  }

  const techbarProducts = (await loadStoreProducts('techbar')).filter(
    (p) => parsePrice(p.price) != null,
  );
  const competitorSlugs = allSlugs.filter((s) => s !== 'techbar');

  // Pre-load all competitor products once (only those with a price).
  const competitorProducts = [];
  for (const slug of competitorSlugs) {
    const items = await loadStoreProducts(slug);
    for (const it of items) if (parsePrice(it.price) != null) competitorProducts.push(it);
  }

  // Build a candidate index so each Techbar product is compared only against a
  // small, relevant subset instead of every competitor product. Without this,
  // 7k Techbar × 30k competitors = 200M+ similarity calls — slow and memory
  // heavy enough to crash the process. Keys: normalized SKU, model code, brand.
  const bySku = new Map();
  const byKey = new Map(); // model code or brand
  const addKey = (map, key, item) => {
    if (!key) return;
    let arr = map.get(key);
    if (!arr) map.set(key, (arr = []));
    arr.push(item);
  };
  for (const c of competitorProducts) {
    addKey(bySku, indexSku(c.sku), c);
    addKey(byKey, indexModel(c.model, c.name), c);
    addKey(byKey, indexBrand(c.brand, c.name), c);
  }

  const comparison = [];
  for (const tb of techbarProducts) {
    const techbarPrice = parsePrice(tb.price);

    // Gather a unique candidate set from the indexes.
    const seen = new Set();
    const candidates = [];
    const pull = (arr) => {
      if (!arr) return;
      for (const c of arr) {
        if (!seen.has(c)) { seen.add(c); candidates.push(c); }
      }
    };
    pull(bySku.get(indexSku(tb.sku)));
    pull(byKey.get(indexModel(tb.model, tb.name)));
    pull(byKey.get(indexBrand(tb.brand, tb.name)));
    if (!candidates.length) continue;

    const matches = findMatches(tb, candidates).filter(
      (m) => parsePrice(m.product.price) != null,
    );
    if (!matches.length) continue;

    // One entry per competitor store; if a store has several matches keep the
    // cheapest (best deal vs Techbar).
    const byStore = new Map();
    for (const m of matches) {
      const price = parsePrice(m.product.price);
      // Plausibility guard: for fuzzy (non-SKU) matches, an enormous price gap
      // almost always means the matcher paired two different variants. Trust
      // exact SKU matches unconditionally; otherwise require the prices to be
      // within a sane band (store between 40% and 250% of Techbar).
      if (m.by !== 'sku') {
        const ratio = price / techbarPrice;
        if (ratio < 0.4 || ratio > 2.5) continue;
      }
      const cur = byStore.get(m.product.store);
      if (!cur || price < cur.price) {
        byStore.set(m.product.store, {
          name: m.product.store,
          price,
          url: m.product.url,
          matched_by: m.by,
          difference_percent: diffPercent(techbarPrice, price),
        });
      }
    }

    const stores = [...byStore.values()].sort(
      (a, b) => (a.difference_percent ?? 0) - (b.difference_percent ?? 0),
    );
    const cheapest = stores.reduce(
      (min, s) => (s.price < min.price ? s : min),
      { price: Infinity },
    );

    comparison.push({
      product: tb.name,
      brand: tb.brand,
      model: tb.model,
      sku: tb.sku,
      category: tb.category,
      techbar_price: techbarPrice,
      techbar_url: tb.url,
      cheapest_store: cheapest.name || null,
      cheapest_price: Number.isFinite(cheapest.price) ? cheapest.price : null,
      stores,
    });
  }

  comparison.sort((a, b) => (a.stores[0]?.difference_percent ?? 0) - (b.stores[0]?.difference_percent ?? 0));
  log.ok(`built comparison for ${comparison.length} Techbar products`);
  return comparison;
}

/** Build and persist techbar_comparison.json. */
export async function runComparison() {
  const comparison = await buildComparison();
  await writeJSON(paths.comparison, {
    generated_at: new Date().toISOString(),
    reference_store: 'Techbar',
    formula: '((store_price - techbar_price) / techbar_price) * 100  (negative = cheaper than Techbar)',
    total: comparison.length,
    items: comparison,
  });
  return comparison;
}
