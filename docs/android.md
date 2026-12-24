# Android 客户端

## 产品形态

一个 APK，两套完全独立的 Compose UI：

- **Phone**：Material 3、底部导航、触控手势、竖屏。
- **TV**：全屏影院式、D-pad 焦点、横屏、无底部导航。

`MainActivity` 通过 `uiMode`、`leanback`、`television` feature 判断设备类型，分别渲染 `PhoneApp` / `TvApp`。不是把手机 UI 放大到电视。

## 独立运行（本机模式）

```
Compose UI ──HTTP──▶ 127.0.0.1:8899 ──▶ 内嵌 Hub (main.js)
                                             │
                                             ├─ inline VM 执行脚本
                                             ├─ data/state.json
                                             └─ 第三方站点
```

- `nodejs-mobile 18.20.4` 提供 Node 运行时（arm64-v8a / armeabi-v7a）。
- `scripts/build-mobile-engine.mjs` 用 esbuild 把 Hub、Hono、cheerio、axios 等打成单文件 `main.js`（约 4.2MB）。
- `NodeBridge` 是 JNI 层，调用 `node::Start`，stdout/stderr 重定向到 logcat。
- `LocalEngine` 释放 assets、设置 `TMPDIR/AURORA_*` 环境变量、轮询 `/api/health`。
- 首次启动约 5–15 秒；之后脚本与状态都在本机，断网也能打开已缓存页面。

## 构建

### 环境

- JDK 17
- Android SDK Platform 34、Build-Tools 34.0.0
- NDK 26.1.10909125
- CMake 3.22.1
- Gradle 8.7（或 Android Studio 自带）
- Node 20+、pnpm 10

### 步骤

```bash
bash scripts/fetch-nodejs-mobile.sh   # 下载 libnode.so 与头文件（约 57MB）
pnpm android:assets                   # 生成 assets/nodejs-project/main.js
cd android
./gradlew :app:assembleDebug
```

产物：`android/app/build/outputs/apk/debug/app-debug.apk`（arm64 + armv7 约 57MB）。

`android/local.properties` 指向本机 SDK；可参考 `local.properties.example`。
`android/debug.keystore` 仅用于 debug 签名，正式发布请替换为自己的 keystore。

### 原生库说明

`jniLibs/*/libnode.so` 与 `cpp/include/node` 体积大且属于第三方运行时，默认被 `.gitignore` 忽略。首次构建前必须执行 `scripts/fetch-nodejs-mobile.sh`。

## TV 适配（Android 7.0+）

- `minSdk 24`，`targetSdk 34`。
- 遥控器焦点：
  - `TvPosterCard` / `TvEpisodeCard` / `TvActionButton` 都有放大 + 金色描边 + 背景高亮。
  - 首页卡片获得焦点时，背景、标题、元数据联动更新。
  - `LazyRow` 自动把焦点项滚入视野。
- 播放器：
  - 确认键播放/暂停，左右键快退/快进，下一集/选集独立按钮。
  - 返回键：先收起选集面板，再退出播放器。
- 字号、卡片、留白按 1080p 10-foot UI 设计，兼容 720p。
- 使用 `WindowInsetsController` 隐藏系统栏；`FLAG_KEEP_SCREEN_ON` 仅在播放时启用。

## NAS 模式

设置 → 连接 → 切换 → 连接 NAS，输入 `http://NAS_IP:8080`。手机/TV 与网页共享：
- 片源配置
- 收藏 / 观看进度
- 搜索与首页聚合

## 应用更新

手机和电视端启动时会检查 GitHub 的最新正式发布。发现新版 APK 时，可以在提示中打开下载链接。也可以从「设置 → 应用更新」手动检查。

发布新版本时，递增 `android/app/build.gradle.kts` 的 `versionCode`，并让 `versionName` 与 GitHub 标签对应，例如 `1.1.5` 对应 `v1.1.5`。标签构建会将 APK 上传到 GitHub Release。

## 手动安装

```bash
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

电视可通过 U 盘、当贝市场/小白文件管理器，或 `adb connect TV_IP:5555` 安装。

## 故障排查

| 现象 | 处理 |
|---|---|
| 本机模式一直“正在启动” | 查看 logcat `AuroraNode`；确认 APK 包含 `libnode.so` 与 `assets/nodejs-project/main.js` |
| `libnode.so` 找不到 | 执行 `scripts/fetch-nodejs-mobile.sh` 后重新构建 |
| 首页为空 | 设置里逐个测试片源；检查环境变量 |
| 播放黑屏 | 换线路；检查脚本返回的 header；Android 直连源站，不走 Hub 代理 |
| TV 焦点丢失 | 用返回键回到上一层；遥控器确认键进入详情 |
