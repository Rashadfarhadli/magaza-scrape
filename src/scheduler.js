/**
 * In-app scrape scheduler.
 *
 * Modes (persisted to data/schedule.json, survive restarts):
 *   • "once"  — run once at one specific date+time (absolute epoch → no timezone
 *               ambiguity; server and browser share the same clock).
 *   • "daily" — run every day at HH:MM (server local time).
 *
 * The actual scrape runs in a SEPARATE child process (node src/cli/scrape.js),
 * NOT inside the API server. This keeps the dashboard responsive during a long
 * full scrape, and lets "Söndür/Dayandır" reliably stop it by killing the
 * child's whole process tree (Playwright spawns Chromium children).
 *
 * Robustness:
 *   • setTimeout caps at ~24.8 days, so long "once" delays are chained.
 *   • Missed-run recovery: if the server was offline when a "once" time passed,
 *     the scrape runs on the next startup.
 */

import cron from 'node-cron';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DATA_DIR, ROOT, readJSON, writeJSON } from './utils/storage.js';
import { createLogger } from './utils/logger.js';

const log = createLogger('schedule');
const FILE = path.join(DATA_DIR, 'schedule.json');
const SCRAPE_CLI = path.join(ROOT, 'src', 'cli', 'scrape.js');
const MAX_DELAY = 2 ** 31 - 1;

let onceTimer = null;
let dailyTask = null;
let child = null; // running scrape child process
let state = {
  mode: 'off',
  at: null,
  time: '03:00',
  lastRun: null,
  lastResult: null,
  running: false,
};

function clearTimers() {
  if (onceTimer) { clearTimeout(onceTimer); onceTimer = null; }
  if (dailyTask) { dailyTask.stop(); dailyTask = null; }
}

/** Start the full scrape in a child process (idempotent while one is running). */
function runJob(reason = 'scheduled') {
  if (child) {
    log.warn('scrape already running — skipping');
    return;
  }
  state.running = true;
  log.info(`${reason} full scrape started (separate process)`);
  child = spawn(process.execPath, [SCRAPE_CLI], {
    cwd: ROOT,
    env: {
      ...process.env,
      NAV_TIMEOUT: process.env.NAV_TIMEOUT || '60000',
      SCRAPE_CONCURRENCY: process.env.SCRAPE_CONCURRENCY || '6',
      RECYCLE_EVERY: process.env.RECYCLE_EVERY || '300',
      NODE_OPTIONS: '--max-old-space-size=4096 --expose-gc',
    },
    stdio: 'ignore',
    windowsHide: true,
  });
  child.on('exit', (code, signal) => {
    state.running = false;
    state.lastRun = new Date().toISOString();
    state.lastResult = signal ? `dayandırıldı (${signal})` : code === 0 ? 'success' : `exit ${code}`;
    child = null;
    if (state.mode === 'once') state.mode = 'off';
    persist();
    log.ok(`full scrape finished (${state.lastResult})`);
  });
  child.on('error', (err) => {
    log.error(`failed to start scrape process: ${err.message}`);
    state.running = false;
    state.lastResult = `error: ${err.message}`;
    child = null;
    persist();
  });
}

/** Stop a running scrape: kill the whole process tree (Chromium children too). */
export function stopScraping() {
  clearTimers();
  if (!child) {
    state.running = false;
    return { stopped: false, message: 'işləyən scrape yoxdur' };
  }
  const pid = child.pid;
  log.warn(`stopping scrape process tree (pid ${pid})`);
  try {
    if (process.platform === 'win32') {
      // Kill the full tree — child.kill() alone leaves Chromium running.
      spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true });
    } else {
      child.kill('SIGKILL');
    }
  } catch (err) {
    log.error(`stop failed: ${err.message}`);
  }
  return { stopped: true, pid };
}

function scheduleOnce(at) {
  const fire = () => {
    const remaining = at - Date.now();
    if (remaining > 1000) {
      onceTimer = setTimeout(fire, Math.min(remaining, MAX_DELAY));
    } else {
      onceTimer = null;
      runJob('one-time');
    }
  };
  onceTimer = setTimeout(fire, Math.min(Math.max(at - Date.now(), 0), MAX_DELAY));
  log.ok(`one-time scrape armed for ${new Date(at).toLocaleString()}`);
}

function scheduleDaily(time) {
  const [h, m] = String(time).split(':').map((n) => parseInt(n, 10));
  if (Number.isNaN(h) || Number.isNaN(m)) { log.warn(`invalid time: ${time}`); return; }
  const expr = `${m} ${h} * * *`;
  if (!cron.validate(expr)) { log.warn(`invalid cron: ${expr}`); return; }
  dailyTask = cron.schedule(expr, () => runJob('daily'), {}); // server local time
  log.ok(`daily scrape scheduled at ${time}`);
}

function apply() {
  clearTimers();
  if (state.mode === 'once' && state.at) {
    if (state.at - Date.now() <= 0) {
      log.warn('one-time schedule already due — running now (missed-run recovery)');
      runJob('missed');
      state.mode = 'off';
    } else {
      scheduleOnce(state.at);
    }
  } else if (state.mode === 'daily' && state.time) {
    scheduleDaily(state.time);
  } else {
    log.info('scheduler off');
  }
}

async function persist() {
  await writeJSON(FILE, {
    mode: state.mode, at: state.at, time: state.time,
    lastRun: state.lastRun, lastResult: state.lastResult,
  });
}

export async function initScheduler() {
  const saved = await readJSON(FILE, null);
  if (saved) state = { ...state, ...saved, running: false };
  apply();
  return getSchedule();
}

export function getSchedule() {
  return {
    mode: state.mode,
    at: state.at,
    at_iso: state.at ? new Date(state.at).toISOString() : null,
    time: state.time,
    lastRun: state.lastRun,
    lastResult: state.lastResult,
    running: state.running,
    now: Date.now(),
  };
}

export async function setSchedule(cfg = {}) {
  // Turning the schedule off also stops any scrape currently in progress.
  if (cfg.mode === 'off') stopScraping();
  if (cfg.mode && ['off', 'once', 'daily'].includes(cfg.mode)) state.mode = cfg.mode;
  if (cfg.at != null) state.at = Number(cfg.at) || null;
  if (cfg.time && /^\d{1,2}:\d{2}$/.test(cfg.time)) state.time = cfg.time;
  apply();
  await persist();
  return getSchedule();
}

export function runNow() {
  runJob('manual');
  return getSchedule();
}
