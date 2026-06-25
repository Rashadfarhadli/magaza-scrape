/** Tiny leveled logger with timestamps and a per-store prefix. */

const COLORS = {
  reset: '\x1b[0m',
  gray: '\x1b[90m',
  blue: '\x1b[34m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  cyan: '\x1b[36m',
};

function ts() {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

function fmt(color, level, scope, args) {
  const prefix = `${COLORS.gray}${ts()}${COLORS.reset} ${color}${level}${COLORS.reset}`;
  const tag = scope ? `${COLORS.cyan}[${scope}]${COLORS.reset} ` : '';
  return [`${prefix} ${tag}`, ...args];
}

export function createLogger(scope = '') {
  return {
    info: (...a) => console.log(...fmt(COLORS.blue, 'INFO ', scope, a)),
    ok: (...a) => console.log(...fmt(COLORS.green, 'OK   ', scope, a)),
    warn: (...a) => console.warn(...fmt(COLORS.yellow, 'WARN ', scope, a)),
    error: (...a) => console.error(...fmt(COLORS.red, 'ERROR', scope, a)),
    debug: (...a) => {
      if (process.env.DEBUG) console.log(...fmt(COLORS.gray, 'DEBUG', scope, a));
    },
  };
}

export const log = createLogger();
