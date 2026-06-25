import React, { useEffect, useMemo, useState } from 'react';
import { api, fmtAzn } from '../api.js';
import { Spinner, ErrorBox, PageTitle, PercentBadge } from '../components/ui.jsx';

export default function Comparison() {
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
      <PageTitle title="Techbar.az müqayisəsi" desc={`${data.items?.length || 0} məhsul · ${data.formula || ''}`}>
        <a className="btn-primary" href={api.exportUrl('comparison')}>⬇ Excel</a>
      </PageTitle>

      <div className="card p-4 mb-5">
        <input className="input" placeholder="🔍 Məhsul axtar" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      <div className="space-y-4">
        {items.map((item, i) => (
          <div key={i} className="card p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="font-bold text-slate-800">{item.product}</div>
                <div className="text-xs text-slate-400">{item.brand} · {item.category} · SKU {item.sku || '—'}</div>
              </div>
              <div className="text-right">
                <div className="text-xs text-slate-400 uppercase">Techbar qiyməti</div>
                <div className="text-xl font-extrabold text-slate-800">{fmtAzn(item.techbar_price)}</div>
              </div>
            </div>

            <div className="mt-4 grid gap-2 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3">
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
                  <div className="text-right">
                    <div className="font-bold text-slate-800">{fmtAzn(s.price)}</div>
                    <PercentBadge value={s.difference_percent} />
                  </div>
                </a>
              ))}
            </div>
          </div>
        ))}
        {items.length === 0 && <div className="card p-10 text-center text-slate-400">Heç nə tapılmadı</div>}
      </div>
    </div>
  );
}
