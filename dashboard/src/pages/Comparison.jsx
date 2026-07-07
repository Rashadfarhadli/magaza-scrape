import React, { useEffect, useMemo, useState } from 'react';
import { api, fmtAzn } from '../api.js';
import { Spinner, ErrorBox, PageTitle } from '../components/ui.jsx';

export default function Comparison() {
  const [tab, setTab] = useState('matched'); // 'matched' | 'only'
  return (
    <div>
      <PageTitle title="Techbar.az müqayisəsi" desc="Yalnız stokda olan məhsullarla müqayisə">
        <a className="btn-primary" href={api.exportUrl('comparison')}>⬇ Excel</a>
      </PageTitle>

      <div className="flex gap-2 mb-5">
        <button className={tab === 'matched' ? 'btn-primary' : 'btn-ghost'} onClick={() => setTab('matched')}>
          ⚖️ Müqayisə
        </button>
        <button className={tab === 'only' ? 'btn-primary' : 'btn-ghost'} onClick={() => setTab('only')}>
          ⭐ Yalnız Techbar-da
        </button>
      </div>

      {tab === 'matched' ? <Matched /> : <TechbarOnly />}
    </div>
  );
}

// ---- Matched products (other stores also have them, in stock) ---------------
function Matched() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [q, setQ] = useState('');

  useEffect(() => { api.comparison().then(setData).catch(setError); }, []);

  const items = useMemo(() => {
    const list = data?.items || [];
    if (!q) return list;
    const n = q.toLowerCase();
    return list.filter((i) => `${i.product} ${i.brand} ${i.sku}`.toLowerCase().includes(n));
  }, [data, q]);

  if (error) return <ErrorBox error={error} />;
  if (!data) return <Spinner />;

  return (
    <div>
      <div className="card p-4 mb-5">
        <input className="input" placeholder="🔍 Məhsul axtar" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="text-xs text-slate-400 mt-2">{data.total || 0} uyğunlaşdırılmış məhsul</div>
      </div>

      <div className="space-y-4">
        {items.slice(0, 300).map((item, i) => (
          <div key={i} className="card p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                {item.techbar_url ? (
                  <a href={item.techbar_url} target="_blank" rel="noreferrer"
                     className="font-bold text-slate-800 hover:text-brand-600 hover:underline">
                    {item.product} ↗
                  </a>
                ) : (
                  <div className="font-bold text-slate-800">{item.product}</div>
                )}
                <div className="text-xs text-slate-400">{item.brand} · {item.category} · SKU {item.sku || '—'}</div>
              </div>
              <a href={item.techbar_url || '#'} target="_blank" rel="noreferrer"
                 className="text-right rounded-xl border border-slate-200 px-3 py-2 transition hover:shadow-sm hover:border-brand-300 block"
                 title="Techbar səhifəsini aç">
                <div className="text-xs text-slate-400 uppercase">Techbar qiyməti ↗</div>
                <div className="text-xl font-extrabold text-slate-800">{fmtAzn(item.techbar_price)}</div>
              </a>
            </div>

            {/* Prominent cheapest seller */}
            {item.cheapest_store && (
              <div className="mt-3 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-sm">
                <span className="text-emerald-700 font-semibold">💸 Ən ucuz: {item.cheapest_store}</span>
                <span className="text-emerald-800 font-bold"> — {fmtAzn(item.cheapest_price)}</span>
              </div>
            )}

            <div className="mt-3 grid gap-2 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3">
              {item.stores.map((s) => (
                <a key={s.name} href={s.url} target="_blank" rel="noreferrer"
                   className={`flex items-center justify-between rounded-xl border px-3 py-2 transition hover:shadow-sm ${
                     s.name === item.cheapest_store ? 'border-emerald-300 bg-emerald-50' : 'border-slate-200'
                   }`}>
                  <div>
                    <div className="font-semibold text-slate-700 text-sm flex items-center gap-1">
                      {s.name}
                      {s.name === item.cheapest_store && <span className="badge bg-emerald-200 text-emerald-800">ən ucuz</span>}
                    </div>
                    <div className="text-xs text-slate-400">uyğunluq: {s.matched_by}</div>
                  </div>
                  <div className="font-bold text-slate-800">{fmtAzn(s.price)}</div>
                </a>
              ))}
            </div>
          </div>
        ))}
        {items.length === 0 && <div className="card p-10 text-center text-slate-400">Heç nə tapılmadı</div>}
        {items.length > 300 && <div className="text-center text-xs text-slate-400">İlk 300 göstərilir — axtarışla daralt.</div>}
      </div>
    </div>
  );
}

// ---- Techbar-only products (no other store has them in stock) ---------------
function TechbarOnly() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    setData(null);
    api.techbarOnly({ q, page, pageSize: 50 }).then(setData).catch(setError);
  }, [q, page]);

  if (error) return <ErrorBox error={error} />;

  return (
    <div>
      <div className="card p-4 mb-5">
        <input className="input" placeholder="🔍 Məhsul axtar" value={q}
               onChange={(e) => { setPage(1); setQ(e.target.value); }} />
        <div className="text-xs text-slate-400 mt-2">
          Yalnız Techbar-da olan (digər mağazalarda stokda olmayan) məhsullar · {data?.total ?? '…'}
        </div>
      </div>

      {!data ? <Spinner /> : (
        <div className="card overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 text-slate-500 text-left text-xs uppercase">
                <th className="px-4 py-3 font-semibold">Məhsul</th>
                <th className="px-4 py-3 font-semibold">Kateqoriya</th>
                <th className="px-4 py-3 font-semibold text-right">Qiymət</th>
                <th className="px-4 py-3 font-semibold text-right">Keçid</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.items.map((p, i) => (
                <tr key={i} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <a href={p.techbar_url} target="_blank" rel="noreferrer"
                       className="font-semibold text-slate-800 hover:text-brand-600 hover:underline">
                      {p.product}
                    </a>
                    <div className="text-xs text-slate-400">{p.brand} · SKU {p.sku || '—'}</div>
                  </td>
                  <td className="px-4 py-3 text-slate-500">{p.category || '—'}</td>
                  <td className="px-4 py-3 text-right font-semibold text-slate-800">{fmtAzn(p.techbar_price)}</td>
                  <td className="px-4 py-3 text-right">
                    <a href={p.techbar_url} target="_blank" rel="noreferrer" className="text-brand-600 hover:underline">Aç ↗</a>
                  </td>
                </tr>
              ))}
              {data.items.length === 0 && (
                <tr><td colSpan="4" className="px-4 py-10 text-center text-slate-400">Heç nə tapılmadı</td></tr>
              )}
            </tbody>
          </table>
          {data.pages > 1 && (
            <div className="flex items-center justify-between px-4 py-3 border-t border-slate-100">
              <button className="btn-ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Əvvəlki</button>
              <span className="text-sm text-slate-500">Səhifə {data.page} / {data.pages}</span>
              <button className="btn-ghost" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Növbəti →</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
