/**
 * 测试用的假 DLNA 渲染器：一个最小可用的 UPnP MediaRenderer。
 * 用来端到端验证「发现 -> SetAVTransportURI -> Play -> Seek -> Stop」全链路。
 */
import http from 'node:http';

const AV = 'urn:schemas-upnp-org:service:AVTransport:1';
const RC = 'urn:schemas-upnp-org:service:RenderingControl:1';
const CM = 'urn:schemas-upnp-org:service:ConnectionManager:1';

/** 默认假装是一台「能播 HLS 和 MP4」的电视 */
export const DEFAULT_SINK_PROTOCOL_INFO =
  'http-get:*:video/mp4:*,http-get:*:video/mpeg:*,http-get:*:application/vnd.apple.mpegurl:*';

function envelope(serviceType, action, inner) {
  return (
    '<?xml version="1.0" encoding="utf-8"?>' +
    '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" ' +
    's:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">' +
    `<s:Body><u:${action}Response xmlns:u="${serviceType}">${inner}</u:${action}Response></s:Body>` +
    '</s:Envelope>'
  );
}

function bodyTag(xml, name) {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml);
  return m ? m[1] : '';
}

export function createFakeRenderer({
  name = '客厅电视 4K',
  udn = 'uuid:fake-renderer-1',
  sinkProtocolInfo = DEFAULT_SINK_PROTOCOL_INFO,
  failFirstPlay = false,
} = {}) {
  /** @type {Array<{action:string, service:string, args:object}>} */
  const calls = [];
  const state = {
    transport: 'NO_MEDIA_PRESENT',
    position: 0,
    duration: 7200,
    volume: 30,
    currentUri: '',
    currentMetadata: '',
    plays: 0,
  };

  const description = () =>
    `<?xml version="1.0" encoding="utf-8"?>
<root xmlns="urn:schemas-upnp-org:device-1-0">
  <specVersion><major>1</major><minor>0</minor></specVersion>
  <device>
    <deviceType>urn:schemas-upnp-org:device:MediaRenderer:1</deviceType>
    <friendlyName>${name}</friendlyName>
    <manufacturer>FakeCorp</manufacturer>
    <modelName>TV-TEST-1000</modelName>
    <UDN>${udn}</UDN>
    <serviceList>
      <service>
        <serviceType>${AV}</serviceType>
        <serviceId>urn:upnp-org:serviceId:AVTransport</serviceId>
        <controlURL>/control/av</controlURL>
        <eventSubURL>/event/av</eventSubURL>
        <SCPDURL>/scpd/av.xml</SCPDURL>
      </service>
      <service>
        <serviceType>${RC}</serviceType>
        <serviceId>urn:upnp-org:serviceId:RenderingControl</serviceId>
        <controlURL>/control/rc</controlURL>
        <eventSubURL>/event/rc</eventSubURL>
        <SCPDURL>/scpd/rc.xml</SCPDURL>
      </service>
      ${
        sinkProtocolInfo === null
          ? ''
          : `<service>
        <serviceType>${CM}</serviceType>
        <serviceId>urn:upnp-org:serviceId:ConnectionManager</serviceId>
        <controlURL>/control/cm</controlURL>
        <eventSubURL>/event/cm</eventSubURL>
        <SCPDURL>/scpd/cm.xml</SCPDURL>
      </service>`
      }
    </serviceList>
  </device>
</root>`;

  const server = http.createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/description.xml') {
      res.writeHead(200, { 'content-type': 'text/xml' });
      res.end(description());
      return;
    }
    if (req.method === 'POST' && (req.url === '/control/av' || req.url === '/control/rc' || req.url === '/control/cm')) {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = Buffer.concat(chunks).toString('utf8');
      const soapAction = String(req.headers.soapaction || '').replace(/"/g, '');
      const [serviceType, action] = soapAction.split('#');
      calls.push({ action, service: serviceType, args: body });

      const instance = '0';
      let inner = '';
      switch (action) {
        case 'SetAVTransportURI':
          state.currentUri = bodyTag(body, 'CurrentURI');
          state.currentMetadata = bodyTag(body, 'CurrentURIMetaData');
          break;
        case 'Play':
          state.plays += 1;
          // 模拟「直连地址电视播不了」：第一次 Play 静默失败，停在 NO_MEDIA_PRESENT
          if (failFirstPlay && state.plays === 1) {
            state.transport = 'NO_MEDIA_PRESENT';
            break;
          }
          state.transport = 'PLAYING';
          break;
        case 'Pause':
          state.transport = 'PAUSED_PLAYBACK';
          break;
        case 'Stop':
          state.transport = 'STOPPED';
          break;
        case 'Seek': {
          const target = bodyTag(body, 'Target');
          const [h, m, s] = target.split(':').map(Number);
          state.position = (h || 0) * 3600 + (m || 0) * 60 + (s || 0);
          break;
        }
        case 'GetTransportInfo':
          inner = `<CurrentTransportState>${state.transport}</CurrentTransportState>`;
          break;
        case 'GetPositionInfo':
          inner =
            `<TrackDuration>${toTime(state.duration)}</TrackDuration>` +
            `<RelTime>${toTime(state.position)}</RelTime>` +
            `<TrackURI>${state.currentUri}</TrackURI>`;
          break;
        case 'GetProtocolInfo':
          inner =
            '<SourceProtocolInfo></SourceProtocolInfo>' +
            `<SinkProtocolInfo>${sinkProtocolInfo || ''}</SinkProtocolInfo>`;
          break;
        case 'GetVolume':
          inner = `<CurrentVolume>${state.volume}</CurrentVolume>`;
          break;
        case 'SetVolume':
          state.volume = Number(bodyTag(body, 'DesiredVolume')) || 0;
          break;
        default:
          break;
      }
      res.writeHead(200, { 'content-type': 'text/xml' });
      res.end(envelope(serviceType || AV, action, instance.length ? inner : ''));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  return {
    calls,
    state,
    get deviceId() {
      return udn;
    },
    async start(port = 0) {
      await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
      const actual = server.address().port;
      this.port = actual;
      this.descriptionUrl = `http://127.0.0.1:${actual}/description.xml`;
      return this;
    },
    async stop() {
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

function toTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export default createFakeRenderer;
