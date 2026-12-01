/**
 * UI 测试页面：模拟 OmniBox 播放页的 DOM（ArtPlayer 的外壳），
 * 用来验证 cast.js 能挂上按钮、能搜到设备、能发起投屏。
 */
import http from 'node:http';
import { readFile } from 'node:fs/promises';

const PAGE = (bridge, origin) => `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>测试影片 - OmniBox</title>
  <style>
    body { margin: 0; background: #0b0d12; color: #fff; font-family: -apple-system, "PingFang SC", sans-serif; }
    .wrap { padding: 32px; }
    .art-video-player {
      position: relative; width: 960px; height: 540px; background: #000;
      border-radius: 8px; overflow: hidden;
    }
    .art-video-player video { width: 100%; height: 100%; object-fit: contain; }
    .art-controls { position: absolute; left: 0; right: 0; bottom: 0; height: 56px;
      background: linear-gradient(transparent, rgba(0,0,0,.7)); z-index: 40; }
    .hint { margin-top: 18px; color: #8b93a7; font-size: 13px; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="art-video-player" id="player">
      <video id="v" playsinline muted autoplay src="/demo.mp4"></video>
      <div class="art-controls"></div>
    </div>
    <div class="hint">这是用于自动化测试的假播放页，真实环境里是 OmniBox 的 ArtPlayer。</div>
  </div>

  <script>
    // 模拟 hls.js 去拉 m3u8：cast.js 会从 fetch/XHR 里把地址抓出来
    fetch(${JSON.stringify(origin + '/master.m3u8')}).then(function (r) { return r.text(); }).catch(function () {});
  </script>
  <script>window.OMNIBOX_CAST = { base: ${JSON.stringify(bridge)}, port: new URL(${JSON.stringify(bridge)}).port, version: '1.0.0' };</script>
  <script src="${bridge}/cast.js"></script>
</body>
</html>`;

export function createUiPage({ bridge, origin, demoPath = '' }) {
  const server = http.createServer((req, res) => {
    if (req.url === '/' || req.url.startsWith('/?')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(PAGE(bridge, origin));
      return;
    }
    if (req.url === '/demo.mp4' && demoPath) {
      readFile(demoPath)
        .then((data) => {
          res.writeHead(200, { 'content-type': 'video/mp4', 'content-length': data.length, 'accept-ranges': 'bytes' });
          res.end(data);
        })
        .catch(() => {
          res.writeHead(404);
          res.end();
        });
      return;
    }
    if (req.url === '/favicon.ico') {
      res.writeHead(204);
      res.end();
      return;
    }
    res.writeHead(404);
    res.end();
  });
  return {
    async start(port = 0) {
      await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
      this.port = server.address().port;
      this.url = `http://127.0.0.1:${this.port}/`;
      return this;
    },
    async stop() {
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

export default createUiPage;
