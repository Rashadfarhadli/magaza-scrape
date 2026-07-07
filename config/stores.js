/**
 * Per-store configuration.
 *
 * Each store exposes a config object the generic scraping engine consumes.
 * Selectors are intentionally configurable — Azerbaijani IT shops use a mix
 * of OpenCart / WooCommerce / custom themes, so when a site changes its markup
 * you only edit the selectors here, never the engine.
 *
 * Engine behaviour per store:
 *   - `categoryListUrl`     : page that lists all categories (sitemap-like).
 *   - `selectors`           : CSS selectors used by the generic parser.
 *   - `pagination`          : how to walk pages (querystring `?page=N` or "load more").
 *   - `lazyLoad`            : scroll to bottom to trigger lazy images / infinite scroll.
 *
 * `enabled: false` simply skips a store in a full run.
 */

/** @typedef {import('../src/scrapers/BaseScraper.js').StoreConfig} StoreConfig */

/** @type {Record<string, StoreConfig>} */
export const STORES = {
  // Tuned against the live site (WooCommerce + custom theme).
  // Categories live under /mehsul-kateqoriyasi/, products under /product/.
  // Pagination is WooCommerce ?paged=N. Price/brand/sku come reliably from the
  // JSON-LD Product block; the .final-price / .sale-price classes are the
  // visible new / old prices.
  raptor: {
    slug: 'raptor',
    httpOnly: true,
    name: 'Raptor',
    baseUrl: 'https://raptor.az',
    enabled: true,
    pagination: { type: 'query', param: 'paged', maxPages: 200 },
    lazyLoad: true,
    productUrlPattern: '/product/',
    selectors: {
      categoryLink: 'a[href*="/mehsul-kateqoriyasi/"]',
      productCard: 'li.product, .products .product, .product',
      productLink: 'a[href*="/product/"]',
      name: 'h1, .product_title',
      price: '.final-price, .price-new',
      oldPrice: '.sale-price, .price-old, del',
      image: '.woocommerce-product-gallery__image img, .product-image img, figure img',
      sku: '.sku, [itemprop="sku"]',
      brand: '.brand, [itemprop="brand"]',
      stock: '.out-of-stock-message, .stock.out-of-stock, .stock, .availability',
      description: '.product-excerpt',
      // raptor publishes specs as a pipe-separated excerpt, not a table.
      specRow: 'table.shop_attributes tr, .woocommerce-product-attributes tr',
      specKey: 'th, td:first-child',
      specValue: 'td:last-child, td',
      nextPage: 'a.next.page-numbers, .woocommerce-pagination a.next',
    },
  },

  // Custom AZ platform. Products are root-level *.html pages; the dedicated
  // product sitemap (sitemap-posts.xml) enumerates the whole catalogue
  // (~11k items). Price comes from the JSON-LD Product block; specs are a
  // 20+ row table.
  icomp: {
    slug: 'icomp',
    httpOnly: true,
    skipCategoryCrawl: true,
    name: 'iComp',
    baseUrl: 'https://icomp.az',
    enabled: true,
    useSitemap: true,
    sitemapUrls: ['https://icomp.az/sitemap-posts.xml'],
    requireProduct: true,
    excludePattern: '/kateqoriya/|/brand|/muellif|feedback|hesabim|zemanet|/blog|elaqe|/page',
    pagination: { type: 'query', param: 'page', maxPages: 200 },
    lazyLoad: true,
    selectors: {
      categoryLink: 'a[href*="/kateqoriya/"]',
      productCard: '.product-item, .product-card, .product, .col-product',
      productLink: 'a',
      name: 'h1, .product-title, .product-name',
      price: '.price-value, .son-qiymet, .price-new, .current-price',
      oldPrice: '.old-price-value, .kohne-qiymet, .price-old, del',
      image: '.product-image img, .swiper-slide img, img',
      sku: '.sku, [itemprop="sku"]',
      brand: '.brand, [itemprop="brand"]',
      stock: '.stock-on, .stock-off, .stock, .availability',
      specRow: 'table tr, .specification tr, .xususiyyet tr, .char tr',
      specKey: 'td:first-child, th',
      specValue: 'td:last-child',
      nextPage: 'a.next, .pagination a[rel="next"]',
    },
  },

  // Dedicated product sitemap with clean /product/ URLs (~4.9k items).
  // The Azerbaijani (non-/ru/) URLs only.
  deltastore: {
    slug: 'deltastore',
    skipCategoryCrawl: true,
    name: 'DeltaStore',
    baseUrl: 'https://deltastore.az',
    enabled: true,
    useSitemap: true,
    sitemapUrls: ['https://deltastore.az/sitemap-product.xml'],
    productUrlPattern: '/product/',
    excludePattern: '/ru/',
    requireProduct: true,
    waitUntil: 'networkidle',
    waitFor: 1200,
    pagination: { type: 'query', param: 'page', maxPages: 200 },
    lazyLoad: true,
    selectors: {
      categoryLink: 'a[href*="deltastore.az/"]',
      productCard: '.product-item, .product-card, .product',
      productLink: 'a',
      name: 'h1, .product-title, .product-name',
      price: '.product-price .new, .price-new, .current-price, [class*="text-2xl"], [class*="text-3xl"], .price, .son-qiymet',
      oldPrice: '.product-price .old, .price-old, del, .line-through, .kohne-qiymet',
      image: '.product-image img, .product-gallery img, img',
      sku: '.sku, [itemprop="sku"]',
      brand: '.brand, [itemprop="brand"]',
      stock: '.stock-on, .stock-off, .stock, .availability',
      specRow: '.specification tr, table tr, .char tr, .xususiyyet tr',
      specKey: 'td:first-child, th',
      specValue: 'td:last-child',
      nextPage: 'a.next, .pagination a[rel="next"]',
    },
  },

  // Same custom AZ platform as iComp. Products are root *.html pages;
  // sitemap-posts.xml enumerates the catalogue (~9.3k). Price from JSON-LD.
  compstore: {
    slug: 'compstore',
    httpOnly: true,
    skipCategoryCrawl: true,
    name: 'CompStore',
    baseUrl: 'https://compstore.az',
    enabled: true,
    useSitemap: true,
    sitemapUrls: ['https://compstore.az/sitemap-posts.xml'],
    requireProduct: true,
    excludePattern: '/kateqoriya/|/brand|/muellif|hesabim|elaqe|zemanet|/blog|/page',
    pagination: { type: 'query', param: 'page', maxPages: 200 },
    lazyLoad: true,
    selectors: {
      categoryLink: 'a[href*="/kateqoriya/"]',
      productCard: '.product-item, .product-card, .product, .col-product',
      productLink: 'a',
      name: 'h1, .product-title, .product-name',
      price: '.price-value, .son-qiymet, .price-new, .current-price',
      oldPrice: '.old-price-value, .kohne-qiymet, .price-old, del',
      image: '.product-image img, .swiper-slide img, img',
      sku: '.sku, [itemprop="sku"]',
      brand: '.brand, [itemprop="brand"]',
      stock: '.stock-on, .stock-off, .stock, .availability',
      specRow: 'table tr, .specification tr, .xususiyyet tr, .char tr',
      specKey: 'td:first-child, th',
      specValue: 'td:last-child',
      nextPage: 'a.next, .pagination a[rel="next"]',
    },
  },

  // OpenCart. /sitemap.xml lists ~2150 product + category URLs (root slugs);
  // requireProduct drops the category pages. Price from .price + JSON-LD.
  hypertitan: {
    slug: 'hypertitan',
    httpOnly: true,
    skipCategoryCrawl: true,
    name: 'HyperTitan',
    baseUrl: 'https://hypertitan.az',
    enabled: true,
    useSitemap: true,
    sitemapUrls: ['https://hypertitan.az/sitemap.xml'],
    requireProduct: true,
    pagination: { type: 'query', param: 'page', maxPages: 200 },
    lazyLoad: true,
    selectors: {
      categoryLink: 'a[href*="hypertitan.az/"]',
      productCard: '.product-layout, .product-thumb, .product-item, .product',
      productLink: 'a',
      name: 'h1, .product-title',
      price: '.price-new, .price, .product-price',
      oldPrice: '.price-old, del',
      image: '.image img, .product-image img, img',
      sku: '.sku, [itemprop="sku"]',
      brand: '.brand, [itemprop="brand"]',
      stock: '.out-of-stock-message, .stock.out-of-stock, .stock, .availability',
      specRow: '#tab-specification tr, table.attribute tr, table tr',
      specKey: 'td:first-child, th',
      specValue: 'td:last-child',
      nextPage: 'a.next, .pagination a[rel="next"]',
    },
  },

  // SPA, no per-product sitemap. The flat /az/products?page=N listing
  // enumerates every product (/az/product/<id>); we crawl it with query
  // pagination. Needs networkidle for the client render.
  comprador: {
    slug: 'comprador',
    name: 'Comprador',
    baseUrl: 'https://www.comprador.az',
    enabled: true,
    useSitemap: false,
    productUrlPattern: '/product/',
    categoryUrls: ['https://www.comprador.az/az/products'],
    waitUntil: 'networkidle',
    waitFor: 1500,
    pagination: { type: 'query', param: 'page', maxPages: 500 },
    lazyLoad: true,
    selectors: {
      categoryLink: 'a[href*="/az/products/category/"]',
      productCard: '.product-item, .product-card, .product, a[href*="/product/"]',
      productLink: 'a[href*="/product/"]',
      name: 'h1, .product-title',
      price: '.text-blue-600, [class*="text-3xl"], [class*="text-4xl"], .price',
      oldPrice: '.line-through, .price-old, del',
      image: 'img',
      sku: '.sku, [itemprop="sku"]',
      brand: '.brand, [itemprop="brand"]',
      stock: '.out-of-stock-message, .stock.out-of-stock, .stock, .availability',
      specRow: 'table tr, .attribute tr, .specification tr',
      specKey: 'td:first-child, th',
      specValue: 'td:last-child',
      nextPage: 'a.next, .pagination a[rel="next"]',
    },
  },

  // React/Tailwind SPA, no XML sitemap. Products (/product/<id>) are gathered
  // by crawling the /catalog/<slug> pages. Needs networkidle so the client
  // render settles; price is in utility-class elements, old price is struck.
  techevo: {
    slug: 'techevo',
    navTimeout: 60000,
    name: 'TechEvo',
    baseUrl: 'https://techevo.az',
    enabled: true,
    useSitemap: false,
    productUrlPattern: '/product/',
    waitUntil: 'networkidle',
    waitFor: 1200,
    pagination: { type: 'query', param: 'page', maxPages: 200 },
    lazyLoad: true,
    selectors: {
      categoryLink: 'a[href*="/catalog/"]',
      productCard: '.product-card, .product-item, a[href*="/product/"]',
      productLink: 'a[href*="/product/"]',
      name: 'h1',
      price: '.text-blue-600.font-extrabold, [class*="text-4xl"]',
      oldPrice: '.line-through',
      image: 'img',
      sku: '.sku, [itemprop="sku"]',
      brand: '.brand, [itemprop="brand"]',
      stock: '.out-of-stock-message, .stock.out-of-stock, .stock, .availability',
      specRow: 'table tr, .specification tr, .attribute tr',
      specKey: 'td:first-child, th',
      specValue: 'td:last-child',
      nextPage: 'a.next, .pagination a[rel="next"]',
    },
  },

  // WooCommerce (Yoast). Products live under /shop/<slug>/ and are enumerated
  // by product-sitemap.xml / 2 / 3 (~3k items). Price from .amount + JSON-LD.
  noutbuklar: {
    slug: 'noutbuklar',
    navTimeout: 60000,
    name: 'Noutbuklar',
    baseUrl: 'https://noutbuklar.az',
    enabled: true,
    useSitemap: true,
    skipCategoryCrawl: true,
    sitemapUrls: [
      'https://noutbuklar.az/product-sitemap.xml',
      'https://noutbuklar.az/product-sitemap2.xml',
      'https://noutbuklar.az/product-sitemap3.xml',
    ],
    productUrlPattern: '/shop/',
    requireProduct: true,
    pagination: { type: 'query', param: 'paged', maxPages: 200 },
    lazyLoad: true,
    selectors: {
      categoryLink: 'a[href*="/product-category/"]',
      productCard: 'li.product, .product',
      productLink: 'a[href*="/shop/"]',
      name: 'h1, .product_title',
      price: '.summary .price ins .amount, .summary .price .amount, p.price .amount, .price .amount',
      oldPrice: '.summary .price del .amount, del .amount',
      image: '.woocommerce-product-gallery__image img, figure img',
      sku: '.sku, [itemprop="sku"]',
      brand: '.brand, [itemprop="brand"]',
      stock: '.out-of-stock-message, .stock.out-of-stock, .stock, .availability',
      specRow: '.woocommerce-product-attributes tr, table.shop_attributes tr, table tr',
      specKey: 'th, td:first-child',
      specValue: 'td:last-child',
      nextPage: 'a.next.page-numbers, .woocommerce-pagination a.next',
    },
  },

  // OpenCart. Products at index.php?route=product/product&product_id=N,
  // categories at route=product/category&path=N (with &page=N pagination).
  // Crawled via the category tree since the XML sitemap holds only account
  // pages. Price from .price-new / .price + JSON-LD.
  // OpenCart with SEO URLs. Categories are single-segment slugs (/noutbuklar);
  // products are two-segment (/noutbuklar/<slug>) — distinguished by the
  // productUrlRegex. Pagination ?page=N. Price .price-new (+ .price-old).
  notecomp: {
    slug: 'notecomp',
    httpOnly: true,
    navTimeout: 60000,
    name: 'NoteComp',
    baseUrl: 'https://notecomp.az',
    enabled: true,
    useSitemap: false,
    // two path segments, second is a long product slug
    productUrlRegex: '^/[a-z0-9-]+/[a-z0-9-]{8,}$',
    requireProduct: true,
    // Crawl only the main departments (each paginates through all its products);
    // skip the hundreds of faceted "filter" links that would slow the crawl.
    categoriesOnly: true,
    categoryUrls: [
      'https://notecomp.az/noutbuklar',
      'https://notecomp.az/komputerler',
      'https://notecomp.az/komputer-noutbuk-hisseleri',
      'https://notecomp.az/monitorlar',
      'https://notecomp.az/komputer-aksesuarlari',
      'https://notecomp.az/printerler',
      'https://notecomp.az/proyektorlar',
      'https://notecomp.az/shebeke',
      'https://notecomp.az/upsler-baki-notecomp',
    ],
    waitFor: 800,
    pagination: { type: 'query', param: 'page', maxPages: 300 },
    lazyLoad: true,
    selectors: {
      categoryLink: 'a[href]',
      productCard: '.product-layout, .product-thumb, .product-item',
      productLink: 'a[href]',
      name: 'h1, .product-title',
      price: '.price-new, .product-price .price-new, .price',
      oldPrice: '.price-old, del',
      image: '.image img, .product-image img, .thumbnail img',
      sku: '.sku, [itemprop="sku"]',
      brand: '.brand, [itemprop="brand"]',
      stock: '.out-of-stock-message, .stock.out-of-stock, .stock, .availability',
      specRow: '#tab-specification tr, .table-specification tr, table.attribute tr, table tr',
      specKey: 'td:first-child, th',
      specValue: 'td:last-child',
      nextPage: '.pagination a.next, a[rel="next"]',
    },
  },

  // OpenCart with SEO URLs (JS-rendered front). Categories are nested paths
  // ending in "/" (e.g. /noutbuklar/gaming/); products end in ".html". Crawled
  // via the category menu with ?page=N pagination. Price .price-new + JSON-LD.
  aztechshop: {
    slug: 'aztechshop',
    httpOnly: true,
    navTimeout: 60000,
    name: 'AzTechShop',
    baseUrl: 'https://aztechshop.az',
    enabled: true,
    useSitemap: false,
    productUrlPattern: '.html',
    requireProduct: true,
    waitUntil: 'networkidle', // category discovery needs the JS menu
    waitFor: 1500,
    productWaitUntil: 'domcontentloaded', // product prices are server-rendered → fast
    pagination: { type: 'query', param: 'page', maxPages: 300 },
    lazyLoad: true,
    selectors: {
      categoryLink: 'a[href$="/"]',
      productCard: '.product-layout, .product-thumb, .product-item, a[href$=".html"]',
      productLink: 'a[href$=".html"]',
      name: 'h1, .product-title',
      // The main product price is .product-page__price (matches JSON-LD).
      // .price-new is a DIFFERENT/stale block on this theme — do NOT use it.
      price: '.product-page__price',
      oldPrice: '.product-page__old-price, .old-price',
      image: '.image img, .product-image img, .thumbnail img, .swiper-slide img',
      sku: '.sku, [itemprop="sku"]',
      brand: '.brand, [itemprop="brand"]',
      stock: '.out-of-stock-message, .stock.out-of-stock, .stock, .availability',
      specRow: '#tab-specification tr, .table-specification tr, table.attribute tr, table tr',
      specKey: 'td:first-child, th',
      specValue: 'td:last-child',
      nextPage: '.pagination a.next, a[rel="next"]',
    },
  },
};

/** The reference store every other store is compared against. */
export const TECHBAR = {
  slug: 'techbar',
  name: 'Techbar',
  baseUrl: 'https://techbar.az',
  enabled: true,
  pagination: { type: 'query', param: 'page', maxPages: 200 },
  lazyLoad: true,
  selectors: {
    categoryLink: 'a[href*="/category"], .menu a, nav a',
    productCard: '.product-layout, .product-thumb, .product-item, .product',
    productLink: 'a',
    name: 'h1, .product-title, .caption a',
    price: '.price-new, .price, .product-price',
    oldPrice: '.price-old, del',
    image: '.image img, img',
    sku: '.sku, [itemprop="sku"]',
    brand: '.brand, [itemprop="brand"]',
    stock: '.out-of-stock-message, .stock.out-of-stock, .stock, .availability',
    specRow: 'table tr, .attribute tr',
    specKey: 'td:first-child, th',
    specValue: 'td:last-child',
    nextPage: 'a.next, .pagination a[rel="next"]',
  },
};

/** All competitor stores as an array (Techbar excluded). */
export const STORE_LIST = Object.values(STORES);

/** Every store including Techbar, keyed by slug. */
export const ALL_STORES = { ...STORES, techbar: TECHBAR };

export function getStore(slug) {
  if (!slug) return undefined;
  // Case-insensitive lookup so "NoteComp", "notecomp" and "NOTECOMP" all work.
  if (ALL_STORES[slug]) return ALL_STORES[slug];
  const lower = String(slug).toLowerCase();
  return ALL_STORES[lower] ||
    Object.values(ALL_STORES).find(
      (s) => s.slug.toLowerCase() === lower || s.name.toLowerCase() === lower,
    );
}
