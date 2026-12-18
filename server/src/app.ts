import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { cors } from 'hono/cors';
import { serveStatic } from '@hono/node-server/serve-static';
import { z } from 'zod';
import type { AppSettings, FavoriteItem, HistoryItem, VodItem } from '../../shared/api';
import { config, paths } from './env';
import { store } from './store';
import { toPublicSource } from './services/sources';
import {
  aggregatedHome,
  sourceHome,
  categoryList,
  detail,
  play,
  searchAll,
  searchOne,
} from './services/aggregate';
import {
  deleteSource,
  importFromRepo,
  importFromUrl,
  listSources,
  probeSource,
  refreshSource,
  requireSource,
  updateSource,
} from './services/sources';
import { scanRepo } from './services/catalog';
import { lookupRating } from './services/ratings';
import { updateAllSources } from './services/updater';
import { listCastTargets, registerCastDevice, sendCast, unregisterCastDevice } from './services/cast';
import { handleImageProxy, handleProxy } from './services/proxy';

const startedAt = Date.now();

function okJson(c: any, data: unknown, status = 200) {
  return c.json({ ok: true, data }, status);
}

function publicSettings(): Omit<AppSettings, 'publicBaseUrl'> {
  const { publicBaseUrl: _ignored, ...rest } = store.settings;
  return rest;
}

function historyKey(sourceId: string, vodId: string) {
  return `${sourceId}:${vodId}`;
}

const sourcePatchSchema = z.object({
  name: z.string().min(1).max(60).optional(),
  group: z.string().max(60).optional(),
  enabled: z.boolean().optional(),
  indexs: z.boolean().optional(),
  order: z.number().optional(),
  env: z.record(z.string()).optional(),
});

const settingsSchema = z
  .object({
    siteName: z.string().min(1).max(40).optional(),
    tagline: z.string().max(120).optional(),
    imageProxy: z.boolean().optional(),
    ambientLight: z.boolean().optional(),
    autoUpdateSources: z.boolean().optional(),
    playback: z
      .object({
        preferProxy: z.boolean().optional(),
        autoPlayNext: z.boolean().optional(),
        rememberProgress: z.boolean().optional(),
        seekStep: z.number().min(5).max(60).optional(),
      })
      .optional(),
  })
  .partial();

export function createApp() {
  const app = new Hono();

  app.use('*', async (c, next) => {
    c.header('X-Aurora-Version', config.version);
    await next();
  });

  app.use(
    '/api/*',
    cors({
      origin: '*',
      allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Range', 'X-Aurora-Token'],
      exposeHeaders: ['Content-Length', 'Content-Range', 'Accept-Ranges'],
    }),
  );

  app.get('/api/ping', (c) => c.text('aurora'));
  app.get('/api/health', (c) =>
    okJson(c, {
      name: 'Aurora',
      version: config.version,
      engine: config.runtime,
      local: config.localOnly,
      sources: store.data.sources.length,
      enabledSources: store.data.sources.filter((source) => source.enabled).length,
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      platform: `${process.platform}/${process.arch}`,
      time: new Date().toISOString(),
    }),
  );

  app.get('/api/settings', (c) => okJson(c, publicSettings()));
  app.patch('/api/settings', async (c) => {
    const patch = settingsSchema.parse(await c.req.json());
    const settings = store.updateSettings(patch as Partial<AppSettings>);
    const { publicBaseUrl: _ignored, ...rest } = settings;
    return okJson(c, rest);
  });

  app.get('/api/cast/targets', async (c) => okJson(c, await listCastTargets(c.req.query('refresh') === '1')));

  app.post('/api/cast/register', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const target = registerCastDevice({
      deviceId: body.deviceId,
      name: body.name,
      ip: body.ip,
      port: Number(body.port || 8898),
      platform: body.platform,
      remoteIp: c.req.header('x-forwarded-for')?.split(',')[0]?.trim(),
    });
    return okJson(c, target);
  });

  app.post('/api/cast/unregister', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    if (typeof body.deviceId === 'string') unregisterCastDevice(body.deviceId);
    return okJson(c, { removed: true });
  });

  app.post('/api/cast/send', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    if (typeof body.targetId !== 'string' || typeof body.url !== 'string') {
      throw new HTTPException(400, { message: '缺少投屏目标或播放地址' });
    }
    return okJson(c, await sendCast(body.targetId, {
      url: body.url,
      headers: body.headers && typeof body.headers === 'object' ? body.headers : {},
      title: String(body.title || '正在播放'),
      episode: body.episode ? String(body.episode) : undefined,
      poster: body.poster ? String(body.poster) : undefined,
      position: Number(body.position || 0),
      hls: body.hls === true,
    }));
  });

  app.get('/api/stats', (c) =>
    okJson(c, {
      ...store.stats(),
      dataDir: config.dataDir,
      runtime: config.runtime,
      cacheFiles: fs.existsSync(paths.cacheDir) ? fs.readdirSync(paths.cacheDir).length : 0,
      webDevHint: fs.existsSync(path.join(config.webDir, 'index.html'))
        ? '已找到前端构建产物'
        : '未找到前端构建产物，请运行 pnpm build',
    }),
  );

  /* ---------------- sources ---------------- */

  app.get('/api/sources', (c) => okJson(c, listSources()));

  app.post('/api/sources/import', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const repo = typeof body.repo === 'string' ? body.repo : '';
    const url = typeof body.url === 'string' ? body.url : '';
    const paths = Array.isArray(body.paths) ? body.paths.map(String) : undefined;
    const env = body.env && typeof body.env === 'object' ? body.env : undefined;
    const enabled = body.enabled !== false;
    if (repo) {
      return okJson(c, await importFromRepo({ repo, paths, env, enabled }));
    }
    if (url) {
      return okJson(
        c,
        await importFromUrl({
          url,
          name: typeof body.name === 'string' ? body.name : undefined,
          group: typeof body.group === 'string' ? body.group : undefined,
          env,
        }),
      );
    }
    return c.json({ ok: false, error: { code: 'bad_request', message: '请提供 repo 或 url' } }, 400);
  });

  app.post('/api/sources/update', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    return okJson(c, await updateAllSources(Boolean(body.force)));
  });

  app.post('/api/sources/reorder', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const ids: string[] = Array.isArray(body.ids) ? body.ids.map(String) : [];
    ids.forEach((id, index) => {
      const source = store.data.sources.find((item) => item.id === id);
      if (source) source.order = index;
    });
    store.persist();
    return okJson(c, listSources());
  });

  app.get('/api/sources/:id', (c) => {
    const source = requireSource(c.req.param('id'));
    return okJson(c, toPublicSource(source));
  });

  app.patch('/api/sources/:id', async (c) => {
    const patch = sourcePatchSchema.parse(await c.req.json());
    return okJson(c, updateSource(c.req.param('id'), patch));
  });

  app.delete('/api/sources/:id', (c) => {
    deleteSource(c.req.param('id'));
    return okJson(c, { deleted: true });
  });

  app.post('/api/sources/:id/probe', async (c) => okJson(c, await probeSource(c.req.param('id'))));

  app.post('/api/sources/:id/refresh', async (c) => okJson(c, await refreshSource(c.req.param('id'))));

  app.post('/api/sources/:id/env', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const env = Object.fromEntries(
      Object.entries(body.env || {})
        .filter(([, value]) => typeof value === 'string')
        .map(([key, value]) => [key, value as string]),
    );
    return okJson(c, updateSource(c.req.param('id'), { env }));
  });

  app.post('/api/catalog/scan', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const repo = typeof body.repo === 'string' ? body.repo : '';
    if (!repo) {
      return c.json({ ok: false, error: { code: 'bad_request', message: '请提供 repo' } }, 400);
    }
    return okJson(c, await scanRepo(repo, Boolean(body.force)));
  });

  /* ---------------- content ---------------- */

  app.get('/api/home', async (c) => {
    const refresh = c.req.query('refresh') === '1';
    const sourceId = c.req.query('source');
    if (sourceId) {
      const source = requireSource(sourceId);
      const home = await sourceHome(source, refresh);
      return okJson(c, {
        sections: [
          {
            source: { id: source.id, name: source.name, group: source.group },
            data: home.data,
            elapsedMs: home.elapsedMs,
            ...(home.error ? { error: home.error } : {}),
          },
        ],
        featured: home.data.list.filter((item) => item.vod_pic).slice(0, 8),
        generatedAt: new Date().toISOString(),
      });
    }
    return okJson(c, await aggregatedHome(refresh, c.req.query('progressive') === '1'));
  });

  app.get('/api/rating', async (c) => {
    const sourceId = c.req.query('source');
    const videoId = c.req.query('id');
    if (!sourceId || !videoId) {
      return c.json({ ok: false, error: { code: 'bad_request', message: 'source 与 id 必填' } }, 400);
    }
    return okJson(c, { rating: await lookupRating(await detail(sourceId, videoId)) });
  });

  app.get('/api/category', async (c) => {
    const sourceId = c.req.query('source') || '';
    const categoryId = c.req.query('categoryId') || c.req.query('typeId') || '';
    const page = Math.max(1, Number(c.req.query('page') || 1));
    let filters: Record<string, string> = {};
    const rawFilters = c.req.query('filters');
    if (rawFilters) {
      try {
        filters = JSON.parse(rawFilters);
      } catch {
        filters = {};
      }
    }
    if (!sourceId || !categoryId) {
      return c.json(
        { ok: false, error: { code: 'bad_request', message: 'source 与 categoryId 必填' } },
        400,
      );
    }
    return okJson(c, await categoryList(sourceId, categoryId, page, filters));
  });

  app.get('/api/detail', async (c) => {
    const sourceId = c.req.query('source') || '';
    const id = c.req.query('id') || '';
    if (!sourceId || !id) {
      return c.json({ ok: false, error: { code: 'bad_request', message: 'source 与 id 必填' } }, 400);
    }
    return okJson(c, await detail(sourceId, id));
  });

  app.get('/api/search', async (c) => {
    const keyword = (c.req.query('q') || c.req.query('keyword') || '').trim();
    if (!keyword) return okJson(c, { query: '', results: [], total: 0, elapsedMs: 0 });
    const sourceId = c.req.query('source');
    if (sourceId) {
      return okJson(c, await searchOne(sourceId, keyword, Math.max(1, Number(c.req.query('page') || 1))));
    }
    return okJson(c, await searchAll(keyword));
  });

  app.post('/api/play', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    if (!body.source || !body.playId) {
      return c.json(
        { ok: false, error: { code: 'bad_request', message: 'source 与 playId 必填' } },
        400,
      );
    }
    return okJson(c, await play(String(body.source), String(body.playId), body.flag ? String(body.flag) : undefined));
  });

  /* ---------------- library ---------------- */

  app.get('/api/history', (c) => okJson(c, { items: store.data.history }));

  app.post('/api/history', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    if (!body.sourceId || !body.vod?.vod_id) {
      return c.json({ ok: false, error: { code: 'bad_request', message: 'sourceId 与 vod 必填' } }, 400);
    }
    const source = store.data.sources.find((item) => item.id === body.sourceId);
    const vod = body.vod as VodItem;
    const item: HistoryItem = {
      key: historyKey(String(body.sourceId), String(vod.vod_id)),
      sourceId: String(body.sourceId),
      sourceName: String(body.sourceName || source?.name || ''),
      vodId: String(vod.vod_id),
      vodName: String(vod.vod_name),
      vodPic: vod.vod_pic || '',
      episodeName: String(body.episodeName || '正片'),
      playId: String(body.playId || ''),
      sourceIndex: Number(body.sourceIndex) || 0,
      episodeIndex: Number(body.episodeIndex) || 0,
      position: Math.max(0, Number(body.position) || 0),
      duration: Math.max(0, Number(body.duration) || 0),
      updatedAt: new Date().toISOString(),
    };
    store.pushHistory(item);
    return okJson(c, item);
  });

  app.delete('/api/history', (c) => {
    store.clearHistory();
    return okJson(c, { cleared: true });
  });

  app.get('/api/favorites', (c) => okJson(c, { items: store.data.favorites }));

  app.post('/api/favorites', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    if (!body.sourceId || !body.vod?.vod_id) {
      return c.json({ ok: false, error: { code: 'bad_request', message: 'sourceId 与 vod 必填' } }, 400);
    }
    const source = store.data.sources.find((item) => item.id === body.sourceId);
    const vod = body.vod as VodItem;
    const item: FavoriteItem = {
      key: historyKey(String(body.sourceId), String(vod.vod_id)),
      sourceId: String(body.sourceId),
      sourceName: String(body.sourceName || source?.name || ''),
      vod,
      createdAt: new Date().toISOString(),
    };
    const favorited = store.toggleFavorite(item);
    return okJson(c, { favorited, item });
  });

  /* ---------------- proxy ---------------- */

  app.get('/api/proxy', (c) => handleProxy(c));
  app.get('/api/image', (c) => handleImageProxy(c));

  app.post('/api/internal/history', async (c) => {
    const token = c.req.header('x-aurora-token');
    const expected = process.env.AURORA_INTERNAL_TOKEN;
    if (expected && token !== expected) {
      return c.json({ ok: false, error: { code: 'forbidden', message: 'invalid token' } }, 403);
    }
    return okJson(c, { accepted: true });
  });

  app.all('/api/*', (c) =>
    c.json({ ok: false, error: { code: 'not_found', message: `未知接口 ${c.req.path}` } }, 404),
  );

  /* ---------------- static web ---------------- */


  const publicDir = config.assetsDir;
  if (fs.existsSync(publicDir)) {
    app.use('/demo/*', serveStatic({ root: path.relative(process.cwd(), publicDir) || '.' }));
  }
  if (fs.existsSync(path.join(config.webDir, 'index.html'))) {
    app.use('*', serveStatic({ root: path.relative(process.cwd(), config.webDir) || '.' }));
    const indexFile = path.join(config.webDir, 'index.html');
    app.get('*', (c) => c.html(fs.readFileSync(indexFile, 'utf8')));
  } else {
    app.get('/', (c) =>
      c.html(
        `<!doctype html><html><body style="background:#0b0d12;color:#eee;font-family:sans-serif;padding:60px">
        <h1>Aurora Hub</h1><p>API 已启动，但尚未找到前端构建产物。</p>
        <p>开发模式：运行 <code>pnpm dev:web</code> 访问 Vite 地址；生产模式：运行 <code>pnpm build</code>。</p>
        <p>API: <a style="color:#e9b949" href="/api/health">/api/health</a></p></body></html>`,
      ),
    );
  }

  app.onError((error, c) => {
    const status = Number((error as any).status) || 500;
    const code = (error as any).code || (status === 400 ? 'bad_request' : 'internal_error');
    if (status >= 500) {
      console.error(`[aurora] ${c.req.method} ${c.req.path}`, error);
    }
    return c.json(
      {
        ok: false,
        error: {
          code,
          message: error.message || '服务器内部错误',
          ...(config.logLevel === 'debug' ? { detail: error.stack } : {}),
        },
      },
      status as any,
    );
  });

  return app;
}
