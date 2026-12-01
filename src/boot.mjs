/**
 * 容器入口：同时拉起 OmniBox 本体（/app/main）和投屏服务（7024）。
 *
 * 上游镜像是单进程的，这里做一个极薄的管理进程：
 *   - 上游退出 -> 本进程退出，交给 docker restart 策略处理；
 *   - 收到 SIGTERM/SIGINT -> 转发给上游，并让投屏服务收尾。
 */
import { spawn } from 'node:child_process';
import process from 'node:process';

const UPSTREAM_BIN = process.env.OMNIBOX_BIN || './main';
const UPSTREAM_CWD = process.env.OMNIBOX_CWD || '/app';

const log = (...args) => console.log('[boot]', ...args);

log(`启动上游：${UPSTREAM_BIN}（cwd=${UPSTREAM_CWD}）`);

let upstream;
try {
  upstream = spawn(UPSTREAM_BIN, [], {
    cwd: UPSTREAM_CWD,
    stdio: 'inherit',
    env: process.env,
  });
} catch (err) {
  log('上游启动失败', err?.message);
  process.exit(1);
}

upstream.on('error', (err) => {
  log('上游进程异常', err?.message);
});

upstream.on('exit', (code, signal) => {
  log(`上游退出 code=${code} signal=${signal}，容器随之退出`);
  process.exit(code === 0 ? 0 : 1);
});

let shuttingDown = false;
const shutdown = (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  log(`收到 ${signal}，正在停止`);
  try {
    upstream.kill(signal);
  } catch {}
  setTimeout(() => process.exit(0), 2500).unref();
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

try {
  const { main } = await import('./server.mjs');
  await main();
  log('投屏服务已就绪');
} catch (err) {
  // 投屏服务挂了不应该影响看片，记录下来继续跑上游
  log('投屏服务启动失败，OmniBox 本体继续运行：', err?.stack || err?.message);
}
