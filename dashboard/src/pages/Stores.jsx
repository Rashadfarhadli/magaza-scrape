import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Spinner, ErrorBox, PageTitle } from '../components/ui.jsx';
import ScrapeControl from '../components/ScrapeControl.jsx';
import ScheduleControl from '../components/ScheduleControl.jsx';

const STORE_COLORS = ['bg-brand-600', 'bg-emerald-600', 'bg-amber-500', 'bg-violet-600', 'bg-rose-600', 'bg-cyan-600', 'bg-slate-700', 'bg-indigo-600'];

export default function Stores() {
  const [stores, setStores] = useState(null);
  const [scrape, setScrape] = useState({});
  const [error, setError] = useState(null);

  const load = () => {
    api.stores().then(setStores).catch(setError);
    api.scrapeStats().then((d) => setScrape(d.stores || {})).catch(() => {});
  };

  useEffect(() => { load(); }, []);

  if (error) return <ErrorBox error={error} />;
  if (!stores) return <Spinner />;

  return (
    <div>
      <PageTitle title="Mağazalar" desc={`${stores.length} mağaza · məhsul, kateqoriya, scrape əhatəsi və doğrulama`} />
      <ScrapeControl onDone={load} />
      <ScheduleControl />
      <div className="grid gap-4 grid-cols-1 md:grid-cols-2 xl:grid-cols-3">
        {stores.map((s, i) => {
          const cats = Object.entries(s.categories || {}).sort((a, b) => b[1] - a[1]);
          return (
            <div key={s.slug} className="card p-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className={`h-10 w-10 rounded-xl text-white grid place-items-center font-bold ${STORE_COLORS[i % STORE_COLORS.length]}`}>
                    {s.name.slice(0, 1)}
                  </div>
                  <div>
                    <div className="font-bold text-slate-800">{s.name}</div>
                    <div className="text-xs text-slate-400">{s.last_scraped || '—'}</div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-2xl font-extrabold text-slate-800">{s.total_products}</div>
                  <div className="text-[11px] text-slate-400 uppercase">məhsul</div>
                </div>
              </div>

              <div className="mt-4 flex items-center gap-4 text-sm text-slate-600">
                <span>🗂️ {s.category_count} kateqoriya</span>
              </div>

              {scrape[s.name] && <ScrapeBadge stats={scrape[s.name]} />}

              <div className="mt-3 space-y-1.5">
                {cats.slice(0, 6).map(([name, count]) => {
                  const pct = s.total_products ? Math.round((count / s.total_products) * 100) : 0;
                  return (
                    <div key={name}>
                      <div className="flex justify-between text-xs text-slate-500">
                        <span>{name}</span>
                        <span>{count}</span>
                      </div>
                      <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div className={`h-full ${STORE_COLORS[i % STORE_COLORS.length]}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Scrape coverage + verification. The percentage is the FETCH success rate
// (how many product URLs were checked without failure) — NOT saved/found,
// because we intentionally save only in-stock products, so saved is naturally
// lower than the total number of URLs.
function ScrapeBadge({ stats }) {
  const found = stats.products_found || stats.products_saved || 0;
  const missing = stats.missing_products || 0;
  const pct = found ? Math.round(((found - missing) / found) * 100) : 100;
  const colors = {
    success: 'bg-emerald-100 text-emerald-700',
    partial: 'bg-amber-100 text-amber-700',
    incomplete: 'bg-red-100 text-red-700',
  };
  return (
    <div className="mt-3 rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs">
      <div className="flex items-center justify-between mb-1.5">
        <span className="font-semibold text-slate-600">Scrape əhatəsi</span>
        <span className={`badge ${colors[stats.scrape_status] || 'bg-slate-200 text-slate-600'}`}>
          {stats.scrape_status} · {pct}%
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2 text-slate-500">
        <div><div className="text-slate-800 font-bold">{found}</div>yoxlanıldı</div>
        <div><div className="text-slate-800 font-bold">{stats.products_saved}</div>stokda</div>
        <div><div className="text-slate-800 font-bold">{stats.missing_products}</div>çatışmır</div>
      </div>
      <div className="mt-1 text-[11px] text-slate-400">Yalnız stokda olan məhsullar saxlanılır.</div>
    </div>
  );
}
