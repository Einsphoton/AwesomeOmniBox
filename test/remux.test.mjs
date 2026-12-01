/**
 * 兼容模式测试：真 ffmpeg + 真 HLS，验证 HLS → MPEG-TS 转封装能出流。
 *
 * 没有 ffmpeg 的环境（CI 精简镜像）会自动跳过。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createFakeRenderer } from './fixtures/fake-renderer.mjs';

const FFMPEG = process.env.CAST_FFMPEG || 'ffmpeg';
const hasFfmpeg = spawnSync(FFMPEG, ['-version'], { encoding: 'utf8' }).status === 0;

const MIME = {
  '.m3u8': 'application/vnd.apple.mpegurl',
  '.ts': 'video/mp2t',
};

function serveDir(dir) {
  const server = http.createServer(async (req, res) => {
    const name = decodeURIComponent(new URL(req.url, 'http://x').pathname.replace(/^\//, ''));
    if (!name || name.includes('..')) {
      res.writeHead(404);
      res.end();
      return;
    }
    try {
      const data = await readFile(join(dir, name));
      const ext = name.slice(name.lastIndexOf('.'));
      res.writeHead(200, {
        'content-type': MIME[ext] || 'application/octet-stream',
        'content-length': data.length,
      });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  return server;
}

test('ffmpeg 把 HLS 转封装成 MPEG-TS', { skip: !hasFfmpeg && '环境里没有 ffmpeg' }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'obx-hls-'));
  const out = join(dir, 'index.m3u8');

  const gen = spawnSync(
    FFMPEG,
    [
      '-hide_banner',
      '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=10',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100',
      '-t', '4',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '10', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-f', 'hls', '-hls_time', '1', '-hls_list_size', '0',
      '-hls_segment_filename', join(dir, 'seg%d.ts'),
      out,
    ],
    { encoding: 'utf8' },
  );
  if (gen.status !== 0) {
    await rm(dir, { recursive: true, force: true });
    t.skip(`ffmpeg 无法生成测试素材: ${gen.stderr?.slice(0, 200)}`);
    return;
  }

  const files = await readdir(dir);
  assert.ok(files.includes('index.m3u8'));
  assert.ok(files.some((f) => f.endsWith('.ts')), '应该生成了分片');

  const origin = serveDir(dir);
  await new Promise((resolve) => origin.listen(0, '127.0.0.1', resolve));
  const originBase = `http://127.0.0.1:${origin.address().port}`;

  const renderer = await createFakeRenderer({ name: '老投影仪' }).start();

  // 用一个不常见的高位端口，避免和宿主机上正在跑的容器撞车
  process.env.CAST_PORT = String(17000 + Math.floor(Math.random() * 1000));
  process.env.CAST_REMUX = '1';
  process.env.CAST_FFMPEG = FFMPEG;
  process.env.CAST_SEED_DEVICES = renderer.descriptionUrl;
  process.env.CAST_SSDP = '0';
process.env.CAST_DISCOVERY_TIMEOUT = '150';
  process.env.CAST_LOG_LEVEL = 'error';

  const { main, server } = await import('../src/server.mjs');
  await main();
  const bridge = `http://127.0.0.1:${server.address().port}`;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await renderer.stop();
    await new Promise((resolve) => origin.close(resolve));
    await rm(dir, { recursive: true, force: true });
  });

  const health = await (await fetch(`${bridge}/health`)).json();
  assert.equal(health.capabilities.remux, true, 'health 应该报告 ffmpeg 可用');

  const devices = await (await fetch(`${bridge}/api/devices?refresh=1`)).json();
  assert.equal(devices.devices.length, 1);

  const castRes = await fetch(`${bridge}/api/cast`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      deviceId: devices.devices[0].id,
      url: `${originBase}/index.m3u8`,
      title: '转封装测试',
      mode: 'remux',
    }),
  });
  const cast = await castRes.json();
  assert.equal(castRes.status, 200, JSON.stringify(cast));
  assert.equal(cast.session.mode, 'remux');
  assert.equal(cast.session.seekable, false);
  assert.match(renderer.state.currentUri, /\/ts\//);

  const streamRes = await fetch(renderer.state.currentUri);
  assert.equal(streamRes.status, 200);
  assert.match(streamRes.headers.get('content-type'), /mpeg/);
  assert.equal(streamRes.headers.get('transfermode.dlna.org'), 'Streaming');

  // 读一点出来，验证是真正的 MPEG-TS（每 188 字节一个 0x47 同步字节）
  const reader = streamRes.body.getReader();
  let buffer = Buffer.alloc(0);
  const deadline = Date.now() + 20000;
  while (buffer.length < 188 * 8 && Date.now() < deadline) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer = Buffer.concat([buffer, Buffer.from(value)]);
  }
  await reader.cancel().catch(() => {});

  assert.ok(buffer.length > 0, '转封装应该输出数据');
  assert.equal(buffer[0], 0x47, '首字节应为 TS 同步字节');
  assert.equal(buffer[188], 0x47, '第二个 TS 包也应同步');
});
