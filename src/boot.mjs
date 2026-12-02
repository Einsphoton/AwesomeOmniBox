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
const SEED_SCRIPT = process.env.CAST_SEED_SCRIPT || '/opt/cast/scripts/seed-spiders.py';

const log = (...args) => console.log('[boot]', ...args);

/**
 * 内置爬虫源注入：等上游把 SQLite 表建好后，写入/修复「电影人生」「电影天堂」。
 * 放后台跑，不阻塞看片；失败也只是少两个内置源，不影响上游。
 */
function seedBuiltinSpiders() {
  const disabled = /^(0|false|no|off)$/i.test(String(process.env.CAST_SEED_SPIDERS || '1').trim());
  if (disabled) {
    log('内置爬虫注入已禁用（CAST_SEED_SPIDERS=0）');
    return;
  }
  try {
    const child = spawn('python3', [SEED_SCRIPT], { stdio: 'inherit', env: process.env });
    child.on('error', (err) => log('内置爬虫注入启动失败', err?.message));
    child.on('exit', (code) => log(`内置爬虫注入${code === 0 ? '完成' : `退出码 ${code}`}`));
  } catch (err) {
    log('内置爬虫注入异常', err?.message);
  }
}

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

// 上游开始建库/迁移后再注入，避免首次安装时表还不存在
seedBuiltinSpiders();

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
