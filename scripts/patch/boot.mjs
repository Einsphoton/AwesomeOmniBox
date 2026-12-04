/**
 * 原生 OmniBox 镜像的「投屏补丁」入口。
 *
 * 不替换镜像、不改上游二进制，只在容器启动时做三件事：
 *   1. 往 /app/static/index.html 里注入一段 loader（幂等，带备份）；
 *   2. 用原来的方式启动 OmniBox 本体（/app/main）；
 *   3. 在 7024 上启动投屏服务（DLNA 发现、直连下发、必要时中转/转封装）。
 *
 * 用法（docker-compose 里）：
 *   volumes:
 *     - /你的目录/omnibox-cast-patch:/opt/cast-patch:ro
 *   entrypoint: ["node", "/opt/cast-patch/boot.mjs"]
 *
 * 环境变量：
 *   OMNIBOX_CWD      OmniBox 工作目录，默认 /app
 *   OMNIBOX_BIN      上游可执行文件，默认 /app/main
 *   OMNIBOX_INDEX    要注入的页面，默认 /app/static/index.html
 *   CAST_PORT        投屏服务端口，默认 7024（前端注入的也是这个端口）
 *   CAST_WEB_DIR     前端静态目录，补丁模式下自动指向本目录的 web/
 */
import { spawn } from 'node:child_process';
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('./', import.meta.url)); // 补丁目录，如 /opt/cast-patch/
const APP = process.env.OMNIBOX_CWD || '/app';
const BIN = process.env.OMNIBOX_BIN || `${APP}/main`;
const INDEX = process.env.OMNIBOX_INDEX || `${APP}/static/index.html`;
const PORT = String(process.env.CAST_PORT || 7024);
const MARKER = 'omnibox-cast-loader';

const log = (...args) => console.log('[cast-patch]', ...args);

async function readVersion() {
  try {
    const pkg = JSON.parse(await readFile(`${HERE}package.json`, 'utf8'));
    return String(pkg.version || '1.0.0');
  } catch {
    return '1.0.0';
  }
}

function loaderSnippet(version) {
  return `
    <!-- ${MARKER} start（由 omnibox-cast 补丁注入，可安全删除） -->
    <script>
      (function () {
        var PORT = ${JSON.stringify(PORT)};
        var BASE = location.protocol + '//' + location.hostname + ':' + PORT;
        window.OMNIBOX_CAST = { port: PORT, base: BASE, version: ${JSON.stringify(version)} };
        var s = document.createElement('script');
        s.src = BASE + '/cast.js?v=' + ${JSON.stringify(version)};
        s.async = true;
        s.onerror = function () {
          if (window.console) console.warn('[omnibox-cast] 投屏服务未连接：' + BASE);
        };
        (document.head || document.documentElement).appendChild(s);
      })();
    </script>
    <!-- ${MARKER} end -->
`;
}

/** 注入 loader。重复启动不会叠加；找不到 </head> 就退化到 </body>，都没有就放弃。 */
async function patchIndex(version) {
  let html;
  try {
    html = await readFile(INDEX, 'utf8');
  } catch (err) {
    log(`读不到 ${INDEX}，跳过注入：${err.message}`);
    return false;
  }
  if (html.includes(MARKER)) {
    log('前端 loader 已存在，跳过注入');
    return true;
  }
  let marker = '</head>';
  let idx = html.lastIndexOf(marker);
  if (idx === -1) {
    marker = '</body>';
    idx = html.lastIndexOf(marker);
  }
  if (idx === -1) {
    log('index.html 里找不到 </head> 或 </body>，上游结构可能变了，跳过注入');
    return false;
  }
  try {
    await copyFile(INDEX, `${INDEX}.orig`);
  } catch {
    /* 备份失败不影响注入 */
  }
  const patched = html.slice(0, idx) + loaderSnippet(version) + html.slice(idx);
  await writeFile(INDEX, patched, 'utf8');
  log(`已注入投屏 loader（端口 ${PORT}）-> ${INDEX}`);
  return true;
}

/**
 * 爬虫注入：内置源（补丁目录 spiders/）+ 用户自定义源（/app/data/cast-spiders）。
 * 放后台跑，等上游把 SQLite 表建好；失败只影响源数量，不影响看片。
 */
function seedSpiders() {
  const disabled = /^(0|false|no|off)$/i.test(String(process.env.CAST_SEED_SPIDERS || '1').trim());
  if (disabled) {
    log('爬虫注入已禁用（CAST_SEED_SPIDERS=0）');
    return;
  }
  const env = {
    ...process.env,
    // 补丁目录里自带的内置脚本
    CAST_SPIDERS: process.env.CAST_SPIDERS || `${HERE}spiders`,
    // 用户自己的脚本目录，默认 /app/data/cast-spiders
    OMNIBOX_DATA: process.env.OMNIBOX_DATA || `${APP}/data`,
  };
  try {
    const child = spawn('python3', [`${HERE}scripts/seed-spiders.py`], { stdio: 'inherit', env });
    child.on('error', (err) => log('爬虫注入启动失败：', err.message));
    child.on('exit', (code) => log(`爬虫注入${code === 0 ? '完成' : `退出码 ${code}`}`));
  } catch (err) {
    log('爬虫注入异常：', err.message);
  }
}

/** 启动 OmniBox 本体：保持和官方镜像一致的工作目录与环境变量 */
function startUpstream() {
  log(`启动 OmniBox：${BIN}（cwd=${APP}）`);
  const child = spawn(BIN, [], { cwd: APP, stdio: 'inherit', env: process.env });
  child.on('error', (err) => {
    log('OmniBox 启动失败：', err.message);
    process.exit(1);
  });
  child.on('exit', (code, signal) => {
    log(`OmniBox 退出 code=${code} signal=${signal}，容器随之退出`);
    process.exit(code === null ? 0 : code);
  });
  return child;
}

await patchIndex(await readVersion());

const upstream = startUpstream();

// 上游开始建库后注入，首次安装时表还不存在，脚本内部会等
seedSpiders();

// 投屏服务和 OmniBox 同容器、同进程树；挂了也不影响看片
try {
  // 前端资源在补丁目录的 web/ 下
  process.env.CAST_WEB_DIR = `${HERE}web`;
  const { main: startCast } = await import('./src/server.mjs');
  await startCast({ port: Number(PORT), host: '0.0.0.0' });
  log(`投屏服务已就绪：http://0.0.0.0:${PORT}`);
} catch (err) {
  log('投屏服务启动失败（OmniBox 本体继续运行）：', err?.stack || err?.message);
}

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
