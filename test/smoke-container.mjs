/**
 * 容器冒烟：对着一个**已经跑起来**的镜像验证注入是否成功。
 *
 *   docker run -d -p 7023:7023 -p 7024:7024 omnibox-cast
 *   APP_URL=http://127.0.0.1:7023 CAST_URL=http://127.0.0.1:7024 node test/smoke-container.mjs
 *
 * 验证点：index.html 注入成功、cast.js 能加载、页面能跨端口访问投屏服务、播放器容器出现后按钮能挂上。
 */
import { chromium } from 'playwright-core';

const APP_URL = process.env.APP_URL || 'http://127.0.0.1:7023';
const CAST_URL = process.env.CAST_URL || 'http://127.0.0.1:7024';
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

let failed = false;
const check = (ok, message) => {
  console.log(`${ok ? '✅' : '❌'} ${message}`);
  if (!ok) failed = true;
};

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', (err) => errors.push(String(err)));

await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);

const info = await page.evaluate(async () => {
  const out = { boot: window.OMNIBOX_CAST || null, api: typeof window.omniboxCast, health: null, error: null };
  try {
    const res = await fetch((window.OMNIBOX_CAST?.base || '') + '/health');
    out.health = await res.json();
  } catch (err) {
    out.error = String(err);
  }
  return out;
});

check(Boolean(info.boot), `index.html 里注入了引导脚本（base=${info.boot?.base}）`);
check(info.api === 'object', 'cast.js 已加载（window.omniboxCast 可用）');
check(info.health?.ok === true, `页面能访问投屏服务（remux=${info.health?.capabilities?.remux}）`);

const mounted = await page.evaluate(async () => {
  const div = document.createElement('div');
  div.className = 'art-video-player';
  div.style.cssText = 'position:relative;width:800px;height:450px;background:#000';
  document.body.appendChild(div);
  await new Promise((resolve) => setTimeout(resolve, 900));
  const host = div.querySelector('.obx-cast-host');
  const fab = host?.shadowRoot?.querySelector('.obx-fab');
  return { hasHost: Boolean(host), hasFab: Boolean(fab), text: fab?.textContent?.trim() || '' };
});
check(mounted.hasHost && mounted.hasFab, `播放器出现后按钮自动挂载（“${mounted.text}”）`);
check(errors.length === 0, `页面无脚本错误${errors.length ? `：${errors[0]}` : ''}`);

await browser.close();
console.log(failed ? '\n❌ 容器冒烟失败' : `\n✅ 容器冒烟通过（${APP_URL} / ${CAST_URL}）`);
process.exit(failed ? 1 : 0);
