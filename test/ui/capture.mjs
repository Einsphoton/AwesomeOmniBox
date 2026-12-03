/**
 * UI 冒烟 + 截图：用真实 Chrome 打开假播放页，验证投屏按钮、设备面板、投屏中的界面。
 *
 *   npm run test:ui
 *
 * 产出截图在 test/ui/out/，构建镜像前用肉眼扫一眼即可。
 */
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright-core';
import { createFakeRenderer } from '../fixtures/fake-renderer.mjs';
import { createFakeOrigin } from '../fixtures/fake-origin.mjs';
import { createUiPage } from './fixture.mjs';

const OUT = new URL('./out/', import.meta.url);
const outPath = (name) => fileURLToPath(new URL(name, OUT));
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

process.env.CAST_LOG_LEVEL = 'warn';
process.env.CAST_SSDP = '0';
process.env.CAST_DISCOVERY_TIMEOUT = '150';

const renderer = await createFakeRenderer({ name: '客厅电视 4K' }).start();
const origin = await createFakeOrigin().start();

process.env.CAST_PORT = '0';
process.env.CAST_SEED_DEVICES = renderer.descriptionUrl;
// 演示片源在 127.0.0.1 上，关掉回环检查才能截图到「直连源站」的界面
process.env.CAST_PROBE_LOOPBACK = '0';

const { server, main } = await import('../../src/server.mjs');
// 走真实启动路径：会探测 ffmpeg、启动设备发现，和容器里的 boot 一致
await main({ port: 0, host: '127.0.0.1' });
const bridge = `http://127.0.0.1:${server.address().port}`;

// 生成一段真实可播的测试视频：让 UI 用例走 video.currentSrc 这条路径，截图也好看
const demoPath = join(tmpdir(), 'obx-ui-demo.mp4');
if (spawnSync('ffmpeg', ['-version']).status === 0) {
  spawnSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc2=size=960x540:rate=25',
    '-t', '10', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
    demoPath,
  ]);
}

const page = await createUiPage({ bridge, origin, demoPath }).start();
await mkdir(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
const tab = await context.newPage();

const errors = [];
tab.on('pageerror', (err) => errors.push(String(err)));
tab.on('console', (msg) => {
  // 过滤掉静态资源 404 之类的噪音，只关心真正的脚本错误
  if (msg.type() !== 'error') return;
  const text = msg.text();
  if (/Failed to load resource/i.test(text)) return;
  errors.push(text);
});

let failed = false;
const check = (ok, message) => {
  console.log(`${ok ? '✅' : '❌'} ${message}`);
  if (!ok) failed = true;
};

await tab.goto(page.url, { waitUntil: 'networkidle' });
await tab.waitForTimeout(600);

// 1. 按钮挂上去了
const fab = tab.locator('button.obx-fab');
await fab.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
check(await fab.isVisible(), '播放器上出现了「投屏」按钮');
await tab.screenshot({ path: outPath('01-button.png') });

// 2. 打开面板，能搜到设备
await fab.click();
await tab.waitForTimeout(1200);
const deviceName = await tab.locator('.obx-device-name').first().textContent().catch(() => null);
const deviceCount = await tab.locator('.obx-device').count();
check(deviceName === '客厅电视 4K' && deviceCount === 1, `设备列表里只有假设备（${deviceCount} 台：${deviceName}）`);
await tab.screenshot({ path: outPath('02-devices.png') });

// 3. 点击设备 -> 投屏成功，进入遥控界面
await tab.locator('.obx-device').first().click();
await tab.waitForTimeout(1500);
const nowName = await tab.locator('.obx-now-name').textContent().catch(() => null);
const castUri = renderer.state.currentUri;
check(nowName === '客厅电视 4K', `进入投屏中界面（${nowName}）`);
const modeBadge = await tab.locator('.obx-mode').textContent().catch(() => null);
check(!castUri.includes('/r/') && castUri.includes('/demo.mp4'), `电视收到的是源站地址（直连）：${castUri}`);
check(modeBadge === '直连源站', `面板显示链路：${modeBadge}`);
check(renderer.state.transport === 'PLAYING', `电视已开始播放（${renderer.state.transport}）`);

// 4. 播一会儿，进度条能更新
await tab.waitForTimeout(2200);
const state = await tab.locator('.obx-state').textContent();
check(Boolean(state), `状态文案：${state}`);
await tab.screenshot({ path: outPath('03-casting-direct.png') });

// 4.5 直连不顺畅时一键改用中转
await tab.locator('.obx-link').click();
await tab.waitForTimeout(1200);
const relayedUri = renderer.state.currentUri;
const relayBadge = await tab.locator('.obx-mode').textContent().catch(() => null);
check(relayedUri.includes('/r/'), `点「改用中转」后电视改从中转地址取流：${relayedUri.split('/').slice(0, 4).join('/')}/…`);
check(relayBadge === '服务端中转', `面板链路切换为：${relayBadge}`);
await tab.screenshot({ path: outPath('03b-casting-relay.png') });

// 5. 刷新页面：服务端会话还在，面板应恢复遥控界面而不是设备列表
await tab.reload({ waitUntil: 'networkidle' });
await tab.locator('button.obx-fab').click();
await tab.waitForTimeout(1400);
const restoredName = await tab.locator('.obx-now-name').textContent().catch(() => null);
check(restoredName === '客厅电视 4K', `刷新页面后恢复遥控界面（${restoredName}）`);
await tab.screenshot({ path: outPath('04-restored.png') });

// 6. 停止投屏
await tab.locator('.obx-ctrl.is-danger').click();
await tab.waitForTimeout(1200);
check(renderer.state.transport === 'STOPPED', '点停止后电视停止播放');
await tab.screenshot({ path: outPath('05-stopped.png') });

check(errors.length === 0, `页面无 JS 报错${errors.length ? `：${errors.slice(0, 3).join(' | ')}` : ''}`);

await browser.close();
await page.stop();
await new Promise((resolve) => server.close(resolve));
await renderer.stop();
await origin.stop();

console.log(failed ? '\n❌ UI 冒烟测试有失败项' : '\n✅ UI 冒烟测试全部通过，截图见 test/ui/out/');
process.exit(failed ? 1 : 0);
