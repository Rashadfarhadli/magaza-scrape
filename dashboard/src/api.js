// Thin fetch wrapper around the Express API. Relative URLs work in both the
// Vite dev server (proxied) and production (served by Express).

async function request(path, options = {}) {
  const res = await fetch(`/api${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Request failed: ${res.status}`);
  }
  return res.json();
}

export const api = {
  overview: () => request('/overview'),
  stores: () => request('/stores'),
  filters: () => request('/filters'),
  products: (params = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== '' && v != null),
    ).toString();
    return request(`/products?${qs}`);
  },
  comparison: () => request('/comparison'),
  statistics: (kind) => request(`/statistics/${kind}`),
  scrapeStats: () => request('/statistics/scrape'),
  priceAnalysis: () => request('/price-analysis'),
  export: () => request('/export', { method: 'POST' }),
  runStatus: () => request('/run/status'),
  run: (scrape = false) => request(`/run?scrape=${scrape}`, { method: 'POST' }),
  exportUrl: (file) => `/api/export/${file}`,
};

export const fmtAzn = (n) =>
  n == null || Number.isNaN(Number(n))
    ? '—'
    : `${Number(n).toLocaleString('az-AZ')} ₼`;

export const fmtPct = (n) =>
  n == null || Number.isNaN(Number(n)) ? '—' : `${n > 0 ? '+' : ''}${n}%`;
