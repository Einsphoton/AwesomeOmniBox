import test from 'node:test';
import assert from 'node:assert/strict';

import { Relay } from '../src/relay.mjs';
import { parseDeviceDescription } from '../src/dlna/description.mjs';
import { buildDidlMetadata, buildProtocolInfo } from '../src/dlna/index.mjs';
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
