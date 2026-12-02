# OmniBox Cast

给 [OmniBox](https://hub.docker.com/r/lampon/omnibox) 网页播放器加一个「投屏」按钮：手机上点一下，视频就跑到客厅的电视或投影仪上播。

```
网页播放器右上角 [投屏] → 选设备 → 电视开播
```

- 🎯 **为 DLNA 设计**：国产电视、投影仪（小米 / 海信 / TCL / 极米 / 坚果 / 当贝…）的「多屏互动」基本都走 DLNA，覆盖面最广。
- 🔁 **自带中转**：电视不会带 Referer、也不会解析 m3u8 里的相对路径，全部由服务端代劳，防盗链源也能投。
- 🧩 **兼容模式**：电视不认 HLS 时，用 ffmpeg 实时转封装成 MPEG-TS，老电视也能播。
- 🚀 **跟随上游**：默认锁定最新发布 `v3.2.1-beta.1`（已实测可迁移 2.x 数据），`.env` 一行切回 2.x 稳定版。
- 🐳 **一个镜像搞定**：基于官方镜像叠加，`docker compose up -d` 就能用，数据目录、端口习惯全部保留。
- 🪶 **零第三方依赖**：Node 标准库实现 SSDP、SOAP、m3u8 重写，镜像只多出几百 KB 源码。

---

## 为什么是「叠加镜像」？

OmniBox 本体是**闭源发布**的：官方镜像里只有编译好的 Go 二进制（`/app/main`）和打包后的前端静态文件，GitHub 上的源码仓库返回 404。

所以本项目不改上游一行代码，而是在官方镜像上叠一层：

| 路径 | 说明 |
| --- | --- |
| `/app/main` | 上游后端，原样保留 |
| `/app/static/index.html` | 构建时在 `</head>` 前注入一段 loader（幂等） |
| `/opt/cast/` | 本项目的投屏服务：设备发现、控制、流转发、前端面板 |

好处是上游发版时只要改一个 `BASE_IMAGE` 参数就能跟着升级，不用担心 fork 越飘越远。

---

## 版本选择

| 镜像 | 版本 | 说明 |
| --- | --- | --- |
| `lampon/omnibox:v3.2.1-beta.1` | 3.x（默认） | **截至 2026-10 的最新发布**。已实测可从 2.x 数据平滑迁移，投屏层兼容 |
| `lampon/omnibox:latest` | 2.1.3 | 2.x 最后的稳定版，更保守，老数据无需迁移 |
| `lampon/omnibox:lite` | 轻量版 | 没有 ffmpeg，只能投 MP4 直链，不推荐 |

切换版本不用改代码，在 `.env` 里写一行即可（参考 [.env.example](.env.example)）：

```bash
# .env
OMNIBOX_IMAGE=lampon/omnibox:latest   # 想回稳定版就换成这一行
```

改完执行 `docker compose up -d --build`。首次从 2.x 升到 3.x 时，上游会自动做数据库迁移，
日志里能看到 `🔄 开始数据库迁移...` / `✅ 所有迁移执行完成`；建议升级前先备份 `./data`。

---

## 快速开始

### 方式一：docker compose（推荐）

```bash
git clone https://github.com/<你的用户名>/omnibox-cast.git
cd omnibox-cast
cp .env.example .env        # 可选：在这里选基镜像版本
docker compose up -d --build
```

打开 `http://NAS地址:7023`，进任意影片播放页，点右上角「投屏」。

### 方式二：docker run

```bash
docker build -t omnibox-cast .

docker run -d \
  --name omnibox-cast \
  --init \
  --restart unless-stopped \
  -p 7023:7023 \
  -p 7024:7024 \
  -v $(pwd)/data:/app/data \
  omnibox-cast
```

### 端口说明

| 端口 | 用途 | 谁能访问 |
| --- | --- | --- |
| `7023` | OmniBox 网页本体 | 手机 / 电脑浏览器 |
| `7024` | 投屏服务（设备发现、流中转） | 浏览器 **和电视** 都要能访问 |

> 电视必须能访问到 `7024`，否则点了投屏它会一直在转圈。这是最常见的失败原因。

### 搜不到设备？

DLNA 靠 UDP 组播（`239.255.255.250:1900`）。Docker 默认的 bridge 网络偶尔会把组播挡住，Linux NAS 上建议直接用 host 网络：

```yaml
services:
  omnibox-cast:
    image: omnibox-cast:latest
    container_name: omnibox-cast
    restart: unless-stopped
    network_mode: host          # 删掉 ports 段
    volumes:
      - ./data:/app/data
```

用 host 网络时：网页是 `http://NAS:7023`，投屏服务是 `http://NAS:7024`。

还搜不到就手动指定设备描述地址（电视的 UPnP 描述页，通常在 49152 端口附近）：

```yaml
environment:
  CAST_SEED_DEVICES: http://192.168.1.20:49152/description.xml
```

---

## 使用

1. 在 OmniBox 里打开一部影片，**先播放几秒**（投屏层需要拿到真实播放地址）。
2. 点播放器右上角「投屏」。
3. 在面板里点电视名字。
4. 电视开始播放，面板变成遥控器：暂停 / 继续、拖动进度、音量、停止投屏。

几个细节：

- **投屏后本机自动暂停**，可以在面板里关掉这个行为；停止投屏会把本机播放恢复。
- **兼容模式**（默认开）：HLS 源用 ffmpeg 转封装成 MPEG-TS 再给电视。老电视必须开；新电视觉得浪费可以直接关掉（关掉后是 HLS 直连，可以拖进度）。
- 兼容模式下进度条会置灰——转封装是一路连续流，没法 seek。
- 投屏状态会一直保留，关掉网页也不影响电视播放；刷新页面后打开面板会直接回到遥控界面，随时可以停止。

---

## 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `CAST_PORT` | `7024` | 投屏服务监听端口（**构建时注入前端 loader，改了要重新 build**） |
| `CAST_PUBLIC_BASE` | 自动推导 | 电视能访问到的地址，如 `http://192.168.1.10:7024`。多网卡 / 反代场景手动指定 |
| `CAST_SSDP` | `1` | 设为 `0` 关闭组播搜索，只用下面手工填的设备 |
| `CAST_SEED_DEVICES` | — | 逗号分隔的设备描述地址，SSDP 搜不到时兜底 |
| `CAST_USER_AGENT` | Chrome UA | 中转拉流时的 UA |
| `CAST_REFERER` | 源站根域 | 中转拉流时的 Referer |
| `CAST_REMUX` | `1` | `0` 关闭 ffmpeg 兼容模式 |
| `CAST_FFMPEG` | `ffmpeg` | ffmpeg 路径 |
| `CAST_TOKEN_TTL` | `43200` | 中转链接有效期（秒） |
| `CAST_SECRET` | 随机 | 中转链接签名密钥，多实例/重启后想保持链接有效就固定它 |
| `CAST_DISCOVERY_TIMEOUT` | `3200` | 设备搜索超时（毫秒） |
| `CAST_LOG_LEVEL` | `info` | `debug` 能看到每次中转的细节 |

---

## 常见问题

**点投屏后电视没反应 / 一直缓冲**

1. 先确认电视能访问投屏服务：在电视自带浏览器里打开 `http://NAS:7024/health`，能看到 JSON 就通。
2. 源站可能有防盗链，试试 `CAST_REFERER=https://源站域名/`。
3. 打开 `CAST_LOG_LEVEL=debug`，`docker logs -f omnibox-cast` 看中转有没有 403/超时。

**列表里是空的**

- 电视和 NAS 不在同一网段 / 电视开了访客网络隔离。
- 电视没开「多屏互动」「DLNA」「无线投屏」开关（有的电视叫「米联」「AirPlay」）。
- 换成 `network_mode: host` 再试。

**点投屏提示「没识别到正在播放的视频地址」**

- 页面是 HTTPS 而投屏服务是 HTTP 会被浏览器拦（混合内容）。要么整体走 HTTP，要么给 7024 也配上 HTTPS。
- 有的源在 iframe 里播放，外层页面拿不到地址：在控制台执行 `omniboxCast.source()` 看看抓到了什么，能刷新出来就重新点投屏。
- 面板里的「服务」框填的是**投屏服务地址**（默认 `http://NAS:7024`），不是视频地址；只有自动推导不对（多网卡、反代）时才需要改。

**镜像要不要用完整版？**

默认的 `lampon/omnibox:v3.2.1-beta.1` 和稳定版 `lampon/omnibox:latest` 都带 ffmpeg，能用兼容模式（推荐）。用 `lampon/omnibox:lite` 体积小一半，但只能投 MP4 直链，HLS 源基本投不动。

---

## 从源码构建 / 发布

```bash
# 本地构建（x86 NAS），默认基镜像 v3.2.1-beta.1
docker build -t omnibox-cast .

# 指定基础镜像版本
docker build --build-arg BASE_IMAGE=lampon/omnibox:latest -t omnibox-cast .

# 跟随上游更新（会重新拉取基镜像）
docker compose build --pull
docker compose up -d

# 多架构（给群晖 ARM / 树莓派）
docker buildx build --platform linux/amd64,linux/arm64 -t yourid/omnibox-cast:latest --push .
```

GitHub Actions 已经配好（`.github/workflows/docker-image.yml`）：推到 `main` 会构建镜像，打 tag 会自动给 `ghcr.io/<owner>/<repo>` 推多架构镜像。第一次用记得在仓库 Settings → Actions 里允许写 packages。

### 目录结构

```
.
├── Dockerfile               # FROM lampon/omnibox + 注入
├── docker-compose.yml
├── .env.example             # 切换基镜像版本
├── src/
│   ├── boot.mjs             # 容器入口：同时拉起上游和投屏服务
│   ├── server.mjs           # HTTP API：设备 / 投屏 / 控制 / 中转
│   ├── relay.mjs            # m3u8 重写 + 分片代理 + 签名 token
│   ├── remux.mjs            # ffmpeg HLS -> MPEG-TS
│   ├── dlna/
│   │   ├── ssdp.mjs         # 设备发现
│   │   ├── description.mjs  # 设备描述解析
│   │   ├── control.mjs      # SOAP 调用
│   │   └── index.mjs        # 播放控制
│   └── ...
├── web/
│   ├── cast.js              # 注入网页的投屏层
│   └── cast.css
├── scripts/patch-static.mjs # 构建时改 index.html
└── test/
    ├── unit.test.mjs
    ├── patch.test.mjs       # 注入脚本：幂等 / 锚点 / 端口
    ├── integration.test.mjs # 假电视 + 假源站，跑通全链路
    └── ui/capture.mjs       # 真 Chrome 截图冒烟
```

### 开发与自测

```bash
npm test          # 单测 + 注入脚本 + 集成测试（假 DLNA 渲染器）+ 真 ffmpeg 转封装测试
npm run test:ui   # 真实 Chrome 打开假播放页，截图在 test/ui/out/
```

想直接验证真机能投，用这个（会真的在你家电视/投影仪上播 8 秒测试画面）：

```bash
node test/live-cast.mjs --list              # 先看看搜到了哪些设备
node test/live-cast.mjs --match 投影 --seconds 8
```

镜像构建完之后，还可以对着跑起来的容器做一次冒烟（验证注入是否生效）：

```bash
docker run -d --name omnibox-cast -p 7023:7023 -p 7024:7024 omnibox-cast
APP_URL=http://127.0.0.1:7023 CAST_URL=http://127.0.0.1:7024 node test/smoke-container.mjs
```

本地直接跑投屏服务（不容器）：

```bash
CAST_PORT=7024 CAST_LOG_LEVEL=debug node src/server.mjs
```

---

## 接口（想自己接的话）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/health` | 能力探测（是否支持转封装等） |
| GET | `/api/devices?refresh=1` | 设备列表 |
| POST | `/api/cast` | `{deviceId, url, headers?, title?, mode: auto\|direct\|remux}` |
| GET | `/api/session` | 当前投屏状态与进度 |
| POST | `/api/control` | `{action: play\|pause\|seek\|volume\|stop, value?}` |
| POST | `/api/stop` | 停止投屏 |
| GET | `/r/<token>/<name>` | 流转发（m3u8 会被重写） |
| GET | `/ts/<token>/<name>` | 转封装输出（MPEG-TS） |

---

## 已知限制

- 只支持 DLNA。Chromecast / AirPlay 在路线图上：Chromecast 需要 CastV2 与 mDNS，AirPlay 依赖浏览器原生能力。
- 兼容模式下不能拖进度（连续流转封装）。
- 转封装不转码：源站是 HEVC 而电视只支持 H.264 时仍然播不了。
- 一个容器同一时间只保留一路投屏会话（多人同时用需要各自开容器）。

## 许可

本仓库代码 MIT。上游 OmniBox 的版权归其作者所有，本镜像只是在其发布物上叠加，请自行遵守上游的使用条款；仅供个人家庭使用。
