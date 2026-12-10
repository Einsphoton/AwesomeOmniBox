/*
 * Runner injected into every JavaScript spider, compatible with the
 * OmniBox-Spider convention:
 *
 *   const runner = require("spider_runner");
 *   module.exports = { home, category, detail, search, play };
 *   runner.run(module.exports);
 *
 * Protocol (owned by Aurora):
 *   stdin  : {"method":"home","params":{},"context":{}}
 *   stdout : __AURORA_RESULT__{"ok":true,"data":...}
 */
'use strict';

const fs = require('node:fs');

const MARKER = '__AURORA_RESULT__';
const MAX_STDIN = 8 * 1024 * 1024;

function safeJson(value) {
  const seen = new WeakSet();
  return JSON.stringify(value, (key, item) => {
    if (typeof item === 'bigint') return item.toString();
    if (item && typeof item === 'object') {
      if (seen.has(item)) return undefined;
      seen.add(item);
    }
    if (item instanceof Error) {
      return { name: item.name, message: item.message, stack: item.stack };
    }
    return item;
  });
}

function emit(payload) {
  try {
    fs.writeSync(1, `\n${MARKER}${safeJson(payload)}\n`);
  } catch (error) {
    fs.writeSync(1, `\n${MARKER}${JSON.stringify({ ok: false, error: String(error) })}\n`);
  }
}

function resolveHandler(handlers, method) {
  if (!handlers) return null;
  if (typeof handlers[method] === 'function') return handlers[method].bind(handlers);
  if (handlers.default && typeof handlers.default[method] === 'function') {
    return handlers.default[method].bind(handlers.default);
  }
  return null;
}

function run(handlers) {
  let raw = '';
  let finished = false;
  let timer = null;

  const finish = (payload) => {
    if (finished) return;
    finished = true;
    if (timer) clearTimeout(timer);
    emit(payload);
    // Give the stdout pipe one tick to drain before exiting.
    setTimeout(() => process.exit(payload.ok ? 0 : 1), 20);
  };

  const handle = async () => {
    let input;
    try {
      input = JSON.parse(raw || '{}');
    } catch (error) {
      finish({ ok: false, error: { code: 'bad_request', message: `Invalid runner input: ${error.message}` } });
      return;
    }
    const method = String(input.method || '');
    const params = input.params && typeof input.params === 'object' ? input.params : {};
    const context = input.context && typeof input.context === 'object' ? input.context : {};
    const handler = resolveHandler(handlers, method);
    if (!handler) {
      finish({
        ok: false,
        error: {
          code: 'method_not_supported',
          message: `Spider does not implement "${method}"`,
        },
      });
      return;
    }
    try {
      const data = await handler(params, context);
      finish({ ok: true, data: data === undefined ? null : data });
    } catch (error) {
      finish({
        ok: false,
        error: {
          code: 'spider_error',
          message: String(error && error.message ? error.message : error),
          stack: String(error && error.stack ? error.stack : ''),
        },
      });
    }
  };

  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    raw += chunk;
    if (raw.length > MAX_STDIN) {
      finish({ ok: false, error: { code: 'input_too_large', message: 'Runner input exceeded 8MB' } });
      process.stdin.destroy();
    }
  });
  process.stdin.on('end', handle);
  process.stdin.on('error', (error) => {
    finish({ ok: false, error: { code: 'stdin_error', message: error.message } });
  });

  // Guard against a script that never receives stdin because the host closed
  // the pipe without writing anything.
  timer = setTimeout(() => {
    if (!raw) {
      finish({ ok: false, error: { code: 'no_input', message: 'Runner received no input within 15s' } });
    }
  }, 15000);
  timer.unref?.();
}

module.exports = { run, MARKER };
