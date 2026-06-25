/**
 * Normalization helpers shared by scrapers, the matcher and statistics.
 * Pure functions — no I/O — so they're trivially testable.
 */

/** Known brand vocabulary used to extract a brand from a free-text name. */
export const KNOWN_BRANDS = [
  'ASUS', 'Acer', 'Apple', 'MSI', 'Lenovo', 'HP', 'Dell', 'Huawei', 'Honor',
  'Samsung', 'Xiaomi', 'Gigabyte', 'AMD', 'Intel', 'NVIDIA', 'Corsair',
  'Kingston', 'Crucial', 'Seagate', 'Western Digital', 'WD', 'Logitech',
  'Razer', 'SteelSeries', 'HyperX', 'Cooler Master', 'NZXT', 'Thermaltake',
  'be quiet!', 'ASRock', 'EVGA', 'Zotac', 'Palit', 'Sapphire', 'PowerColor',
  'TP-Link', 'Mikrotik', 'Ubiquiti', 'Canon', 'Epson', 'Brother', 'LG',
  'Sony', 'JBL', 'Microsoft', 'Toshiba', 'ADATA', 'Patriot', 'G.Skill',
  'Deepcool', 'Lexar', 'Sandisk', 'Transcend', 'Philips', 'BenQ', 'AOC',
];

/** Words removed when building a comparison "signature" of a product name. */
const STOPWORDS = new Set([
  'gaming', 'laptop', 'notebook', 'pc', 'computer', 'desktop', 'series',
  'edition', 'new', 'original', 'orijinal', 'noutbuk', 'kompüter', 'with',
  'and', 'the', 'for', 'inch', 'wifi', 'bluetooth',
]);

/** Lowercase, strip diacritics, collapse whitespace. */
export function clean(str) {
  if (str == null) return '';
  return String(str)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parse a messy price string ("2.200,00 AZN", "1 999 ₼", "2200.50") into a
 * number. Returns null when nothing numeric is present.
 */
export function parsePrice(input) {
  if (input == null) return null;
  if (typeof input === 'number') return Number.isFinite(input) ? input : null;
  let s = String(input).replace(/[^\d.,]/g, '').trim();
  if (!s) return null;

  const hasComma = s.includes(',');
  const hasDot = s.includes('.');
  if (hasComma && hasDot) {
    // The last separator is the decimal one.
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (hasComma) {
    // Comma is decimal only if it has 1-2 trailing digits, else thousands sep.
    s = /,\d{1,2}$/.test(s) ? s.replace(',', '.') : s.replace(/,/g, '');
  }
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

/** Pull the first known brand out of a product name. */
export function extractBrand(name) {
  const c = clean(name).toLowerCase();
  for (const brand of KNOWN_BRANDS) {
    const b = brand.toLowerCase();
    if (c.includes(b)) return brand;
  }
  return '';
}

/**
 * Heuristic model-code extraction: tokens with both letters and digits
 * (e.g. "FA507", "RTX4060", "G15") are very likely model/part numbers.
 */
// Pure measurement tokens (16gb, 1tb, 144hz, 650w, 27, 15.6) are NOT models.
const UNIT_TOKEN = /^\d+(?:\.\d+)?(gb|tb|mb|tb|w|hz|mm|cm|mhz|ghz|mah|wh|k|v|a|nm|p|inch|")?$/i;

export function extractModel(name) {
  const tokens = clean(name).split(/[\s/,()]+/);
  const candidates = tokens.filter(
    (t) =>
      /[a-z]/i.test(t) &&
      /\d/.test(t) &&
      t.length >= 4 &&
      !UNIT_TOKEN.test(t) &&
      !/^(ddr\d|usb|pcie|nvme|rgb|wifi)$/i.test(t),
  );
  // Prefer the longest alnum token — usually the most specific model code.
  candidates.sort((a, b) => b.length - a.length);
  return candidates[0] || '';
}

/**
 * Build a normalized signature used for fuzzy product matching:
 * lowercase, brand-agnostic, stopwords removed, sorted unique tokens.
 */
export function signature(name) {
  const tokens = clean(name)
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t && !STOPWORDS.has(t));
  return [...new Set(tokens)].sort().join(' ');
}

/** Tokens for Jaccard similarity. */
export function tokenSet(name) {
  return new Set(
    clean(name)
      .toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t && !STOPWORDS.has(t)),
  );
}

/** Jaccard similarity of two names, 0..1. */
export function similarity(a, b) {
  const A = tokenSet(a);
  const B = tokenSet(b);
  if (A.size === 0 || B.size === 0) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

/** Round to a fixed number of decimals, returning a Number. */
export function round(n, decimals = 2) {
  if (n == null || !Number.isFinite(n)) return null;
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}

/** Today's ISO date (YYYY-MM-DD). */
export function today() {
  return new Date().toISOString().slice(0, 10);
}
