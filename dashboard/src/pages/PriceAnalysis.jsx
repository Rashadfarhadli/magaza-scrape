import React, { useEffect, useState } from 'react';
import {
  Chart as ChartJS, CategoryScale, LinearScale, BarElement, PointElement,
  LineElement, Tooltip, Legend, ArcElement,
} from 'chart.js';
import { Bar } from 'react-chartjs-2';
import { api, fmtAzn } from '../api.js';
import { Spinner, ErrorBox, PageTitle } from '../components/ui.jsx';

ChartJS.register(CategoryScale, LinearScale, BarElement, PointElement, LineElement, Tooltip, Legend, ArcElement);

const baseOpts = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: { legend: { display: false } },
  scales: { x: { grid: { display: false } }, y: { grid: { color: '#f1f5f9' } } },
};

export default function PriceAnalysis() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => { api.priceAnalysis().then(setData).catch(setError); }, []);

  if (error) return <ErrorBox error={error} />;
  if (!data) return <Spinner />;

  const diff = data.avg_difference_vs_techbar || [];
  const diffChart = {
    labels: diff.map((d) => d.store),
    datasets: [{
      label: 'Orta fərq %',
      data: diff.map((d) => d.avg_difference_percent),
      backgroundColor: diff.map((d) => (d.avg_difference_percent < 0 ? '#10b981' : '#ef4444')),
      borderRadius: 6,
    }],
  };

  const byStore = data.avg_price_by_store || [];
  const storeChart = {
    labels: byStore.map((d) => d.store),
    datasets: [{ label: 'Orta qiymət ₼', data: byStore.map((d) => d.avg), backgroundColor: '#3b82f6', borderRadius: 6 }],
  };

  const byCat = data.avg_price_by_category || [];
  const catChart = {
    labels: byCat.map((d) => d.category),
    datasets: [
      { label: 'Min', data: byCat.map((d) => d.min), backgroundColor: '#a7f3d0', borderRadius: 4 },
      { label: 'Orta', data: byCat.map((d) => d.avg), backgroundColor: '#3b82f6', borderRadius: 4 },
      { label: 'Maks', data: byCat.map((d) => d.max), backgroundColor: '#fca5a5', borderRadius: 4 },
    ],
  };
  const catOpts = { ...baseOpts, plugins: { legend: { display: true, position: 'bottom' } } };

  return (
    <div>
      <PageTitle title="Qiymət analizi" desc="Mağazalara və kateqoriyalara görə qiymət göstəriciləri" />

      <div className="grid gap-5 grid-cols-1 xl:grid-cols-2">
        <div className="card p-5">
          <h2 className="font-bold text-slate-800 mb-1">Techbar ilə orta fərq (%)</h2>
          <p className="text-xs text-slate-400 mb-4">Mənfi = Techbar-dan ucuz · Müsbət = bahalı</p>
          <div className="h-72"><Bar data={diffChart} options={baseOpts} /></div>
        </div>

        <div className="card p-5">
          <h2 className="font-bold text-slate-800 mb-1">Mağazalara görə orta qiymət</h2>
          <p className="text-xs text-slate-400 mb-4">Bütün məhsulların orta dəyəri (₼)</p>
          <div className="h-72"><Bar data={storeChart} options={baseOpts} /></div>
        </div>

        <div className="card p-5 xl:col-span-2">
          <h2 className="font-bold text-slate-800 mb-1">Kateqoriyalara görə qiymət analizi</h2>
          <p className="text-xs text-slate-400 mb-4">Min / orta / maks (₼)</p>
          <div className="h-80"><Bar data={catChart} options={catOpts} /></div>
        </div>

        <div className="card p-5 xl:col-span-2">
          <h2 className="font-bold text-slate-800 mb-3">Ən ucuz məhsullar</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase text-slate-400">
                  <th className="py-2 pr-4">#</th>
                  <th className="py-2 pr-4">Məhsul</th>
                  <th className="py-2 pr-4">Mağaza</th>
                  <th className="py-2 pr-4">Kateqoriya</th>
                  <th className="py-2 pr-4 text-right">Qiymət</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data.cheapest_products || []).map((p, i) => (
                  <tr key={i} className="hover:bg-slate-50">
                    <td className="py-2 pr-4 text-slate-400">{i + 1}</td>
                    <td className="py-2 pr-4 font-medium text-slate-800">{p.name}</td>
                    <td className="py-2 pr-4"><span className="badge bg-slate-100 text-slate-600">{p.store}</span></td>
                    <td className="py-2 pr-4 text-slate-500">{p.category}</td>
                    <td className="py-2 pr-4 text-right font-semibold text-slate-800">{fmtAzn(p.price)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
