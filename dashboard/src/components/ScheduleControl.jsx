import React, { useEffect, useState } from 'react';
import { api } from '../api.js';

/**
 * Auto-scrape scheduler.
 *   • "Bir dəfə" — pick an exact date+time; the server scrapes once at that
 *     moment (sent as an absolute epoch, so no timezone surprises).
 *   • "Hər gün" — pick a time; scrapes every day at that time.
 */
export default function ScheduleControl() {
  const [sch, setSch] = useState(null);
  const [mode, setMode] = useState('once');
  const [dt, setDt] = useState(defaultDateTime());
  const [time, setTime] = useState('03:00');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  const refresh = () => api.getSchedule().then((s) => {
    setSch(s);
    if (s.mode === 'once' || s.mode === 'daily') setMode(s.mode);
    if (s.at) setDt(toLocalInput(new Date(s.at)));
    if (s.time) setTime(s.time);
  }).catch(() => {});

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 10000); // keep "running/last run" fresh
    return () => clearInterval(t);
  }, []);

  async function save() {
    setBusy(true); setMsg(null);
    try {
      let body;
      if (mode === 'once') {
        const at = new Date(dt).getTime();
        if (!at || at < Date.now()) {
          setMsg({ type: 'error', text: 'Keçmiş tarix seçilə bilməz. Gələcək tarix/saat seç.' });
          setBusy(false); return;
        }
        body = { mode: 'once', at };
      } else {
        body = { mode: 'daily', time };
      }
      const s = await api.setSchedule(body);
      setSch(s);
      setMsg({
        type: 'success',
        text: mode === 'once'
          ? `✅ Bir dəfə ${new Date(s.at).toLocaleString('az-AZ')} tarixində avtomatik scrape ediləcək.`
          : `✅ Hər gün saat ${s.time}-da avtomatik scrape ediləcək.`,
      });
    } catch (e) { setMsg({ type: 'error', text: `Xəta: ${e.message}` }); } finally { setBusy(false); }
  }

  async function disable() {
    setBusy(true); setMsg(null);
    try {
      const s = await api.setSchedule({ mode: 'off' }); // also stops a running scrape
      setSch(s);
      setMsg({ type: 'success', text: 'Cədvəl söndürüldü' + (s.running ? '' : ' və işləyən scrape dayandırıldı.') });
    } catch (e) { setMsg({ type: 'error', text: `Xəta: ${e.message}` }); } finally { setBusy(false); }
  }

  async function stop() {
    setBusy(true); setMsg(null);
    try { await api.stopScrape(); await refresh(); setMsg({ type: 'success', text: '⏹ İşləyən scrape dayandırıldı.' }); }
    catch (e) { setMsg({ type: 'error', text: `Xəta: ${e.message}` }); } finally { setBusy(false); }
  }

  async function runNow() {
    setBusy(true); setMsg(null);
    try { await api.runScheduleNow(); setMsg({ type: 'success', text: '✅ Tam scrape indi başladı (arxa planda).' }); }
    catch (e) { setMsg({ type: 'error', text: `Xəta: ${e.message}` }); } finally { setBusy(false); }
  }

  return (
    <div className="card p-5 mb-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-bold text-slate-800">⏰ Avtomatik scrape (cədvəl)</h2>
          <p className="text-xs text-slate-500">Tarix/saat seç — həmin vaxt çatanda bütün mağazalar avtomatik scrape edilir.</p>
        </div>
        <div className="flex gap-2">
          {sch?.running
            ? <button className="btn bg-red-600 text-white hover:bg-red-700" onClick={stop} disabled={busy}>⏹ Dayandır</button>
            : <button className="btn-ghost" onClick={runNow} disabled={busy}>▶ İndi işlət</button>}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <select className="input w-40" value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="once">Bir dəfə (tarix+saat)</option>
          <option value="daily">Hər gün (saat)</option>
        </select>

        {mode === 'once' ? (
          <input type="datetime-local" className="input w-56" value={dt} onChange={(e) => setDt(e.target.value)} />
        ) : (
          <input type="time" className="input w-32" value={time} onChange={(e) => setTime(e.target.value)} />
        )}

        <button className="btn-primary" onClick={save} disabled={busy}>Qur</button>
        <button className="btn-ghost" onClick={disable} disabled={busy}>Söndür</button>
      </div>

      {msg && <div className={`mt-3 text-sm font-medium ${msg.type === 'success' ? 'text-emerald-700' : 'text-red-600'}`}>{msg.text}</div>}

      {sch && (
        <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-500">
          <span>Vəziyyət:{' '}
            <b className={sch.mode !== 'off' ? 'text-emerald-600' : 'text-slate-600'}>
              {sch.mode === 'once' ? `bir dəfə — ${sch.at ? new Date(sch.at).toLocaleString('az-AZ') : '—'}`
                : sch.mode === 'daily' ? `hər gün — ${sch.time}`
                  : 'söndürülüb'}
            </b>
          </span>
          {sch.lastRun && <span>Son işləmə: {new Date(sch.lastRun).toLocaleString('az-AZ')} ({sch.lastResult})</span>}
          {sch.running && <span className="text-brand-600 font-semibold">● indi işləyir…</span>}
        </div>
      )}
    </div>
  );
}

function defaultDateTime() {
  const d = new Date(Date.now() + 60 * 60 * 1000); // +1 hour
  return toLocalInput(d);
}
function toLocalInput(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
