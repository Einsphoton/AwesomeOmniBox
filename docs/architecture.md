# 架构说明

Aurora 由四个可独立演进的部分组成，共享一份公开 API 契约。

```
┌──────────────────────┐   ┌──────────────────────┐   ┌──────────────────────┐
│ Web (React/Vite)     │   │ Android Phone        │   │ Android TV           │
│ 桌面 / 移动浏览器     │   │ Compose + Media3     │   │ Compose + Media3     │
└──────────┬───────────┘   └──────────┬───────────┘   └──────────┬───────────┘
           │ HTTP /api                              │ HTTP /api
           └───────────────────────┬────────────────┘
                                   ▼
                    ┌──────────────────────────────┐
                    │ Aurora Hub (Node 22 + Hono)  │
                    │ settings / sources / home    │
                    │ search / detail / play       │
                    │ history / favorites / proxy  │
                    └──────────────┬───────────────┘
                                   │ spawn / VM
                    ┌──────────────▼───────────────┐
                    │ OmniBox compatible runtime   │
                    │ omnibox_sdk + spider_runner  │
                    │ node_modules + cache + env   │
                    └──────────────┬───────────────┘
                                   │ HTTP
                             第三方片源站点
```

## 1. Hub 服务

- **入口**：`server/src/index.ts`（Docker/桌面）与 `server/src/mobile.ts`（Android 内嵌）。
- **Web 框架**：Hono + `@hono/node-server`，纯 JS、易打包进 Android。
- **状态**：`data/state.json`，原子写入（临时文件 + rename），无数据库依赖。
  - 片源配置、站点设置、历史、收藏都在一个 JSON 内，方便 NAS 备份。
  - `data/spiders/*.js` 保存已导入脚本的本地副本，运行时不依赖远端。
- **聚合服务**：`server/src/services/aggregate.ts`
  - 首页：最多 8 个启用片源并发执行，单源 18s 超时，5 分钟缓存。
  - 搜索：最多 24 个 `indexs` 片源并发，20s 超时，逐源返回成功/失败。
  - 详情：10 分钟缓存，规范化 `vod_play_sources`。
  - 播放：30s 超时，归一化 `urls / url / header / headers / parse`。
- **片源服务**：`server/src/services/sources.ts`
  - 导入/更新/启停/排序/环境变量/单源探测。
  - 内置示例源只在空库时自动种入，不覆盖用户配置。
- **仓库扫描**：`server/src/services/catalog.ts`
  - 下载 GitHub zipball（不执行代码），用 `fflate` 解压，解析脚本头注释。
  - 15 分钟磁盘缓存；支持任意 `owner/repo` 与 GitHub URL。
- **媒体代理**：`server/src/services/proxy.ts`
  - 透传 Range、Referer、User-Agent、Cookie 等。
  - 识别 HLS 播放列表并重写分片、密钥、多码率、字幕 URI，使浏览器可跨域播放。
  - 图片代理用于封面防盗链。

## 2. 爬虫运行时

两种执行模式，共用同一套脚本与 SDK 语义：

### process（Docker / 桌面）

```
Hub ──spawn──▶ node script.js
       stdin  {"method","params","context"}
       stdout __AURORA_RESULT__{...}
```

- `NODE_PATH` 注入 `server/src/spider/sdk` 与仓库 `node_modules`。
- 每个请求独立进程，崩溃/死循环不会拖垮 Hub；超时直接 `SIGKILL`。
- 最大并发 4（`MAX_CONCURRENT_SPIDERS`）。
- 适合不可信脚本与生产环境。

### inline（Android / 浏览器内嵌引擎）

- `node:vm` 创建隔离上下文，自定义 `require` 映射：
  - `omnibox_sdk` / `spider_runner` → 运行时对象。
  - `cheerio` / `axios` / `crypto-js` / `iconv-lite` / `qs` / `dayjs` → 打包时注入。
  - Node 内置模块 → `createRequire` 解析。
- 没有子进程，适配 nodejs-mobile。
- 超时由 `Promise.race` 控制，脚本初始化有 12s 同步超时。

`spider_runner` 协议是 Aurora 自定义的（stdin JSON + stdout marker），因为协议两端都由 Aurora 实现。脚本侧只依赖 `runner.run(module.exports)` 这个公开约定，因此可以直接运行社区脚本。

## 3. 客户端

### Web

- `web/src/pages/*`：首页、搜索、分类、详情、播放、片库、设置。
- `web/src/components/Player.tsx`：HLS.js + 原生 MP4，自定义控制条、进度记忆、自动连播、线路切换。
- 图片与媒体都通过 Hub 代理，解决 CORS / Referer / 防盗链。

### Android

- 单 Activity，根据 `uiMode` 选择 `PhoneApp` 或 `TvApp`，两套 Compose 导航与屏幕完全独立。
- `AppViewModel` 持有连接状态；`AuroraRepository` 封装 Retrofit。
- 本机模式：
  - `LocalEngine` 把 `assets/nodejs-project/main.js` 释放到 `filesDir`。
  - JNI 调用 nodejs-mobile 的 `node::Start`，Hub 监听 `127.0.0.1:8899`。
  - 原生 UI 通过 localhost REST 访问，和 NAS 模式完全同构。
- 播放：Media3 ExoPlayer + `DefaultHttpDataSource` 注入脚本返回的 headers，HLS 直连，不经过 Hub 代理。

## 4. 数据流：一次播放

1. 首页 `GET /api/home` 聚合多个 `home()`。
2. 用户点卡片 → `GET /api/detail?source&id` → 脚本 `detail({videoId})`。
3. 点剧集 → `POST /api/play` → 脚本 `play({playId})`。
4. Web：拿到 URL + header → `/api/proxy` 重写/转发 → hls.js。
   Android：拿到 URL + header → ExoPlayer 直接请求源站。
5. 每 5 秒 `POST /api/history`，详情页与「继续观看」读取同一份进度。

## 5. 安全边界

- Docker：脚本是独立 Node 进程，但没有容器级隔离；不要导入不可信脚本。
- Android：VM 不是安全沙箱，脚本能访问网络与缓存目录；只导入可信来源。
- Hub 不提供账号体系，默认假设运行在家庭内网。暴露公网时请放在带认证的反向代理后。
- 代理接口不做 SSRF 限制（需要访问 LAN 内的媒体源），请勿将 Hub 直接暴露到不可信网络。
