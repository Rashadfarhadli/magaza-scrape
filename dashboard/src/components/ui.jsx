// Small shared presentational components used across pages.
import React from 'react';
import { fmtPct } from '../api.js';

export function Spinner({ label = 'Yüklənir…' }) {
  return (
    <div className="flex items-center justify-center gap-3 py-16 text-slate-500">
      <span className="h-5 w-5 rounded-full border-2 border-slate-300 border-t-brand-600 animate-spin" />
      <span className="text-sm">{label}</span>
    </div>
  );
}

export function ErrorBox({ error }) {
  return (
    <div className="card p-6 border-red-200 bg-red-50 text-red-700 text-sm">
      Xəta: {String(error?.message || error)}
    </div>
  );
}

export function StatCard({ title, value, sub, icon, accent = 'brand' }) {
  const accents = {
    brand: 'from-brand-500 to-brand-700',
    green: 'from-emerald-500 to-emerald-700',
    amber: 'from-amber-500 to-orange-600',
    violet: 'from-violet-500 to-purple-700',
    slate: 'from-slate-600 to-slate-800',
  };
  return (
    <div className="card p-5 flex items-center gap-4">
      <div className={`h-12 w-12 shrink-0 rounded-xl bg-gradient-to-br ${accents[accent]} text-white grid place-items-center text-xl`}>
        {icon}
      </div>
      <div className="min-w-0">
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">{title}</div>
        <div className="text-2xl font-extrabold text-slate-800 truncate">{value}</div>
        {sub && <div className="text-xs text-slate-500 truncate">{sub}</div>}
      </div>
    </div>
  );
}

// Colored percentage chip: green when cheaper than Techbar (negative), red when pricier.
export function PercentBadge({ value }) {
  if (value == null) return <span className="text-slate-400">—</span>;
  const cheaper = value < 0;
  const cls = cheaper
    ? 'bg-emerald-100 text-emerald-700'
    : value > 0
      ? 'bg-red-100 text-red-700'
      : 'bg-slate-100 text-slate-600';
  return <span className={`badge ${cls}`}>{fmtPct(value)}</span>;
}

export function PageTitle({ title, desc, children }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-800">{title}</h1>
        {desc && <p className="text-sm text-slate-500 mt-1">{desc}</p>}
      </div>
      {children}
    </div>
  );
}
