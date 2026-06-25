# Mağaza Scrape — AZ İT mağazaları qiymət müqayisə sistemi

Azərbaycan İT mağazalarının məhsullarını scrape edən, JSON-da saxlayan, kateqoriyalara ayıran və **Techbar.az** ilə qiymət müqayisəsi edən tam sistem. Heç bir SQL / MongoDB yoxdur — bütün məlumat lokal JSON fayllarındadır.

## Mündəricat

- **Backend** (Node.js + Express + Playwright + Cheerio): scraping, matching, müqayisə, statistika, Excel ixrac, cron.
- **Dashboard** (React + Tailwind + Chart.js): responsiv (desktop / tablet / mobile).

## Scrape edilən saytlar

`raptor.az`, `icomp.az`, `deltastore.az`, `compstore.az`, `hypertitan.az`, `comprador.az`, `techevo.az` — müqayisə bazası: **`techbar.az`**.

Hər saytın konfiqurasiyası (URL, selektorlar, pagination, sitemap) [`config/stores.js`](config/stores.js) faylındadır. Sayt markupu dəyişəndə yalnız oradakı selektorları redaktə etmək kifayətdir — mühərrik koduna toxunmaq lazım deyil.

### Tam məhsul toplama (100% əhatə)

Scraper **yalnız ilk səhifə ilə kifayətlənmir** — hər mağazanın bütün kataloqunu toplayır:

1. **XML sitemap** kəşfi — `/sitemap.xml`, `/sitemap-product.xml`, `/sitemap-posts.xml` və s. rekursiv oxunur (alt-sitemap-lər daxil). Bu, kataloqun tam siyahısını verir (məs. raptor 524, deltastore 4867, compstore 9318, icomp ~10948, hypertitan 2149 məhsul).
2. **Tam pagination** — `?page=N`, `?paged=N`, `/page/N/`, "Next" düyməsi, **infinite scroll**, **lazy load**, **AJAX "load more"** və JS ilə render olunan siyahılar avtomatik aşkar edilir; son səhifəyə qədər gəzilir.
3. **Union + dedup** — sitemap və kateqoriya-crawl nəticələri birləşdirilir ki, heç nə itməsin.
4. **Doğrulama** — toplanan say gözlənilən (sitemap / "N nəticə") sayla müqayisə edilir; uğursuz səhifələr **yenidən cəhd** olunur.
5. **Statistika** — hər mağaza üçün `data/<store>/scrape_stats.json`:

```json
{
  "store": "Raptor",
  "categories_found": 38,
  "pages_scanned": 38,
  "products_found": 525,
  "products_saved": 525,
  "missing_products": 0,
  "scrape_status": "success"
}
```

`scrape_status`: `success` (missing 0) · `partial` (<2% çatışmır) · `incomplete`.

### Platforma qeydləri (real strukturlar)

| Mağaza | Platforma | Məhsul mənbəyi |
|--------|-----------|----------------|
| raptor | WooCommerce | `sitemap-posts.xml`, qiymət `.final-price` + JSON-LD |
| icomp | custom (.html) | `sitemap-posts.xml`, qiymət JSON-LD, specs cədvəl |
| deltastore | custom | `sitemap-product.xml` (`/product/`) |
| compstore | custom (.html) | `sitemap-posts.xml`, qiymət JSON-LD |
| hypertitan | OpenCart | `sitemap.xml`, qiymət `.price` + JSON-LD |
| comprador | custom | kateqoriya-crawl (`/products/category/N`) |
| techevo | custom | kateqoriya-crawl |

## Quraşdırma

```bash
npm install                       # backend asılılıqları
npx playwright install chromium   # canlı scraping üçün brauzer
cd dashboard && npm install && npm run build && cd ..
```

## İşə salma

```bash
# 1) Nümunə (seed) data — canlı scrape gözləmədən bütün sistemi doldurur
npm run seed

# 2) Serveri başlat (dashboard + API)  ->  http://localhost:4000
npm start
```

### Canlı scraping

```bash
npm run scrape                    # bütün saytlar + Techbar
npm run scrape -- --store raptor  # tək mağaza
npm run pipeline                  # scrape -> compare -> stats -> excel
npm run pipeline -- --no-scrape   # diskdəki data ilə yenidən hesabla
```

Məhdudlaşdırıcı env dəyişənləri (test üçün faydalı):
`MAX_CATEGORIES`, `MAX_PRODUCTS_PER_CAT`, `SCRAPE_CONCURRENCY`, `NAV_TIMEOUT`, `REQUEST_DELAY`.

### Cron (gündəlik avtomatik)

```bash
npm run cron            # hər gün 03:00 (Asia/Baku) tam pipeline
npm run cron -- --now   # dərhal bir dəfə işlət
CRON_SCHEDULE="0 */6 * * *" npm run cron   # cədvəli dəyiş
```

Hər işləmədə köhnə JSON silinmir — `data/history/<mağaza>/<tarix>/` altında tam snapshot saxlanılır.

## Data strukturu

```
data/
  <mağaza>/products.json | categories.json | prices.json
  comparison/techbar_comparison.json
  statistics/store_statistics.json | category_statistics.json | price_statistics.json
  history/<mağaza>/<ISO-tarix>/...      # tarixçə (silinmir)
  exports/products.xlsx | comparison.xlsx | statistics.xlsx
```

### Məhsul formatı

Hər məhsul `name, brand, model, sku, category, subcategory, url, images[], price, old_price, discount, currency, stock, store, scraped_date` və **bütün** texniki xüsusiyyətləri `specifications{}` (dinamik, heç biri itirilmir).

## Məhsul matching

Eyni məhsul fərqli adlarla (`ASUS TUF FA507` ≈ `ASUS Gaming Laptop FA507`) prioritetlə uyğunlaşdırılır:
**1) SKU → 2) Model kodu → 3) Brend + ad oxşarlığı → 4) Texniki xüsusiyyətlər.**
Bax: [`src/matching/matcher.js`](src/matching/matcher.js).

## Techbar müqayisəsi

Faiz düsturu (mağaza ucuzdursa **mənfi**, bahadırsa **müsbət**):

```
((store_price - techbar_price) / techbar_price) * 100
```

> Qeyd: tapşırıqdakı yazılı düstur `(techbar - store)` idi, lakin onun öz nümunəsi (Raptor 2000 vs Techbar 2200 → **-9%**) və "ucuzdursa -10%, bahadırsa +10%" qaydası `(store - techbar)` tələb edir. Nümunəyə uyğun gəldik.

## Excel ixracı

Dashboard düymələrindən və ya CLI ilə (`npm run export`). Sütunlar:
`Məhsul, Brend, Model, SKU, Mağaza, Kateqoriya, Qiymət, Techbar qiyməti, Fərq, Faiz`.

## Dashboard bölmələri

- **Ümumi baxış** — toplam məhsul, mağaza sayı, kateqoriya, ən ucuz mağaza, ən çox məhsul; Excel ixrac.
- **Mağazalar** — hər mağaza: məhsul/kateqoriya sayı, son scrape tarixi, kateqoriya bölgüsü.
- **Məhsullar** — filtr (mağaza / kateqoriya / brend / qiymət / axtarış), Techbar müqayisə sütunları, məhsul detalı (specs).
- **Techbar müqayisə** — hər məhsul üçün mağazalar arası qiymət və faiz.
- **Qiymət analizi** — qrafiklər: Techbar ilə fərq, mağaza/kateqoriya qiymət analizi, ən ucuz məhsullar.

## API (qısa)

`GET /api/overview · /api/stores · /api/products · /api/filters · /api/comparison · /api/statistics/:kind · /api/price-analysis`
`POST /api/export · /api/run?scrape=true|false · /api/rebuild` · `GET /api/export/:file`

## Texnologiyalar

Node.js, Express, Playwright, Cheerio, ExcelJS, node-cron · React, Tailwind CSS, Chart.js, Vite.

## Dev rejimi (frontend hot-reload)

```bash
npm start                       # terminal 1: API :4000
cd dashboard && npm run dev     # terminal 2: Vite :5173 (/api proxy -> :4000)
```
