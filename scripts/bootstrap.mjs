#!/usr/bin/env node
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runtimeDir = path.join(root, '.runtime');
const pnpmDir = path.join(runtimeDir, 'pnpm');
const pnpmBin = path.join(pnpmDir, 'node_modules', 'pnpm', 'bin', 'pnpm.cjs');
const args = new Set(process.argv.slice(2));
const dev = args.has('--dev');
const noBuild = args.has('--no-build');
const noOpen = args.has('--no-open') || process.env.AURORA_NO_OPEN === '1';
const version = '10.34.9';

const log = (message) => console.log(`\x1b[36m[aurora]\x1b[0m ${message}`);
const fail = (message) => {
  console.error(`\x1b[31m[aurora]\x1b[0m ${message}`);
  process.exit(1);
};

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ...(options.env || {}) },
    shell: options.shell || false,
  });
  if (result.error) fail(result.error.message);
  if (result.status !== 0) process.exit(result.status || 1);
  return result;
}

function ensurePnpm() {
  if (fs.existsSync(pnpmBin)) return;
  log('首次运行：安装本地 pnpm（不会污染全局环境）');
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  run(npm, ['install', '--prefix', pnpmDir, `pnpm@${version}`, '--no-audit', '--no-fund', '--loglevel=error'], {
    shell: process.platform === 'win32',
  });
  if (!fs.existsSync(pnpmBin)) fail('pnpm 安装失败，请检查网络或 npm 配置');
}

function installDependencies() {
  log('检查项目依赖…');
  run(process.execPath, [pnpmBin, 'install', '--frozen-lockfile', '--config.confirmModulesPurge=false'], {
    env: { CI: 'true' },
  });
}

function build() {
  log('生成内置脚本快照…');
  run(process.execPath, [path.join(root, 'scripts', 'embed-builtin.mjs')]);
  if (noBuild) return;
  log('构建 Web 与服务端…');
  run(process.execPath, [pnpmBin, '--filter', '@aurora/web', 'build']);
  run(process.execPath, [pnpmBin, '--filter', '@aurora/server', 'build']);
}

function canListen(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => server.close(() => resolve(true)));
    server.listen(port);
  });
}

async function pickPort(start = 8080) {
  for (let port = start; port < start + 40; port += 1) {
    if (await canListen(port)) return port;
  }
  fail('找不到空闲端口，请设置 PORT 或关闭占用 8080 的程序');
}

function openBrowser(url) {
  if (noOpen) return;
  log(`打开浏览器：${url}`);
  if (process.platform === 'darwin') {
    spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
  } else if (process.platform === 'win32') {
    spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } else {
    spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  }
}

async function waitFor(url, timeoutMs = 60_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return true;
    } catch {
      // server is still booting
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  return false;
}

function killTree(child) {
  if (!child || child.killed) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    child.kill('SIGTERM');
  }
}

function printBanner(url) {
  console.log('');
  console.log('  \x1b[33m极光影视 · Aurora\x1b[0m');
  console.log(`  \x1b[36m${url}\x1b[0m`);
  console.log('  按 Ctrl+C 停止服务。');
  console.log('');
}

async function main() {
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 20) fail(`需要 Node.js 20+，当前为 ${process.version}`);
  fs.mkdirSync(runtimeDir, { recursive: true });
  log(`Node ${process.version} · ${process.platform}/${process.arch}`);
  ensurePnpm();
  installDependencies();

  if (dev) {
    build();
    const port = await pickPort(Number(process.env.PORT || 8080));
    const webPort = 5173;
    const dataDir = path.join(root, 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    log(`开发模式：Hub :${port}，Web :${webPort}`);
    const server = spawn(process.execPath, [pnpmBin, '--filter', '@aurora/server', 'dev'], {
      cwd: root,
      stdio: 'inherit',
      env: {
        ...process.env,
        PORT: String(port),
        AURORA_DATA_DIR: dataDir,
        AURORA_WEB_DIR: path.join(root, 'web', 'dist'),
      },
    });
    const web = spawn(
      process.execPath,
      [pnpmBin, '--filter', '@aurora/web', 'dev', '--', '--host', '127.0.0.1', '--port', String(webPort)],
      {
        cwd: root,
        stdio: 'inherit',
        env: { ...process.env, VITE_PROXY_TARGET: `http://127.0.0.1:${port}` },
      },
    );
    const url = `http://127.0.0.1:${webPort}`;
    const stop = () => { killTree(server); killTree(web); };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    server.on('exit', () => { killTree(web); process.exit(0); });
    web.on('exit', () => { killTree(server); process.exit(0); });
    await waitFor(`${url}/`, 45_000);
    printBanner(url);
    openBrowser(url);
    return;
  }

  build();
  const port = await pickPort(Number(process.env.PORT || 8080));
  const url = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(root, 'server', 'dist', 'index.mjs')], {
    cwd: root,
    stdio: 'inherit',
    env: {
      ...process.env,
      PORT: String(port),
      AURORA_DATA_DIR: path.join(root, 'data'),
      AURORA_WEB_DIR: path.join(root, 'web', 'dist'),
      AURORA_ASSETS_DIR: path.join(root, 'web', 'public'),
    },
  });
  const stop = () => child.kill('SIGINT');
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  child.on('exit', (code) => process.exit(code ?? 0));
  const ready = await waitFor(`${url}/api/health`);
  if (!ready) {
    console.error('\x1b[31m[aurora]\x1b[0m 服务启动超时，请查看上方日志。');
  } else {
    printBanner(url);
    openBrowser(url);
  }
}

main().catch((error) => fail(error?.stack || String(error)));
