/**
 * 测试用的假源站：给一个带鉴权头、相对路径、key 的 m3u8，外加一个支持 Range 的 mp4。
 */
import http from 'node:http';

const PLAYLIST = `#EXTM3U
#EXT-X-VERSION:3
#EXT-X-TARGETDURATION:4
#EXT-X-MEDIA-SEQUENCE:0
#EXT-X-KEY:METHOD=AES-128,URI="key.bin"
#EXTINF:4.0,
seg1.ts
#EXTINF:4.0,
sub/seg2.ts
#EXT-X-ENDLIST
`;

const MP4_HEAD = Buffer.alloc(2048, 0x41);
const SEGMENT = Buffer.alloc(1024, 0x47);

// 放在子目录里、用相对分片名，用来验证 302 之后的基准地址
const REDIRECT_PLAYLIST = `#EXTM3U
#EXT-X-VERSION:3
#EXT-X-TARGETDURATION:4
#EXT-X-MEDIA-SEQUENCE:0
#EXTINF:4.0,
seg2.ts
#EXT-X-ENDLIST
`;

export function createFakeOrigin() {
  const requests = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    requests.push({ path: url.pathname, headers: req.headers });

    // 模拟防盗链：带正确 Referer 才放行
    if (url.pathname === '/protected.m3u8' && !req.headers.referer) {
      res.writeHead(403);
      res.end('forbidden');
      return;
    }

    if (url.pathname === '/redirect.m3u8') {
      res.writeHead(302, { location: '/sub/master.m3u8' });
      res.end();
      return;
    }
    if (url.pathname === '/sub/master.m3u8') {
      res.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' });
      res.end(REDIRECT_PLAYLIST);
      return;
    }

    if (url.pathname === '/master.m3u8' || url.pathname === '/protected.m3u8') {
      res.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' });
      res.end(PLAYLIST);
      return;
    }
    if (url.pathname === '/key.bin') {
      res.writeHead(200, { 'content-type': 'application/octet-stream' });
      res.end(Buffer.from('0123456789abcdef'));
      return;
    }
    if (url.pathname === '/seg1.ts' || url.pathname === '/sub/seg2.ts') {
      res.writeHead(200, { 'content-type': 'video/mp2t', 'content-length': SEGMENT.length });
      res.end(SEGMENT);
      return;
    }
    if (url.pathname === '/movie.mp4') {
      const range = req.headers.range;
      if (range) {
        const m = /bytes=(\d+)-(\d+)?/.exec(range);
        const start = Number(m?.[1] || 0);
        const end = m?.[2] ? Number(m[2]) : MP4_HEAD.length - 1;
        const chunk = MP4_HEAD.subarray(start, end + 1);
        res.writeHead(206, {
          'content-type': 'video/mp4',
          'content-range': `bytes ${start}-${end}/${MP4_HEAD.length}`,
          'content-length': chunk.length,
          'accept-ranges': 'bytes',
        });
        res.end(chunk);
        return;
      }
      res.writeHead(200, {
        'content-type': 'video/mp4',
        'content-length': MP4_HEAD.length,
        'accept-ranges': 'bytes',
      });
      res.end(MP4_HEAD);
      return;
    }
    if (url.pathname === '/secret.m3u8') {
      // 没有扩展名线索的播放列表，只能靠内容嗅探
      res.writeHead(200, { 'content-type': 'text/plain', 'content-length': Buffer.byteLength(PLAYLIST) });
      res.end(PLAYLIST);
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });

  return {
    requests,
    async start(port = 0) {
      await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
      this.port = server.address().port;
      this.base = `http://127.0.0.1:${this.port}`;
      return this;
    },
    async stop() {
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

export default createFakeOrigin;
