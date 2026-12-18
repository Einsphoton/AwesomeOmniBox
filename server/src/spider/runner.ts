import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { config, paths } from '../env';
import type { StoredSource } from '../types';

export interface RunOutcome<T = unknown> {
  ok: boolean;
  data?: T;
  error?: { code: string; message: string; stack?: string };
  logs: string[];
  elapsedMs: number;
  timedOut?: boolean;
}

export interface RunContext {
  from?: 'web' | 'tv' | 'mobile';
  sourceId: string;
  headers?: Record<string, string>;
  baseURL?: string;
}

const MARKER = '__AURORA_RESULT__';
const MAX_OUTPUT = 12 * 1024 * 1024;

class Semaphore {
  private active = 0;
  private queue: Array<() => void> = [];

  constructor(private readonly limit: number) {}

  async acquire(): Promise<() => void> {
    if (this.active < this.limit) {
      this.active += 1;
      return () => this.release();
    }
    await new Promise<void>((resolve) => this.queue.push(resolve));
    this.active += 1;
    return () => this.release();
  }

  private release(): void {
    this.active -= 1;
    const next = this.queue.shift();
    if (next) next();
  }
}

const semaphore = new Semaphore(config.maxConcurrentSpiders);

function sdkSearchPath(): string {
  const pieces = [paths.sdkDir, path.join(config.repoRoot, 'server', 'node_modules'), paths.nodeModules];
  if (fs.existsSync(paths.depsDir)) pieces.push(path.join(paths.depsDir, 'node_modules'));
  if (process.env.NODE_PATH) pieces.push(process.env.NODE_PATH);
  return pieces.join(path.delimiter);
}

function cleanLogs(lines: string[]): string[] {
  return lines
    .map((line) =>
      line
        .replace(/^\[omni:(info|warn|error|debug)\]\s?/, '')
        .replace(/\u001b\[[0-9;]*m/g, '')
        .trimEnd(),
    )
    .filter(Boolean)
    .slice(-160);
}

/** Spawn a real Node process for maximum compatibility with community scripts. */
async function runInProcess<T>(
  source: StoredSource,
  method: string,
  params: unknown,
  context: RunContext,
  timeoutMs: number,
): Promise<RunOutcome<T>> {
  const scriptPath = source.scriptPath;
  if (!fs.existsSync(scriptPath)) {
    return {
      ok: false,
      error: { code: 'script_missing', message: `脚本文件不存在：${scriptPath}` },
      logs: [],
      elapsedMs: 0,
    };
  }

  const started = Date.now();
  const logs: string[] = [];
  const release = await semaphore.acquire();
  try {
    return await new Promise<RunOutcome<T>>((resolve) => {
      const child = spawn(config.nodeBin, [scriptPath], {
        cwd: path.dirname(scriptPath),
        env: {
          ...process.env,
          ...source.env,
          NODE_PATH: sdkSearchPath(),
          OMNI_SOURCE_ID: source.id,
          OMNI_STATE_FILE: paths.stateFile,
          OMNI_CACHE_DIR: paths.cacheDir,
          OMNI_PROXY: config.proxy,
          OMNI_API_BASE: `http://127.0.0.1:${config.port}`,
          OMNI_API_TOKEN: process.env.AURORA_INTERNAL_TOKEN || '',
          AURORA_DATA_DIR: config.dataDir,
          NODE_ENV: 'production',
        },
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      let stdout = '';
      let stderr = '';
      let settled = false;
      let timedOut = false;

      const finish = (outcome: RunOutcome<T>) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (!child.killed) child.kill('SIGKILL');
        resolve(outcome);
      };

      const timer = setTimeout(() => {
        timedOut = true;
        logs.push(`[aurora] 执行超时（${timeoutMs}ms），已终止脚本进程`);
        finish({
          ok: false,
          error: { code: 'timeout', message: `脚本执行超过 ${Math.round(timeoutMs / 1000)} 秒` },
          logs: cleanLogs(logs),
          elapsedMs: Date.now() - started,
          timedOut: true,
        });
      }, timeoutMs);
      if (timer.unref) timer.unref();

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => {
        stdout += chunk;
        if (stdout.length > MAX_OUTPUT) {
          stdout = stdout.slice(-MAX_OUTPUT);
        }
      });
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk: string) => {
        stderr += chunk;
        for (const line of chunk.split(/\r?\n/)) {
          if (line.trim()) logs.push(line);
        }
        if (logs.length > 400) logs.splice(0, logs.length - 400);
      });

      child.on('error', (error) => {
        finish({
          ok: false,
          error: { code: 'spawn_failed', message: `无法启动脚本进程：${error.message}` },
          logs: cleanLogs(logs),
          elapsedMs: Date.now() - started,
        });
      });

      child.on('close', (code) => {
        if (settled) return;
        const markerAt = stdout.lastIndexOf(MARKER);
        if (markerAt < 0) {
          const tail = stderr.trim().split(/\r?\n/).slice(-8).join('\n');
          finish({
            ok: false,
            error: {
              code: 'no_result',
              message: `脚本没有返回结果（退出码 ${code}）${tail ? `：${tail}` : ''}`,
            },
            logs: cleanLogs(logs),
            elapsedMs: Date.now() - started,
          });
          return;
        }
        const payloadText = stdout.slice(markerAt + MARKER.length).trim().split(/\r?\n/)[0] || '{}';
        let payload: any;
        try {
          payload = JSON.parse(payloadText);
        } catch (error) {
          finish({
            ok: false,
            error: { code: 'bad_result', message: '脚本返回的结果不是合法 JSON' },
            logs: cleanLogs(logs),
            elapsedMs: Date.now() - started,
          });
          return;
        }
        if (!payload.ok) {
          finish({
            ok: false,
            error: {
              code: payload.error?.code || 'spider_error',
              message: payload.error?.message || '脚本执行失败',
              stack: payload.error?.stack,
            },
            logs: cleanLogs(logs),
            elapsedMs: Date.now() - started,
          });
          return;
        }
        finish({
          ok: true,
          data: payload.data as T,
          logs: cleanLogs(logs),
          elapsedMs: Date.now() - started,
        });
      });

      try {
        child.stdin.write(
          JSON.stringify({
            method,
            params: params ?? {},
            context: {
              ...context,
              from: context.from || 'web',
              sourceId: source.id,
            },
          }),
        );
        child.stdin.end();
      } catch (error) {
        finish({
          ok: false,
          error: { code: 'stdin_failed', message: `写入脚本输入失败：${(error as Error).message}` },
          logs: cleanLogs(logs),
          elapsedMs: Date.now() - started,
        });
      }
    });
  } finally {
    release();
  }
}

export async function runSpider<T = unknown>(
  source: StoredSource,
  method: string,
  params: unknown,
  context: RunContext,
  timeoutMs = config.sourceTimeoutMs,
): Promise<RunOutcome<T>> {
  if (source.language === 'py') {
    return {
      ok: false,
      error: {
        code: 'python_not_supported',
        message: '当前版本优先支持 JavaScript 爬虫；Python 运行时将在后续版本开放。',
      },
      logs: [],
      elapsedMs: 0,
    };
  }
  if (config.runtime === 'inline') {
    const { runInlineSpider } = await import('./inline');
    return runInlineSpider<T>(source, method, params, context, timeoutMs);
  }
  return runInProcess<T>(source, method, params, context, timeoutMs);
}

export { cleanLogs };
