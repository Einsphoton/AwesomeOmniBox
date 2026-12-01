/**
 * 极简日志：带时间戳与级别，输出到 stdout/stderr，跟着 docker logs 走。
 */
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = LEVELS[String(process.env.CAST_LOG_LEVEL || 'info').toLowerCase()] ?? LEVELS.info;

function ts() {
  const d = new Date();
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}

function emit(level, args) {
  if (LEVELS[level] < threshold) return;
  const line = `[${ts()}] ${level.toUpperCase().padEnd(5)}`;
  if (level === 'error' || level === 'warn') console.error(line, ...args);
  else console.log(line, ...args);
}

function makeLogger(scope) {
  const prefix = scope ? [scope] : [];
  const build = (level) => (...args) => emit(level, [...prefix, ...args]);
  return {
    debug: build('debug'),
    info: build('info'),
    warn: build('warn'),
    error: build('error'),
    child: (childScope) => makeLogger(childScope ? `${scope ? `${scope} ` : ''}${childScope}` : scope),
  };
}

export const log = makeLogger('');

export default log;
