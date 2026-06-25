import React, { useEffect, useState } from 'react';
import { api, fmtAzn } from '../api.js';
import { Spinner, ErrorBox, StatCard, PageTitle } from '../components/ui.jsx';

export default function Overview() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState('');

  const load = () =>
    api.overview().then(setData).catch(setError);

  // Load once, then poll every 15s so the numbers update automatically while a
  // scrape runs in the background — no manual page reload needed.
  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, []);

  async function rebuild() {
    setBusy('rebuild');
    try {
      await api.run(false); // recompute comparison+stats+export from data on disk
      // poll status briefly
      let tries = 0;
      while (tries++ < 30) {
        const s = await api.runStatus();
        if (!s.running) break;
        await new Promise((r) => setTimeout(r, 800));
      }
      await load();
    } catch (e) { setError(e); } finally { setBusy(''); }
  }

  async function makeExcel() {
    setBusy('excel');
    try { await api.export(); } catch (e) { setError(e); } finally { setBusy(''); }
  }

  if (error) return <ErrorBox error={error} />;
  if (!data) return <Spinner />;

  return (
    <div>
      <PageTitle title="Ümumi baxış" desc={`Son yenilənmə: ${data.last_updated || '—'}`}>
        <div className="flex gap-2">
          <button className="btn-ghost" onClick={rebuild} disabled={!!busy}>
            {busy === 'rebuild' ? 'Yenilənir…' : '↻ Müqayisəni yenilə'}
          </button>
          <button className="btn-primary" onClick={makeExcel} disabled={!!busy}>
            {busy === 'excel' ? 'Hazırlanır…' : '⬇ Excel hazırla'}
          </button>
        </div>
      </PageTitle>

      <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard title="Toplam məhsul" value={data.total_products?.toLocaleString('az-AZ')} icon="📦" accent="brand" />
        <StatCard title="Mağaza sayı" value={data.store_count} icon="🏬" accent="violet" />
        <StatCard title="Kateqoriya sayı" value={data.category_count} icon="🗂️" accent="amber" />
        <StatCard title="Ən ucuz mağaza" value={data.cheapest_store || '—'} sub="orta qiymətə görə" icon="💸" accent="green" />
        <StatCard
          title="Ən çox məhsul"
          value={data.most_products_store?.name || '—'}
          sub={data.most_products_store ? `${data.most_products_store.count} məhsul` : ''}
          icon="🏆"
          accent="slate"
        />
        <StatCard title="Techbar müqayisəsi" value={data.comparison_count} sub="uyğunlaşdırılmış məhsul" icon="⚖️" accent="brand" />
      </div>

      <div className="card p-5 mt-6">
        <h2 className="font-bold text-slate-800 mb-2">Excel ixracı</h2>
        <p className="text-sm text-slate-500 mb-4">
          Hazır faylları birbaşa yüklə. Sütunlar: Məhsul, Brend, Model, SKU, Mağaza, Kateqoriya, Qiymət, Techbar qiyməti, Fərq, Faiz.
        </p>
        <div className="flex flex-wrap gap-2">
          <a className="btn-ghost" href={api.exportUrl('products')}>⬇ products.xlsx</a>
          <a className="btn-ghost" href={api.exportUrl('comparison')}>⬇ comparison.xlsx</a>
          <a className="btn-ghost" href={api.exportUrl('statistics')}>⬇ statistics.xlsx</a>
        </div>
      </div>
    </div>
  );
}
