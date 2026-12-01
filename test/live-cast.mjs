/**
 * 真机验证：把本地生成的一个测试视频投到你指定的电视 / 投影仪上，N 秒后自动停止。
 *
 *   node test/live-cast.mjs --list
 *   node test/live-cast.mjs --match 投影 --seconds 10
 *
 * 需要宿主机有 ffmpeg（用来现场生成一个 8 秒的测试片源）。
 * 也可以投自己的地址：
 *   node test/live-cast.mjs --match 客厅 --url http://192.168.1.5:8000/movie.mp4
 */
import http from 'node:http';
import os from 'node:os';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { DlnaProvider } from '../src/dlna/index.mjs';
import { config } from '../src/config.mjs';

function arg(name, fallback) {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx === -1) return fallback;
  const value = process.argv[idx + 1];
  return value && !value.startsWith('--') ? value : true;
}

const provider = new DlnaProvider({ config: { ...config, discoveryTimeout: 4000 } });
const devices = await provider.discover({ refresh: true });

if (!devices.length) {
  console.log('没有搜到 DLNA 设备。确认电视和电脑在同一网段，并打开了「多屏互动 / DLNA」。');
  process.exit(1);
}

if (arg('list', false)) {
  devices.forEach((d, i) => console.log(`${i}. ${d.name}  (${d.manufacturer || ''} ${d.model || ''})  ${d.services.avTransport?.url}`));
  process.exit(0);
}

const match = String(arg('match', ''));
const device = match
  ? devices.find((d) => d.name.includes(match))
  : devices[0];

if (!device) {
  console.log(`没有找到名字包含「${match}」的设备。可用：${devices.map((d) => d.name).join(' / ')}`);
  process.exit(1);
}

const seconds = Number(arg('seconds', 8));
let url = arg('url', null);
let cleanup = async () => {};

if (!url) {
  const dir = await mkdtemp(join(tmpdir(), 'obx-live-'));
  const gen = spawnSync(
    'ffmpeg',
    [
      '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=24',
      '-f', 'lavfi', '-i', 'sine=frequency=440',
      '-t', '12',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-f', 'hls', '-hls_time', '1', '-hls_list_size', '0',
      '-hls_segment_filename', join(dir, 'seg%d.ts'),
      join(dir, 'index.m3u8'),
    ],
    { encoding: 'utf8' },
  );
  if (gen.status !== 0) {
    console.error('ffmpeg 生成测试片源失败：', gen.stderr?.slice(0, 300));
    process.exit(1);
  }

  const server = http.createServer(async (req, res) => {
    const name = new URL(req.url, 'http://x').pathname.replace(/^\//, '');
    try {
      const data = await readFile(join(dir, name));
      res.writeHead(200, {
        'content-type': name.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp2t',
        'content-length': data.length,
      });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((r) => server.listen(0, '0.0.0.0', r));
  const port = server.address().port;
  const lanIp = pickLanIp(device.services.avTransport?.url);
  url = `http://${lanIp}:${port}/index.m3u8`;
  console.log(`测试片源：${url}`);
  cleanup = async () => {
    await new Promise((r) => server.close(r));
    await rm(dir, { recursive: true, force: true });
  };
}

console.log(`投屏到「${device.name}」，${seconds} 秒后停止…`);
await provider.play(device, { url, mime: 'application/vnd.apple.mpegurl', title: 'OmniBox Cast 测试' });

await new Promise((r) => setTimeout(r, seconds * 1000));
const status = await provider.status(device).catch(() => ({}));
console.log('设备状态：', JSON.stringify(status));
await provider.stop(device).catch(() => {});
console.log('已停止。');
await cleanup();
process.exit(0);

/** 挑一台和设备同网段的网卡地址 */
function pickLanIp(deviceControlUrl) {
  let target = null;
  try {
    target = new URL(deviceControlUrl).hostname;
  } catch {}
  const prefix = target ? target.split('.').slice(0, 3).join('.') : '';
  const candidates = [];
  for (const infos of Object.values(os.networkInterfaces())) {
    for (const info of infos || []) {
      if (info.family !== 'IPv4' || info.internal) continue;
      candidates.push(info.address);
    }
  }
  return candidates.find((ip) => ip.startsWith(`${prefix}.`)) || candidates[0] || '127.0.0.1';
}
