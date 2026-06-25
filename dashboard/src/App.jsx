import React, { useState } from 'react';
import { NavLink, Route, Routes } from 'react-router-dom';
import Overview from './pages/Overview.jsx';
import Stores from './pages/Stores.jsx';
import Products from './pages/Products.jsx';
import Comparison from './pages/Comparison.jsx';
import PriceAnalysis from './pages/PriceAnalysis.jsx';

const NAV = [
  { to: '/', label: 'Ümumi baxış', icon: '📊', end: true },
  { to: '/stores', label: 'Mağazalar', icon: '🏬' },
  { to: '/products', label: 'Məhsullar', icon: '📦' },
  { to: '/comparison', label: 'Techbar müqayisə', icon: '⚖️' },
  { to: '/analysis', label: 'Qiymət analizi', icon: '📈' },
];

function Sidebar({ open, onClose }) {
  return (
    <>
      {/* Mobile backdrop */}
      <div
        className={`fixed inset-0 z-30 bg-slate-900/40 lg:hidden transition-opacity ${open ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
        onClick={onClose}
      />
      <aside
        className={`fixed z-40 inset-y-0 left-0 w-64 bg-slate-900 text-slate-200 flex flex-col transition-transform lg:translate-x-0 lg:static lg:z-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div className="px-5 py-5 border-b border-white/10">
          <div className="text-lg font-extrabold text-white leading-tight">Qiymət Müqayisəsi</div>
          <div className="text-xs text-slate-400">AZ İT mağazaları · Techbar.az</div>
        </div>
        <nav className="flex-1 p-3 space-y-1">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={onClose}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                  isActive ? 'bg-brand-600 text-white' : 'text-slate-300 hover:bg-white/10'
                }`
              }
            >
              <span className="text-lg">{item.icon}</span>
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="p-4 text-[11px] text-slate-500 border-t border-white/10">
          Bütün məlumatlar lokal JSON fayllarında saxlanılır.
        </div>
      </aside>
    </>
  );
}

export default function App() {
  const [open, setOpen] = useState(false);
  return (
    <div className="min-h-screen lg:flex">
      <Sidebar open={open} onClose={() => setOpen(false)} />
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile top bar */}
        <header className="lg:hidden sticky top-0 z-20 bg-white border-b border-slate-200 px-4 py-3 flex items-center gap-3">
          <button className="btn-ghost px-3 py-2" onClick={() => setOpen(true)} aria-label="Menyu">☰</button>
          <span className="font-bold text-slate-800">Qiymət Müqayisəsi</span>
        </header>
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto">
          <Routes>
            <Route path="/" element={<Overview />} />
            <Route path="/stores" element={<Stores />} />
            <Route path="/products" element={<Products />} />
            <Route path="/comparison" element={<Comparison />} />
            <Route path="/analysis" element={<PriceAnalysis />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}
