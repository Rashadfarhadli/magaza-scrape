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
 * Out of stock if the stock label explicitly says so; empty/"in stock" => available.
 * Covers all the phrasings the stores use, e.g.
 *   "Stokda yoxdur", "Tükənmişdir" / "Tukənmisdir" (notecomp), "out of stock".
 */
function isOutOfStock(stock) {
  return /yoxdur|bit(ib|di)|t[üu]k[əe]n|out of stock|sold ?out|not in stock|m[öo]vcud deyil|unavailable/i
    .test(stock || '');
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

  // Only compare Techbar products that Techbar itself has IN STOCK. A product
  // that's sold out on Techbar ("Anbarda: Bitib, Mağazada: Bitib") is not
  // purchasable, so there's nothing to compare. (Warehouse-available but
  // shop-sold-out still counts as in stock — see isOutOfStock / cleanStock.)
  const techbarProducts = (await loadStoreProducts('techbar')).filter(
    (p) => parsePrice(p.price) != null && !isOutOfStock(p.stock),
  );
  const competitorSlugs = allSlugs.filter((s) => s !== 'techbar');

  // Pre-load all competitor products once — only those with a price AND in
  // stock. We never compare against a product that's sold out elsewhere.
  const competitorProducts = [];
  for (const slug of competitorSlugs) {
    const items = await loadStoreProducts(slug);
    for (const it of items) {
      if (parsePrice(it.price) != null && !isOutOfStock(it.stock)) competitorProducts.push(it);
    }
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
  const techbarOnly = []; // products Techbar sells that no other store has (in stock)
  let i = 0;
  for (const tb of techbarProducts) {
    // Yield to the event loop periodically so the API server stays responsive
    // (this matching loop is CPU-heavy and would otherwise block /scrape/status).
    if ((i++ & 255) === 0) await new Promise((r) => setImmediate(r));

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

    // One in-stock match per competitor store; keep the cheapest per store.
    const byStore = new Map();
    if (candidates.length) {
      const matches = findMatches(tb, candidates).filter(
        (m) => parsePrice(m.product.price) != null,
      );
      for (const m of matches) {
        const price = parsePrice(m.product.price);
        const ratio = price / techbarPrice;
        // Plausibility guard. Two layers:
        //  • Fuzzy (non-SKU) matches: store between 40% and 250% of Techbar.
        //  • Even exact SKU matches: reject extreme gaps (an accessory whose
        //    name carries the laptop's model is not a real -99% deal).
        if (m.by === 'sku') {
          if (ratio < 0.2 || ratio > 5) continue;
        } else if (ratio < 0.4 || ratio > 2.5) {
          continue;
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
    }

    // Stores sorted by price (cheapest first) so stores[0] is the best seller.
    const stores = [...byStore.values()].sort((a, b) => a.price - b.price);

    if (stores.length === 0) {
      // No in-stock match anywhere — Techbar-only (only list ones Techbar stocks).
      if (!isOutOfStock(tb.stock)) {
        techbarOnly.push({
          product: tb.name,
          brand: tb.brand,
          model: tb.model,
          sku: tb.sku,
          category: tb.category,
          techbar_price: techbarPrice,
          techbar_url: tb.url,
          stock: tb.stock,
        });
      }
      continue;
    }

    const cheapest = stores[0]; // cheapest by absolute price
    comparison.push({
      product: tb.name,
      brand: tb.brand,
      model: tb.model,
      sku: tb.sku,
      category: tb.category,
      techbar_price: techbarPrice,
      techbar_url: tb.url,
      cheapest_store: cheapest.name,
      cheapest_price: cheapest.price,
      stores,
    });
  }

  // Sort comparison so the biggest savings (cheapest vs Techbar) come first.
  comparison.sort((a, b) => (a.cheapest_price - a.techbar_price) - (b.cheapest_price - b.techbar_price));
  techbarOnly.sort((a, b) => (b.techbar_price || 0) - (a.techbar_price || 0));
  log.ok(`comparison: ${comparison.length} matched, ${techbarOnly.length} Techbar-only`);
  return { items: comparison, techbarOnly };
}

/** Build and persist techbar_comparison.json. */
export async function runComparison() {
  const { items, techbarOnly } = await buildComparison();
  await writeJSON(paths.comparison, {
    generated_at: new Date().toISOString(),
    reference_store: 'Techbar',
    note: 'Yalnız stokda olan məhsullarla müqayisə edilir.',
    total: items.length,
    techbar_only_total: techbarOnly.length,
    items,
    techbar_only: techbarOnly,
  });
  return items;
}
