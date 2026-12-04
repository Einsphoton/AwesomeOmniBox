# OmniBox Cast

[![Build and publish image](https://github.com/Einsphoton/AwesomeOmniBox/actions/workflows/docker-image.yml/badge.svg)](https://github.com/Einsphoton/AwesomeOmniBox/actions/workflows/docker-image.yml)

给 [OmniBox](https://hub.docker.com/r/lampon/omnibox) 网页播放器加一个「投屏」按钮：手机上点一下，视频就跑到客厅的电视或投影仪上播。

```
网页播放器右上角 [投屏] → 选设备 → 电视开播
```

- 🎯 **为 DLNA 设计**：国产电视、投影仪（小米 / 海信 / TCL / 极米 / 坚果 / 当贝…）的「多屏互动」基本都走 DLNA，覆盖面最广。
- ⚡ **直连优先**：电视直接拿源站地址、自己去片源下载，流量完全不经过投屏服务——速度上限就是电视自己的带宽，不会被 NAS 或容器拖慢。
- 🛟 **中转兜底**：源站有防盗链、分片单独签名、或者地址是容器内回环时，自动退回服务端中转，照样能投，并如实告诉你走了哪条路。
- 🧩 **兼容模式**：电视不认 HLS 时，用 ffmpeg 实时转封装成 MPEG-TS，老电视也能播。
- 🚀 **跟随上游**：默认锁定最新发布 `v3.2.1-beta.1`（已实测可迁移 2.x 数据），`.env` 一行切回 2.x 稳定版。
- 🐳 **一个镜像搞定**：基于官方镜像叠加，`docker compose up -d` 就能用，数据目录、端口习惯全部保留。
- 🧩 **内置两个源**：电影人生（新站 + 人机校验）/ 电影天堂，启动自动注入并接管旧源。
- 🪶 **零第三方依赖**：Node 标准库实现 SSDP、SOAP、m3u8 重写，镜像只多出几百 KB 源码。

---

## Android App（手机 / Android TV）

同一份投屏能力也打包成了 Android App：WebView 里打开 OmniBox，播放页右上角「投屏」，
设备发现 / 直连 / 中转全部在手机或电视盒子本地完成，**不需要 Docker 里的 7024 服务**。

- **一个 APK** 同时适配手机和 Android TV（Leanback 入口 + 遥控器虚拟指针）
- 最低 **Android 7.0（API 24）**，纯 JVM、无原生库、约 0.9 MB
- 与 Docker 版共用 `web/cast.js`，直连 / 中转 / 自动回退行为一致
- 内置 OmniBox 服务器自动发现、前台服务保活、通知栏停止投屏
- 不含 ffmpeg，故不支持「兼容转封装」

构建、安装与兼容性说明见 [android/README.md](android/README.md)，APK 产物在 `dist/android/`。

---

## 投屏链路：直连优先，中转兜底

投屏时电视到底从哪里拿视频，决定了速度上限。本项目默认走**直连**：

```
直连（默认）  :  源站 CDN  ──────────────▶  电视       服务端只发一条播放指令
中转（兜底）  :  源站 CDN ──▶ 投屏服务 ──▶  电视       服务端要转发全部流量
转封装（兼容）:  源站 CDN ──▶ ffmpeg ───▶  电视       服务端转码并转发
```

投屏前服务端会先用「电视的身份」试拉一次源地址（不带 Referer、用电视 UA、只取几 KB），据此决定：

| 情况 | 走哪条路 | 面板显示 |
| --- | --- | --- |
| 源站允许匿名访问，电视也认这个格式 | **直连源站** | 绿色「直连源站」 |
| 源站要 Referer / Cookie / 特定 UA | 服务端中转 | 灰色「服务端中转」 |
| 电视声明不支持 HLS（老电视 / 老投影仪） | ffmpeg 转封装 | 黄色「兼容转封装」 |
| 直连投出去了但电视没开播 | 几秒后**自动改走中转** | 灰色「服务端中转」+ 原因 |
| 地址是 `127.0.0.1` / `localhost` | 服务端中转 | 灰色「服务端中转」 |

直连模式下进度拖动是电视原生能力，不依赖服务端；中转模式下 HLS 也能拖（服务端重写播放列表），只有转封装是一路连续流、不能拖。

面板里随时能看到当前链路；直连时右侧有一个「改用中转」链接，电视直连卡顿可以一键切回中转，不用重新选设备。

---

## 为什么是「叠加镜像」？

OmniBox 本体是**闭源发布**的：官方镜像里只有编译好的 Go 二进制（`/app/main`）和打包后的前端静态文件，GitHub 上的源码仓库返回 404。

所以本项目不改上游一行代码，而是在官方镜像上叠一层：

| 路径 | 说明 |
| --- | --- |
| `/app/main` | 上游后端，原样保留 |
| `/app/static/index.html` | 构建时在 `</head>` 前注入一段 loader（幂等） |
| `/opt/cast/` | 本项目的投屏服务：设备发现、控制、直连下发、必要时中转、前端面板 |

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

## 内置爬虫源（开箱即用）

镜像内置两个源，首次启动自动写进数据目录，不用再去后台手工添加：

| 源 | 说明 |
| --- | --- |
| **电影人生** | 适配 2026-12 新站（`dyrsok.vip` 镜像），内置 SHA1 人机校验与多线路解析；电影 / 电视剧 / 动漫 / 综艺 / 短剧 |
| **电影天堂** | 采集站 API，电影 / 剧集 / 短剧，支持搜索、刮削、弹幕 |

启动时的行为：

- **新装**：自动创建 `cast_dyrsok` / `cast_dytt` 两个源，并设为首页导航；
- **老装**：按名称接管已有的「电影人生 / 电影天堂」，保留原 ID、标签、优先级，只替换脚本文件；旧文件备份为 `index.js.bak-cast`；
- **幂等**：每次启动都会执行，重复执行不会产生重复源；
- **关闭**：`CAST_SEED_SPIDERS=0`；
- 只处理 SQLite（OmniBox 默认）；MySQL / PostgreSQL 部署会跳过并在日志里提示。

脚本源码在 [spiders/](spiders/)，注入逻辑在 [scripts/seed-spiders.py](scripts/seed-spiders.py)。

### 加上你自己的爬虫

不用改镜像，也不用重新构建。把脚本放进**数据目录**：

```
/volume1/docker/omnibox-cast/data/
└── cast-spiders/
    ├── manifest.json          # 可选：自定义显示名、是否首页导航
    └── my_source/
        └── index.js           # 你的 OmniBox JS 爬虫
```

`manifest.json` 可选，格式：

```json
[{ "name": "我的自建源", "slug": "my_source", "home_nav": 1 }]
```

重启容器即可。规则：

- 目录名就是 slug，源 id 是 `cast_<slug>`；
- 同名 slug 会**覆盖内置源**（比如放一个 `dytt/` 就替换电影天堂的脚本）；
- 脚本文件会被复制到 `data/spiders/cast_<slug>/index.js`，原文件备份为 `.bak-cast`；
- 追加额外目录：`CAST_SPIDERS_EXTRA=/path1:/path2`。

要让源**默认打进镜像/补丁包**（而不是挂在数据目录），把脚本放到仓库 `spiders/<slug>/index.js`，并加到 [spiders/manifest.json](spiders/manifest.json)，重新构建即可。

---

## 直接拉取镜像（推荐）

每次 push 到 `main` 都会自动构建并推送多架构镜像（amd64 + arm64），不需要本地构建：

```bash
docker pull ghcr.io/einsphoton/awesomeomnibox:latest

docker run -d \
  --name omnibox-cast \
  --init \
  --restart unless-stopped \
  -p 7023:7023 -p 7024:7024 \
  -v $(pwd)/data:/app/data \
  ghcr.io/einsphoton/awesomeomnibox:latest
```

可用标签：

| 标签 | 说明 |
| --- | --- |
| `latest` | `main` 最新构建 |
| `main` | `main` 分支最新构建 |
| `sha-xxxxxxx` | 每个提交的不可变镜像 |
| `v1.3.4` 等 | 打 `v*` tag 时的版本镜像 |

> **第一次用 GHCR**：在 GitHub 仓库右侧 → **Packages** → `awesomeomnibox` → **Package settings** → **Change visibility** → **Public**。公开后就能匿名 `docker pull`；如果保持私有，先 `docker login ghcr.io -u Einsphoton` 再拉。
>
> `docker compose` 用户更简单：仓库里的 [docker-compose.yml](docker-compose.yml) 已经默认使用 `ghcr.io/einsphoton/awesomeomnibox:latest`，直接执行：
>
> ```bash
> docker compose pull
> docker compose up -d
> ```
>
> 想自己构建再把 `--build` 加上即可。

---

## 快速开始

### 方式一：一键脚本（推荐，NAS 上 SSH 一行）

在 NAS 上开启 SSH 后直接执行（脚本十几 KB；GitHub 慢可换 `https://cdn.jsdelivr.net/gh/Einsphoton/AwesomeOmniBox@main/install.sh`）：

```bash
curl -fsSL https://raw.githubusercontent.com/Einsphoton/AwesomeOmniBox/main/install.sh \
  | sudo sh -s -- --up
```

脚本会自动完成：

1. 检查 Docker / Compose；
2. 拉取 `lampon/omnibox` 镜像——**国内源优先**（`docker.1ms.run` → `dockerproxy.net` → DaoCloud → 官方），本地已有就跳过，并校验 digest；
3. 下载约 70KB 补丁包（jsDelivr → GitHub 双源）并校验 sha256；
4. 生成 `docker-compose.yml`，数据目录、端口、直连优先全配好；
5. `--up` 直接部署并等待 `/health` 就绪。

常用参数：

| 参数 | 说明 |
| --- | --- |
| `--dir DIR` | 安装目录（默认 `/volume1/docker/omnibox-cast` 或 `./omnibox-cast`） |
| `--data DIR` | 数据目录（默认 `$DIR/data`；已有 OmniBox 数据就指向它） |
| `--port N` | 网页端口（默认 7023；投屏端口固定 7024） |
| `--no-pull` | 跳过拉取（本地已有镜像） |
| `--offline FILE` | 从 `docker save` 的 tar.gz 导入镜像（全程不联网） |
| `--up` | 生成后立即启动 |
| `--force` | 端口被占用时也继续 |

> 不用 SSH 也可以：把 [docker-compose.oneclick.yml](docker-compose.oneclick.yml) 整个粘进绿联「项目 → 创建」，它会先用一个 alpine 容器下载补丁，再启动 OmniBox（见方式四）。

### 方式二：docker compose（源码构建 / 自定义）

```bash
git clone https://github.com/Einsphoton/AwesomeOmniBox.git
cd AwesomeOmniBox
cp .env.example .env        # 可选：在这里选基镜像版本

# 用 Actions 构建好的现成镜像（推荐）
docker compose pull
docker compose up -d

# 或者本地构建
docker compose up -d --build
```

打开 `http://NAS地址:7023`，进任意影片播放页，点右上角「投屏」。

### 方式三：docker run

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

### 方式四：NAS 的 Docker 项目（绿联 / 群晖 / 威联通）

NAS 上不用克隆仓库，直接用现成镜像。仓库里放了一份纯 pull 的 compose：[docker-compose.pull.yml](docker-compose.pull.yml)。

**绿联 NAS（UGOS Pro）**：打开「Docker」应用 → 左侧「项目」→「创建」：

| 项 | 填什么 |
| --- | --- |
| 项目名称 | `omnibox-cast` |
| 存放路径 | 如 `/volume1/docker/omnibox-cast`（按你的存储空间选） |
| 来源 | 选「创建 docker-compose.yml」/ 手动输入 |

把下面这段粘进去，点「部署」：

```yaml
services:
  omnibox-cast:
    image: ghcr.io/einsphoton/awesomeomnibox:latest
    container_name: omnibox-cast
    restart: unless-stopped
    init: true
    ports:
      - "7023:7023"
      - "7024:7024"
    environment:
      TZ: Asia/Shanghai
      CAST_PREFER_DIRECT: "1"
      CAST_AUTO_FALLBACK: "1"
    volumes:
      - /volume1/docker/omnibox-cast:/app/data
```

> 数据目录写**绝对路径**（绿联的「存放路径」不会自动映射成相对路径）。如果 GHCR 包还是私有的，先在「Docker → 镜像仓库 → 添加」里登记 `ghcr.io`，用户名填 GitHub 用户名，密码填有 `read:packages` 权限的 Personal Access Token；公开后就不用登录了。

装完访问 `http://NAS地址:7023`。群晖「Container Manager → 项目 → 新增」、威联通「Container Station → 应用程序 → 创建」的填法一致，只需要把数据目录换成各自的路径（群晖 `/volume1/docker/...`、威联通 `/share/Container/...`）。

> 不想手工粘贴？直接把这个文件整个复制进去即可：[docker-compose.oneclick.yml](docker-compose.oneclick.yml)。它会先用一个 8MB 的 alpine 容器下载约 70KB 补丁（国内 CDN 优先），再启动 OmniBox，全程不需要 SSH。

### 方式五：给已装好的原生 OmniBox 打补丁（不换镜像）

如果你 NAS 上已经在跑官方 `lampon/omnibox` 镜像，不想换镜像、也不想重新拉 1.9GB，可以用补丁包：
把投屏服务放进容器，启动时自动给页面注入按钮，OmniBox 本体一个字节都不改。

```bash
npm run build:patch
# 产出 dist/omnibox-cast-patch-<版本>.tar.gz（约 70KB）
```

把解压后的目录放到 NAS（如 `/volume1/docker/omnibox-cast-patch`），在原来的 compose 里加挂载和 entrypoint：

```yaml
services:
  omnibox:
    image: lampon/omnibox:v3.2.1-beta.1   # 你原来的版本
    container_name: omnibox
    restart: unless-stopped
    ports:
      - "7023:7023"
      - "7024:7024"                        # 新增：投屏服务
    volumes:
      - /volume1/docker/omnibox:/app/data
      - /volume1/docker/omnibox-cast-patch:/opt/cast-patch:ro
    entrypoint: ["node", "/opt/cast-patch/boot.mjs"]
    environment:
      TZ: Asia/Shanghai
      CAST_PREFER_DIRECT: "1"
      CAST_AUTO_FALLBACK: "1"
```

启动日志出现 `[cast-patch] 已注入投屏 loader` 和 `投屏服务已就绪` 即成功；页面右上角会出现「投屏」。
补丁目录里的 `README.md` 有完整说明（原理、验证、卸载、只读根文件系统注意事项）。

### 端口说明

| 端口 | 用途 | 谁能访问 |
| --- | --- | --- |
| `7023` | OmniBox 网页本体 | 手机 / 电脑浏览器 |
| `7024` | 投屏服务（设备发现、下发直连地址、必要时中转） | 浏览器 **和电视** 都要能访问 |

> 电视必须能访问到 `7024`，否则点了投屏它会一直在转圈。这是最常见的失败原因。

### 搜不到设备？

DLNA 靠 UDP 组播（`239.255.255.250:1900`）。**Docker bridge 网络经常把组播挡住**：宿主机能看到电视，容器里却一台都搜不到。本项目做了三层兜底：

1. **SSDP 组播**（默认 5 秒）：正常网络直接发现；
2. **局域网 TCP 扫描**：一个都没搜到时，按网页访问的局域网网段扫常见 UPnP 端口（含腾讯极光的 `39520`），再拉 `/description.xml`。首次搜索约多等 5～10 秒；
3. **手动添加**：投屏面板底部填投影仪 IP（如 `192.168.31.148`）或完整描述地址，点「添加」即可。添加成功后会保存到 `./data/cast-devices.json`，**重启容器自动恢复**，不用每次重填。

> 用 `localhost` 打开网页时，服务端看不到你的局域网网段。前端会用 WebRTC 自动探测本机局域网 IP；如果浏览器隐私设置拦住了，直接用局域网地址打开（如 `http://192.168.31.205:7023`），或在面板里手动填投影仪 IP。

Linux NAS 上想彻底避开组播问题，仍然推荐 host 网络：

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

> 如果投影仪只支持 AirPlay / Chromecast，没有 DLNA（多屏互动）开关，本项目搜不到；先确认投影仪设置里有「DLNA / 多屏互动 / 无线投屏」。

---

## 使用

1. 在 OmniBox 里打开一部影片，**先播放几秒**（投屏层需要拿到真实播放地址）。
2. 点播放器右上角「投屏」。
3. 在面板里点电视名字。
4. 电视开始播放，面板变成遥控器：暂停 / 继续、拖动进度、音量、停止投屏。

几个细节：

- **投屏后本机自动暂停**，可以在面板里关掉这个行为；停止投屏会把本机播放恢复。
- **优先直连源站**（默认开）：电视自己去源站下载，服务端不转发流量，速度最快。关掉后所有投屏都走服务端中转。
- **兼容模式**（默认开）：只在「电视声明不支持 HLS」或「源站必须中转」时才会用到，用 ffmpeg 转封装成 MPEG-TS。新电视一般用不上，可以关掉。
- 转封装模式下进度条会置灰——那是一路连续流，没法 seek；直连 / 中转都能正常拖进度。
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
| `CAST_PREFER_DIRECT` | `1` | 优先让电视直连源站（服务端不转发流量）。`0` = 全部走中转 |
| `CAST_AUTO_FALLBACK` | `1` | 直连投出去但电视没开播时，自动改用中转 |
| `CAST_FALLBACK_DELAY` | `8000` | 直连后多久开始检查电视有没有开播（毫秒） |
| `CAST_FALLBACK_CHECKS` | `2` | 检查几次都没播就退回中转 |
| `CAST_PROBE_TIMEOUT` | `4500` | 直连探测超时（毫秒） |
| `CAST_PROBE_CACHE` | `120000` | 直连探测结果缓存（毫秒） |
| `CAST_TV_UA` | 电视 UA | 探测直连时伪装的 UA，用来问出电视的真实待遇 |
| `CAST_PROBE_LOOPBACK` | `1` | `127.0.0.1/localhost` 判为电视访问不到。仅本机联调时设 `0` |
| `CAST_REMUX` | `1` | `0` 关闭 ffmpeg 兼容模式 |
| `CAST_FFMPEG` | `ffmpeg` | ffmpeg 路径 |
| `CAST_TOKEN_TTL` | `43200` | 中转链接有效期（秒） |
| `CAST_SECRET` | 随机 | 中转链接签名密钥，多实例/重启后想保持链接有效就固定它 |
| `CAST_DISCOVERY_TIMEOUT` | `5000` | SSDP 搜索超时（毫秒） |
| `CAST_LAN_SCAN` | `1` | 组播搜不到时，按局域网网段做 TCP 扫描兜底 |
| `CAST_LAN_SCAN_PORTS` | `39520,49152,49153,49154,9197,8080` | 扫描端口；腾讯极光用 `39520` |
| `CAST_LAN_SCAN_TIMEOUT` | `500` | 单端口连接超时（毫秒） |
| `CAST_DEVICE_FILE` | `/app/data/cast-devices.json` | 手动添加设备的持久化文件 |
| `CAST_SSDP_INTERFACE` | — | 多网卡时指定组播出口，如 `192.168.1.10` |
| `CAST_SSDP_ALL` | `0` | 额外发 `ssdp:all`，能多发现一些设备 |
| `CAST_SEED_SPIDERS` | `1` | 启动时注入内置爬虫源 |
| `SITE_API` | 内置默认 | 采集站接口（电影天堂用），如 `http://caiji.dyttzyapi.com/api.php/provide/vod` |
| `SITE_TIMEOUT_MS` | `5000` | 采集站请求预算（毫秒）；NAS 网络慢可调大到 `10000` |
| `CAST_LOG_LEVEL` | `info` | `debug` 能看到每次中转的细节 |

---

## 常见问题

**电影天堂 / 采集站提示「请求超时」**

先在 NAS 上确认是「脚本请求太重」还是「NAS 到采集站网络不通」：

```bash
docker exec -it omnibox curl -m 15 -o /dev/null \
  -w 'dns=%{time_namelookup}s tcp=%{time_connect}s tls=%{time_appconnect}s total=%{time_total}s http=%{http_code}\n' \
  'https://caiji.dyttzyapi.com/api.php/provide/vod?ac=list'
```

| 结果 | 处理 |
| --- | --- |
| `http=200` 且 `total` < 3s | 网络正常，重启容器让新脚本生效 |
| `total` 3～10s | 网络慢：加环境变量 `SITE_TIMEOUT_MS=10000`，重启 |
| DNS 卡住 / 解析失败 | 给容器加 `dns: [223.5.5.5, 119.29.29.29]` |
| 完全不通 | 换 `SITE_API`（先试 `http://` 版本，部分网络 HTTPS 不通）、或换一个能访问的采集站 |

> 脚本默认先取 20 条 `videolist`（有封面），超时后自动降级到 `ac=list`（无封面但不报错），首页结果缓存 60 秒。

**点投屏后电视没反应 / 一直缓冲**

1. 先确认电视能访问投屏服务：在电视自带浏览器里打开 `http://NAS:7024/health`，能看到 JSON 就通。
2. 源站可能有防盗链，试试 `CAST_REFERER=https://源站域名/`。
3. 打开 `CAST_LOG_LEVEL=debug`，`docker logs -f omnibox-cast` 看中转有没有 403/超时。

**怎么确认电视是直连还是中转？**

看面板里设备名下面的小标签：绿色「直连源站」= 电视自己从片源下载；灰色「服务端中转」= 走投屏服务转发；黄色「兼容转封装」= 服务端在用 ffmpeg 转。标签旁的文案会写原因（例如「源站要求防盗链头」）。也可以 `curl http://NAS:7024/api/session` 看 `mode` / `reason` / `targetUrl`。

**电视直连时很卡 / 播不动？**

先点面板里的「改用中转」试试。如果中转流畅而直连卡，通常是电视到源站的线路差（比如源站在境外），中转反而借了 NAS 的网络。想默认全部走中转，设 `CAST_PREFER_DIRECT=0`。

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

GitHub Actions 已经配好（[.github/workflows/docker-image.yml](.github/workflows/docker-image.yml)）：推到 `main` 会自动构建并推送 `ghcr.io/einsphoton/awesomeomnibox`（`linux/amd64` + `linux/arm64`），每个 commit 额外打 `sha-xxxxxxx` 标签，打 `v*` tag 会自动生成版本标签。PR 只构建 amd64 做验证，不推送。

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
│   ├── manual-devices.mjs   # 手动添加设备的持久化
│   ├── remux.mjs            # ffmpeg HLS -> MPEG-TS
│   ├── dlna/
│   │   ├── ssdp.mjs         # 设备发现
│   │   ├── scan.mjs         # 组播被挡时的局域网 TCP 扫描兜底
│   │   ├── description.mjs  # 设备描述解析
│   │   ├── control.mjs      # SOAP 调用
│   │   └── index.mjs        # 播放控制
│   └── ...
├── web/
│   ├── cast.js              # 注入网页的投屏层
│   └── cast.css
├── scripts/
│   ├── patch-static.mjs     # 构建时改 index.html
│   └── seed-spiders.py      # 启动时注入/修复内置爬虫源
├── spiders/
│   ├── dyrsok/index.js      # 电影人生（新站 + 人机校验）
│   └── dytt/index.js        # 电影天堂
└── test/
    ├── unit.test.mjs
    ├── patch.test.mjs       # 注入脚本：幂等 / 锚点 / 端口
    ├── seed-spiders.test.mjs# 内置源注入：接管 / 新建 / 幂等
    ├── spiders.test.mjs     # 内置脚本语法 / 扫描网段判定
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
- Docker Desktop（macOS/Windows）的 bridge 网络既不转发 SSDP 组播也不转发广播，自动发现依赖 TCP 扫描兜底；扫描不可靠时用面板「手动添加」，设备会持久化。Linux NAS 用 host 网络最稳。
- 已在腾讯极光投影仪（QQLiveTV / DLNA）上实测：自动发现 → 投屏 → 进度同步 → 停止，全链路正常。
- 兼容模式下不能拖进度（连续流转封装）。
- 转封装不转码：源站是 HEVC 而电视只支持 H.264 时仍然播不了。
- 一个容器同一时间只保留一路投屏会话（多人同时用需要各自开容器）。

## 许可

本仓库代码 MIT。上游 OmniBox 的版权归其作者所有，本镜像只是在其发布物上叠加，请自行遵守上游的使用条款；仅供个人家庭使用。
