import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeRenderer, DEFAULT_SINK_PROTOCOL_INFO } from './fixtures/fake-renderer.mjs';
import { createFakeOrigin } from './fixtures/fake-origin.mjs';
import { sleep } from '../src/util.mjs';

/**
 * 端到端：假源站 + 假电视 + 真投屏服务。
 *
 * 重点覆盖「直连优先」：
 *   - 源站可匿名访问 -> 电视拿到的是源站地址本身，服务端不中转；
 *   - 源站要防盗链   -> 自动退回中转；
 *   - 直连没开播     -> 自动退回中转；
 *   - 手动切换中转   -> 控制接口可用。
 */

process.env.CAST_PORT = '0';
process.env.CAST_SSDP = '0';
process.env.CAST_DISCOVERY_TIMEOUT = '150';
process.env.CAST_DISCOVERY_CACHE = '1';
process.env.CAST_LOG_LEVEL = 'error';
// 测试里源站就在 127.0.0.1，关掉回环检查才能验证直连
process.env.CAST_PROBE_LOOPBACK = '0';
// 把「直连没开播」的检查间隔压到毫秒级，避免测试等 15 秒
process.env.CAST_FALLBACK_DELAY = '150';
process.env.CAST_FALLBACK_CHECKS = '2';

const tv = await createFakeRenderer({
  name: '客厅电视 4K',
  udn: 'uuid:fake-renderer-1',
  sinkProtocolInfo: DEFAULT_SINK_PROTOCOL_INFO,
}).start();

// 只认 MP4/MPEG-TS 的老投影仪：SinkProtocolInfo 里没有 HLS
const projector = await createFakeRenderer({
  name: '老投影仪 1080P',
  udn: 'uuid:fake-projector',
  sinkProtocolInfo: 'http-get:*:video/mp4:*,http-get:*:video/mpeg:*',
}).start();

const origin = await createFakeOrigin().start();

process.env.CAST_SEED_DEVICES = `${tv.descriptionUrl},${projector.descriptionUrl}`;

const { server, main } = await import('../src/server.mjs');
// 走和容器一致的启动路径：会探测 ffmpeg，转封装用例才有意义
await main({ port: 0, host: '127.0.0.1' });
const bridge = `http://127.0.0.1:${server.address().port}`;

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await tv.stop();
  await projector.stop();
  await origin.stop();
});

const json = async (path, init) => {
  const res = await fetch(bridge + path, init);
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
};

const post = (path, payload) =>
  json(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload || {}),
  });

async function stopCast() {
  await post('/api/stop');
}

async function pickDevice(name) {
  const devices = await json('/api/devices?refresh=1');
  assert.equal(devices.status, 200);
  const device = devices.body.devices.find((d) => d.name === name);
  assert.ok(device, `设备列表里应该有 ${name}: ${JSON.stringify(devices.body)}`);
  return device;
}

test('健康检查暴露直连能力', async () => {
  const health = await json('/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.ok, true);
  assert.equal(health.body.capabilities.dlna, true);
  assert.equal(health.body.capabilities.direct, true);
  assert.equal(health.body.defaults.preferDirect, true);
});

test('源站可匿名访问：电视直接拿源站地址，服务端不中转', async () => {
  const device = await pickDevice('客厅电视 4K');
  assert.equal(device.supportsVolume, true);

  const cast = await post('/api/cast', {
    deviceId: device.id,
    url: `${origin.base}/master.m3u8`,
    title: '测试影片',
    mode: 'auto',
  });
  assert.equal(cast.status, 200, JSON.stringify(cast.body));
  const session = cast.body.session;
  assert.equal(session.mode, 'source', '默认应当直连源站');
  assert.equal(session.modeLabel, '直连源站');
  assert.equal(session.direct, true);
  assert.equal(session.seekable, true);
  assert.equal(session.targetUrl, `${origin.base}/master.m3u8`);

  // 电视收到的就是源站地址，而不是 /r/ 中转地址
  assert.equal(tv.state.currentUri, `${origin.base}/master.m3u8`);
  assert.equal(tv.state.currentMetadata.includes('测试影片'), true);
  assert.ok(tv.calls.some((c) => c.action === 'Play'));

  // 控制：进度 / 音量 / 状态
  const seek = await post('/api/control', { action: 'seek', value: 30 });
  assert.equal(seek.status, 200);
  assert.equal(tv.state.position, 30);

  const volume = await post('/api/control', { action: 'volume', value: 42 });
  assert.equal(volume.status, 200);
  assert.equal(tv.state.volume, 42);

  const snapshot = await json('/api/session');
  assert.equal(snapshot.body.session.transport, 'PLAYING');
  assert.equal(snapshot.body.session.volume, 42);

  await stopCast();
  assert.equal(tv.state.transport, 'STOPPED');

  // MP4 直链同样直连
  const mp4 = await post('/api/cast', {
    deviceId: device.id,
    url: `${origin.base}/movie.mp4`,
    mode: 'auto',
  });
  assert.equal(mp4.status, 200, JSON.stringify(mp4.body));
  assert.equal(mp4.body.session.mode, 'source');
  assert.equal(tv.state.currentUri, `${origin.base}/movie.mp4`);
  await stopCast();
});

test('源站要防盗链：自动退回中转，播放列表与分片都带 Referer', async () => {
  const device = await pickDevice('客厅电视 4K');
  const cast = await post('/api/cast', {
    deviceId: device.id,
    url: `${origin.base}/protected.m3u8`,
    headers: { referer: `${origin.base}/`, 'user-agent': 'Mozilla/5.0 test' },
    mode: 'auto',
    allowRemux: false,
  });
  assert.equal(cast.status, 200, JSON.stringify(cast.body));
  assert.equal(cast.body.session.mode, 'relay');
  assert.match(cast.body.session.reason, /防盗链|HTTP 403/);

  assert.match(tv.state.currentUri, new RegExp(`^${bridge}/r/`));
  const playlistRes = await fetch(tv.state.currentUri);
  assert.equal(playlistRes.status, 200);
  assert.match(playlistRes.headers.get('content-type'), /mpegurl/);
  const playlist = await playlistRes.text();
  assert.match(playlist, /^#EXTM3U/);

  const mediaLines = playlist.split('\n').filter((l) => l && !l.startsWith('#'));
  assert.equal(mediaLines.length, 2);
  mediaLines.forEach((line) => assert.match(line, new RegExp(`^${bridge}/r/`)));

  const segRes = await fetch(mediaLines[0]);
  assert.equal(segRes.status, 200);
  assert.equal((await segRes.arrayBuffer()).byteLength, 1024);
  const segRequest = [...origin.requests].reverse().find((r) => r.path === '/seg1.ts');
  assert.ok(segRequest, '源站应该收到分片请求');
  assert.equal(segRequest.headers.referer, `${origin.base}/`);

  await stopCast();
});

test('关闭「优先直连」时按老逻辑走中转', async () => {
  const device = await pickDevice('客厅电视 4K');
  const cast = await post('/api/cast', {
    deviceId: device.id,
    url: `${origin.base}/master.m3u8`,
    mode: 'auto',
    preferDirect: false,
    allowRemux: false,
  });
  assert.equal(cast.status, 200, JSON.stringify(cast.body));
  assert.equal(cast.body.session.mode, 'relay');
  assert.match(tv.state.currentUri, new RegExp(`^${bridge}/r/`));
  await stopCast();
});

test('手动切换到中转：控制接口能重投且保留会话', async () => {
  const device = await pickDevice('客厅电视 4K');
  const cast = await post('/api/cast', {
    deviceId: device.id,
    url: `${origin.base}/master.m3u8`,
    mode: 'auto',
    allowRemux: false,
  });
  assert.equal(cast.body.session.mode, 'source');

  const switched = await post('/api/control', { action: 'fallback' });
  assert.equal(switched.status, 200, JSON.stringify(switched.body));
  assert.equal(switched.body.session.mode, 'relay');
  assert.equal(switched.body.session.fallback.from, 'source');
  assert.match(tv.state.currentUri, new RegExp(`^${bridge}/r/`));
  await stopCast();
});

test('直连静默失败：几秒后自动退回中转', async () => {
  const picky = await createFakeRenderer({
    name: '挑食的电视',
    udn: 'uuid:fake-picky',
    failFirstPlay: true,
  }).start();
  try {
    // 新设备要能被发现，临时塞进种子
    const { config } = await import('../src/config.mjs');
    config.seedDevices.push(picky.descriptionUrl);

    const device = await pickDevice('挑食的电视');
    const cast = await post('/api/cast', {
      deviceId: device.id,
      url: `${origin.base}/master.m3u8`,
      mode: 'auto',
      allowRemux: false,
    });
    assert.equal(cast.status, 200, JSON.stringify(cast.body));
    assert.equal(cast.body.session.mode, 'source');

    // 150ms * 2 次检查 + 重投，留足余量
    await sleep(1200);
    const snapshot = await json('/api/session');
    assert.equal(snapshot.body.session.mode, 'relay', '直连没开播应该自动改用中转');
    assert.equal(snapshot.body.session.fallback.from, 'source');
    assert.equal(picky.state.transport, 'PLAYING');
    await stopCast();
  } finally {
    await picky.stop();
  }
});

test('电视声明不支持 HLS：兼容模式改走转封装', async (t) => {
  const health = await json('/health');
  if (!health.body.capabilities.remux) {
    t.skip('镜像里没有 ffmpeg，跳过转封装用例');
    return;
  }
  const device = await pickDevice('老投影仪 1080P');
  const cast = await post('/api/cast', {
    deviceId: device.id,
    url: `${origin.base}/master.m3u8`,
    mode: 'auto',
    allowRemux: true,
  });
  assert.equal(cast.status, 200, JSON.stringify(cast.body));
  assert.equal(cast.body.session.mode, 'remux');
  assert.match(projector.state.currentUri, new RegExp(`^${bridge}/ts/`));
  await stopCast();
});

test('无效 token / 非法地址会被拒绝', async () => {
  const bad = await fetch(`${bridge}/r/not-a-token/x.ts`);
  assert.equal(bad.status, 410);

  const res = await post('/api/cast', { deviceId: 'x', url: 'file:///etc/passwd' });
  assert.equal(res.status, 400);

  const unknownMode = await post('/api/cast', {
    deviceId: (await pickDevice('客厅电视 4K')).id,
    url: `${origin.base}/master.m3u8`,
    mode: 'nope',
  });
  assert.equal(unknownMode.status, 400);
});
