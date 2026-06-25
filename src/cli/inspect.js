/**
 * Selector diagnostics. Loads a store's homepage, a category page and a
 * product page, then reports what each configured selector actually matches
 * on the LIVE site — so selectors can be tuned without guessing.
 *
 *   node src/cli/inspect.js --store raptor
 *   node src/cli/inspect.js --store raptor --url https://raptor.az/...  (probe one page)
 */
import * as cheerio from 'cheerio';
import { chromium } from 'playwright';
import { getStore } from '../../config/stores.js';
import { createLogger } from '../utils/logger.js';

const log = createLogger('inspect');
function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : null;
}

const slug = arg('store') || 'raptor';
const onlyUrl = arg('url');
const config = getStore(slug);
if (!config) { log.error(`unknown store ${slug}`); process.exit(1); }

function abs(href, base) { try { return new URL(href, base).toString(); } catch { return ''; } }

async function load(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.evaluate(() => new Promise((r) => { let t = 0; const i = setInterval(() => { window.scrollBy(0, 800); t += 800; if (t > 4000) { clearInterval(i); r(); } }, 150); }));
  return page.content();
}

function count($, sel) {
  try { return $(sel).length; } catch { return -1; }
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124.0 Safari/537.36' });
  const page = await ctx.newPage();
  const sel = config.selectors;

  try {
    if (onlyUrl) {
      const $ = cheerio.load(await load(page, onlyUrl));
      log.info(`PRODUCT PAGE: ${onlyUrl}`);
      console.log('  name        :', $(sel.name).first().text().trim().slice(0, 80), `(${count($, sel.name)} match)`);
      console.log('  price       :', $(sel.price).first().text().trim(), `(${count($, sel.price)} match)`);
      console.log('  spec rows   :', count($, sel.specRow));
      console.log('  ld+json     :', $('script[type="application/ld+json"]').length, 'block(s)');
      await browser.close();
      return;
    }

    // 1) Homepage -> categories
    const home = cheerio.load(await load(page, config.baseUrl));
    const cats = new Map();
    home(sel.categoryLink).each((_, el) => {
      const href = abs(home(el).attr('href'), config.baseUrl);
      const name = home(el).text().trim();
      if (href && name && href.includes(new URL(config.baseUrl).host.replace(/^www\./, ''))) cats.set(href, name);
    });
    log.info(`HOMEPAGE ${config.baseUrl}`);
    console.log(`  categoryLink "${sel.categoryLink}" -> ${count(home, sel.categoryLink)} links, ${cats.size} same-host`);
    [...cats].slice(0, 12).forEach(([u, n]) => console.log(`    • ${n.slice(0, 30).padEnd(30)} ${u}`));

    // 2) First category -> product cards + pagination
    const firstCat = [...cats.keys()][0];
    if (firstCat) {
      const cat = cheerio.load(await load(page, firstCat));
      log.info(`CATEGORY ${firstCat}`);
      console.log(`  productCard "${sel.productCard}" -> ${count(cat, sel.productCard)} cards`);
      console.log(`  nextPage    "${sel.nextPage}" -> ${count(cat, sel.nextPage)}`);
      const firstProduct = abs(cat(sel.productCard).first().find(sel.productLink).first().attr('href'), config.baseUrl);
      console.log('  first product url:', firstProduct || '(none)');

      // 3) Product page
      if (firstProduct) {
        const prod = cheerio.load(await load(page, firstProduct));
        log.info(`PRODUCT ${firstProduct}`);
        console.log('  name    :', prod(sel.name).first().text().trim().slice(0, 80), `(${count(prod, sel.name)})`);
        console.log('  price   :', prod(sel.price).first().text().trim(), `(${count(prod, sel.price)})`);
        console.log('  image   :', (prod(sel.image).first().attr('src') || '').slice(0, 80));
        console.log('  specRow :', count(prod, sel.specRow), 'rows');
        console.log('  ld+json :', prod('script[type="application/ld+json"]').length, 'block(s)');
      }
    }
  } catch (err) {
    log.error(err.message);
  } finally {
    await browser.close();
  }
})();
