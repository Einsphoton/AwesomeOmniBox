/**
 * 构建期注入：往上游镜像的 /app/static/index.html 里塞一段引导脚本。
 *
 * 为什么要构建期改：上游是闭源的编译产物，前端已经打好包，没有源码可改。
 * 我们只在 index.html 末尾加一段无侵入的 loader，由它去加载 7024 上的 cast.js。
 *
 * 用法：node scripts/patch-static.mjs /app/static/index.html [端口]
 */
import { readFile, writeFile, copyFile } from 'node:fs/promises';
import process from 'node:process';

const MARKER = 'omnibox-cast-loader';
// 版本号从 package.json 读，避免和运行时 config.version 漂移
const VERSION = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version;

const target = process.argv[2] || '/app/static/index.html';
const port = String(process.argv[3] || process.env.CAST_PORT || 7024);

function snippet() {
  return `
    <!-- ${MARKER} start（由 omnibox-cast 构建时注入，可安全删除） -->
    <script>
      (function () {
        var PORT = ${JSON.stringify(port)};
        var BASE = location.protocol + '//' + location.hostname + ':' + PORT;
        window.OMNIBOX_CAST = { port: PORT, base: BASE, version: ${JSON.stringify(VERSION)} };
        var s = document.createElement('script');
        s.src = BASE + '/cast.js?v=' + ${JSON.stringify(VERSION)};
        s.async = true;
        s.onerror = function () {
          // 投屏服务没起来时不打扰播放，用户点按钮时前端会再提示一次
          if (window.console) console.warn('[omnibox-cast] 投屏服务未连接：' + BASE);
        };
        (document.head || document.documentElement).appendChild(s);
      })();
    </script>
    <!-- ${MARKER} end -->
`;
}

const html = await readFile(target, 'utf8');

if (html.includes(MARKER)) {
  console.log(`[patch-static] 已注入过，跳过：${target}`);
  process.exit(0);
}

// 优先插到 </head>（loader 更早执行，抓播放地址更稳），
// 上游万一没有 head 就退化到 </body>，都没有则直接报错，绝不悄悄失败。
let marker = '</head>';
let idx = html.lastIndexOf(marker);
if (idx === -1) {
  marker = '</body>';
  idx = html.lastIndexOf(marker);
}
if (idx === -1) {
  console.error(`[patch-static] 在 ${target} 里找不到 </head> 或 </body>，上游结构可能变了`);
  process.exit(1);
}

await copyFile(target, `${target}.orig`);
const patched = html.slice(0, idx) + snippet() + html.slice(idx);
await writeFile(target, patched, 'utf8');

console.log(`[patch-static] 已注入投屏 loader（端口 ${port}）-> ${target}`);
