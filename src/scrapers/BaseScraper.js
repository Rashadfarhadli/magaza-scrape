/**
 * Generic, config-driven scraper.
 *
 * One engine drives every store; behaviour is fully described by the store's
 * config object (see config/stores.js). The flow is:
 *
 *   1. discover categories (+ subcategories) from the homepage / menus
 *   2. for each category, walk pagination collecting product-card links
 *      (scrolling first to trigger lazy-load / infinite scroll)
 *   3. open every product page and extract the full record + all specs
 *
 * The engine degrades gracefully: it tries store-specific selectors, then
 * falls back to JSON-LD (`application/ld+json`) and OpenGraph meta tags, which
 * most OpenCart / WooCommerce themes expose. Anything it can't find is left
 * empty rather than throwing, so one bad page never aborts a run.
 *
 * @typedef {Object} StoreConfig
 * @property {string} slug
 * @property {string} name
 * @property {string} baseUrl
 * @property {boolean} enabled
 * @property {{type:'query'|'loadmore',param?:string,maxPages:number}} pagination
 * @property {boolean} lazyLoad
 * @property {Record<string,string>} selectors
 */

import * as cheerio from 'cheerio';
import { chromium } from 'playwright';
import { createLogger } from '../utils/logger.js';
import {
  clean, parsePrice, extractBrand, extractModel, today,
} from '../utils/normalize.js';

const DEFAULTS = {
  maxCategories: Number(process.env.MAX_CATEGORIES || 0) || Infinity,
  maxProductsPerCategory: Number(process.env.MAX_PRODUCTS_PER_CAT || 0) || Infinity,
  maxProductsTotal: Number(process.env.MAX_PRODUCTS_TOTAL || 0) || Infinity,
  navTimeout: Number(process.env.NAV_TIMEOUT || 45000),
  requestDelay: Number(process.env.REQUEST_DELAY || 250),
  concurrency: Number(process.env.SCRAPE_CONCURRENCY || 4),
  // Recycle the browser context (release memory) after this many product pages.
  recycleEvery: Number(process.env.RECYCLE_EVERY || 400),
};

export class BaseScraper {
  /** @param {StoreConfig} config */
  constructor(config, options = {}) {
    this.config = config;
    this.options = { ...DEFAULTS, ...options };
    // Per-store navigation timeout (slow SPA storefronts need more) takes
    // priority over the env/default, unless explicitly overridden in options.
    if (config.navTimeout && options.navTimeout == null) {
      this.options.navTimeout = config.navTimeout;
    }
    // httpOnly stores use plain fetch (no browser memory limit), so we can run
    // more requests in parallel for a big speedup — unless the user set a value.
    if (config.httpOnly && !process.env.SCRAPE_CONCURRENCY && options.concurrency == null) {
      this.options.concurrency = 14;
    }
    this.log = createLogger(config.slug);
    this.browser = null;
    this.context = null;
    this.seen = new Set(); // dedupe product URLs
  }

  async init() {
    this.browser = await chromium.launch({ headless: true });
    await this.newContext();
    this.pagesOpened = 0;
  }

  async newContext() {
    await this.context?.close().catch(() => {});
    this.context = await this.browser.newContext({
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
        '(KHTML, like Gecko) Chrome/124.0 Safari/537.36',
      viewport: { width: 1366, height: 900 },
    });
    this.context.setDefaultTimeout(this.options.navTimeout);

    // Speed: we only need HTML + JSON-LD, never the visuals. Block images,
    // media, fonts, stylesheets and known ad/analytics hosts so each page
    // loads several times faster and `networkidle` settles sooner.
    if (this.config.blockResources !== false) {
      await this.context.route('**/*', (route) => {
        const req = route.request();
        const type = req.resourceType();
        if (['image', 'media', 'font', 'stylesheet'].includes(type)) {
          return route.abort();
        }
        if (/googletagmanager|google-analytics|doubleclick|facebook|hotjar|yandex|criteo|gtag|fbevents|clarity\.ms/i.test(req.url())) {
          return route.abort();
        }
        return route.continue();
      });
    }
  }

  async close() {
    await this.context?.close().catch(() => {});
    await this.browser?.close().catch(() => {});
  }

  abs(href) {
    if (!href) return '';
    try {
      return new URL(href, this.config.baseUrl).toString();
    } catch {
      return '';
    }
  }

  sameHost(url) {
    try {
      return new URL(url).host.replace(/^www\./, '') ===
        new URL(this.config.baseUrl).host.replace(/^www\./, '');
    } catch {
      return false;
    }
  }

  async fetchHTML(url, overrides = {}) {
    // Fast path: fully server-rendered stores don't need a browser at all. A
    // plain HTTP fetch + Cheerio is 3-10x faster (no Chromium page per product).
    if (this.config.httpOnly && overrides.httpOnly !== false) {
      try {
        const res = await fetch(url, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
              '(KHTML, like Gecko) Chrome/124.0 Safari/537.36',
            Accept: 'text/html,application/xhtml+xml',
          },
          signal: AbortSignal.timeout(this.options.navTimeout),
        });
        if (res.ok) return await res.text();
        // fall through to the browser on non-OK responses
      } catch {
        // fall through to the browser on network error
      }
    }

    const page = await this.context.newPage();
    try {
      // SPA storefronts need `networkidle` so client-rendered content settles;
      // server-rendered shops are far faster with `domcontentloaded`. The wait
      // can be overridden per call (e.g. product pages whose price is already
      // in the HTML don't need to wait for analytics to go idle).
      const waitUntil = overrides.waitUntil || this.config.waitUntil || 'domcontentloaded';
      const waitFor = overrides.waitFor ?? this.config.waitFor;
      await page.goto(url, { waitUntil });
      if (waitFor) await page.waitForTimeout(waitFor);
      if (this.config.lazyLoad && overrides.lazyLoad !== false) await this.autoScroll(page);
      const html = await page.content();
      return html;
    } finally {
      await page.close().catch(() => {});
    }
  }

  /** Scroll to the bottom in steps to trigger lazy images / infinite scroll. */
  async autoScroll(page) {
    await page
      .evaluate(async () => {
        await new Promise((resolve) => {
          let total = 0;
          const step = 600;
          const timer = setInterval(() => {
            window.scrollBy(0, step);
            total += step;
            if (total >= document.body.scrollHeight - window.innerHeight) {
              clearInterval(timer);
              resolve();
            }
          }, 120);
          setTimeout(() => {
            clearInterval(timer);
            resolve();
          }, 6000);
        });
      })
      .catch(() => {});
  }

  // ---- Category discovery ---------------------------------------------------

  async discoverCategories() {
    const sel = this.config.selectors;
    const map = new Map(); // url -> {name,url}

    // Homepage scan for category links. If it fails (slow/never-idle SPA), we
    // still proceed with any explicit categoryUrls from config.
    //
    // `categoriesOnly` skips this scan and crawls ONLY the explicit categoryUrls
    // — used when the menu exposes hundreds of faceted filter links (e.g.
    // "25-32 inch AOC monitors") that aren't real categories and would make the
    // crawl needlessly slow. The main category pages already paginate through
    // every product they contain.
    if (!this.config.categoriesOnly) {
      try {
        const html = await this.fetchHTML(this.config.baseUrl);
        const $ = cheerio.load(html);
        $(sel.categoryLink).each((_, el) => {
          const href = this.abs($(el).attr('href'));
          const name = clean($(el).text());
          if (!href || !name || !this.sameHost(href)) return;
          if (/(cart|account|login|wishlist|compare|contact|about|blog)/i.test(href)) return;
          if (!map.has(href)) map.set(href, { name, url: href, subcategories: [] });
        });
      } catch (err) {
        this.log.warn(`homepage category scan failed: ${err.message}`);
      }
    }

    // Explicit listing/category URLs from config are always crawled too
    // (e.g. a flat "/products" listing that isn't linked as a normal menu item).
    for (const u of this.config.categoryUrls || []) {
      const abs = this.abs(u);
      if (!map.has(abs)) map.set(abs, { name: 'Catalog', url: abs, subcategories: [] });
    }

    const categories = [...map.values()].slice(0, this.options.maxCategories);
    this.log.info(`discovered ${categories.length} categories`);
    return categories;
  }

  // ---- Sitemap-based discovery (most complete) ------------------------------

  /**
   * Collect every product URL from the site's XML sitemap(s).
   *
   * Many shops (especially WordPress / WooCommerce) cap category archive pages
   * to a handful of items with no pagination, so the sitemap is the only place
   * the full catalogue is enumerated. We read /sitemap.xml (and any common
   * variants), recurse into sub-sitemaps, and keep URLs matching the store's
   * productUrlPattern.
   */
  async discoverProductUrls() {
    const candidates = this.config.sitemapUrls || [
      '/sitemap.xml', '/sitemap_index.xml', '/product-sitemap.xml',
      '/wp-sitemap.xml', '/sitemap-posts.xml',
    ];
    // `include` is optional: some shops put products at the site root with no
    // common path segment, so completeness comes from `exclude` instead.
    const include = this.config.productUrlPattern || null;
    const exclude = this.config.excludePattern
      ? new RegExp(this.config.excludePattern, 'i')
      : null;
    const found = new Set();
    const visited = new Set();

    // Sitemaps are static XML — fetch them directly (fast, reliable) instead
    // of through the browser, which can mangle or time out on XML responses.
    const fetchXml = async (url) => {
      try {
        const res = await fetch(url, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
              '(KHTML, like Gecko) Chrome/124.0 Safari/537.36',
            Accept: 'application/xml,text/xml,*/*',
          },
          signal: AbortSignal.timeout(this.options.navTimeout),
        });
        if (!res.ok) return '';
        return await res.text();
      } catch {
        // Fall back to the browser if a direct fetch is blocked.
        const page = await this.context.newPage();
        try {
          const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: this.options.navTimeout });
          if (!res || res.status() >= 400) return '';
          return await page.content();
        } catch {
          return '';
        } finally {
          await page.close().catch(() => {});
        }
      }
    };

    const queue = candidates.map((c) => this.abs(c));
    while (queue.length) {
      const url = queue.shift();
      if (visited.has(url)) continue;
      visited.add(url);
      const xml = await fetchXml(url);
      if (!xml) continue;
      const locs = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1]);
      for (const loc of locs) {
        if (!this.sameHost(loc)) continue;
        if (/\.xml(\.gz)?($|\?)/i.test(loc) && !visited.has(loc)) {
          queue.push(loc); // nested sitemap
          continue;
        }
        const clean = loc.split('#')[0];
        if (exclude && exclude.test(clean)) continue;
        if (include && !clean.includes(include)) continue;
        found.add(clean);
      }
      if (found.size >= this.options.maxProductsTotal) break;
    }

    this.log.info(`sitemap: ${found.size} product URLs`);
    return [...found];
  }

  // ---- Product link collection (every pagination style) ---------------------

  /** Build the URL for page N using the store's configured pagination style. */
  buildPageUrl(categoryUrl, pageNum) {
    const { type, param } = this.config.pagination;
    if (pageNum <= 1) return categoryUrl;
    const u = new URL(categoryUrl);
    if (type === 'path') {
      // /category/ -> /category/page/N/
      u.pathname = u.pathname.replace(/\/?$/, `/page/${pageNum}/`);
      return u.toString();
    }
    u.searchParams.set(param || 'page', String(pageNum));
    return u.toString();
  }

  /**
   * Does a URL look like a product page? Uses `productUrlRegex` when set
   * (for shops where products differ from categories only by URL shape, e.g.
   * /category vs /category/slug), otherwise the `productUrlPattern` substring.
   */
  isProductUrl(href) {
    if (!href || !this.sameHost(href)) return false;
    if (this.config.productUrlRegex) {
      try {
        const path = new URL(href).pathname;
        return new RegExp(this.config.productUrlRegex).test(path);
      } catch {
        return false;
      }
    }
    return href.includes(this.config.productUrlPattern || '/product');
  }

  /** Extract product links from a loaded Cheerio doc into `links`. */
  extractLinks($, links) {
    const sel = this.config.selectors;
    // Prefer cards; also scan all anchors so AJAX-rendered grids are covered.
    $(sel.productCard).each((_, card) => {
      const a = $(card).find(sel.productLink).first();
      const href = this.abs(a.attr('href') || $(card).attr('href'));
      if (this.isProductUrl(href)) links.add(href.split('#')[0]);
    });
    $(`${sel.productLink}`).each((_, a) => {
      const href = this.abs($(a).attr('href'));
      if (this.isProductUrl(href)) links.add(href.split('#')[0]);
    });
    return links;
  }

  /** Read the total product count a category advertises ("… of 524 results"). */
  async readExpectedCount(page) {
    const sel = this.config.selectors;
    const countSel =
      sel.resultCount ||
      '.woocommerce-result-count, .result-count, .toolbar-amount, .products-found, .category-count, .total-count';
    return page
      .evaluate((s) => {
        const el = document.querySelector(s);
        const text = (el?.textContent || document.body.innerText || '').replace(/ /g, ' ');
        // "1–12 of 524", "524 nəticə", "524 məhsul", "Showing all 18"
        let m = text.match(/of\s+([\d.,\s]+)/i) ||
          text.match(/([\d.,\s]+)\s*(?:n[əe]tic[əe]|m[əe]hsul|product|result|item)/i);
        if (!m) return null;
        const n = parseInt(m[1].replace(/[.,\s]/g, ''), 10);
        return Number.isFinite(n) ? n : null;
      }, countSel)
      .catch(() => null);
  }

  /** Detect the highest numbered page from pagination links on the live page. */
  async detectMaxPage(page) {
    return page
      .evaluate(() => {
        const nums = [];
        document
          .querySelectorAll('.page-numbers, .pagination a, .pagination li, nav a, a[href*="page"]')
          .forEach((el) => {
            const t = (el.textContent || '').trim();
            if (/^\d+$/.test(t)) nums.push(parseInt(t, 10));
            const href = el.getAttribute('href') || '';
            const m = href.match(/(?:[?&](?:page|paged|product-page)=|\/page\/)(\d+)/);
            if (m) nums.push(parseInt(m[1], 10));
          });
        return nums.length ? Math.max(...nums) : 1;
      })
      .catch(() => 1);
  }

  /**
   * Exhaust dynamic loading on a LIVE page: repeatedly scroll to the bottom and
   * click any "load more" button until the product count stops growing.
   * Covers infinite scroll, lazy load and AJAX "load more".
   */
  async exhaustDynamic(page) {
    const sel = this.config.selectors;
    const cardSel = sel.productCard;
    const moreSel =
      sel.loadMore ||
      'a.load-more, button.load-more, .load-more a, .show-more, [data-load-more], .ajax_load_more .alm-load-more-btn';
    let stable = 0;
    let last = 0;
    for (let i = 0; i < (this.config.maxDynamicRounds || 60) && stable < 3; i++) {
      const count = await page.evaluate((cs) => document.querySelectorAll(cs).length, cardSel).catch(() => 0);
      if (count <= last) stable++;
      else stable = 0;
      last = count;

      // Click a load-more button if present and visible.
      const clicked = await page
        .evaluate((ms) => {
          const btn = document.querySelector(ms);
          if (btn && btn.offsetParent !== null) { btn.click(); return true; }
          return false;
        }, moreSel)
        .catch(() => false);

      await page.mouse.wheel(0, 4000).catch(() => {});
      await page.waitForTimeout(clicked ? 1200 : 700);
    }
    return last;
  }

  /**
   * Collect ALL product links for one category, auto-selecting the right
   * pagination strategy. Returns { links, pagesScanned, expected }.
   *
   * Order of attack:
   *   1. Load page 1 live; read the advertised total; exhaust dynamic loading.
   *   2. If numbered pagination exists, fetch every page 2..max.
   *   3. Else follow rel=next / "next" buttons until exhausted.
   */
  async collectAllProductLinks(category) {
    const sel = this.config.selectors;
    const links = new Set();
    let pagesScanned = 0;
    let expected = null;

    const page = await this.context.newPage();
    try {
      await page.goto(category.url, { waitUntil: 'domcontentloaded', timeout: this.options.navTimeout });
      expected = await this.readExpectedCount(page);
      const maxPage = await this.detectMaxPage(page);

      // Dynamic exhaustion on page 1 (infinite scroll / load-more / lazy).
      await this.exhaustDynamic(page);
      this.extractLinks(cheerio.load(await page.content()), links);
      pagesScanned++;

      if (maxPage > 1) {
        // Numbered pagination — walk pages until products run out. The detected
        // max can be unreliable (a "last" link may point far past the real end),
        // so we stop after a short run of pages that add nothing new instead of
        // blindly fetching up to maxPage.
        const cap = Math.min(maxPage, this.config.pagination.maxPages || 500);
        let emptyStreak = 0;
        for (let n = 2; n <= cap; n++) {
          const pageUrl = this.buildPageUrl(category.url, n);
          let html;
          try {
            // Numbered pages have all products in the HTML — skip the auto-scroll
            // (it adds seconds per page) and use the faster product wait.
            html = await this.fetchHTML(pageUrl, {
              lazyLoad: false,
              waitUntil: this.config.productWaitUntil || this.config.waitUntil || 'domcontentloaded',
              waitFor: 0,
            });
          } catch (err) {
            this.log.warn(`page ${n} failed: ${err.message}`);
            continue;
          }
          const before = links.size;
          this.extractLinks(cheerio.load(html), links);
          pagesScanned++;
          if (links.size === before) {
            if (++emptyStreak >= 2) break; // two empty pages in a row => end
          } else {
            emptyStreak = 0;
          }
          if (links.size >= this.options.maxProductsPerCategory) break;
        }
      } else {
        // Follow "next" links until none remain.
        pagesScanned += await this.followNext(page, links);
      }
    } catch (err) {
      this.log.warn(`category ${category.name} failed: ${err.message}`);
    } finally {
      await page.close().catch(() => {});
    }

    return { links: [...links], pagesScanned, expected };
  }

  /** Follow rel="next" / a.next links from a live page, collecting links. */
  async followNext(page, links) {
    const sel = this.config.selectors;
    const nextSel = sel.nextPage || 'a[rel="next"], a.next, a.next.page-numbers, .pagination a.next';
    let pages = 0;
    for (let i = 0; i < (this.config.pagination.maxPages || 500); i++) {
      const nextHref = await page
        .evaluate((s) => {
          const el = document.querySelector(s);
          return el ? el.getAttribute('href') : null;
        }, nextSel)
        .catch(() => null);
      if (!nextHref) break;
      const url = this.abs(nextHref);
      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: this.options.navTimeout });
        await this.exhaustDynamic(page);
      } catch {
        break;
      }
      const before = links.size;
      this.extractLinks(cheerio.load(await page.content()), links);
      pages++;
      if (links.size === before) break;
    }
    return pages;
  }

  // ---- Product extraction ---------------------------------------------------

  /** Extract a structured product from a product page's HTML. */
  parseProduct(html, url, category) {
    const sel = this.config.selectors;
    const $ = cheerio.load(html);
    const ld = this.parseJsonLd($);

    const name =
      clean($(sel.name).first().text()) ||
      ld.name ||
      clean($('meta[property="og:title"]').attr('content')) ||
      clean($('title').text());

    // Price: try each configured selector IN ORDER (cheerio's comma selector
    // returns DOM order, which can pick a combined "old new" element first), and
    // prefer an element whose text holds a single number. Fall back to JSON-LD
    // / meta. This avoids merging two prices into one bogus number.
    const ldPrice = parsePrice(ld.price);
    const metaPrice =
      parsePrice($('meta[itemprop="price"]').attr('content')) ??
      parsePrice($('meta[property="product:price:amount"]').attr('content'));
    const price = this.pickPrice($, sel.price, ldPrice, metaPrice);

    const oldPrice = this.pickPrice($, sel.oldPrice, null, null, true);

    const images = new Set();
    $(sel.image).each((_, img) => {
      const src = this.abs($(img).attr('src') || $(img).attr('data-src'));
      if (src && !/(sprite|placeholder|loader|blank)/i.test(src)) images.add(src);
    });
    if (ld.image) [].concat(ld.image).forEach((i) => images.add(this.abs(i)));

    const sku = clean($(sel.sku).first().text()) || ld.sku || '';
    const brand =
      clean($(sel.brand).first().text()) || ld.brand || extractBrand(name);
    const model = extractModel(name);
    // Join ALL matched stock elements: some shops show separate warehouse/shop
    // statuses (e.g. "Stokda: Mövcuddur" + "Dükanda: Bitib"). cleanStock then
    // applies warehouse priority — available wins, so "in warehouse, sold out in
    // shop" still counts as in stock.
    const stockText = $(sel.stock).map((_, el) => $(el).text()).get().join(' ');
    const stock = cleanStock(clean(stockText) || ld.availability || '');

    const discount =
      oldPrice && price && oldPrice > price
        ? Math.round(((oldPrice - price) / oldPrice) * 100)
        : '';

    // Category: prefer the one passed in by a category crawl, else read it from
    // the product page's breadcrumb / JSON-LD (needed for sitemap-based runs).
    const crumb = this.parseBreadcrumb($, ld);
    const categoryName = category?.parent || category?.name || crumb.category || '';
    const subcategory = category?.parent ? category?.name : crumb.subcategory || '';

    return {
      name,
      brand,
      model,
      sku,
      category: categoryName,
      subcategory,
      url,
      images: [...images],
      price: price ?? '',
      old_price: oldPrice ?? '',
      discount: discount === '' ? '' : `${discount}%`,
      currency: 'AZN',
      stock,
      store: this.config.name,
      scraped_date: today(),
      description: this.parseDescription($, sel),
      specifications: this.parseSpecs($, sel, ld),
    };
  }

  /**
   * Derive {category, subcategory} from the product page's breadcrumb trail
   * (or JSON-LD BreadcrumbList). Used when scraping from a flat URL list
   * (sitemap) where the category isn't known up-front.
   */
  parseBreadcrumb($, ld) {
    const sel = this.config.selectors;
    const crumbSel =
      sel.breadcrumb ||
      '.woocommerce-breadcrumb, .breadcrumb, .breadcrumbs, nav[aria-label="breadcrumb"], .product-category-breadcrumb';
    let items = $(crumbSel)
      .first()
      .find('a, span, li')
      .map((_, el) => clean($(el).text()))
      .get()
      .filter(Boolean);

    if (!items.length && Array.isArray(ld.breadcrumb)) items = ld.breadcrumb;

    // Drop generic leading crumbs (Home / Ana səhifə / Mağaza) and the product
    // name itself (last crumb) to leave the category path.
    const cleaned = items.filter(
      (t) => !/^(home|ana s[əe]hif[əe]|main|mağaza|shop|store|əsas)$/i.test(t),
    );
    const path = cleaned.slice(0, -1); // last is usually the product title
    return { category: path[0] || '', subcategory: path[1] || '' };
  }

  /**
   * Pick a price by trying each comma-separated selector in order. Prefers a
   * selector whose text contains a single price number; if every candidate has
   * multiple numbers (combined old+new), falls back to structured sources
   * (JSON-LD / meta) and finally the last number found. `oldMode` just returns
   * the first parseable value (used for the crossed-out original price).
   */
  pickPrice($, selectorStr, ldPrice = null, metaPrice = null, oldMode = false) {
    if (!selectorStr) return oldMode ? null : (ldPrice ?? metaPrice ?? '');
    const selectors = selectorStr.split(',').map((s) => s.trim()).filter(Boolean);
    let multiFallback = null;
    for (const sel of selectors) {
      const text = $(sel).first().text();
      if (!text) continue;
      const nums = text.match(/\d[\d.,\s]*\d|\d/g) || [];
      if (nums.length === 1) {
        const v = parsePrice(text);
        if (v != null) return v;
      } else if (nums.length > 1 && multiFallback == null) {
        // remember the last number (current price usually follows the old one)
        multiFallback = parsePrice(nums[nums.length - 1]);
      }
    }
    if (oldMode) return multiFallback; // old price: best-effort
    if (ldPrice != null) return ldPrice;
    if (metaPrice != null) return metaPrice;
    return multiFallback ?? '';
  }

  /** Capture the product description text so nothing is lost when specs aren't tabular. */
  parseDescription($, sel) {
    const descSel =
      sel.description ||
      '.woocommerce-product-details__short-description, .woocommerce-Tabs-panel--description, #tab-description, .product-description, .entry-content';
    return clean($(descSel).first().text()).slice(0, 4000);
  }

  /**
   * Collect every spec — dynamically, nothing hard-coded, nothing dropped.
   * Sources, in order: spec tables, JSON-LD additionalProperty, and finally
   * "Key: value" / "Key — value" lines parsed out of the description (for shops
   * that publish specs as prose rather than a table).
   */
  parseSpecs($, sel, ld) {
    const specs = {};
    $(sel.specRow).each((_, row) => {
      const key = clean($(row).find(sel.specKey).first().text()).replace(/:$/, '');
      const val = clean($(row).find(sel.specValue).first().text());
      if (key && val && key.toLowerCase() !== val.toLowerCase()) specs[key] = val;
    });

    // JSON-LD additionalProperty (schema.org PropertyValue) if present.
    for (const p of ld.properties || []) {
      if (p.name && p.value && !specs[p.name]) specs[p.name] = String(p.value);
    }

    const descSel =
      sel.description ||
      '.woocommerce-product-details__short-description, #tab-description, .product-description, .entry-content';

    // Fallback A: "Label: value" pairs from description / spec lists.
    if (Object.keys(specs).length === 0) {
      $(`${descSel} li, ${descSel} p, .product-specs li`).each((_, el) => {
        const text = clean($(el).text());
        const m = text.match(/^([A-Za-zÇƏĞİÖŞÜçəğıöşü .()/-]{2,40})\s*[:—–-]\s*(.+)$/);
        if (m) {
          const key = m[1].trim();
          const val = m[2].trim();
          if (key && val && val.length <= 120 && !specs[key]) specs[key] = val;
        }
      });
    }

    // Fallback B: pipe / bullet separated component string
    // (e.g. "AMD Ryzen 9 | 64GB DDR5 | RTX 5080 | SSD 2TB | 18\" QHD | Windows 11").
    if (Object.keys(specs).length === 0) {
      const raw = clean($(descSel).first().text());
      const parts = raw.split(/\s*[|•·▪]\s*/).map((s) => s.trim()).filter((s) => s.length > 1);
      if (parts.length >= 2) Object.assign(specs, classifyComponents(parts));
    }
    return specs;
  }

  /** Best-effort schema.org Product extraction from JSON-LD blocks. */
  parseJsonLd($) {
    const out = { properties: [] };
    $('script[type="application/ld+json"]').each((_, el) => {
      let data;
      try {
        data = JSON.parse($(el).contents().text());
      } catch {
        return;
      }
      const nodes = Array.isArray(data) ? data : data['@graph'] || [data];
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        const type = [].concat(node['@type'] || []).join(',').toLowerCase();
        if (type.includes('breadcrumblist') && Array.isArray(node.itemListElement)) {
          out.breadcrumb = node.itemListElement
            .map((it) => clean(it.name || it.item?.name))
            .filter(Boolean);
        }
        if (!type.includes('product')) continue;
        out.name = out.name || clean(node.name);
        out.sku = out.sku || clean(node.sku || node.mpn);
        out.brand =
          out.brand ||
          clean(typeof node.brand === 'object' ? node.brand?.name : node.brand);
        out.image = out.image || node.image;
        const offer = [].concat(node.offers || [])[0];
        if (offer) {
          out.price = out.price ?? offer.price ?? offer.lowPrice;
          out.availability = out.availability || clean(offer.availability);
        }
        for (const p of node.additionalProperty || []) {
          out.properties.push({ name: clean(p.name), value: p.value });
        }
      }
    });
    return out;
  }

  // ---- Orchestration --------------------------------------------------------

  async scrape() {
    await this.init();
    const startedAt = new Date().toISOString();

    // 1) Discover every category (+ subcategories). When a dedicated product
    //    sitemap already enumerates the whole catalogue we skip the per-category
    //    crawl and derive the category list from the products instead.
    const skipCrawl = this.config.skipCategoryCrawl === true;
    let categories = skipCrawl ? [] : await this.discoverCategories();

    // 2) Build the complete set of product URLs from TWO independent sources
    //    and union them, so nothing is missed:
    //      (a) the XML sitemap (enumerates the whole catalogue), and
    //      (b) a full pagination crawl of every category.
    //    Whichever finds more wins; together they self-correct.
    const urlSet = new Set();
    let pagesScanned = 0;
    let expectedFromCategories = 0;
    const categoryExpected = {}; // name -> advertised count (when available)

    if (this.config.useSitemap !== false) {
      for (const u of await this.discoverProductUrls()) urlSet.add(u);
    }
    const sitemapCount = urlSet.size;

    for (const category of skipCrawl ? [] : categories) {
      const { links, pagesScanned: ps, expected } = await this.collectAllProductLinks(category);
      pagesScanned += ps;
      for (const u of links) urlSet.add(u);
      if (expected != null) {
        categoryExpected[category.name] = expected;
        expectedFromCategories += expected;
      }
      this.log.info(
        `${category.name}: ${links.length} links across ${ps} page(s)` +
          (expected != null ? ` (advertised ${expected})` : ''),
      );
      await sleep(this.options.requestDelay);
    }

    let allUrls = [...urlSet];
    if (Number.isFinite(this.options.maxProductsTotal)) {
      allUrls = allUrls.slice(0, this.options.maxProductsTotal);
    }
    this.log.info(`total unique product URLs: ${allUrls.length} (sitemap ${sitemapCount})`);
    this.options.onProgress?.({ phase: 'fetching', saved: 0, total: allUrls.length });

    // 3) Open every product page and parse it. Load failures are retried once.
    const products = [];
    let { failed, filtered } = await this.fetchProducts(allUrls, products);
    if (failed.length) {
      this.log.warn(`retrying ${failed.length} failed product page(s)`);
      const retry = await this.fetchProducts(failed, products);
      failed = retry.failed;
      filtered += retry.filtered;
    }

    // When we skipped the category crawl, build the category list from the
    // categories read off each product's breadcrumb.
    if (!categories.length) {
      const byName = new Map();
      for (const p of products) {
        const name = p.category || 'Uncategorized';
        if (!byName.has(name)) byName.set(name, { name, url: '', subcategories: [] });
        const sub = p.subcategory;
        if (sub) {
          const g = byName.get(name);
          if (!g.subcategories.some((s) => s.name === sub)) g.subcategories.push({ name: sub });
        }
      }
      categories = [...byName.values()];
    }

    // 4) Verification + statistics.
    //
    // "missing" = product URLs we genuinely failed to fetch (after retry).
    // Pages that loaded but turned out to be category/info pages (mixed
    // sitemaps) are reported separately as non_product_pages, NOT as missing.
    const productsFound = allUrls.length;
    const productsSaved = products.length;
    const missing = failed.length;
    const accountedFor = productsSaved + filtered + missing;
    // Anything in the URL set neither saved, filtered nor errored is also missing.
    const unaccounted = Math.max(0, productsFound - accountedFor);
    const totalMissing = missing + unaccounted;
    const status =
      totalMissing === 0 ? 'success'
        : totalMissing / Math.max(1, productsFound) < 0.02 ? 'partial'
          : 'incomplete';

    const stats = {
      store: this.config.name,
      categories_found: categories.length,
      pages_scanned: pagesScanned,
      products_found: productsFound,
      products_saved: productsSaved,
      non_product_pages: filtered,
      missing_products: totalMissing,
      sitemap_products: sitemapCount,
      category_expected_total: expectedFromCategories,
      scrape_status: status,
      scraped_at: startedAt,
      finished_at: new Date().toISOString(),
    };

    await this.close();
    this.log[status === 'success' ? 'ok' : 'warn'](
      `${this.config.name}: saved ${productsSaved} products` +
        (filtered ? `, ${filtered} non-product pages` : '') +
        `, missing ${totalMissing} — ${status}`,
    );
    return this.buildDataset(products, categories, startedAt, stats, categoryExpected);
  }

  /**
   * Fetch & parse a list of product URLs concurrently into `products`.
   * @returns {{failed:string[], filtered:number}}
   *   failed   - URLs whose page could not be loaded (candidates for retry)
   *   filtered - pages that loaded but were not products (e.g. category pages
   *              present in a mixed sitemap); these are NOT failures.
   */
  async fetchProducts(urls, products) {
    const failed = [];
    let filtered = 0;
    const batchSize = Math.max(this.options.concurrency, this.options.recycleEvery);

    // Process in batches; recycle the context between batches (when no pages
    // are open) so huge catalogues don't exhaust memory and crash the process.
    for (let start = 0; start < urls.length; start += batchSize) {
      const batch = urls.slice(start, start + batchSize);
      await mapLimit(batch, this.options.concurrency, async (url) => {
        if (this.seen.has(url)) return;
        this.seen.add(url);
        try {
          // Product pages: use the (usually faster) product wait and skip the
          // listing auto-scroll — the data we need is at the top of the page.
          const html = await this.fetchHTML(url, {
            waitUntil: this.config.productWaitUntil || this.config.waitUntil || 'domcontentloaded',
            waitFor: this.config.productWaitFor ?? 0,
            lazyLoad: false,
          });
          const product = this.parseProduct(html, url, null);
          // For mixed sitemaps (products + category/info pages) keep only real
          // products: those with a price or extracted specifications.
          const looksLikeProduct =
            product.price !== '' || Object.keys(product.specifications || {}).length > 0;
          // Only save IN-STOCK products — a product that's sold out ("Stokda
          // yoxdur") is not worth storing or comparing. Empty stock = unknown =
          // kept (treated as available).
          const outOfStock = product.stock === 'Stokda yoxdur';
          if (product.name && (!this.config.requireProduct || looksLikeProduct) && !outOfStock) {
            products.push(product);
          } else {
            filtered++; // not a product page, or out of stock
          }
        } catch (err) {
          this.log.debug(`product failed ${url}: ${err.message}`);
          this.seen.delete(url); // allow retry
          failed.push(url);
        }
      });

      this.options.onProgress?.({ phase: 'fetching', saved: products.length, total: urls.length });
      if (start + batchSize < urls.length) {
        await this.newContext(); // release memory before the next batch
        if (global.gc) global.gc();
        this.log.info(`progress: ${products.length} saved / ${urls.length} (memory recycled)`);
      }
    }
    return { failed, filtered };
  }

  /** Shape the output files (products / categories / prices) + scrape stats. */
  buildDataset(products, categories, startedAt, stats = {}, categoryExpected = {}) {
    const catCounts = {};
    for (const p of products) {
      const key = p.category || 'Uncategorized';
      catCounts[key] = (catCounts[key] || 0) + 1;
    }
    const categoriesOut = categories.map((c) => ({
      name: c.name,
      url: c.url,
      subcategories: c.subcategories || [],
      product_count: catCounts[c.name] || 0,
      advertised_count: categoryExpected[c.name] ?? null,
    }));

    const prices = products.map((p) => ({
      name: p.name,
      sku: p.sku,
      price: p.price,
      old_price: p.old_price,
      discount: p.discount,
      currency: p.currency,
      url: p.url,
      scraped_date: p.scraped_date,
    }));

    return {
      meta: {
        store: this.config.name,
        slug: this.config.slug,
        baseUrl: this.config.baseUrl,
        scraped_at: startedAt,
        finished_at: new Date().toISOString(),
        product_count: products.length,
        category_count: categoriesOut.length,
      },
      stats,
      products,
      categories: categoriesOut,
      prices,
    };
  }
}

// ---- small async helpers ----------------------------------------------------

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Classify free-form component strings into labelled specs by pattern.
 * Used for shops that list specs as a separated string instead of a table.
 * Anything unmatched is preserved as "Spec N" so no information is lost.
 */
function classifyComponents(parts) {
  const out = {};
  let extra = 0;
  const put = (key, val) => { if (!out[key]) out[key] = val; };
  for (const p of parts) {
    if (/\b(ryzen|core i[3579]|intel|amd|apple m[1-4]|celeron|pentium|xeon|snapdragon)\b/i.test(p) &&
        !/(rtx|gtx|geforce|radeon|video|graphic)/i.test(p)) {
      put('CPU', p);
    } else if (/\b(rtx|gtx|geforce|radeon|arc|video|graphic|gpu)\b/i.test(p)) {
      put('GPU', p);
    } else if (/\b(ddr\d|\d+\s?gb\s?(ram)?|operativ|yaddaş)\b/i.test(p) && /ddr|ram|operativ/i.test(p)) {
      put('RAM', p);
    } else if (/\b(ssd|hdd|nvme|emmc|tb|sabit disk)\b/i.test(p)) {
      put('Storage', p);
    } else if (/\b(\d{2,3}(\.\d)?["”']|inch|fhd|qhd|uhd|oled|ips|retina|hz|ekran|display)\b/i.test(p)) {
      put('Display', p);
    } else if (/\b(windows|dos|macos|linux|chrome os|əməliyyat sistemi)\b/i.test(p)) {
      put('OS', p);
    } else {
      out[`Spec ${++extra}`] = p;
    }
  }
  return out;
}

/**
 * Normalize a stock/availability value to a clean Azerbaijani label.
 *
 * Patterns are diacritic-agnostic because the text is run through clean()
 * first (which strips diacritics: "Mövcuddur" -> "Movcuddur"). Availability is
 * checked FIRST so a product that's in the warehouse but sold out in the shop
 * (e.g. "Stokda: Movcuddur  Dukanda: Bitib") still counts as in stock.
 */
function cleanStock(raw) {
  if (!raw) return '';
  if (/InStock|in stock|m[öo]vcud|stokda var|anbarda var|ambarda var/i.test(raw)) return 'Stokda var';
  if (/OutOfStock|SoldOut|out of stock|bit(ib|di)|t[üu]k[əe]n|stokda yox|yoxdur/i.test(raw)) return 'Stokda yoxdur';
  return raw.replace(/^https?:\/\/schema\.org\//i, '');
}

/** Run `fn` over items with a fixed concurrency limit. */
async function mapLimit(items, limit, fn) {
  const queue = [...items];
  const workers = Array.from({ length: Math.max(1, limit) }, async () => {
    while (queue.length) {
      const item = queue.shift();
      await fn(item);
    }
  });
  await Promise.all(workers);
}

export { sleep, mapLimit };
