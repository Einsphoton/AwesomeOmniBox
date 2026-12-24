# 极光影视 · Aurora

[![Build Docker image](https://github.com/Einsphoton/AwesomeOmniBox/actions/workflows/docker-image.yml/badge.svg)](https://github.com/Einsphoton/AwesomeOmniBox/actions/workflows/docker-image.yml)
[![Build Android APK](https://github.com/Einsphoton/AwesomeOmniBox/actions/workflows/android.yml/badge.svg)](https://github.com/Einsphoton/AwesomeOmniBox/actions/workflows/android.yml)

> 把散落的片源，收进一束光。

**Aurora（极光）是一个从零实现的多端影视聚合应用。** 它自带 Hub 服务、爬虫运行时、网页端、Android 手机端和 Android TV 端，并且可以加载 [Silent1566/OmniBox-Spider](https://github.com/Silent1566/OmniBox-Spider) 仓库中的 OmniBox 兼容脚本。

它不是 OmniBox 的套壳：没有使用 OmniBox 的镜像、二进制、Web 资源或任何闭源代码。Aurora 只按照公开的脚本接口文档，重新实现了 `omnibox_sdk`、`spider_runner` 与整个执行/聚合链路。

![Web 首页](docs/images/home.png)

| 详情页 | 播放器 |
|---|---|
| ![详情](docs/images/detail.png) | ![播放器](docs/images/player.png) |

| 移动端 Web | 片源管理 |
|---|---|
| ![移动端](docs/images/mobile.png) | ![设置](docs/images/settings.png) |

## 为什么不是套壳

| | OmniBox 套壳 | Aurora |
|---|---|---|
| 服务端 | 拉取现成镜像，改配置/注入补丁 | 自研 Node 服务，自研 REST API、状态存储、缓存、代理 |
| 脚本运行时 | 调用上游内置运行时 | 从零实现 `omnibox_sdk` / `spider_runner` 注入协议 |
| 网页端 | 复用上游前端 | React + Vite 重写，独立视觉与交互 |
| Android | WebView 包一层网页 | 原生 Kotlin + Compose，手机/TV 两套独立 UI |
| 电视端 | 手机界面直接投到电视 | 为 10-foot UI 与遥控器重新设计焦点、动效和按键 |
| 数据模型 | 依赖上游 | 公开、稳定的 `shared/api.ts` 契约，Web/Phone/TV 共用 |

## 特性

- **OmniBox 脚本兼容**：`home / category / detail / search / play`、`omnibox_sdk` 常用能力、脚本头注释、环境变量。
- **内置片源**：电影天堂、荐片APP、girigiri爱动漫、毒舌03、HDmoli、量子资源、如意资源、人人影视PRO，覆盖电影、剧集、综艺和日本动漫。
- **片源管理**：扫描 GitHub 仓库、勾选导入、脚本更新、单源测试、启停、排序、聚合搜索开关。
- **自动更新**：配置远端更新地址的脚本每 6 小时检查一次版本，更新时保留启用状态、环境变量和排序。
- **聚合体验**：跨源首页、并发搜索、详情线路合并、继续观看、收藏、片源分组。
- **首页快速探索**：直接选片源、分类和类型（动作/喜剧/科幻等），一键进入完整筛选页。
- **搜索筛选**：搜索结果可按类型、年份和地区筛选，并可从当前片源直接跳到分类浏览。
- **分类浏览**：每个片源独立分类（电影、电视剧、动漫、综艺等），支持地区、年份、排序等脚本筛选条件。
- **可用的播放链路**：HLS/MP4、自定义 Referer/UA/Cookie、HLS 播放列表重写、Range 透传、CORS 与防盗链处理。
- **NAS 部署**：Docker / Compose 一条命令；数据持久化在 `./data`；可选反向代理。
- **Android 独立运行**：内置 Node 18 运行时（nodejs-mobile），无 NAS 也能在设备上执行脚本。
- **Android TV 7.0+**：`minSdk 24`，D-pad 焦点系统、大卡片、遥控器播放控制、返回键层级。
- **两套独立客户端 UI**：手机端 Material 3 触控布局；电视端全屏影院式布局，不复用手机界面。
- **投屏**：手机/网页把已解析的**直链**交给电视，电视直接连接片源播放；控制信令走 Hub，媒体流量不经手机中转。

## 一键启动（Windows / macOS）

适合本机调试：不需要预先安装 Node、pnpm 或项目依赖，脚本会检测环境并按需安装便携版运行时。

**macOS**

```bash
./start.sh
```

也可以在 Finder 中双击 `start.command`。

**Windows**

双击 `start.cmd`，或在 PowerShell 中运行：

```powershell
.\start.ps1
```

脚本会：

1. 检测 Node.js 20+；缺失时下载官方便携版到 `./.runtime/node`（无需管理员权限）。
2. 安装项目本地 pnpm 到 `./.runtime/pnpm`，不修改全局 npm。
3. 执行 `pnpm install`、构建 Web 与服务端。
4. 自动选择 `8080` 之后的空闲端口，启动 Hub 并打开浏览器。

常用参数：

```bash
./start.sh --dev       # Hub + Vite 热更新开发模式（http://127.0.0.1:5173）
./start.sh --no-open   # 不自动打开浏览器
./start.sh --no-build  # 跳过构建，直接启动已有 dist
```

数据保存在项目根目录 `./data`。停止服务按 `Ctrl+C`。

## 快速开始（NAS / Docker）

已发布镜像：

```bash
docker pull ghcr.io/einsphoton/awesomeomnibox:latest
```

或从源码构建：

```bash
git clone https://github.com/Einsphoton/AwesomeOmniBox.git aurora
cd aurora
docker compose up -d --build
```

打开 `http://NAS_IP:8080`。首次启动自动配置五个内置源，并支持自动检查脚本更新。

数据目录：

```
./data/
├── state.json        # 片源、设置、历史、收藏
├── spiders/          # 已导入的脚本缓存
├── cache/            # 网盘/脚本缓存
└── deps/             # 预留的脚本依赖目录
```

常用环境变量：

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` | `8080` | Hub 监听端口 |
| `AURORA_DATA_DIR` | `./data` | 持久化目录 |
| `GITHUB_TOKEN` | 空 | 提高仓库扫描 API 限额（可选） |
| `GITHUB_MIRROR` | `https://gh-proxy.com/` | 脚本自动更新失败时使用的 GitHub 镜像前缀 |
| `HTTPS_PROXY` | 空 | 脚本请求与仓库下载使用的出站代理 |
| `SOURCE_TIMEOUT_MS` | `25000` | 单个脚本调用超时 |
| `AURORA_PUBLIC_URL` | 空 | 反向代理后的外部地址 |

反向代理只需把 `/` 转发到 `8080`，并允许 WebSocket/长连接（当前 API 使用普通 HTTP，HLS 分片为短连接）。

## 内置片源与自动更新

首次启动或升级后重启时，Aurora 会注册缺少的内置片源，并将新片源加入聚合搜索。脚本副本位于 `server/src/spider/builtin/`。

| 片源 | 覆盖 |
|---|---|
| 电影天堂 | 电影 / 剧集 / 综艺 / 动漫 |
| 荐片APP | 电影 / 剧集 / 短剧 / 动漫 / 综艺 / 纪录片 |
| girigiri爱动漫 | 日本动画 / 日番 / 剧场版 |
| 毒舌03 | 电影 / 剧集，电影可按香港及 1980–1999 年逐年筛选 |
| HDmoli | 电影 / 剧集 / 动画，部分影片自带评分 |
| 量子资源 | 动作、喜剧、科幻等电影分类，以及国产、欧美、港台、日韩等剧集分类 |
| 如意资源 | 电影 / 剧集 / 综艺 / 动漫 |
| 人人影视PRO | 电影 / 剧集，统一收录在影视库中 |

- 内置源不可删除，但可以停用、调整排序、配置 `SITE_API` / `DANMU_API` 等环境变量。
- 有远端地址的脚本默认每 6 小时检查一次更新。Web「设置与片源」提供「检查脚本更新」，Android 设置中可关闭「自动更新片源」。量子资源脚本随 Aurora 发布更新。
- 更新只替换脚本缓存和版本信息，不会覆盖你的启用状态、环境变量与排序。
- 更新优先访问脚本的 `scriptUrl`，失败时回退到 `GITHUB_MIRROR`。
- 修改内置脚本后运行 `node scripts/embed-builtin.mjs` 重新生成离线快照。

首页逐个显示已经返回的片源，并保留各源上次成功的结果供下次启动使用。Android 切换页面时复用最近访问的目录和分类页。

影片优先采用片源提供的有效评分。详情缺少评分时会异步查询豆瓣，匹配成功的评分会在之后的列表请求中复用。同名且年份无法确认的条目保持无评分。

## 投屏到电视

在手机或网页的播放页选择「投屏」，发送端和接收设备需要在同一局域网。

- **DLNA** 支持电视、投影仪等设备的内置媒体接收器。请在接收设备上开启 DLNA 或媒体投屏。使用 NAS 时，Hub 也需要能发出局域网组播，Docker 部署需让容器访问宿主机所在网络。
- **Google Cast** 由兼容的桌面 Chrome 在 HTTPS 安全上下文或 localhost 中选择 Chromecast 或内置 Cast 的设备。
- **AirPlay** 由支持原生媒体投屏的 Safari 打开设备选择器。
- **Android 系统投屏** 从播放页打开系统无线显示入口，设备兼容性由手机和接收端决定。
- **极光影视接收器** 面向同一 Hub 下在线的 Android TV，可从当前播放位置开始，电视端支持暂停、跳转和停止。

接收器需要能读取媒体地址并支持相应的封装与编码。需要自定义请求头的线路可通过局域网可访问的 Hub 代理发送给 DLNA 等接收器；Android 本机模式的 DLNA 发送使用媒体直链。

![Web 投屏选择](docs/images/cast-web.png)

![Android TV 投屏](docs/images/tv-cast.png)

## 添加片源

### 网页端（推荐）

1. 打开「设置与片源」→「添加片源」。
2. 仓库地址填 `Silent1566/OmniBox-Spider`，点「扫描」。
3. 按分组勾选需要的脚本（建议先选「影视 / 采集」）。
4. 导入后点每个片源的「测试」，确认首页正常返回。
5. 需要参与全站搜索的源，打开「聚合搜索」开关（对应脚本头 `@indexs 1`）。

也支持：

- 单个脚本 URL（`*.js`）。
- JSON 清单：`[{ "name": "...", "url": "..." }]` 或 `{ "scripts": [...] }`。
- 任意 GitHub 仓库（自动下载 zipball、解析脚本头注释，不执行代码）。
- 环境变量：在片源行的钥匙图标中配置 `SITE_API`、`DANMU_API`、`DRIVE_ORDER` 等。

### Android 端

- 手机/电视底部或顶部导航新增「浏览」：先选片源，再选电影/电视剧/动漫/综艺等分类，最后用类型/地区/年份/排序筛选。
- 手机端：设置 → 片源 → 「+」添加脚本 URL，或切换数据源。
- 电视端：设置 → 片源启停；深度管理请在手机/网页完成。
- 本机模式：设置 → 连接 → 「切换」→ 本机模式。

## OmniBox 兼容性

### 支持

- 脚本协议：`const OmniBox = require("omnibox_sdk")`、`require("spider_runner")`、`runner.run(module.exports)`。
- handler：`home / category / detail / search / play`，参数与返回结构按公开文档。
- 注释：`@name / @version / @downloadURL / @indexs / @push / @dependencies`。
- SDK：`request / log / getEnv / getCache / setCache / deleteCache / getSourceFavoriteTags / getSourceCategoryData / getDriveInfoByShareURL / sniffVideo / addPlayHistory` 等。
- Node 依赖：`cheerio`、`axios`、`crypto-js`、`iconv-lite`、`qs`、`dayjs` 已预装；脚本头可用 `@dependencies` 声明依赖（当前不会自动联网安装，缺失时会在测试日志中提示）。

### 已验证脚本（示例）

- `影视/采集/4KMP.js`
- `影视/采集/电影天堂.js`
- `影视/采集/HDmoli.js`
- `影视/采集/NO视频.js`
- `导航/豆瓣推荐.js`

这些脚本在 Docker 服务与本机 Android 引擎中都能完成首页、详情、播放的完整链路。

### 当前边界（诚实说明）

- **Python 爬虫**暂未开放；当前聚焦 JS 生态。
- **网盘深度目录**：`getDriveFileList` / `getDriveVideoPlayInfo` 提供安全降级与基础识别，但不像原版那样内置完整的夸克/UC/115 等 Pan Provider。依赖网盘深度能力的脚本可能只能返回空列表。
- **嗅探/刮削/弹幕**：`sniffVideo` 实现了轻量页面嗅探；`processScraping`、`getScrapeMetadata`、`getDanmakuByFileName` 当前为安全空实现。需要这些能力的脚本会降级，不会导致服务崩溃。
- 站点反爬、登录、Cloudflare 等仍取决于脚本自身与你的网络环境。

兼容层的细节见 [docs/spider-compatibility.md](docs/spider-compatibility.md)。

## Android

GitHub Actions 会在每次 `main` 推送时构建 debug APK，并上传为 Actions artifact；推送 `v*` 标签时还会自动附加到 GitHub Release。

下载入口：[Actions · Build Android APK](https://github.com/Einsphoton/AwesomeOmniBox/actions/workflows/android.yml)


### 直接安装

构建产物：`android/app/build/outputs/apk/debug/app-debug.apk`。

要求：Android 7.0（API 24）及以上，支持 arm64-v8a / armeabi-v7a。

### 从源码构建

```bash
# 1. 下载 nodejs-mobile 运行时（约 57MB，不会提交进 git）
bash scripts/fetch-nodejs-mobile.sh

# 2. 生成内嵌 Hub 引擎
pnpm android:assets

# 3. 用 Android Studio 打开 android/，或命令行构建
cd android
./gradlew :app:assembleDebug
```

需要 JDK 17、Android SDK 34、NDK 26.1、CMake 3.22。`android/local.properties.example` 有示例。

### 两种模式

- **本机模式（默认推荐）**：App 内启动 nodejs-mobile，Hub 监听 `127.0.0.1:8899`，脚本、状态、缓存全部在设备内。
- **NAS 模式**：连接 Docker Hub，手机/TV/网页共享片源、收藏与进度。

### 界面预览

| Android TV 首页 | Android TV 详情 |
|---|---|
| ![TV 首页](docs/images/tv-home.png) | ![TV 详情](docs/images/tv-detail.png) |

| Android TV 播放 | Android TV 分类浏览 |
|---|---|
| ![TV 播放](docs/images/tv-player.png) | ![TV 浏览](docs/images/tv-browse.png) |

| Android 手机分类浏览 | 首次启动 |
|---|---|
| ![手机浏览](docs/images/phone-browse.png) | ![TV 启动](docs/images/tv-onboarding.png) |

### TV 交互

- 全屏焦点系统：卡片放大 + 金色描边；首页焦点移动时背景与标题联动。
- `D-pad` 上下移动行，左右移动卡片，确认进入。
- 播放器：确认播放/暂停，左右快退/快进，选集面板，返回逐层退出。
- 为电视做的字号、卡片尺寸、留白与过扫描安全区，不复用手机布局。

详见 [docs/android.md](docs/android.md)。

## 开发

```bash
# Node 20+，pnpm 10
pnpm install
pnpm --filter @aurora/server dev      # http://127.0.0.1:8080
pnpm --filter @aurora/web dev         # http://127.0.0.1:5173
```

生产构建：

```bash
pnpm build
pnpm start
```

测试：

```bash
pnpm test
```

更多：

- [架构说明](docs/architecture.md)
- [API 契约](docs/api.md)
- [设计系统与 TV 交互](docs/design.md)

## 目录结构

```
.
├── server/                 # Aurora Hub（Node + Hono）
│   ├── src/spider/         # SDK、runner、元数据解析
│   ├── src/services/       # 聚合、片源、代理、仓库导入
│   └── src/app.ts          # REST API
├── web/                    # React 网页端（桌面/移动自适应）
├── android/                # Kotlin + Compose，手机/TV 两套 UI
├── shared/api.ts           # 公开 API 类型契约
├── scripts/                # Android 引擎构建、nodejs-mobile 下载
├── docs/                   # 架构、兼容性、Android、设计文档
└── docker-compose.yml
```

## 安全与免责声明

- Aurora 不存储、不转码、不分发任何影片；所有元数据与播放地址均来自你配置的第三方脚本。
- 脚本以独立 Node 进程执行（Docker 模式），或运行在 App 内嵌的 VM（Android 模式）。请只导入你信任的脚本；脚本拥有发起网络请求和读写自身缓存的能力。
- 本项目仅供学习、研究与自有媒体管理。请遵守当地法律法规，尊重内容版权，不要用于商业侵权用途。
- 第三方脚本仓库与其中内容由其作者维护，与本项目无关。

## License

Aurora 的代码采用 MIT License。第三方依赖与脚本分别遵循其各自许可证，详见 [NOTICE](NOTICE)。
