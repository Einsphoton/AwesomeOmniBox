/**
 * 兼容模式：用 ffmpeg 把 HLS（m3u8）实时转封装成 MPEG-TS 一路推出去。
 *
 * 为什么需要：
 *   绝大多数国产电视 / 投影仪的 DLNA 只有 MP4、MPEG-TS 解码能力，给它 m3u8 直接不播。
 *   转封装（-c copy）几乎不吃 CPU，只是换容器，画质无损。
 *
 * 没有 ffmpeg 时该功能自动降级，前端会把「兼容模式」置灰。
 */
import { spawn } from 'node:child_process';
import { log as rootLog } from './log.mjs';

const DLNA_TS_FEATURES = 'DLNA.ORG_PN=MPEG_TS_HD_NA;DLNA.ORG_OP=01;DLNA.ORG_CI=1;DLNA.ORG_FLAGS=01700000000000000000000000000000';

export class Remuxer {
  constructor({ config, log = rootLog }) {
    this.config = config;
    this.log = log.child('[remux]');
    this.available = false;
    this.procCount = 0;
    /** @type {Set<import('node:child_process').ChildProcess>} */
    this.children = new Set();
  }

  async probe() {
    if (!this.config.remuxEnabled) {
      this.log.info('兼容模式已通过 CAST_REMUX=0 关闭');
      return false;
    }
    this.available = await new Promise((resolve) => {
      let settled = false;
      let proc;
      try {
        proc = spawn(this.config.ffmpegPath, ['-version'], { stdio: ['ignore', 'pipe', 'pipe'] });
      } catch {
        resolve(false);
        return;
      }
      const done = (value) => {
        if (settled) return;
        settled = true;
        try {
          proc.kill('SIGKILL');
        } catch {}
        resolve(value);
      };
      proc.on('error', () => done(false));
      proc.stdout?.on('data', (buf) => {
        if (buf.toString().includes('ffmpeg version')) done(true);
      });
      proc.on('close', () => done(false));
      setTimeout(() => done(false), 4000);
    });
    this.log.info(this.available ? `ffmpeg 就绪（${this.config.ffmpegPath}）` : '未找到 ffmpeg，兼容模式不可用');
    return this.available;
  }

  /**
   * 把源地址转封装成 MPEG-TS 流。
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   */
  stream(req, res, { url, headers = {} }) {
    if (!this.available) {
      res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('兼容模式不可用（容器内没有 ffmpeg）');
      return;
    }

    const headerLines = Object.entries(headers)
      .filter(([key]) => /^(referer|origin|cookie)$/i.test(key))
      .map(([key, value]) => `${key}: ${value}`)
      .join('\r\n');

    const args = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-user_agent',
      this.config.userAgent,
    ];
    if (headerLines) args.push('-headers', `${headerLines}\r\n`);
    args.push(
      '-reconnect',
      '1',
      '-reconnect_streamed',
      '1',
      '-reconnect_delay_max',
      '5',
      '-i',
      url,
      '-c',
      'copy',
      '-sn',
      '-dn',
      '-f',
      'mpegts',
      '-muxdelay',
      '0.1',
      'pipe:1',
    );

    res.writeHead(200, {
      'content-type': 'video/mpeg',
      'transfermode.dlna.org': 'Streaming',
      'contentfeatures.dlna.org': DLNA_TS_FEATURES,
      'access-control-allow-origin': '*',
      'cache-control': 'no-store',
      connection: 'close',
    });

    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    const child = spawn(this.config.ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    this.children.add(child);
    this.procCount += 1;
    this.log.debug('启动转封装', url.slice(0, 120));

    let stderrTail = '';
    child.stderr.on('data', (buf) => {
      stderrTail = (stderrTail + buf.toString()).slice(-800);
    });

    child.stdout.pipe(res);

    const cleanup = (reason) => {
      if (!this.children.has(child)) return;
      this.children.delete(child);
      this.procCount -= 1;
      try {
        child.kill('SIGKILL');
      } catch {}
      if (reason) this.log.debug('转封装结束', reason, stderrTail.trim().split('\n').pop() || '');
    };

    child.on('error', (err) => {
      this.log.warn('ffmpeg 启动失败', err.message);
      cleanup('spawn-error');
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
    child.on('close', (code) => cleanup(`code=${code}`));
    child.stdout.on('error', () => cleanup('stdout-error'));
    req.on('close', () => cleanup('client-close'));
    res.on('close', () => cleanup('res-close'));
  }

  disposeAll() {
    for (const child of this.children) {
      try {
        child.kill('SIGKILL');
      } catch {}
    }
    this.children.clear();
  }
}

export default Remuxer;
