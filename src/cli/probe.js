/** Ad-hoc selector probe: counts many candidate selectors on a single URL. */
import * as cheerio from 'cheerio';
import { chromium } from 'playwright';

const url = process.argv[2];
if (!url) { console.error('usage: node src/cli/probe.js <url>'); process.exit(1); }

const CANDIDATES = [
  'li.product', 'ul.products li', '.product', '.products .product',
  '.product-grid .product', '.product-item', '.product-card', '.product-box',
  '[class*="product"]', '.woocommerce-loop-product__link', 'a.woocommerce-LoopProduct-link',
  '.elementor-product', '.jet-woo-products .jet-woo-product', '.jet-listing-grid__item',
  '.products-grid .item', '.col-product', 'article.product',
];

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ userAgent: 'Mozilla/5.0 Chrome/124 Safari/537.36' });
  await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
  await page.evaluate(() => new Promise((r) => { let t = 0; const i = setInterval(() => { window.scrollBy(0, 1000); t += 1000; if (t > 6000) { clearInterval(i); r(); } }, 200); }));
  const $ = cheerio.load(await page.content());

  console.log('URL:', url, '\n--- candidate product containers ---');
  for (const sel of CANDIDATES) {
    const n = $(sel).length;
    if (n > 0) console.log(String(n).padStart(4), sel);
  }

  // Show the classes of the first plausible product anchor's ancestors.
  console.log('\n--- sample product links (href containing /mehsul/ or /product/) ---');
  const links = new Set();
  $('a').each((_, a) => {
    const href = $(a).attr('href') || '';
    if (/\/(mehsul|product|mehsullar)\//.test(href) && !/kateqoriya/.test(href)) links.add(href);
  });
  [...links].slice(0, 8).forEach((l) => console.log('  ', l));
  console.log('total product-like links:', links.size);

  // Price-ish elements
  console.log('\n--- price candidates ---');
  for (const sel of ['.price', '.woocommerce-Price-amount', 'bdi', '.amount', 'ins .amount', '.product-price']) {
    const n = $(sel).length;
    if (n) console.log(String(n).padStart(4), sel, '| e.g.', $(sel).first().text().trim().slice(0, 30));
  }
  await browser.close();
})();
