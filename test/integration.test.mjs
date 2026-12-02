import test from 'node:test';
import assert from 'node:assert/strict';
import { createFakeRenderer } from './fixtures/fake-renderer.mjs';
import { createFakeOrigin } from './fixtures/fake-origin.mjs';

/**
 * 端到端：假源站 + 假电视 + 真投屏服务。
 * 覆盖「搜设备 -> 投屏 -> 重写播放列表 -> 拉分片 -> 控制 -> 停止」。
 */
test('DLNA 投屏全链路', async (t) => {
  const renderer = await createFakeRenderer({ name: '客厅电视 4K' }).start();
  const origin = await createFakeOrigin().start();

  process.env.CAST_PORT = '0';
  process.env.CAST_SEED_DEVICES = renderer.descriptionUrl;
  process.env.CAST_SSDP = '0';
process.env.CAST_DISCOVERY_TIMEOUT = '150';
  process.env.CAST_DISCOVERY_CACHE = '1';
  process.env.CAST_LOG_LEVEL = 'error';

  const { server } = await import('../src/server.mjs');
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const bridgePort = server.address().port;
  const bridge = `http://127.0.0.1:${bridgePort}`;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await renderer.stop();
    await origin.stop();
  });

  const json = async (path, init) => {
    const res = await fetch(bridge + path, init);
    const body = await res.json().catch(() => ({}));
    return { status: res.status, body };
  };

  // 1. 健康检查
  const health = await json('/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.ok, true);
  assert.equal(health.body.capabilities.dlna, true);

  // 2. 发现设备（CAST_SEED_DEVICES 兜底；如果局域网里真有电视，列表里会多出来，不影响断言）
  const devices = await json('/api/devices?refresh=1', { method: 'GET' });
  assert.equal(devices.status, 200);
  const device = devices.body.devices.find((d) => d.name === '客厅电视 4K');
  assert.ok(device, `设备列表里应该有假渲染器: ${JSON.stringify(devices.body)}`);
  assert.equal(device.protocol, 'dlna');
  assert.equal(device.supportsVolume, true);

  // 3. 发起投屏（HLS 直链模式）
  const cast = await json('/api/cast', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      deviceId: device.id,
      url: `${origin.base}/master.m3u8`,
      title: '测试影片',
      mode: 'direct',
    }),
  });
  assert.equal(cast.status, 200, JSON.stringify(cast.body));
  assert.equal(cast.body.session.mode, 'direct');
  assert.equal(cast.body.session.deviceName, '客厅电视 4K');

  // 电视实际收到的是中转地址
  const setUriCall = renderer.calls.find((c) => c.action === 'SetAVTransportURI');
  assert.ok(setUriCall, '应该收到 SetAVTransportURI');
  assert.match(renderer.state.currentUri, new RegExp(`^${bridge}/r/`));
  assert.ok(renderer.calls.some((c) => c.action === 'Play'), '应该收到 Play');
  // DIDL 元数据里带着标题
  assert.match(renderer.state.currentMetadata, /测试影片|&lt;|object\.item\.videoItem/);

  // 4. 中转层返回重写后的播放列表
  const playlistRes = await fetch(renderer.state.currentUri);
  assert.equal(playlistRes.status, 200);
  assert.match(playlistRes.headers.get('content-type'), /mpegurl/);
  const playlist = await playlistRes.text();
  assert.match(playlist, /^#EXTM3U/);
  const mediaLines = playlist.split('\n').filter((l) => l && !l.startsWith('#'));
  assert.equal(mediaLines.length, 2);
  mediaLines.forEach((line) => assert.match(line, new RegExp(`^${bridge}/r/`)));

  const keyLine = playlist.split('\n').find((l) => l.startsWith('#EXT-X-KEY'));
  assert.match(keyLine, new RegExp(`URI="${bridge}/r/`));

  // 5. 分片能拉通，并且带了源站要求的 Referer
  const segRes = await fetch(mediaLines[0]);
  assert.equal(segRes.status, 200);
  const segBytes = Buffer.from(await segRes.arrayBuffer());
  assert.equal(segBytes.length, 1024);
  const segRequest = origin.requests.find((r) => r.path === '/seg1.ts');
  assert.ok(segRequest, '源站应该收到分片请求');
  assert.equal(segRequest.headers.referer, `${origin.base}/`);

  // 6. 控制：进度跳转 / 音量 / 状态
  const seek = await json('/api/control', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'seek', value: 30 }),
  });
  assert.equal(seek.status, 200);
  assert.equal(renderer.state.position, 30);

  const volume = await json('/api/control', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'volume', value: 42 }),
  });
  assert.equal(volume.status, 200);
  assert.equal(renderer.state.volume, 42);

  const session = await json('/api/session');
  assert.equal(session.body.session.transport, 'PLAYING');
  assert.equal(session.body.session.position, 30);
  assert.equal(session.body.session.volume, 42);
  assert.equal(session.body.session.seekable, true);

  // 7. MP4 直链 + Range 透传
  const castMp4 = await json('/api/cast', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      deviceId: device.id,
      url: `${origin.base}/movie.mp4`,
      mode: 'direct',
    }),
  });
  assert.equal(castMp4.status, 200);
  const rangeRes = await fetch(renderer.state.currentUri, { headers: { range: 'bytes=0-99' } });
  assert.equal(rangeRes.status, 206);
  assert.equal(rangeRes.headers.get('content-range'), 'bytes 0-99/2048');
  assert.equal((await rangeRes.arrayBuffer()).byteLength, 100);

  // 7.5 源站 302 到子目录：m3u8 里的相对分片要按最终地址解析，不能按原始地址
  const castRedirect = await json('/api/cast', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      deviceId: device.id,
      url: `${origin.base}/redirect.m3u8`,
      mode: 'direct',
    }),
  });
  assert.equal(castRedirect.status, 200);
  const redirectPlaylist = await (await fetch(renderer.state.currentUri)).text();
  const redirectLine = redirectPlaylist.split('\n').find((l) => l && !l.startsWith('#'));
  const redirectSeg = await fetch(redirectLine);
  assert.equal(redirectSeg.status, 200, `302 后的相对分片应该能拉到：${redirectLine}`);
  assert.equal((await redirectSeg.arrayBuffer()).byteLength, 1024);

  // 8. 停止投屏
  const stop = await json('/api/stop', { method: 'POST' });
  assert.equal(stop.status, 200);
  assert.equal(stop.body.session, null);
  assert.equal(renderer.state.transport, 'STOPPED');
});

test('无效 token / 非法地址会被拒绝', async (t) => {
  process.env.CAST_PORT = '0';
  process.env.CAST_LOG_LEVEL = 'error';
  const { server } = await import('../src/server.mjs');
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const bridge = `http://127.0.0.1:${server.address().port}`;
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const bad = await fetch(`${bridge}/r/not-a-token/x.ts`);
  assert.equal(bad.status, 410);

  const res = await fetch(`${bridge}/api/cast`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ deviceId: 'x', url: 'file:///etc/passwd' }),
  });
  assert.equal(res.status, 400);
});
