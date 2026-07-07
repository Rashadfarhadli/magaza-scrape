/**
 * Excel (.xlsx) export using ExcelJS.
 *
 * Produces three workbooks under data/exports/:
 *   products.xlsx     — every product across every store
 *   comparison.xlsx   — Techbar comparison, one row per (product, store)
 *   statistics.xlsx   — store / category / price summary sheets
 *
 * The comparison/products sheets carry the columns requested in the spec:
 *   Məhsul, Brend, Model, SKU, Mağaza, Kateqoriya, Qiymət,
 *   Techbar qiyməti, Fərq, Faiz
 */

import ExcelJS from 'exceljs';
import path from 'node:path';
import {
  listStoresWithData, loadStoreProducts, readJSON, ensureDir, paths,
} from '../utils/storage.js';
import { parsePrice, round } from '../utils/normalize.js';
import { createLogger } from '../utils/logger.js';

const log = createLogger('export');

function styleHeader(row) {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2937' } };
  row.alignment = { vertical: 'middle' };
}

function autoWidth(sheet, max = 60) {
  sheet.columns.forEach((col) => {
    let width = 12;
    col.eachCell({ includeEmpty: true }, (cell) => {
      const len = cell.value ? String(cell.value).length : 0;
      if (len + 2 > width) width = len + 2;
    });
    col.width = Math.min(width, max);
  });
}

// ---- products.xlsx ----------------------------------------------------------

export async function exportProducts(outPath) {
  const slugs = await listStoresWithData();
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('Products');
  sheet.columns = [
    { header: 'Məhsul', key: 'name' },
    { header: 'Brend', key: 'brand' },
    { header: 'Model', key: 'model' },
    { header: 'SKU', key: 'sku' },
    { header: 'Mağaza', key: 'store' },
    { header: 'Kateqoriya', key: 'category' },
    { header: 'Alt kateqoriya', key: 'subcategory' },
    { header: 'Qiymət', key: 'price' },
    { header: 'Köhnə qiymət', key: 'old_price' },
    { header: 'Endirim', key: 'discount' },
    { header: 'Valyuta', key: 'currency' },
    { header: 'Stok', key: 'stock' },
    { header: 'URL', key: 'url' },
    { header: 'Tarix', key: 'scraped_date' },
  ];
  styleHeader(sheet.getRow(1));

  let count = 0;
  for (const slug of slugs) {
    const products = await loadStoreProducts(slug);
    for (const p of products) {
      sheet.addRow({
        name: p.name,
        brand: p.brand,
        model: p.model,
        sku: p.sku,
        store: p.store,
        category: p.category,
        subcategory: p.subcategory,
        price: parsePrice(p.price) ?? '',
        old_price: parsePrice(p.old_price) ?? '',
        discount: p.discount,
        currency: p.currency,
        stock: p.stock,
        url: p.url,
        scraped_date: p.scraped_date,
      });
      count++;
    }
  }
  autoWidth(sheet);
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  await wb.xlsx.writeFile(outPath);
  log.ok(`products.xlsx: ${count} rows -> ${outPath}`);
  return outPath;
}

// ---- comparison.xlsx --------------------------------------------------------

export async function exportComparison(outPath) {
  const data = await readJSON(paths.comparison, { items: [] });
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('Comparison');
  sheet.columns = [
    { header: 'Məhsul', key: 'product' },
    { header: 'Brend', key: 'brand' },
    { header: 'Model', key: 'model' },
    { header: 'Techbar SKU', key: 'sku' },
    { header: 'Techbar link', key: 'techbar_url' },
    { header: 'Mağaza', key: 'store' },
    { header: 'Mağaza linki', key: 'store_url' },
    { header: 'Kateqoriya', key: 'category' },
    { header: 'Qiymət', key: 'price' },
    { header: 'Techbar qiyməti', key: 'techbar_price' },
    { header: 'Fərq', key: 'difference' },
    { header: 'Faiz', key: 'percent' },
  ];
  styleHeader(sheet.getRow(1));

  const linkCell = (cell, url) => {
    if (url) {
      cell.value = { text: url, hyperlink: url };
      cell.font = { color: { argb: 'FF2563EB' }, underline: true };
    }
  };

  for (const item of data.items || []) {
    for (const s of item.stores) {
      // Negative => store cheaper than Techbar (matches difference_percent sign).
      const diff = round((s.price ?? 0) - (item.techbar_price ?? 0));
      const row = sheet.addRow({
        product: item.product,
        brand: item.brand,
        model: item.model,
        sku: item.sku,
        store: s.name,
        category: item.category,
        price: s.price,
        techbar_price: item.techbar_price,
        difference: diff,
        percent: s.difference_percent != null ? `${s.difference_percent}%` : '',
      });
      // Clickable Techbar + store product links.
      linkCell(row.getCell('techbar_url'), item.techbar_url);
      linkCell(row.getCell('store_url'), s.url);
      // Green when the store is cheaper than Techbar, red when pricier.
      if (s.difference_percent != null) {
        const argb = s.difference_percent < 0 ? 'FF15803D' : 'FFB91C1C';
        row.getCell('percent').font = { color: { argb }, bold: true };
      }
    }
  }
  autoWidth(sheet);
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  await wb.xlsx.writeFile(outPath);
  log.ok(`comparison.xlsx -> ${outPath}`);
  return outPath;
}

// ---- statistics.xlsx --------------------------------------------------------

export async function exportStatistics(outPath) {
  const store = await readJSON(paths.storeStats, {});
  const price = await readJSON(paths.priceStats, {});
  const category = await readJSON(paths.categoryStats, { categories: {} });

  const wb = new ExcelJS.Workbook();

  const s1 = wb.addWorksheet('Stores');
  s1.columns = [
    { header: 'Mağaza', key: 'store' },
    { header: 'Məhsul sayı', key: 'total' },
    { header: 'Kateqoriya sayı', key: 'cats' },
    { header: 'Son scrape', key: 'last' },
  ];
  styleHeader(s1.getRow(1));
  for (const [name, st] of Object.entries(store)) {
    s1.addRow({ store: name, total: st.total_products, cats: st.category_count, last: st.last_scraped });
  }
  autoWidth(s1);

  const s2 = wb.addWorksheet('Categories');
  s2.columns = [
    { header: 'Kateqoriya', key: 'cat' },
    { header: 'Toplam məhsul', key: 'total' },
    { header: 'Mağaza sayı', key: 'stores' },
  ];
  styleHeader(s2.getRow(1));
  for (const [cat, c] of Object.entries(category.categories || {})) {
    s2.addRow({ cat, total: c.total, stores: Object.keys(c.stores).length });
  }
  autoWidth(s2);

  const s3 = wb.addWorksheet('Prices');
  s3.columns = [
    { header: 'Mağaza', key: 'store' },
    { header: 'Say', key: 'count' },
    { header: 'Min', key: 'min' },
    { header: 'Maks', key: 'max' },
    { header: 'Orta', key: 'avg' },
    { header: 'Median', key: 'median' },
  ];
  styleHeader(s3.getRow(1));
  for (const [name, p] of Object.entries(price.by_store || {})) {
    s3.addRow({ store: name, count: p.count, min: p.min, max: p.max, avg: p.avg, median: p.median });
  }
  autoWidth(s3);

  await wb.xlsx.writeFile(outPath);
  log.ok(`statistics.xlsx -> ${outPath}`);
  return outPath;
}

/** Export all three workbooks into data/exports/ (or a custom dir). */
export async function exportAll(dir = paths.exportsDir) {
  await ensureDir(dir);
  const products = await exportProducts(path.join(dir, 'products.xlsx'));
  const comparison = await exportComparison(path.join(dir, 'comparison.xlsx'));
  const statistics = await exportStatistics(path.join(dir, 'statistics.xlsx'));
  return { products, comparison, statistics };
}
