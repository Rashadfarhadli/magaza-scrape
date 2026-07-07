import React, { useEffect, useState } from 'react';
import { api, fmtAzn } from '../api.js';
import { Spinner, ErrorBox, StatCard, PageTitle } from '../components/ui.jsx';

export default function Overview() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState('');
  const [result, setResult] = useState(null); // { type, text }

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
    setResult({ type: 'info', text: 'Müqayisə hesablanır… (~1-2 dəqiqə, gözlə)' });
    try {
      // /rebuild recomputes comparison + statistics and resolves WHEN DONE,
      // returning the fresh count — so we know for sure it ran.
      const r = await api.rebuild();
      await load();
      const time = new Date(r.finished_at || Date.now()).toLocaleTimeString('az-AZ');
      setResult({
        type: 'success',
        text: `✅ Müqayisə yeniləndi: ${r.comparison_count} uyğunlaşdırılmış məhsul · ${time}`,
      });
    } catch (e) {
      setResult({ type: 'error', text: `❌ Xəta: ${e.message}` });
    } finally {
      setBusy('');
    }
  }

  async function makeExcel() {
    setBusy('excel');
    setResult({ type: 'info', text: 'Excel faylları hazırlanır…' });
    try {
      await api.export();
      setResult({ type: 'success', text: '✅ Excel faylları hazırdır (aşağıdan yüklə).' });
    } catch (e) {
      setResult({ type: 'error', text: `❌ Xəta: ${e.message}` });
    } finally { setBusy(''); }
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

      {result && (
        <div className={`mb-5 rounded-xl px-4 py-3 text-sm font-medium flex items-center gap-2 ${
          result.type === 'success' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
            : result.type === 'error' ? 'bg-red-50 text-red-700 border border-red-200'
              : 'bg-blue-50 text-blue-700 border border-blue-200'
        }`}>
          {result.type === 'info' && <span className="h-4 w-4 rounded-full border-2 border-blue-300 border-t-blue-600 animate-spin" />}
          {result.text}
        </div>
      )}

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
