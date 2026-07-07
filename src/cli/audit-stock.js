/**
 * Stock audit: cross-check every matched product in the Techbar comparison
 * against the store's freshly-scraped stock field, and report any that are
 * actually out of stock (which must NOT be in the comparison).
 *
 *   node src/cli/audit-stock.js
 */
import { readJSON, loadStoreProducts, listStoresWithData, paths } from '../utils/storage.js';

function isOutOfStock(stock) {
  return /yoxdur|bit(ib|di)|t[üu]k[əe]n|out of stock|sold ?out|m[öo]vcud deyil|unavailable/i.test(stock || '');
}

const slugs = await listStoresWithData();
const nameToSlug = {};
const urlStock = new Map();
for (const slug of slugs) {
  const items = await loadStoreProducts(slug);
  for (const p of items) {
    if (p.url) urlStock.set(p.url, p.stock);
    if (p.store) nameToSlug[p.store] = slug;
  }
}

const data = await readJSON(paths.comparison, { items: [] });
const perStore = {};
let total = 0;
let violations = 0;
const samples = [];

for (const item of data.items || []) {
  for (const s of item.stores || []) {
    total++;
    perStore[s.name] = perStore[s.name] || { total: 0, out: 0 };
    perStore[s.name].total++;
    const stock = urlStock.get(s.url);
    if (isOutOfStock(stock)) {
      violations++;
      perStore[s.name].out++;
      if (samples.length < 12) samples.push(`${s.name} | stock="${stock}" | ${item.product.slice(0, 40)}`);
    }
  }
}

console.log(`\n=== STOCK AUDIT ===`);
console.log(`Müqayisədə cəmi mağaza uyğunluğu: ${total}`);
console.log(`STOKSUZ (səhv) uyğunluq: ${violations} ${violations === 0 ? '✅ TƏMİZ' : '❌ PROBLEM'}\n`);
console.log('Mağaza üzrə:');
for (const [name, v] of Object.entries(perStore).sort((a, b) => b[1].out - a[1].out)) {
  console.log(`  ${name.padEnd(12)} uyğunluq:${String(v.total).padEnd(5)} stoksuz:${v.out}${v.out ? ' ❌' : ''}`);
}
if (samples.length) {
  console.log('\nNümunə pozuntular:');
  samples.forEach((x) => console.log('  ', x));
}
