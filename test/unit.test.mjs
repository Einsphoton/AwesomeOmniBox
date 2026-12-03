import test from 'node:test';
import assert from 'node:assert/strict';

import { Relay } from '../src/relay.mjs';
import { parseDeviceDescription } from '../src/dlna/description.mjs';
import {
  buildDidlMetadata,
  buildProtocolInfo,
  parseSinkProtocolInfo,
  mimesSupportHls,
} from '../src/dlna/index.mjs';
import { planCast } from '../src/cast-plan.mjs';
import { SourceProbe, isLoopbackUrl, firstMediaUri } from '../src/source-probe.mjs';
import { buildEnvelope, parseTimeToSeconds, secondsToTime, extractTag } from '../src/dlna/control.mjs';
import { guessMime, ensureExtension } from '../src/server.mjs';

const relay = new Relay({ secret: 'unit-secret', userAgent: 'UA/1.0' });

const PLAYLIST = `#EXTM3U
#EXT-X-VERSION:3
#EXT-X-TARGETDURATION:4
#EXT-X-KEY:METHOD=AES-128,URI="key.bin"
#EXT-X-MAP:URI="init.mp4"
#EXTINF:4.0,
seg1.ts
#EXTINF:4.0,
sub/seg2.ts
#EXT-X-ENDLIST
`;

test('token 可以往返，且篡改后失效', () => {
  const token = relay.tokenFor('http://origin.test/a.m3u8', { referer: 'http://origin.test/' });
  const entry = relay.resolve(token);
  assert.ok(entry, 'token 应该能解析');
  assert.equal(entry.url, 'http://origin.test/a.m3u8');
  assert.equal(entry.headers.referer, 'http://origin.test/');

  const tampered = token.slice(0, -2) + 'ff';
  assert.equal(relay.resolve(tampered), null);
  assert.equal(relay.resolve('garbage'), null);
});

test('过期 token 直接拒绝', () => {
  const shortLived = new Relay({ secret: 's', ttl: -1 });
  const token = shortLived.tokenFor('http://origin.test/a.m3u8');
  assert.equal(shortLived.resolve(token), null);
});

test('m3u8 重写：相对路径、子目录、KEY、MAP 全部指回中转层', () => {
  const out = relay.rewritePlaylist(PLAYLIST, 'http://origin.test/a/b/master.m3u8', 'http://nas:7024', {});
  const lines = out.split('\n');

  const uriLine = lines.find((l) => l.startsWith('#EXT-X-KEY'));
  assert.match(uriLine, /URI="http:\/\/nas:7024\/r\/[^"]+"/);

  const keyUrl = /URI="([^"]+)"/.exec(uriLine)[1];
  const keyEntry = relay.resolve(keyUrl.split('/r/')[1].split('/')[0]);
  assert.equal(keyEntry.url, 'http://origin.test/a/b/key.bin');

  const segs = lines.filter((l) => l && !l.startsWith('#'));
  assert.equal(segs.length, 2);
  segs.forEach((line) => assert.match(line, /^http:\/\/nas:7024\/r\//));

  const second = relay.resolve(segs[1].split('/r/')[1].split('/')[0]);
  assert.equal(second.url, 'http://origin.test/a/b/sub/seg2.ts');
});

test('m3u8 重写保持原有注释行不变', () => {
  const out = relay.rewritePlaylist(PLAYLIST, 'http://o.test/x.m3u8', 'http://nas:7024', {});
  assert.match(out, /#EXT-X-VERSION:3/);
  assert.match(out, /#EXT-X-TARGETDURATION:4/);
  assert.match(out, /#EXT-X-ENDLIST/);
});

test('设备描述解析：识别 MediaRenderer 与相对 controlURL', () => {
  const xml = `<?xml version="1.0"?>
<root xmlns="urn:schemas-upnp-org:device-1-0">
  <device>
    <deviceType>urn:schemas-upnp-org:device:MediaRenderer:1</deviceType>
    <friendlyName>投影仪 &amp; 客厅</friendlyName>
    <manufacturer>XGIMI</manufacturer>
    <modelName>H6</modelName>
    <UDN>uuid:abc-123</UDN>
    <serviceList>
      <service>
        <serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType>
        <controlURL>/ctl/av</controlURL>
      </service>
      <service>
        <serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType>
        <controlURL>ctl/rc</controlURL>
      </service>
    </serviceList>
  </device>
</root>`;

  const [device] = parseDeviceDescription(xml, 'http://192.168.1.20:49152/description.xml');
  assert.equal(device.name, '投影仪 & 客厅');
  assert.equal(device.id, 'uuid:abc-123');
  assert.equal(device.services.avTransport.url, 'http://192.168.1.20:49152/ctl/av');
  assert.equal(device.services.renderingControl.url, 'http://192.168.1.20:49152/ctl/rc');
  assert.equal(device.model, 'H6');
});

test('设备描述解析：跳过没有 AVTransport 的普通设备', () => {
  const xml = `<root><device>
    <deviceType>urn:schemas-upnp-org:device:MediaServer:1</deviceType>
    <friendlyName>NAS</friendlyName>
    <serviceList><service>
      <serviceType>urn:schemas-upnp-org:service:ContentDirectory:1</serviceType>
      <controlURL>/cds</controlURL>
    </service></serviceList>
  </device></root>`;
  assert.equal(parseDeviceDescription(xml, 'http://x/d.xml').length, 0);
});

test('DIDL 元数据做了 XML 转义', () => {
  const didl = buildDidlMetadata({
    title: '片名 <测试> & "引号"',
    url: 'http://nas:7024/r/abc/video.ts?a=1&b=2',
    mime: 'video/mpeg',
  });
  assert.ok(didl.includes('&lt;测试&gt;'));
  assert.ok(didl.includes('&amp;'));
  assert.ok(didl.includes('object.item.videoItem'));
  assert.ok(didl.startsWith('<DIDL-Lite'));
  assert.ok(buildProtocolInfo('video/mp4').includes('DLNA.ORG_OP=01'));
});

test('SOAP 信封结构正确', () => {
  const env = buildEnvelope('urn:schemas-upnp-org:service:AVTransport:1', 'Seek', {
    InstanceID: 0,
    Unit: 'REL_TIME',
    Target: '00:01:30',
  });
  assert.match(env, /<u:Seek xmlns:u="urn:schemas-upnp-org:service:AVTransport:1">/);
  assert.match(env, /<Target>00:01:30<\/Target>/);
  assert.equal(extractTag(env, 'Unit'), 'REL_TIME');
});

test('时间换算', () => {
  assert.equal(parseTimeToSeconds('00:01:02'), 62);
  assert.equal(parseTimeToSeconds('01:00:00'), 3600);
  assert.equal(parseTimeToSeconds('NOT_IMPLEMENTED'), 0);
  assert.equal(secondsToTime(3725), '01:02:05');
  assert.equal(secondsToTime(-5), '00:00:00');
});

test('按扩展名推断 MIME', () => {
  assert.equal(guessMime('http://a/b/c.m3u8?x=1'), 'application/vnd.apple.mpegurl');
  assert.equal(guessMime('http://a/b/c.mp4'), 'video/mp4');
  assert.equal(guessMime('http://a/b/c.mkv'), 'video/x-matroska');
  assert.equal(guessMime('http://a/b/no-ext'), 'video/mp4');
});

test('无扩展名的投屏地址补上容器扩展名', () => {
  assert.equal(ensureExtension('abc123', 'video/mp4'), 'abc123.mp4');
  assert.equal(ensureExtension('index', 'application/vnd.apple.mpegurl'), 'index.m3u8');
  assert.equal(ensureExtension('stream', 'video/webm'), 'stream.webm');
  // 已有扩展名就原样保留
  assert.equal(ensureExtension('movie.mkv', 'video/x-matroska'), 'movie.mkv');
  assert.equal(ensureExtension('media', 'video/mpeg'), 'media.mp4');
});

// ---------------------------------------------------------------- 直连优先决策

test('能直连就直连，不碰中转', () => {
  const plan = planCast({
    requested: 'auto',
    hls: true,
    remuxAvailable: true,
    probe: { directOk: true, reason: '源站可匿名访问' },
  });
  assert.equal(plan.mode, 'source');
  assert.equal(plan.label, '直连源站');
});

test('电视声明不认 HLS：优先转封装兜底', () => {
  const base = { requested: 'auto', hls: true, probe: { directOk: true }, deviceSupportsHls: false };
  assert.equal(planCast({ ...base, remuxAvailable: true, allowRemux: true }).mode, 'remux');
  // 没有 ffmpeg 时只能退回中转
  assert.equal(planCast({ ...base, remuxAvailable: false }).mode, 'relay');
  // 用户关掉兼容模式
  assert.equal(planCast({ ...base, remuxAvailable: true, allowRemux: false }).mode, 'relay');
});

test('直连不可行：HLS 转封装，普通文件走中转', () => {
  const blocked = { directOk: false, reason: '源站要求防盗链头' };
  assert.equal(planCast({ hls: true, remuxAvailable: true, probe: blocked }).mode, 'remux');
  assert.equal(planCast({ hls: false, remuxAvailable: true, probe: blocked }).mode, 'relay');
  // 没有 ffmpeg 时 HLS 也只能中转
  assert.equal(planCast({ hls: true, remuxAvailable: false, probe: blocked }).mode, 'relay');
});

test('关掉「优先直连」不再尝试直连', () => {
  const plan = planCast({
    preferDirect: false,
    hls: false,
    probe: { directOk: true },
    remuxAvailable: true,
  });
  assert.equal(plan.mode, 'relay');
  assert.match(plan.reason, /关闭直连/);
});

test('手动模式优先生效', () => {
  const probe = { directOk: true };
  assert.equal(planCast({ requested: 'relay', probe }).mode, 'relay');
  assert.equal(planCast({ requested: 'remux', probe }).mode, 'remux');
  assert.equal(planCast({ requested: 'source', probe: { directOk: false } }).mode, 'source');
});

test('回环地址识别', () => {
  assert.equal(isLoopbackUrl('http://127.0.0.1:8080/a.m3u8'), true);
  assert.equal(isLoopbackUrl('http://localhost/a.mp4'), true);
  assert.equal(isLoopbackUrl('http://[::1]/a.mp4'), true);
  assert.equal(isLoopbackUrl('http://192.168.1.10:8080/a.mp4'), false);
  assert.equal(isLoopbackUrl('http://cdn.example.com/a.mp4'), false);
  assert.equal(isLoopbackUrl('not a url'), false);
});

test('从播放列表里取第一个分片地址', () => {
  const body = '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="key.bin"\nseg1.ts\nseg2.ts\n';
  assert.equal(firstMediaUri(body, 'http://a.test/x/y.m3u8'), 'http://a.test/x/seg1.ts');
  assert.equal(firstMediaUri('#EXTM3U\n', 'http://a.test/y.m3u8'), '');
});

test('SinkProtocolInfo 解析与 HLS 能力判断', () => {
  const mimes = parseSinkProtocolInfo(
    'http-get:*:video/mp4:*,http-get:*:video/mpeg:*,http-get:*:application/x-mpegURL:*',
  );
  assert.equal(mimes.has('video/mp4'), true);
  assert.equal(mimes.has('application/x-mpegurl'), true);
  assert.equal(mimesSupportHls(mimes), true);
  assert.equal(mimesSupportHls(parseSinkProtocolInfo('http-get:*:video/mp4:*')), false);
  assert.equal(mimesSupportHls(null), null);
  assert.equal(mimesSupportHls(parseSinkProtocolInfo('http-get:*:video/*:*')), true);
});

// ---------------------------------------------------------------- 直连探测

test('直连探测：要 Referer 的源站会被判定为「需要头」', async (t) => {
  const http = await import('node:http');
  const origin = http.createServer((req, res) => {
    if (!req.headers.referer) {
      res.writeHead(403);
      res.end('forbidden');
      return;
    }
    res.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' });
    res.end('#EXTM3U\n#EXTINF:4,\nseg.ts\n');
  });
  await new Promise((resolve) => origin.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => origin.close(resolve)));
  const port = origin.address().port;

  const probe = new SourceProbe({
    config: { probeLoopback: false, probeTimeout: 1500, probeCache: 0, tvUserAgent: 'TV/1.0' },
  });
  const result = await probe.inspect(`http://127.0.0.1:${port}/a.m3u8`, {
    headers: { referer: `http://127.0.0.1:${port}/` },
  });
  assert.equal(result.directOk, false);
  assert.equal(result.needHeaders, true);
  assert.equal(result.hls, true);
  assert.match(result.reason, /防盗链/);
});

test('直连探测：分片单独签名的播放列表不算可直连', async (t) => {
  const http = await import('node:http');
  const origin = http.createServer((req, res) => {
    if (req.url === '/master.m3u8') {
      res.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' });
      res.end('#EXTM3U\n#EXTINF:4,\nseg.ts\n');
      return;
    }
    res.writeHead(403);
    res.end('forbidden');
  });
  await new Promise((resolve) => origin.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => origin.close(resolve)));
  const port = origin.address().port;

  const probe = new SourceProbe({
    config: { probeLoopback: false, probeTimeout: 1500, probeCache: 0, tvUserAgent: 'TV/1.0' },
  });
  const result = await probe.inspect(`http://127.0.0.1:${port}/master.m3u8`);
  assert.equal(result.directOk, false);
  assert.match(result.reason, /分片/);
});

test('直连探测：回环地址默认直接判死', async () => {
  const probe = new SourceProbe({ config: { probeTimeout: 500, probeCache: 0, tvUserAgent: 'TV/1.0' } });
  const result = await probe.inspect('http://127.0.0.1:9/a.m3u8');
  assert.equal(result.directOk, false);
  assert.match(result.reason, /回环/);
});
