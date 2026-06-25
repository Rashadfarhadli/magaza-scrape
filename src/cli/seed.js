/**
 * Seed generator — creates realistic sample data for all stores + Techbar so
 * the dashboard, comparison, statistics and Excel export are fully functional
 * without waiting on (or being blocked by) a live scrape.
 *
 * Run with:  npm run seed
 *
 * The generated products deliberately include the SAME physical products
 * across stores under slightly different names, so the matcher and the
 * Techbar comparison have something meaningful to resolve.
 */

import { STORE_LIST, TECHBAR } from '../../config/stores.js';
import { saveStoreData } from '../utils/storage.js';
import { runComparison } from '../comparison/techbarComparison.js';
import { runStatistics } from '../statistics/statistics.js';
import { today } from '../utils/normalize.js';
import { createLogger } from '../utils/logger.js';

const log = createLogger('seed');

const CATEGORIES = {
  Notebook: ['ASUS', 'Acer', 'Lenovo', 'HP', 'MSI', 'Apple', 'Dell'],
  GPU: ['NVIDIA', 'AMD', 'Gigabyte', 'MSI', 'ASUS', 'Zotac'],
  SSD: ['Samsung', 'Kingston', 'Crucial', 'WD', 'ADATA'],
  RAM: ['Corsair', 'Kingston', 'G.Skill', 'ADATA'],
  Monitor: ['LG', 'Samsung', 'ASUS', 'AOC', 'BenQ'],
  Keyboard: ['Logitech', 'Razer', 'HyperX', 'SteelSeries'],
  Mouse: ['Logitech', 'Razer', 'SteelSeries'],
};

// Canonical catalogue of real-ish products. Each has a base price; every store
// gets a slightly perturbed price so comparisons are non-trivial.
const CATALOGUE = [
  { name: 'ASUS TUF Gaming FA507NU', brand: 'ASUS', model: 'FA507NU', sku: 'FA507NU-R7', category: 'Notebook', base: 2200,
    specs: { CPU: 'AMD Ryzen 7 7735HS', RAM: '16GB', SSD: '512GB', GPU: 'RTX 4050', Display: '15.6" 144Hz' } },
  { name: 'Acer Nitro 5 AN515-58', brand: 'Acer', model: 'AN515', sku: 'AN515-58', category: 'Notebook', base: 1850,
    specs: { CPU: 'Intel Core i5-12500H', RAM: '16GB', SSD: '512GB', GPU: 'RTX 3050', Display: '15.6" 144Hz' } },
  { name: 'Lenovo LOQ 15IRH8', brand: 'Lenovo', model: '15IRH8', sku: 'LOQ15IRH8', category: 'Notebook', base: 2050,
    specs: { CPU: 'Intel Core i7-13620H', RAM: '16GB', SSD: '1TB', GPU: 'RTX 4060', Display: '15.6" 144Hz' } },
  { name: 'Apple MacBook Air M2 13"', brand: 'Apple', model: 'M2', sku: 'MLY33', category: 'Notebook', base: 2400,
    specs: { CPU: 'Apple M2', RAM: '8GB', SSD: '256GB', GPU: 'M2 8-core', Display: '13.6" Retina' } },
  { name: 'MSI Katana 15 B13V', brand: 'MSI', model: 'B13V', sku: 'KATANA15', category: 'Notebook', base: 2300,
    specs: { CPU: 'Intel Core i7-13620H', RAM: '16GB', SSD: '1TB', GPU: 'RTX 4060', Display: '15.6" 144Hz' } },
  { name: 'NVIDIA GeForce RTX 4060 Ti 8GB', brand: 'NVIDIA', model: 'RTX4060Ti', sku: 'RTX4060TI8', category: 'GPU', base: 850,
    specs: { Memory: '8GB GDDR6', Bus: '128-bit', Boost: '2535 MHz' } },
  { name: 'Gigabyte RTX 4070 Gaming OC', brand: 'Gigabyte', model: 'RTX4070', sku: 'GV-N4070', category: 'GPU', base: 1300,
    specs: { Memory: '12GB GDDR6X', Bus: '192-bit', Boost: '2520 MHz' } },
  { name: 'AMD Radeon RX 7800 XT', brand: 'AMD', model: 'RX7800XT', sku: 'RX7800XT', category: 'GPU', base: 1150,
    specs: { Memory: '16GB GDDR6', Bus: '256-bit', Boost: '2430 MHz' } },
  { name: 'Samsung 990 PRO 1TB NVMe', brand: 'Samsung', model: '990PRO', sku: 'MZ-V9P1T0', category: 'SSD', base: 220,
    specs: { Capacity: '1TB', Interface: 'PCIe 4.0', Read: '7450 MB/s', Write: '6900 MB/s' } },
  { name: 'Kingston NV2 1TB', brand: 'Kingston', model: 'NV2', sku: 'SNV2S1000G', category: 'SSD', base: 130,
    specs: { Capacity: '1TB', Interface: 'PCIe 4.0', Read: '3500 MB/s' } },
  { name: 'Crucial P3 Plus 2TB', brand: 'Crucial', model: 'P3PLUS', sku: 'CT2000P3P', category: 'SSD', base: 280,
    specs: { Capacity: '2TB', Interface: 'PCIe 4.0', Read: '5000 MB/s' } },
  { name: 'Corsair Vengeance 32GB DDR5 6000', brand: 'Corsair', model: 'VENGEANCE', sku: 'CMK32GX5', category: 'RAM', base: 320,
    specs: { Capacity: '32GB (2x16)', Type: 'DDR5', Speed: '6000 MHz', Latency: 'CL36' } },
  { name: 'G.Skill Trident Z5 32GB DDR5', brand: 'G.Skill', model: 'TRIDENTZ5', sku: 'F5-6000J', category: 'RAM', base: 340,
    specs: { Capacity: '32GB (2x16)', Type: 'DDR5', Speed: '6000 MHz', Latency: 'CL30' } },
  { name: 'LG UltraGear 27GP850 27"', brand: 'LG', model: '27GP850', sku: '27GP850-B', category: 'Monitor', base: 720,
    specs: { Size: '27"', Resolution: '2560x1440', Refresh: '165Hz', Panel: 'Nano IPS' } },
  { name: 'Samsung Odyssey G5 32"', brand: 'Samsung', model: 'G5', sku: 'LC32G55T', category: 'Monitor', base: 640,
    specs: { Size: '32"', Resolution: '2560x1440', Refresh: '144Hz', Panel: 'VA' } },
  { name: 'Logitech G Pro X Mechanical', brand: 'Logitech', model: 'GPROX', sku: '920-009229', category: 'Keyboard', base: 230,
    specs: { Type: 'Mechanical', Switch: 'GX Blue', Layout: 'TKL', Backlight: 'RGB' } },
  { name: 'Razer BlackWidow V4', brand: 'Razer', model: 'BWV4', sku: 'RZ03-V4', category: 'Keyboard', base: 310,
    specs: { Type: 'Mechanical', Switch: 'Green', Backlight: 'Chroma RGB' } },
  { name: 'Logitech G502 Hero', brand: 'Logitech', model: 'G502', sku: '910-005471', category: 'Mouse', base: 110,
    specs: { Sensor: 'HERO 25K', DPI: '25600', Buttons: '11' } },
  { name: 'Razer DeathAdder V3', brand: 'Razer', model: 'DAV3', sku: 'RZ01-V3', category: 'Mouse', base: 150,
    specs: { Sensor: 'Focus Pro 30K', DPI: '30000', Weight: '59g' } },
];

// Alternate naming so the matcher must do real work across stores.
const ALT_NAMES = {
  'ASUS TUF Gaming FA507NU': ['ASUS Gaming Laptop FA507', 'Notebook ASUS TUF FA507NU Ryzen 7'],
  'Acer Nitro 5 AN515-58': ['Acer Gaming Nitro AN515 i5', 'Noutbuk Acer Nitro 5 AN515-58'],
  'Lenovo LOQ 15IRH8': ['Lenovo Gaming LOQ 15 i7 RTX4060', 'Noutbuk Lenovo LOQ 15IRH8'],
  'NVIDIA GeForce RTX 4060 Ti 8GB': ['Видеокарта RTX 4060 Ti 8GB', 'GPU GeForce RTX 4060Ti'],
  'Samsung 990 PRO 1TB NVMe': ['Samsung SSD 990 PRO 1TB', 'SSD M.2 Samsung 990 Pro 1 TB'],
};

function rand(seed) {
  // deterministic-ish pseudo random in [0,1)
  const x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
}

function slugifyImage(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

function makeProduct(store, item, idx, priceFactor, altName) {
  const price = Math.round(item.base * priceFactor);
  const hasDiscount = (idx + store.slug.length) % 4 === 0;
  const oldPrice = hasDiscount ? Math.round(price * 1.12) : '';
  return {
    name: altName || item.name,
    brand: item.brand,
    model: item.model,
    sku: item.sku,
    category: item.category,
    subcategory: '',
    url: `${store.baseUrl}/product/${slugifyImage(item.name)}`,
    images: [`${store.baseUrl}/image/${slugifyImage(item.name)}.jpg`],
    price,
    old_price: oldPrice,
    discount: hasDiscount ? '11%' : '',
    currency: 'AZN',
    stock: idx % 7 === 0 ? 'Stokda yoxdur' : 'Stokda var',
    store: store.name,
    scraped_date: today(),
    specifications: { ...item.specs },
  };
}

function buildStoreDataset(store, isTechbar = false) {
  const products = [];
  // Each store carries most of the catalogue (Techbar is the reference set).
  CATALOGUE.forEach((item, idx) => {
    // Skip a few items per store to create realistic gaps (not Techbar).
    if (!isTechbar && rand(idx + store.slug.length * 3) < 0.12) return;

    // Per-store price perturbation: ±15% around the base.
    const factor = isTechbar ? 1 : 0.85 + rand(idx + store.slug.length) * 0.3;
    const alt = !isTechbar && ALT_NAMES[item.name]
      ? ALT_NAMES[item.name][store.slug.length % ALT_NAMES[item.name].length]
      : null;
    products.push(makeProduct(store, item, idx, factor, alt));
  });

  const categories = Object.keys(CATEGORIES).map((name) => ({
    name,
    url: `${store.baseUrl}/category/${name.toLowerCase()}`,
    subcategories: CATEGORIES[name].map((b) => ({ name: b })),
    product_count: products.filter((p) => p.category === name).length,
  }));

  const prices = products.map((p) => ({
    name: p.name, sku: p.sku, price: p.price, old_price: p.old_price,
    discount: p.discount, currency: p.currency, url: p.url, scraped_date: p.scraped_date,
  }));

  return {
    meta: {
      store: store.name,
      slug: store.slug,
      baseUrl: store.baseUrl,
      scraped_at: new Date().toISOString(),
      finished_at: new Date().toISOString(),
      product_count: products.length,
      category_count: categories.length,
      source: 'seed',
    },
    products,
    categories,
    prices,
  };
}

async function main() {
  for (const store of STORE_LIST) {
    const dataset = buildStoreDataset(store, false);
    await saveStoreData(store.slug, dataset);
    log.ok(`${store.name}: ${dataset.products.length} products`);
  }
  const techbar = buildStoreDataset(TECHBAR, true);
  await saveStoreData('techbar', techbar);
  log.ok(`Techbar: ${techbar.products.length} products`);

  await runComparison();
  await runStatistics();
  log.ok('seed complete — comparison & statistics generated');
}

main().catch((err) => {
  log.error(err.stack || err.message);
  process.exit(1);
});
