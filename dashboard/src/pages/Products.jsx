import React, { useEffect, useMemo, useState } from 'react';
import { api, fmtAzn } from '../api.js';
import { Spinner, ErrorBox, PageTitle, PercentBadge } from '../components/ui.jsx';

function useDebounced(value, delay = 350) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return v;
}

export default function Products() {
  const [filters, setFilters] = useState(null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [detail, setDetail] = useState(null);

  const [f, setF] = useState({ store: '', category: '', brand: '', q: '', minPrice: '', maxPrice: '', page: 1, pageSize: 25 });
  const q = useDebounced(f.q);

  useEffect(() => { api.filters().then(setFilters).catch(setError); }, []);

  useEffect(() => {
    setLoading(true);
    api.products({ ...f, q })
      .then((d) => { setData(d); setError(null); })
      .catch(setError)
      .finally(() => setLoading(false));
  }, [f.store, f.category, f.brand, q, f.minPrice, f.maxPrice, f.page, f.pageSize]);

  const set = (key, value) => setF((prev) => ({ ...prev, [key]: value, page: key === 'page' ? value : 1 }));
  const reset = () => setF({ store: '', category: '', brand: '', q: '', minPrice: '', maxPrice: '', page: 1, pageSize: 25 });

  const pageInfo = useMemo(() => {
    if (!data) return '';
    const start = (data.page - 1) * data.pageSize + 1;
    const end = Math.min(data.total, data.page * data.pageSize);
    return `${start}–${end} / ${data.total}`;
  }, [data]);

  if (error) return <ErrorBox error={error} />;

  return (
    <div>
      <PageTitle title="Məhsullar" desc="Filtrlə və Techbar.az ilə müqayisə et" />

      {/* Filters */}
      <div className="card p-4 mb-5 grid gap-3 grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
        <input className="input col-span-2 md:col-span-3 xl:col-span-2" placeholder="🔍 Axtar (ad, brend, model, SKU)"
          value={f.q} onChange={(e) => set('q', e.target.value)} />
        <select className="input" value={f.store} onChange={(e) => set('store', e.target.value)}>
          <option value="">Bütün mağazalar</option>
          {filters?.stores.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select className="input" value={f.category} onChange={(e) => set('category', e.target.value)}>
          <option value="">Bütün kateqoriyalar</option>
          {filters?.categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select className="input" value={f.brand} onChange={(e) => set('brand', e.target.value)}>
          <option value="">Bütün brendlər</option>
          {filters?.brands.map((b) => <option key={b} value={b}>{b}</option>)}
        </select>
        <div className="flex gap-2">
          <input className="input" type="number" placeholder="Min ₼" value={f.minPrice} onChange={(e) => set('minPrice', e.target.value)} />
          <input className="input" type="number" placeholder="Max ₼" value={f.maxPrice} onChange={(e) => set('maxPrice', e.target.value)} />
        </div>
        <div className="col-span-2 md:col-span-3 xl:col-span-6 flex items-center justify-between">
          <span className="text-sm text-slate-500">{data ? pageInfo : ''}</span>
          <div className="flex gap-2">
            <button className="btn-ghost" onClick={reset}>Sıfırla</button>
            <a className="btn-primary" href={api.exportUrl('products')}>⬇ Excel</a>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 text-slate-500 text-left text-xs uppercase tracking-wide">
                <th className="px-4 py-3 font-semibold">Məhsul</th>
                <th className="px-4 py-3 font-semibold">Mağaza</th>
                <th className="px-4 py-3 font-semibold text-right">Qiymət</th>
                <th className="px-4 py-3 font-semibold text-right">Techbar</th>
                <th className="px-4 py-3 font-semibold text-right">Fərq</th>
                <th className="px-4 py-3 font-semibold text-right">Faiz</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && (
                <tr><td colSpan="6"><Spinner /></td></tr>
              )}
              {!loading && data?.items.length === 0 && (
                <tr><td colSpan="6" className="px-4 py-10 text-center text-slate-400">Heç nə tapılmadı</td></tr>
              )}
              {!loading && data?.items.map((p, i) => (
                <tr key={i} className="hover:bg-slate-50 cursor-pointer" onClick={() => setDetail(p)}>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-800 line-clamp-1">{p.name}</div>
                    <div className="text-xs text-slate-400">{p.brand} · {p.category}{p.stock ? ` · ${p.stock}` : ''}</div>
                  </td>
                  <td className="px-4 py-3"><span className="badge bg-slate-100 text-slate-600">{p.store}</span></td>
                  <td className="px-4 py-3 text-right font-semibold text-slate-800">{fmtAzn(p.price)}</td>
                  <td className="px-4 py-3 text-right text-slate-500">{fmtAzn(p.techbar_price)}</td>
                  <td className="px-4 py-3 text-right text-slate-500">{p.difference != null ? fmtAzn(p.difference) : '—'}</td>
                  <td className="px-4 py-3 text-right"><PercentBadge value={p.difference_percent} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {data && data.pages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-slate-100">
            <button className="btn-ghost" disabled={f.page <= 1} onClick={() => set('page', f.page - 1)}>← Əvvəlki</button>
            <span className="text-sm text-slate-500">Səhifə {data.page} / {data.pages}</span>
            <button className="btn-ghost" disabled={f.page >= data.pages} onClick={() => set('page', f.page + 1)}>Növbəti →</button>
          </div>
        )}
      </div>

      {/* Detail drawer */}
      {detail && <DetailDrawer product={detail} onClose={() => setDetail(null)} />}
    </div>
  );
}

function DetailDrawer({ product, onClose }) {
  const specs = Object.entries(product.specifications || {});
  return (
    <div className="fixed inset-0 z-50 flex">
      <div className="flex-1 bg-slate-900/40" onClick={onClose} />
      <div className="w-full max-w-md bg-white h-full overflow-y-auto shadow-xl p-6">
        <div className="flex items-start justify-between gap-4">
          <h2 className="text-lg font-bold text-slate-800">{product.name}</h2>
          <button className="btn-ghost px-3 py-1" onClick={onClose}>✕</button>
        </div>
        {product.images?.[0] && (
          <img src={product.images[0]} alt={product.name} className="mt-4 rounded-xl w-full object-contain bg-slate-50 max-h-56" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
        )}
        <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <Info label="Mağaza" value={product.store} />
          <Info label="Brend" value={product.brand} />
          <Info label="Model" value={product.model} />
          <Info label="SKU" value={product.sku} />
          <Info label="Kateqoriya" value={product.category} />
          <Info label="Stok" value={product.stock} />
          <Info label="Qiymət" value={fmtAzn(product.price)} />
          <Info label="Techbar" value={fmtAzn(product.techbar_price)} />
        </div>

        {specs.length > 0 && (
          <div className="mt-6">
            <h3 className="font-bold text-slate-700 mb-2">Texniki xüsusiyyətlər</h3>
            <div className="rounded-xl border border-slate-200 overflow-hidden">
              {specs.map(([k, v], i) => (
                <div key={k} className={`flex justify-between gap-4 px-3 py-2 text-sm ${i % 2 ? 'bg-slate-50' : ''}`}>
                  <span className="text-slate-500">{k}</span>
                  <span className="font-medium text-slate-800 text-right">{v}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {product.url && (
          <a className="btn-primary w-full mt-6" href={product.url} target="_blank" rel="noreferrer">Mağazada aç ↗</a>
        )}
      </div>
    </div>
  );
}

function Info({ label, value }) {
  return (
    <div>
      <div className="text-xs text-slate-400">{label}</div>
      <div className="font-medium text-slate-800 break-words">{value || '—'}</div>
    </div>
  );
}
