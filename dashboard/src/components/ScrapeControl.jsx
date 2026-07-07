import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

/**
 * On-demand scrape control: pick a store and re-scrape it to pull fresh prices.
 * Polls /api/scrape/status while a scrape runs and shows a live progress bar.
 * When it finishes, statistics + comparison are already refreshed server-side,
 * so the dashboard updates on its own.
 */
export default function ScrapeControl({ onDone }) {
  const [stores, setStores] = useState([]);
  const [slug, setSlug] = useState('');
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const timer = useRef(null);

  useEffect(() => {
    api.scrapeStores().then((s) => {
      setStores(s);
      if (s[0]) setSlug(s[0].slug);
    }).catch(setError);
    // Resume polling if a scrape is already in progress (e.g. page reload).
    api.scrapeStatus().then((st) => { if (st.running) { setState(st); startPolling(); } }).catch(() => {});
    return () => clearInterval(timer.current);
  }, []);

  function startPolling() {
    clearInterval(timer.current);
    timer.current = setInterval(async () => {
      try {
        const st = await api.scrapeStatus();
        setState(st);
        if (!st.running) {
          clearInterval(timer.current);
          onDone?.();
        }
      } catch { /* keep polling */ }
    }, 1500);
  }

  async function start() {
    if (!slug) return;
    setError(null);
    try {
      const r = await api.startScrape(slug);
      setState(r.state || { running: true, store: slug, phase: 'starting', saved: 0 });
      startPolling();
    } catch (e) {
      setError(e);
    }
  }

  const running = state?.running;
  const pct = state?.total ? Math.min(100, Math.round((state.saved / state.total) * 100)) : null;

  return (
    <div className="card p-5 mb-6">
      <div className="flex flex-wrap items-center gap-3 justify-between">
        <div>
          <h2 className="font-bold text-slate-800">Mağazanı yenidən scrape et</h2>
          <p className="text-xs text-slate-500">Mağaza seç və düyməyə bas — ən yeni qiymətlər çəkiləcək.</p>
        </div>
        <div className="flex items-center gap-2">
          <select
            className="input w-44"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            disabled={running}
          >
            {stores.map((s) => <option key={s.slug} value={s.slug}>{s.name}</option>)}
          </select>
          <button className="btn-primary" onClick={start} disabled={running || !slug}>
            {running ? 'Gedir…' : '↻ Scrape et'}
          </button>
        </div>
      </div>

      {error && <div className="mt-3 text-sm text-red-600">Xəta: {String(error.message || error)}</div>}

      {state && (
        <div className="mt-4">
          <div className="flex items-center justify-between text-sm mb-1">
            <span className="font-medium text-slate-700">
              {state.allMode
                ? `Bütün mağazalar${state.currentStore ? ` · ${state.currentStore}` : ''}${state.storeTotal ? ` (${state.storeIndex}/${state.storeTotal})` : ''}`
                : state.store} · {phaseLabel(state.phase)}
            </span>
            <span className="text-slate-500">
              {state.saved ?? 0}{state.total ? ` / ${state.total}` : ''} məhsul
              {pct != null ? ` (${pct}%)` : ''}
            </span>
          </div>
          <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-500 ${
                state.phase === 'error' ? 'bg-red-500'
                  : state.phase === 'done' ? 'bg-emerald-500'
                    : 'bg-brand-600'
              }`}
              style={{ width: `${pct ?? (running ? 15 : 100)}%` }}
            />
          </div>
          {state.phase === 'done' && (
            <div className="mt-2 text-sm text-emerald-700 font-medium">
              {state.allMode
                ? `✅ Bütün mağazalar bitdi. Dashboard yeniləndi.${state.kept?.length ? ` (Saxlanılan/keçilən: ${state.kept.join(', ')})` : ''}`
                : `✅ Bitdi — ${state.saved} məhsul (${state.status}). Dashboard yeniləndi.`}
            </div>
          )}
          {state.phase === 'refreshing' && (
            <div className="mt-2 text-sm text-slate-500">Statistika və müqayisə yenilənir…</div>
          )}
          {state.phase === 'error' && (
            <div className="mt-2 text-sm text-red-600">❌ Xəta: {state.error}</div>
          )}
        </div>
      )}
    </div>
  );
}

function phaseLabel(phase) {
  return {
    starting: 'başlayır…',
    fetching: 'məhsullar yüklənir…',
    done: 'tamamlandı',
    error: 'xəta',
    idle: 'gözləyir',
  }[phase] || phase;
}
