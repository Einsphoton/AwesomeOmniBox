# OmniBox Cast · Android 版

把仓库里的投屏能力打包成一个 APK：**同一个安装包，手机和 Android TV / 电视盒子都能装**。
App 内用 WebView 打开你的 OmniBox 网页，播放页右上角出现「投屏」按钮；设备发现、直连、中转、
自动回退全部在 App 内部完成，**不再需要 Docker 里的 7024 投屏服务**。

```
┌─────────────────────────────┐        ┌──────────────────┐
│ Android App                 │        │ OmniBox（NAS）    │
│  WebView ── 注入 cast.js    │  HTTP  │  http://ip:7023  │
│      │                      │ ─────▶ │                  │
│      ▼  手机/盒子 LAN:7024   │        └──────────────────┘
│  CastEngine（Kotlin）        │
│   SSDP / SOAP / 中转 / 探测  │ ─────▶ 客厅电视（DLNA）
└─────────────────────────────┘
```

## 为什么不是把 Node 服务塞进 APK

- 投屏服务必须和电视在同一局域网。手机 / 电视盒子本身就在局域网里，比容器更接近电视。
- 整套投屏逻辑（SSDP、设备描述解析、SOAP、m3u8 重写、Range 透传、直连探测）已用 Kotlin
  重写为纯 JVM 代码，不依赖 Node、不依赖第三方库，单 APK 约 **0.9 MB**。
- 前端只有一份：构建时把仓库里的 `web/cast.js`、`web/cast.css` 复制进 assets，由 App 内置
  HTTP 服务原样提供，**Docker 版和 Android 版的行为不会漂移**。
- HTTP API 与 Docker 版完全一致（`/health`、`/api/devices`、`/api/cast`、`/api/session`、
  `/api/control`、`/api/stop`、`/r/<token>/...`），cast.js 一行都不用改。

## 界面

手机（411dp）与电视（960dp / 1080p）自动切换布局与字号，电视端注入遥控器虚拟指针：

| 手机：投屏面板 | 电视：首页（D-pad 焦点） |
| --- | --- |
| ![手机投屏面板](screenshots/phone-cast-panel.png) | ![电视首页](screenshots/tv-home.png) |

| 电视：播放页 + 指针 | 电视：投屏面板 |
| --- | --- |
| ![电视播放页](screenshots/tv-web-cursor.png) | ![电视投屏面板](screenshots/tv-cast-panel.png) |

## 功能

| 能力 | 说明 |
| --- | --- |
| DLNA 设备发现 | SSDP 组播 + 手动填 IP / IP:端口 / 描述地址 + 搜不到时 /24 TCP 扫描兜底 |
| 直连优先 | 先以「电视的身份」试拉源站，能直连就让电视自己下载，流量不经过手机 |
| 自动回退 | 直连投出去后电视没开播，自动改走本机中转 |
| 中转 | 带 UA / Referer / Cookie 代取，支持 Range、302、m3u8 相对路径与 `#EXT-X-KEY` 重写 |
| 播放控制 | 暂停 / 继续 / 停止 / 拖动进度 / 音量 / 播放状态轮询 |
| OmniBox 发现 | 自动扫描局域网 7023 端口并按首页特征确认，电视上不用手输 IP |
| 电视遥控 | 方向键移动虚拟指针、OK 键点击、MENU 键打开菜单（投屏面板 / 重载 / 换服务器 / 设置） |
| 强制电视模式 | 有些盒子不声明 Leanback 特性，设置里可手动强制电视布局与指针 |
| 后台保活 | 前台服务 + 通知栏「停止投屏」，切后台/息屏时中转不中断 |
| 手机 | 普通触屏操作，返回键先关投屏面板，再退网页历史 |

**不支持 ffmpeg 转封装（remux）**：Android 版没有 ffmpeg 二进制。`/health` 会返回
`capabilities.remux=false`，投屏面板会自动禁用「兼容模式」并给出提示。老电视不认 HLS 时，
只能走中转（电视本身要支持 HLS），或换一台支持 HLS 的电视/盒子。

## 安装

产物在 `dist/android/`：

```bash
omnibox-cast-1.0.0-release.apk   # 已签名，推荐
omnibox-cast-1.0.0-debug.apk     # 调试包，可连 Chrome DevTools
```

- **手机**：允许「安装未知应用」后直接安装；或 `adb install -r omnibox-cast-1.0.0-release.apk`。
- **电视 / 盒子**：U 盘拷 APK，用电视自带文件管理器安装；或
  `adb connect 192.168.1.50:5555 && adb install -r omnibox-cast-1.0.0-release.apk`。
- release 与 debug 签名不同，两个包不能互相覆盖，切换前先卸载。

最低 **Android 7.0（API 24）**，不需要 Google Play 服务。纯 JVM 字节码，无原生库，
armeabi-v7a / arm64-v8a / x86 / x86_64 全架构通用。

## 首次使用

1. 手机/盒子和电视连同一个局域网，电视打开「多屏互动 / DLNA / 投屏」开关。
2. 打开 App。已保存过地址会直接显示；首次启动会自动搜索 7023 端口的 OmniBox。
   也可以手填 `http://192.168.1.10:7023`（OmniBox 默认端口）。
3. 进入 OmniBox 播放页，点右上角「投屏」→ 选电视。
4. 面板里会显示链路：`直连源站`（绿）/ `服务端中转`（灰）。直连卡顿时可点「改用中转」。

### 电视遥控器

- **方向键**：移动屏幕上的圆形指针（6 秒不动会自动淡出，按键后重新出现）。
- **OK / 确认**：在指针位置点击；指针移到屏幕边缘时页面会跟着滚动。
- **MENU / 设置键**：打开菜单，可直接「打开投屏面板」，不用摸到右上角。
- 电视上手动输入 IP 需要调出输入法，比较麻烦；优先用「自动搜索」和「最近使用」。

## 界面

App 首页包含：投屏服务状态（局域网地址、可复制）、当前投屏卡片（停止投屏）、
OmniBox 地址输入与自动搜索、最近使用、使用说明；TV 下整体放大并支持焦点导航。
网页页为全屏 WebView，播放器内由 cast.js 绘制投屏按钮和遥控面板。

## 目录结构

```
android/
├── app/src/main/java/com/einsphoton/omniboxcast/
│   ├── MainActivity.kt / WebActivity.kt      # 首页 / OmniBox 网页容器
│   ├── CastService.kt                        # 前台服务（保活 + 通知栏停止）
│   ├── app/                                  # Settings、CastRuntime、NetInfo、ServerFinder、UI 辅助
│   └── cast/                                 # 纯 JVM 投屏引擎
│       ├── Engine.kt                         # HTTP API、会话、自动回退
│       ├── HttpServer.kt                     # 本地 HTTP 服务（ServerSocket）
│       ├── Dlna.kt / Ssdp.kt / Description.kt / Soap.kt / LanScan.kt
│       ├── Relay.kt / Token.kt / Probe.kt / Plan.kt
│       └── Http.kt / Util.kt / Models.kt / Config.kt
├── app/src/main/assets/web/tv-nav.js         # 电视虚拟指针
├── app/src/main/assets/web/cast-tv.css       # 大屏样式（拼在 cast.css 后）
├── app/src/test/java/...                     # 24 个 JVM 单测（假电视/假源站）
└── keystore.properties.example
```

## 构建

要求：JDK 17、Android SDK（platform 34 + build-tools 34.0.0）、Gradle 8.7（已带 wrapper）。

```bash
cd android
./gradlew :app:testDebugUnitTest     # 24 个 JVM 测试
./gradlew :app:assembleDebug         # app/build/outputs/apk/debug/app-debug.apk
./gradlew :app:assembleRelease       # app/build/outputs/apk/release/app-release.apk
```

### 签名

`keystore.properties`（已被 gitignore）示例见 `keystore.properties.example`：

```properties
storeFile=keystore/omnibox-cast.jks
storePassword=<你的密码>
keyAlias=omniboxcast
keyPassword=<你的密码>
```

> 不要把真实密码写进 README 或提交记录；`keystore.properties` 与 `keystore/` 已在 `.gitignore` 里。

自己生成证书：

```bash
keytool -genkeypair -keystore keystore/omnibox-cast.jks -storetype PKCS12 \
  -alias omniboxcast -keyalg RSA -keysize 2048 -validity 10000
```

没有 `keystore.properties` 时，release 会回退到项目内的 debug 证书，仍然能构建出可安装的 APK
（只是不能上架应用商店）。

## 兼容性说明

- **minSdk 24 / targetSdk 34**：覆盖 Android 7.0 起的手机与电视盒子。
- 不使用 AndroidX / AppCompat / Kotlin 协程 / Java 8 流；UI 全部用 framework View，
  避免在老 TV 固件上出现类找不到或 dex 过大。
- 老 WebView：注入的 `tv-nav.js` 是 ES5；`cast.js` 原本就兼容老内核。Android 7 出厂 WebView
  通常是 Chromium 51/52，可用；如果电视盒子的 WebView 被精简，可在系统里更新
  「Android System WebView」，或在开发者选项里启用 WebView 实现。
- 明文 HTTP：`network_security_config` 全局允许（OmniBox 和 DLNA 都是局域网 HTTP）。
  OmniBox 页若是 https，WebView 允许 mixed content 加载本机投屏服务。
- 端口冲突：7024 被占用时自动顺延 7025…7033，首页会显示实际端口。
- Android 13+ 通知权限被拒绝不影响投屏，只是通知栏不可见。
- 前台服务类型为 `dataSync`，Android 14 已声明对应权限。

## 已验证

- **Android 7.0（API 24）+ 系统 WebView 52**：页面注入、投屏按钮、面板、SSDP 发现、手动添加、
  直连投屏、中转 m3u8 重写、播放状态轮询全部跑通。
- **1080p / 320dpi（960dp）TV 尺寸**：首页、播放页、投屏面板按 TV 样式放大；方向键指针、
  OK 点击、MENU 菜单、EditText 上下键跳出输入框均验证通过。
- 同网段真实 DLNA 投影仪能被 SSDP 搜到并成功下发播放指令（测试时已立即停止）。
- 25 个 JVM 用例全部通过。

## 兼容性细节（老 WebView）

前端与 Docker 版共用，但 Android 版额外修了几处 Chromium 52 不支持的语法/API，Docker 版同样受益：

- 函数调用尾逗号（ES2017）→ 去掉；
- `Promise.prototype.finally` → 注入 polyfill；
- `String.prototype.padStart` → 本地 `pad2()`；
- `AbortController` → 不存在时降级为普通 fetch + 超时提示；
- CSS `inset` → 展开成 top/right/bottom/left；
- `min()` 字号/高度 → 先给静态兜底值。

## 已知限制

- 没有 ffmpeg，无法把 HLS 转封装成 MPEG-TS。
- 同一个时间只保留一个投屏会话（与 Docker 版一致）。
- 中转流量走手机/盒子的网络，长时间投屏请注意供电和流量。
- 电视的 DLNA 实现差异很大：如果某台电视对 URL 扩展名敏感，App 已按 mime 补 `.mp4` / `.m3u8`；
  仍失败时可以在面板里「改用中转」再试。
- 不支持 DRM、需要登录态的私有源（除非网页把 Cookie/Referer 带进请求头）。

## 测试

`./gradlew :app:testDebugUnitTest` 共 **25 个用例**，覆盖：

- 设备描述 XML（嵌套 device、相对 controlURL、实体转义）
- SSDP 响应解析 / 手动添加 / 发现缓存
- SOAP 投屏全链路（假渲染器：SetAVTransportURI → Play → Pause → Seek → Stop）
- 直连失败自动选中转（源站要求 Referer）
- m3u8 相对路径、`#EXT-X-KEY` URI 重写，中转取流内容一致性
- 投屏计划决策（直连 / 中转 / 转封装不可用）
- 直连没开播时定时器自动退回中转（假电视第一次 Play 故意失败）
- 中转 token 签名、篡改、过期、Base64 边界

## 安全

- 中转链接使用 HMAC-SHA256 签名，默认 12 小时过期，不落库；拿到链接即可访问对应源站内容，
  因此不要把手机热点端口暴露到公网。
- App 不收集任何数据、不联网上报；只访问你填写的 OmniBox 地址、局域网 DLNA 设备和视频源站。
