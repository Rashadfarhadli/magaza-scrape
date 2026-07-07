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
  techbarOnly: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return request(`/comparison/techbar-only?${qs}`);
  },
  statistics: (kind) => request(`/statistics/${kind}`),
  scrapeStats: () => request('/statistics/scrape'),
  getSchedule: () => request('/schedule'),
  setSchedule: (body) => request('/schedule', { method: 'POST', body: JSON.stringify(body) }),
  runScheduleNow: () => request('/schedule/run-now', { method: 'POST' }),
  stopScrape: () => request('/schedule/stop', { method: 'POST' }),
  priceAnalysis: () => request('/price-analysis'),
  export: () => request('/export', { method: 'POST' }),
  rebuild: () => request('/rebuild', { method: 'POST' }),
  runStatus: () => request('/run/status'),
  run: (scrape = false) => request(`/run?scrape=${scrape}`, { method: 'POST' }),
  exportUrl: (file) => `/api/export/${file}`,

  // On-demand per-store scrape
  scrapeStores: () => request('/scrape/stores'),
  scrapeStatus: () => request('/scrape/status'),
  startScrape: (slug) => request(`/scrape/${slug}`, { method: 'POST' }),
};

export const fmtAzn = (n) =>
  n == null || Number.isNaN(Number(n))
    ? '—'
    : `${Number(n).toLocaleString('az-AZ')} ₼`;

export const fmtPct = (n) =>
  n == null || Number.isNaN(Number(n)) ? '—' : `${n > 0 ? '+' : ''}${n}%`;
