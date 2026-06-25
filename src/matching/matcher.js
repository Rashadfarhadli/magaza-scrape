/**
 * Product matching.
 *
 * The same physical product appears across stores under different names
 * ("ASUS TUF FA507" vs "ASUS Gaming Laptop FA507"). We resolve them to a
 * single canonical product using a prioritized strategy:
 *
 *   1. SKU            — exact, authoritative when both sides have one
 *   2. Model code     — extracted alnum part number (e.g. FA507)
 *   3. Brand + name   — same brand AND high name-token similarity
 *   4. Specifications — overlapping key technical specs as a tie-breaker
 *
 * The result is a list of "match groups", each grouping the equivalent
 * product records found across the different stores.
 */

import {
  clean, extractModel, extractBrand, signature, similarity,
} from '../utils/normalize.js';

const NAME_SIM_THRESHOLD = 0.65;
const SPEC_OVERLAP_THRESHOLD = 0.5;

function normSku(sku) {
  return clean(sku).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function normModel(model, name) {
  const m = model || extractModel(name);
  return clean(m).toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Extract the defining numeric specs from a product name so we never match
 * two variants that differ in a way that matters (a 4TB vs 512GB SSD, a 16GB
 * vs 32GB kit, a 27" vs 32" monitor).
 */
function keySpecs(name) {
  const s = ` ${clean(name).toLowerCase()} `;
  const specs = {};

  // Storage capacity, normalised to GB (1TB = 1000GB).
  const storage = [...s.matchAll(/(\d+(?:\.\d+)?)\s*(tb|gb)\b/g)].map((m) =>
    m[2] === 'tb' ? Math.round(parseFloat(m[1]) * 1000) : Math.round(parseFloat(m[1])),
  );
  if (storage.length) specs.capacity = Math.max(...storage); // largest = the disk size

  // Screen size in inches (13.3, 15.6, 27 …).
  const screen = s.match(/(\d{2}(?:\.\d)?)\s*(?:["”']|inch|düym)/);
  if (screen) specs.screen = parseFloat(screen[1]);

  return specs;
}

/** True when two names declare the same kind of spec with different values. */
function specsConflict(a, b) {
  const ka = keySpecs(a);
  const kb = keySpecs(b);
  for (const key of Object.keys(ka)) {
    if (kb[key] != null && ka[key] !== kb[key]) return true;
  }
  return false;
}

function specOverlap(a = {}, b = {}) {
  const ka = Object.keys(a).map((k) => k.toLowerCase());
  const kb = new Set(Object.keys(b).map((k) => k.toLowerCase()));
  if (!ka.length || !kb.size) return 0;
  let same = 0;
  let shared = 0;
  for (const k of ka) {
    if (kb.has(k)) {
      shared++;
      const va = clean(Object.entries(a).find(([key]) => key.toLowerCase() === k)?.[1]).toLowerCase();
      const vb = clean(Object.entries(b).find(([key]) => key.toLowerCase() === k)?.[1]).toLowerCase();
      if (va && vb && (va === vb || va.includes(vb) || vb.includes(va))) same++;
    }
  }
  return shared ? same / shared : 0;
}

/**
 * Decide whether two product records refer to the same product.
 * Returns { match:boolean, by:string, score:number }.
 */
export function isSameProduct(a, b) {
  const skuA = normSku(a.sku);
  const skuB = normSku(b.sku);
  if (skuA && skuB) {
    if (skuA === skuB) return { match: true, by: 'sku', score: 1 };
    // Different SKUs from the same store family are usually different items,
    // but cross-store SKUs differ — fall through to weaker signals.
  }

  // Reject outright when defining specs disagree (capacity / screen size).
  // SKU equality above is the only signal allowed to override this.
  if (specsConflict(a.name, b.name)) return { match: false, by: null, score: 0 };

  const brandA = (a.brand || extractBrand(a.name)).toLowerCase();
  const brandB = (b.brand || extractBrand(b.name)).toLowerCase();
  const modelA = normModel(a.model, a.name);
  const modelB = normModel(b.model, b.name);
  const nameSim = similarity(a.name, b.name);

  if (modelA && modelB && modelA === modelB && modelA.length >= 4) {
    // Same model code is strong, but guard against coincidental shared tokens:
    // require brand agreement (when known) AND a baseline name overlap.
    if ((!brandA || !brandB || brandA === brandB) && nameSim >= 0.4) {
      return { match: true, by: 'model', score: 0.9 + nameSim * 0.1 };
    }
  }

  if (brandA && brandB && brandA === brandB && nameSim >= NAME_SIM_THRESHOLD) {
    return { match: true, by: 'brand+name', score: 0.7 + nameSim * 0.2 };
  }

  if (nameSim >= NAME_SIM_THRESHOLD) {
    const overlap = specOverlap(a.specifications, b.specifications);
    if (overlap >= SPEC_OVERLAP_THRESHOLD) {
      return { match: true, by: 'specifications', score: 0.6 + overlap * 0.3 };
    }
    if (signature(a.name) === signature(b.name)) {
      return { match: true, by: 'name-signature', score: 0.65 };
    }
  }

  return { match: false, by: null, score: nameSim };
}

/**
 * Group an array of product records (possibly from many stores) into
 * canonical match groups.
 *
 * @returns {{key:string, canonical:object, matchedBy:string, items:object[]}[]}
 */
export function buildMatchGroups(products) {
  const groups = [];

  for (const product of products) {
    let placed = null;
    let bestScore = 0;
    let bestBy = null;

    for (const group of groups) {
      // Compare against the group representative (canonical) record.
      const res = isSameProduct(group.canonical, product);
      if (res.match && res.score > bestScore) {
        placed = group;
        bestScore = res.score;
        bestBy = res.by;
      }
    }

    if (placed) {
      placed.items.push(product);
      placed.matchedBy = placed.matchedBy || bestBy;
      // Keep the most descriptive name as canonical (longest, has brand+model).
      if (product.name && product.name.length > placed.canonical.name.length) {
        // prefer names that contain a model code
        if (extractModel(product.name)) placed.canonical = product;
      }
    } else {
      groups.push({
        key: product.sku || extractModel(product.name) || signature(product.name),
        canonical: product,
        matchedBy: 'new',
        items: [product],
      });
    }
  }

  return groups;
}

/**
 * Find the products from `candidates` (e.g. all competitor products) that
 * match a given `reference` product (e.g. a Techbar product).
 */
export function findMatches(reference, candidates) {
  const matches = [];
  for (const c of candidates) {
    const res = isSameProduct(reference, c);
    if (res.match) matches.push({ product: c, by: res.by, score: res.score });
  }
  matches.sort((x, y) => y.score - x.score);
  return matches;
}
